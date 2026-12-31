import { boundedLevenshtein, editSimilarity, maxEditDistanceForLength } from './levenshtein.js';
import { NON_FUZZY_SUFFIXES } from './normalizer.js';

const MAX_DELETE_INPUT_LENGTH = 24;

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

export class FuzzyIndex {
  constructor() {
    this.deleteMap = new Map();
    this.terms = new Set();
  }

  build(vocabulary) {
    this.deleteMap.clear();
    this.terms.clear();

    for (const term of vocabulary) {
      if (!term || term.length < 4 || NON_FUZZY_SUFFIXES.has(term)) {
        continue;
      }
      this.terms.add(term);

      const maxDist = maxEditDistanceForLength(term.length);
      if (maxDist === 0) continue;

      const variants = generateDeletions(term, maxDist);
      for (const variant of variants) {
        if (!this.deleteMap.has(variant)) {
          this.deleteMap.set(variant, new Set());
        }
        this.deleteMap.get(variant).add(term);
      }
    }
  }

  lookup(queryTerm, maxCandidates = 12) {
    if (!queryTerm || queryTerm.length < 4 || NON_FUZZY_SUFFIXES.has(queryTerm)) {
      return [];
    }

    const maxDist = maxEditDistanceForLength(queryTerm.length);
    if (maxDist === 0) {
      return [];
    }

    const candidateTerms = new Set();

    // Exact query term against deleteMap handles dictionary terms missing chars relative to query.
    const directDeletes = this.deleteMap.get(queryTerm);
    if (directDeletes) {
      for (const term of directDeletes) {
        candidateTerms.add(term);
      }
    }

    const queryVariants = generateDeletions(queryTerm, maxDist);
    for (const variant of queryVariants) {
      if (this.terms.has(variant)) {
        candidateTerms.add(variant);
      }
      const mapped = this.deleteMap.get(variant);
      if (mapped) {
        for (const term of mapped) {
          candidateTerms.add(term);
        }
      }
    }

    const verified = [];
    for (const candidate of candidateTerms) {
      if (candidate === queryTerm) continue;
      if (NON_FUZZY_SUFFIXES.has(candidate)) continue;
      if (Math.abs(candidate.length - queryTerm.length) > maxDist) continue;

      const distance = boundedLevenshtein(queryTerm, candidate, maxDist);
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

    return verified.slice(0, maxCandidates);
  }

  get deleteEntryCount() {
    return this.deleteMap.size;
  }

  get termCount() {
    return this.terms.size;
  }
}
