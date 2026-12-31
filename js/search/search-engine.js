import { buildSearchIndexes } from './index-builder.js';
import { NON_FUZZY_SUFFIXES, normalizeQuery } from './normalizer.js';
import { MATCH_TIERS, compareCinAsc, compareRankedEntries, computeWordOrderScore } from './ranking.js';
import { applyFilters } from '../features/filters.js';
import { sortResults } from '../features/sorting.js';

const DEFAULT_CACHE_LIMIT = 100;
const MIN_NAME_QUERY_LENGTH = 2;

function getNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function makeCacheKey(normalized, options) {
  const state = options.state || '';
  const status = options.status || '';
  const onlyWithOldName = options.onlyWithOldName ? '1' : '0';
  const sortBy = options.sortBy || 'relevance';
  const sortDir = options.sortDir || 'asc';
  const queryPart = normalized.isCin ? `cin:${normalized.cinCandidate}` : `txt:${normalized.normalizedText}`;
  return `${queryPart}|st:${state}|su:${status}|old:${onlyWithOldName}|sb:${sortBy}|sd:${sortDir}`;
}

function evaluateFieldMatches(field, queryTokens, coreTokens, tokenMatchesByIndex, invertedIndex, recordId, docLength) {
  let matchedCount = 0;
  let coreMatched = 0;
  let similaritySum = 0;
  let bm25Score = 0;
  let usedFuzzyOnCore = false;
  const matchedPositions = [];
  const tokenMatchDetails = [];

  for (let i = 0; i < queryTokens.length; i += 1) {
    const qt = queryTokens[i];
    const isCore = !NON_FUZZY_SUFFIXES.has(qt);
    const bestForDoc = tokenMatchesByIndex[i].get(recordId);
    if (!bestForDoc) continue;

    const fieldHit = field === 'current' ? bestForDoc.current : bestForDoc.previous;
    if (!fieldHit) continue;

    matchedCount += 1;
    if (isCore) {
      coreMatched += 1;
      if (fieldHit.matchKind === 'fuzzy') {
        usedFuzzyOnCore = true;
      }
    }

    similaritySum += fieldHit.similarity;
    bm25Score += fieldHit.bm25;
    matchedPositions.push(fieldHit.position);
    tokenMatchDetails.push({
      queryToken: qt,
      matchedToken: fieldHit.matchedToken,
      matchKind: fieldHit.matchKind,
      similarity: fieldHit.similarity,
    });
  }

  if (matchedCount === 0) {
    return null;
  }

  const coverage = queryTokens.length > 0 ? matchedCount / queryTokens.length : 0;
  const coreCoverage = coreTokens.length > 0 ? coreMatched / coreTokens.length : coverage;
  const avgSimilarity = similaritySum / matchedCount;
  const orderScore = computeWordOrderScore(matchedPositions);
  const lengthDelta = Math.abs(docLength - queryTokens.length);

  return {
    field,
    matchedCount,
    coreMatched,
    coverage,
    coreCoverage,
    avgSimilarity,
    bm25Score,
    orderScore,
    lengthDelta,
    usedFuzzyOnCore,
    tokenMatchDetails,
  };
}

function registerFieldPosting(targetMap, recordId, posting, field, matchedToken, matchKind, similarity, bm25) {
  const positions = field === 'current' ? posting.currentPositions : posting.previousPositions;
  if (!positions || positions.length === 0) {
    return;
  }

  if (!targetMap.has(recordId)) {
    targetMap.set(recordId, { current: null, previous: null });
  }
  const slot = targetMap.get(recordId);
  const existing = slot[field];

  const rankValue = (matchKind === 'exact' ? 3 : matchKind === 'prefix' ? 2 : 1) * 10 + similarity;
  const existingRank = existing
    ? (existing.matchKind === 'exact' ? 3 : existing.matchKind === 'prefix' ? 2 : 1) * 10 + existing.similarity
    : -1;

  if (!existing || rankValue > existingRank || (rankValue === existingRank && bm25 > existing.bm25)) {
    slot[field] = {
      matchedToken,
      matchKind,
      similarity,
      bm25,
      position: positions[0],
    };
  }
}

export class SearchEngine {
  constructor(records = [], options = {}) {
    this.maxCacheSize = options.maxCacheSize || DEFAULT_CACHE_LIMIT;
    this.cache = new Map();
    this.indexes = null;
    this.lastLatencyMs = 0;

    if (Array.isArray(records) && records.length > 0) {
      this.setDataset(records);
    } else {
      this.indexes = buildSearchIndexes([]);
    }
  }

  setDataset(records) {
    this.indexes = buildSearchIndexes(records);
    this.invalidateCache();
  }

  invalidateCache() {
    this.cache.clear();
  }

  getCacheStats() {
    return {
      entries: this.cache.size,
      maxEntries: this.maxCacheSize,
    };
  }

  getStats() {
    return {
      ...this.indexes.stats,
      cache: this.getCacheStats(),
      lastLatencyMs: this.lastLatencyMs,
    };
  }

  getFromCache(key) {
    if (!this.cache.has(key)) return null;
    const value = this.cache.get(key);
    // Refresh LRU order.
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  saveToCache(key, value) {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxCacheSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, value);
  }

  search(rawQuery = '', options = {}) {
    const start = getNow();
    const {
      state = '',
      status = '',
      onlyWithOldName = false,
      sortBy = 'relevance',
      sortDir = 'asc',
    } = options;

    const normalized = normalizeQuery(rawQuery);
    const cacheKey = makeCacheKey(normalized, { state, status, onlyWithOldName, sortBy, sortDir });
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      const hitLatency = Number((getNow() - start).toFixed(3));
      this.lastLatencyMs = hitLatency;
      return {
        ...cached,
        results: cached.results.slice(),
        cacheHit: true,
        latencyMs: hitLatency,
      };
    }

    let response;
    if (!normalized.trimmed) {
      const baseEntries = this.indexes.records.map((record) => ({
        record,
        score: 0,
        matchKey: 'browse_all',
        matchLabel: 'All records',
        matchField: null,
        coreCoverage: 1,
        coverage: 1,
        avgSimilarity: 1,
        fieldPriority: 0,
        orderScore: 1,
        bm25Score: 0,
        lengthDelta: 0,
      }));
      const filtered = applyFilters(baseEntries, { state, status, onlyWithOldName });
      const effectiveSort = sortBy === 'relevance' ? 'name_asc' : sortBy;
      const sorted = sortResults(filtered, effectiveSort, sortDir);

      response = {
        results: sorted,
        totalUnfilteredMatches: baseEntries.length,
        queryType: 'empty',
        normalizedQuery: '',
        correctedTerms: [],
        cinCandidate: '',
        cacheHit: false,
      };
    } else if (normalized.isCin) {
      const exactHit = this.indexes.cinIndex.lookup(normalized.cinCandidate);
      if (!exactHit) {
        response = {
          results: [],
          totalUnfilteredMatches: 0,
          queryType: 'cin_not_found',
          normalizedQuery: normalized.cinCandidate,
          correctedTerms: [],
          cinCandidate: normalized.cinCandidate.toUpperCase(),
          cacheHit: false,
        };
      } else {
        const entry = {
          record: exactHit.record,
          score: MATCH_TIERS.EXACT_CIN.score,
          matchKey: MATCH_TIERS.EXACT_CIN.key,
          matchLabel: MATCH_TIERS.EXACT_CIN.label,
          matchField: 'cin',
          coreCoverage: 1,
          coverage: 1,
          avgSimilarity: 1,
          fieldPriority: 3,
          orderScore: 1,
          bm25Score: 0,
          lengthDelta: 0,
        };
        const filtered = applyFilters([entry], { state, status, onlyWithOldName });
        response = {
          results: filtered,
          totalUnfilteredMatches: 1,
          queryType: 'exact_cin',
          normalizedQuery: normalized.cinCandidate,
          correctedTerms: [],
          cinCandidate: normalized.cinCandidate.toUpperCase(),
          cacheHit: false,
        };
      }
    } else if (normalized.normalizedText.length < MIN_NAME_QUERY_LENGTH) {
      response = {
        results: [],
        totalUnfilteredMatches: 0,
        queryType: 'too_short',
        normalizedQuery: normalized.normalizedText,
        correctedTerms: [],
        cinCandidate: '',
        cacheHit: false,
      };
    } else {
      response = this._executeNameSearch(normalized, { state, status, onlyWithOldName, sortBy, sortDir });
    }

    const latencyMs = Number((getNow() - start).toFixed(3));
    this.lastLatencyMs = latencyMs;
    const payload = { ...response, latencyMs };
    this.saveToCache(cacheKey, payload);

    return {
      ...payload,
      results: payload.results.slice(),
    };
  }

  _executeNameSearch(normalized, { state, status, onlyWithOldName, sortBy, sortDir }) {
    const {
      precomputed,
      currentNameIndex,
      previousNameIndex,
      invertedIndex,
      prefixIndex,
      fuzzyIndex,
    } = this.indexes;

    const queryText = normalized.normalizedText;
    const queryTokens = normalized.tokens;
    const coreTokens = normalized.coreTokens;
    const candidateIds = new Set();
    const exactCurrentIds = new Set(currentNameIndex.get(queryText) || []);
    const exactPreviousIds = new Set(previousNameIndex.get(queryText) || []);

    for (const id of exactCurrentIds) candidateIds.add(id);
    for (const id of exactPreviousIds) candidateIds.add(id);

    const tokenMatchesByIndex = new Array(queryTokens.length);
    const correctedTermsMap = new Map();

    for (let i = 0; i < queryTokens.length; i += 1) {
      const qt = queryTokens[i];
      const tokenMap = new Map();
      tokenMatchesByIndex[i] = tokenMap;

      const exactPostings = invertedIndex.getPostings(qt);
      if (exactPostings.length > 0) {
        for (const posting of exactPostings) {
          candidateIds.add(posting.recordId);
          if (posting.tfCurrent > 0) {
            const bm25 = invertedIndex.computeBm25ForPosting(posting, qt, 'current');
            registerFieldPosting(tokenMap, posting.recordId, posting, 'current', qt, 'exact', 1, bm25);
          }
          if (posting.tfPrevious > 0) {
            const bm25 = invertedIndex.computeBm25ForPosting(posting, qt, 'previous');
            registerFieldPosting(tokenMap, posting.recordId, posting, 'previous', qt, 'exact', 1, bm25);
          }
        }
      }

      const isSuffix = NON_FUZZY_SUFFIXES.has(qt);
      const isLastToken = i === queryTokens.length - 1;

      // Prefix lookup for partial token typing (skip common suffix tokens unless exact).
      if (!isSuffix && qt.length >= 2 && (exactPostings.length === 0 || isLastToken)) {
        const prefixTerms = prefixIndex.lookup(qt, 25);
        for (const term of prefixTerms) {
          if (term === qt) continue;
          const postings = invertedIndex.getPostings(term);
          const sim = Math.min(0.96, (qt.length / term.length) * 0.96);
          for (const posting of postings) {
            candidateIds.add(posting.recordId);
            if (posting.tfCurrent > 0) {
              const bm25 = invertedIndex.computeBm25ForPosting(posting, term, 'current') * 0.92;
              registerFieldPosting(tokenMap, posting.recordId, posting, 'current', term, 'prefix', sim, bm25);
            }
            if (posting.tfPrevious > 0) {
              const bm25 = invertedIndex.computeBm25ForPosting(posting, term, 'previous') * 0.92;
              registerFieldPosting(tokenMap, posting.recordId, posting, 'previous', term, 'prefix', sim, bm25);
            }
          }
        }
      }

      // Fuzzy spelling lookup only when token has no exact hit (and is eligible).
      if (!isSuffix && exactPostings.length === 0 && qt.length >= 4) {
        const fuzzyHits = fuzzyIndex.lookup(qt, 10);
        if (fuzzyHits.length > 0) {
          correctedTermsMap.set(qt, fuzzyHits[0].term);
        }
        for (const hit of fuzzyHits) {
          const postings = invertedIndex.getPostings(hit.term);
          for (const posting of postings) {
            candidateIds.add(posting.recordId);
            if (posting.tfCurrent > 0) {
              const bm25 = invertedIndex.computeBm25ForPosting(posting, hit.term, 'current') * hit.similarity;
              registerFieldPosting(tokenMap, posting.recordId, posting, 'current', hit.term, 'fuzzy', hit.similarity, bm25);
            }
            if (posting.tfPrevious > 0) {
              const bm25 = invertedIndex.computeBm25ForPosting(posting, hit.term, 'previous') * hit.similarity;
              registerFieldPosting(tokenMap, posting.recordId, posting, 'previous', hit.term, 'fuzzy', hit.similarity, bm25);
            }
          }
        }
      }
    }

    const rawEntries = [];
    let hasFullCoreMatch = false;

    for (const recordId of candidateIds) {
      const doc = precomputed[recordId];
      const currentEval = evaluateFieldMatches(
        'current',
        queryTokens,
        coreTokens,
        tokenMatchesByIndex,
        invertedIndex,
        recordId,
        doc.currentTokens.length
      );
      const previousEval = doc.normalizedOldName
        ? evaluateFieldMatches(
            'previous',
            queryTokens,
            coreTokens,
            tokenMatchesByIndex,
            invertedIndex,
            recordId,
            doc.previousTokens.length
          )
        : null;

      let tier = null;
      let matchField = null;
      let chosenEval = null;

      if (exactCurrentIds.has(recordId)) {
        tier = MATCH_TIERS.EXACT_CURRENT_NAME;
        matchField = 'current';
        chosenEval = currentEval;
      } else if (exactPreviousIds.has(recordId)) {
        tier = MATCH_TIERS.EXACT_PREVIOUS_NAME;
        matchField = 'previous';
        chosenEval = previousEval;
      } else if (doc.normalizedName.startsWith(queryText)) {
        tier = MATCH_TIERS.CURRENT_NAME_PREFIX;
        matchField = 'current';
        chosenEval = currentEval;
      } else if (doc.normalizedOldName && doc.normalizedOldName.startsWith(queryText)) {
        tier = MATCH_TIERS.PREVIOUS_NAME_PREFIX;
        matchField = 'previous';
        chosenEval = previousEval;
      } else if (doc.normalizedName.includes(queryText)) {
        tier = MATCH_TIERS.CURRENT_NAME_SUBSTRING;
        matchField = 'current';
        chosenEval = currentEval;
      } else if (doc.normalizedOldName && doc.normalizedOldName.includes(queryText)) {
        tier = MATCH_TIERS.PREVIOUS_NAME_SUBSTRING;
        matchField = 'previous';
        chosenEval = previousEval;
      } else {
        // Choose stronger field between current and previous token matches.
        if (currentEval && previousEval) {
          if (currentEval.coreMatched > previousEval.coreMatched) {
            chosenEval = currentEval;
          } else if (previousEval.coreMatched > currentEval.coreMatched) {
            chosenEval = previousEval;
          } else if (currentEval.usedFuzzyOnCore !== previousEval.usedFuzzyOnCore) {
            chosenEval = currentEval.usedFuzzyOnCore ? previousEval : currentEval;
          } else if (Math.abs(currentEval.avgSimilarity - previousEval.avgSimilarity) > 0.01) {
            chosenEval = currentEval.avgSimilarity >= previousEval.avgSimilarity ? currentEval : previousEval;
          } else {
            chosenEval = currentEval;
          }
        } else {
          chosenEval = currentEval || previousEval;
        }

        if (!chosenEval) continue;

        // Require at least one core token match when query contains non-suffix tokens.
        if (coreTokens.length > 0 && chosenEval.coreMatched === 0) {
          continue;
        }

        matchField = chosenEval.field;
        tier = chosenEval.usedFuzzyOnCore ? MATCH_TIERS.TYPO_TOLERANT_MATCH : MATCH_TIERS.STRONG_TOKEN_MATCH;
      }

      const coreCoverage = chosenEval ? chosenEval.coreCoverage : 1;
      const coverage = chosenEval ? chosenEval.coverage : 1;
      if (tier.score >= MATCH_TIERS.CURRENT_NAME_SUBSTRING.score || coreCoverage === 1) {
        hasFullCoreMatch = true;
      }

      rawEntries.push({
        record: doc.record,
        score: tier.score,
        matchKey: tier.key,
        matchLabel: tier.label,
        matchField,
        coreMatched: chosenEval ? chosenEval.coreMatched : coreTokens.length,
        coreCoverage,
        coverage,
        avgSimilarity: chosenEval ? chosenEval.avgSimilarity : 1,
        fieldPriority: matchField === 'current' ? 2 : 1,
        orderScore: chosenEval ? chosenEval.orderScore : 1,
        bm25Score: chosenEval ? chosenEval.bm25Score : 0,
        lengthDelta: chosenEval ? chosenEval.lengthDelta : 0,
        matchedTerms: chosenEval ? chosenEval.tokenMatchDetails : [],
      });
    }

    // Quality gate: when full core-token matches exist, exclude weak partial-only noise
    // (e.g., for "Manthan Logistcs" keep Manthan Logistics records, drop unrelated Manthan Steels).
    // When no full core-token match exists, require at least 2/3 of core tokens (so 2-word
    // non-company queries like "West Bengal" never falsely match "Westbrooke" via 1/2 prefix).
    let qualifiedEntries = rawEntries;
    if (coreTokens.length > 1) {
      if (hasFullCoreMatch) {
        qualifiedEntries = rawEntries.filter(
          (entry) => entry.score >= MATCH_TIERS.CURRENT_NAME_SUBSTRING.score || entry.coreCoverage === 1
        );
      } else {
        const minCore = Math.ceil((coreTokens.length * 2) / 3);
        qualifiedEntries = rawEntries.filter((entry) => entry.coreMatched >= minCore);
      }
    }

    const totalUnfilteredMatches = qualifiedEntries.length;
    const filtered = applyFilters(qualifiedEntries, { state, status, onlyWithOldName });
    const sorted =
      sortBy === 'relevance'
        ? filtered.slice().sort(compareRankedEntries)
        : sortResults(filtered, sortBy, sortDir);

    const correctedTerms = [];
    for (const [from, to] of correctedTermsMap.entries()) {
      correctedTerms.push({ from, to });
    }

    const topTier = sorted.length > 0 ? sorted[0].matchKey : 'no_results';

    return {
      results: sorted,
      totalUnfilteredMatches,
      queryType: topTier,
      normalizedQuery: queryText,
      correctedTerms,
      cinCandidate: '',
      cacheHit: false,
    };
  }

  getSuggestions(rawQuery = '', limit = 6) {
    const normalized = normalizeQuery(rawQuery);
    if (!normalized.trimmed) return [];

    const suggestions = [];
    const seen = new Set();

    const pushSuggestion = (text, meta, queryValue, type) => {
      const dedupeKey = `${type}:${text.toLowerCase()}`;
      if (seen.has(dedupeKey) || suggestions.length >= limit) return;
      seen.add(dedupeKey);
      suggestions.push({ text, meta, queryValue, type });
    };

    if (normalized.isCin) {
      const exact = this.indexes.cinIndex.lookup(normalized.cinCandidate);
      if (exact) {
        pushSuggestion(
          exact.record.company_number,
          exact.record.name,
          exact.record.company_number,
          'CIN'
        );
      }
      return suggestions;
    }

    if (normalized.normalizedText.length < MIN_NAME_QUERY_LENGTH) {
      return [];
    }

    const searchOut = this.search(rawQuery, { sortBy: 'relevance' });
    for (const item of searchOut.results) {
      if (suggestions.length >= limit) break;
      if (item.matchField === 'previous' && item.record.old_name) {
        pushSuggestion(
          item.record.old_name,
          `Previous name of ${item.record.name}`,
          item.record.old_name,
          'Previous'
        );
      } else {
        pushSuggestion(
          item.record.name,
          `${item.record.state} | ${item.record.status}`,
          item.record.name,
          item.matchKey === 'typo_tolerant_match' ? 'Did you mean' : 'Company'
        );
      }
    }

    // Ensure exact previous names appear if space remains.
    if (suggestions.length < limit) {
      for (const prev of this.indexes.displayNames.previous) {
        if (suggestions.length >= limit) break;
        if (prev.normalized.startsWith(normalized.normalizedText)) {
          pushSuggestion(prev.text, 'Previous company name', prev.text, 'Previous');
        }
      }
    }

    return suggestions;
  }

  getDefaultRankedRecords() {
    return this.indexes.records.slice().sort(compareCinAsc);
  }
}
