import { boundedDamerauLevenshtein, editSimilarity, maxFuzzyDistanceForLength } from './levenshtein.js';
import { NON_FUZZY_SUFFIXES } from './normalizer.js';

const MAX_DELETE_INPUT_LENGTH = 24;
const DEFAULT_FUZZY_CACHE_LIMIT = 256;

function generateDeletions(term, maxDistance) {
  const results = new Set();
  if (maxDistance <= 0) {
    return results;
  }

  const bounded = term.length > MAX_DELETE_INPUT_LENGTH ? term.slice(0, MAX_DELETE_INPUT_LENGTH) : term;
  const queue = [{ text: bounded, depth: 0 }];
  const visited = new Set([bounded]);

  while (queue.length > 0) {
    const current = queue.shift();
    if (current.depth >= maxDistance) continue;
    if (current.text.length <= 1) continue;

    for (let i = 0; i < current.text.length; i += 1) {
      const deleted = current.text.slice(0, i) + current.text.slice(i + 1);
      if (!visited.has(deleted)) {
        visited.add(deleted);
        results.add(deleted);
        if (current.depth + 1 < maxDistance) {
          queue.push({ text: deleted, depth: current.depth + 1 });
        }
      }
    }
  }

  return results;
}

// Compact SymSpell-inspired deletion index storing integer token IDs instead of Set<string>.
// Singleton buckets store a bare number (zero array/Set allocation); multi-item buckets pack into Int32Array.
export class FuzzyIndex {
  constructor(options = {}) {
    this.deleteMap = new Map();
    this.idToTerm = [];
    this.termToId = new Map();
    this._postingCount = 0;
    this.maxCacheSize = options.maxCacheSize || DEFAULT_FUZZY_CACHE_LIMIT;
    this.cache = new Map();
  }

  build(vocabulary) {
    this.deleteMap.clear();
    this.idToTerm = [];
    this.termToId.clear();
    this.cache.clear();
    this._postingCount = 0;

    const tempBuckets = new Map();

    for (const term of vocabulary) {
      if (!term || term.length < 4 || NON_FUZZY_SUFFIXES.has(term)) {
        continue;
      }
      if (this.termToId.has(term)) continue;

      const tokenId = this.idToTerm.length;
      this.idToTerm.push(term);
      this.termToId.set(term, tokenId);

      const maxDist = maxFuzzyDistanceForLength(term.length);
      if (maxDist === 0) continue;

      const variants = generateDeletions(term, maxDist);
      for (const variant of variants) {
        const existing = tempBuckets.get(variant);
        if (existing === undefined) {
          tempBuckets.set(variant, tokenId);
          this._postingCount += 1;
        } else if (typeof existing === 'number') {
          if (existing !== tokenId) {
            tempBuckets.set(variant, [existing, tokenId]);
            this._postingCount += 1;
          }
        } else if (existing[existing.length - 1] !== tokenId) {
          // Since tokenIds strictly increase during build, checking the tail deduplicates in O(1).
          existing.push(tokenId);
          this._postingCount += 1;
        }
      }
    }

    for (const [variant, bucket] of tempBuckets.entries()) {
      this.deleteMap.set(variant, typeof bucket === 'number' ? bucket : Int32Array.from(bucket));
    }
    tempBuckets.clear();
  }

  _cacheGet(key) {
    if (!this.cache.has(key)) return null;
    const val = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, val);
    return val;
  }

  _cacheSet(key, val) {
    if (this.cache.size >= this.maxCacheSize) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, val);
  }

  lookup(queryTerm, maxCandidates = 18, counters = null) {
    if (!queryTerm || queryTerm.length < 4 || NON_FUZZY_SUFFIXES.has(queryTerm)) {
      return [];
    }

    const cacheKey = `${queryTerm}|${maxCandidates}`;
    const cached = this._cacheGet(cacheKey);
    if (cached) {
      if (counters) counters.fuzzyCacheHits = (counters.fuzzyCacheHits || 0) + 1;
      return cached;
    }

    const maxDist = maxFuzzyDistanceForLength(queryTerm.length);
    if (maxDist === 0) {
      return [];
    }

    const candidateIds = new Set();
    let bucketsVisited = 0;

    const addBucket = (bucket) => {
      if (bucket === undefined) return;
      bucketsVisited += 1;
      if (typeof bucket === 'number') {
        candidateIds.add(bucket);
      } else {
        for (let i = 0; i < bucket.length; i += 1) {
          candidateIds.add(bucket[i]);
        }
      }
    };

    addBucket(this.deleteMap.get(queryTerm));

    const queryVariants = generateDeletions(queryTerm, maxDist);
    if (counters) counters.deletionVariantsGenerated = (counters.deletionVariantsGenerated || 0) + queryVariants.size;

    for (const variant of queryVariants) {
      const exactId = this.termToId.get(variant);
      if (exactId !== undefined) {
        candidateIds.add(exactId);
      }
      addBucket(this.deleteMap.get(variant));
    }

    if (counters) {
      counters.bucketsVisited = (counters.bucketsVisited || 0) + bucketsVisited;
      counters.tokenCandidatesRetrieved = (counters.tokenCandidatesRetrieved || 0) + candidateIds.size;
    }

    const verified = [];
    for (const tokenId of candidateIds) {
      const candidate = this.idToTerm[tokenId];
      if (candidate === queryTerm) continue;
      if (Math.abs(candidate.length - queryTerm.length) > maxDist) {
        if (counters) counters.earlyTerminatedCalls = (counters.earlyTerminatedCalls || 0) + 1;
        continue;
      }

      if (counters) counters.editDistanceCalls = (counters.editDistanceCalls || 0) + 1;
      const distance = boundedDamerauLevenshtein(queryTerm, candidate, maxDist, counters);
      if (distance > 0 && distance <= maxDist) {
        verified.push({
          term: candidate,
          distance,
          similarity: editSimilarity(queryTerm, candidate, distance),
        });
      }
    }

    verified.sort((a, b) => {
      if (a.distance !== b.distance) return a.distance - b.distance;
      if (b.similarity !== a.similarity) return b.similarity - a.similarity;
      return a.term.localeCompare(b.term);
    });

    const out = verified.slice(0, maxCandidates);
    this._cacheSet(cacheKey, out);
    return out;
  }

  get deleteEntryCount() {
    return this.deleteMap.size;
  }

  get deletePostingCount() {
    return this._postingCount;
  }

  get termCount() {
    return this.idToTerm.length;
  }
}
