import { NON_FUZZY_SUFFIXES } from './normalizer.js';

export function extractCharNgrams(text, n) {
  const set = new Set();
  if (!text || text.length < n) {
    if (text && text.length > 0 && n > text.length) {
      set.add(text);
    }
    return set;
  }
  for (let i = 0; i <= text.length - n; i += 1) {
    set.add(text.slice(i, i + n));
  }
  return set;
}

export function setOverlapCount(a, b) {
  if (!a || !b || a.size === 0 || b.size === 0) return 0;
  const smaller = a.size <= b.size ? a : b;
  const larger = a.size <= b.size ? b : a;
  let shared = 0;
  for (const item of smaller) {
    if (larger.has(item)) shared += 1;
  }
  return shared;
}

export function diceCoefficient(a, b, precomputedOverlap = null) {
  if (!a || !b || a.size === 0 || b.size === 0) return 0;
  const inter = precomputedOverlap === null ? setOverlapCount(a, b) : precomputedOverlap;
  return (2 * inter) / (a.size + b.size);
}

export function jaccardSimilarity(a, b, precomputedOverlap = null) {
  if (!a || !b || a.size === 0 || b.size === 0) return 0;
  const inter = precomputedOverlap === null ? setOverlapCount(a, b) : precomputedOverlap;
  const union = a.size + b.size - inter;
  return union === 0 ? 0 : inter / union;
}

// Compact character bigram (n=2) and trigram (n=3) inverted index using integer token IDs.
// Singleton buckets store bare numbers; multi-token buckets pack into Int32Array.
export class NgramIndex {
  constructor() {
    this.bigramMap = new Map();
    this.trigramMap = new Map();
    this.idToTerm = [];
    this.termToId = new Map();
    this.tokenData = [];
    this._bigramPostings = 0;
    this._trigramPostings = 0;
  }

  build(vocabulary) {
    this.bigramMap.clear();
    this.trigramMap.clear();
    this.idToTerm = [];
    this.termToId.clear();
    this.tokenData = [];
    this._bigramPostings = 0;
    this._trigramPostings = 0;

    const tempBi = new Map();
    const tempTri = new Map();

    const addTemp = (map, gram, tokenId, isBi) => {
      const existing = map.get(gram);
      if (existing === undefined) {
        map.set(gram, tokenId);
        if (isBi) this._bigramPostings += 1;
        else this._trigramPostings += 1;
      } else if (typeof existing === 'number') {
        if (existing !== tokenId) {
          map.set(gram, [existing, tokenId]);
          if (isBi) this._bigramPostings += 1;
          else this._trigramPostings += 1;
        }
      } else if (existing[existing.length - 1] !== tokenId) {
        existing.push(tokenId);
        if (isBi) this._bigramPostings += 1;
        else this._trigramPostings += 1;
      }
    };

    for (const term of vocabulary) {
      if (!term || term.length < 2 || NON_FUZZY_SUFFIXES.has(term)) {
        continue;
      }
      if (this.termToId.has(term)) continue;

      const tokenId = this.idToTerm.length;
      this.idToTerm.push(term);
      this.termToId.set(term, tokenId);

      const bigrams = extractCharNgrams(term, 2);
      const trigrams = term.length >= 3 ? extractCharNgrams(term, 3) : new Set();

      this.tokenData.push({ bigrams, trigrams });

      for (const bg of bigrams) addTemp(tempBi, bg, tokenId, true);
      for (const tg of trigrams) addTemp(tempTri, tg, tokenId, false);
    }

    for (const [gram, bucket] of tempBi.entries()) {
      this.bigramMap.set(gram, typeof bucket === 'number' ? bucket : Int32Array.from(bucket));
    }
    for (const [gram, bucket] of tempTri.entries()) {
      this.trigramMap.set(gram, typeof bucket === 'number' ? bucket : Int32Array.from(bucket));
    }
    tempBi.clear();
    tempTri.clear();
  }

  getTokenNgrams(term) {
    const id = this.termToId.get(term);
    return id === undefined ? null : this.tokenData[id];
  }

  lookup(queryTerm, maxCandidates = 18) {
    if (!queryTerm || queryTerm.length < 3 || NON_FUZZY_SUFFIXES.has(queryTerm)) {
      return [];
    }

    const qBigrams = extractCharNgrams(queryTerm, 2);
    const qTrigrams = queryTerm.length >= 3 ? extractCharNgrams(queryTerm, 3) : new Set();
    const maxBucketSize = Math.max(200, Math.floor(this.idToTerm.length * 0.6));

    const hits = new Map();
    const recordHit = (tokenId, isTri) => {
      const term = this.idToTerm[tokenId];
      if (term === queryTerm) return;
      let entry = hits.get(tokenId);
      if (!entry) {
        entry = { bi: 0, tri: 0 };
        hits.set(tokenId, entry);
      }
      if (isTri) entry.tri += 1;
      else entry.bi += 1;
    };

    for (const bg of qBigrams) {
      const bucket = this.bigramMap.get(bg);
      if (bucket === undefined) continue;
      if (typeof bucket === 'number') {
        recordHit(bucket, false);
      } else if (bucket.length <= maxBucketSize) {
        for (let i = 0; i < bucket.length; i += 1) recordHit(bucket[i], false);
      }
    }

    for (const tg of qTrigrams) {
      const bucket = this.trigramMap.get(tg);
      if (bucket === undefined) continue;
      if (typeof bucket === 'number') {
        recordHit(bucket, true);
      } else if (bucket.length <= maxBucketSize) {
        for (let i = 0; i < bucket.length; i += 1) recordHit(bucket[i], true);
      }
    }

    const minBi = queryTerm.length >= 5 ? 2 : 1;
    const candidates = [];

    for (const [tokenId, counts] of hits.entries()) {
      if (counts.tri === 0 && counts.bi < minBi) continue;
      const data = this.tokenData[tokenId];
      if (!data) continue;

      const biDice = diceCoefficient(qBigrams, data.bigrams, counts.bi);
      const triDice = qTrigrams.size > 0 && data.trigrams.size > 0
        ? diceCoefficient(qTrigrams, data.trigrams, counts.tri)
        : biDice;
      const combined = 0.55 * triDice + 0.45 * biDice;

      if (combined < 0.24) continue;

      candidates.push({
        term: this.idToTerm[tokenId],
        ngramScore: combined,
        biDice,
        triDice,
      });
    }

    candidates.sort((a, b) => b.ngramScore - a.ngramScore || a.term.localeCompare(b.term));
    return candidates.slice(0, maxCandidates);
  }

  get bigramCount() {
    return this.bigramMap.size;
  }

  get trigramCount() {
    return this.trigramMap.size;
  }

  get bigramPostingCount() {
    return this._bigramPostings;
  }

  get trigramPostingCount() {
    return this._trigramPostings;
  }

  get totalEntries() {
    return this.bigramMap.size + this.trigramMap.size;
  }
}
