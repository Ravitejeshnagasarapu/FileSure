import {
  SUFFIX_FLAG_CUR_LIMITED,
  SUFFIX_FLAG_CUR_PRIVATE,
  SUFFIX_FLAG_PREV_LIMITED,
  SUFFIX_FLAG_PREV_PRIVATE,
  buildSearchIndexes,
} from './index-builder.js';
import { NON_FUZZY_SUFFIXES, normalizeQuery } from './normalizer.js';
import { MATCH_TIERS, compareCinAsc, compareRankedEntries, computeWordOrderScore } from './ranking.js';
import {
  getTokenConfidenceThreshold,
  isHighConfidenceToken,
  passesTokenConfidence,
  prepareQueryTokenSignals,
  scoreTokenPair,
} from './similarity.js';
import { selectTopK } from './top-k.js';
import { applyFilters } from '../features/filters.js';
import { getSortComparator, sortResults } from '../features/sorting.js';

const DEFAULT_CACHE_LIMIT = 100;
const MIN_NAME_QUERY_LENGTH = 2;
const DEFAULT_MAX_FUZZY_CANDIDATES = 18;
const DEFAULT_MAX_NGRAM_CANDIDATES = 18;
const DEFAULT_MAX_PREFIX_CANDIDATES = 25;
const DEFAULT_CANDIDATE_BUDGET = 1000;
const DEFAULT_RERANK_BUDGET = 150;
// Safety cap when materializing huge unrefined tails (e.g. "Private" across 1M records).
const DEFAULT_MAX_TAIL_MATERIALIZE = 25000;

function getNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function roundMs(value) {
  return Number(value.toFixed(3));
}

function normalizePositiveLimit(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : null;
}

function normalizeOffset(value) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function makeCacheKey(normalized, options) {
  const state = options.state || '';
  const status = options.status || '';
  const onlyWithOldName = options.onlyWithOldName ? '1' : '0';
  const sortBy = options.sortBy || 'relevance';
  const sortDir = options.sortDir || 'asc';
  const offset = normalizeOffset(options.offset);
  const limit = normalizePositiveLimit(options.limit);
  const cb = options.candidateBudget || DEFAULT_CANDIDATE_BUDGET;
  const rb = options.rerankBudget || DEFAULT_RERANK_BUDGET;
  const queryPart = normalized.isCin ? `cin:${normalized.cinCandidate}` : `txt:${normalized.normalizedText}`;
  return `${queryPart}|st:${state}|su:${status}|old:${onlyWithOldName}|sb:${sortBy}|sd:${sortDir}|off:${offset}|lim:${limit === null ? 'all' : limit}|cb:${cb}|rb:${rb}`;
}

function matchKindRank(kind) {
  if (kind === 'exact') return 4;
  if (kind === 'prefix') return 3;
  if (kind === 'fuzzy') return 2;
  return 1;
}

function exactSignals() {
  return { dlSim: 1, ngramSim: 1, tokenSim: 1, prefixSim: 1, phoneticSim: 1 };
}

function collectPackedIds(bucket, targetSet) {
  if (bucket === undefined) return 0;
  if (typeof bucket === 'number') {
    targetSet.add(bucket);
    return 1;
  }
  for (let i = 0; i < bucket.length; i += 1) {
    targetSet.add(bucket[i]);
  }
  return bucket.length;
}

function registerFieldHit(
  targetMap,
  recordId,
  field,
  position,
  matchedToken,
  matchKind,
  similarity,
  bm25,
  highConfidence = true,
  signals = null,
  threshold = 0
) {
  if (position < 0) {
    return;
  }

  let slot = targetMap.get(recordId);
  if (!slot) {
    slot = { current: null, previous: null };
    targetMap.set(recordId, slot);
  }
  const existing = slot[field];

  const rankValue = matchKindRank(matchKind) * 10 + similarity;
  const existingRank = existing ? matchKindRank(existing.matchKind) * 10 + existing.similarity : -1;

  if (!existing || rankValue > existingRank || (rankValue === existingRank && bm25 > existing.bm25)) {
    slot[field] = {
      matchedToken,
      matchKind,
      similarity,
      bm25,
      position,
      highConfidence,
      signals: signals || exactSignals(),
      threshold,
    };
  }
}

function findCoreTokenPos(offsets, tokenIds, recordId, tokenId) {
  const start = offsets[recordId];
  const end = offsets[recordId + 1];
  for (let i = start; i < end; i += 1) {
    if (tokenIds[i] === tokenId) {
      return i - start;
    }
  }
  return -1;
}

function isExactCoreSequence(offsets, tokenIds, recordId, queryCoreTokenIds) {
  const start = offsets[recordId];
  const len = offsets[recordId + 1] - start;
  if (len !== queryCoreTokenIds.length || len === 0) return false;
  for (let i = 0; i < len; i += 1) {
    if (tokenIds[start + i] !== queryCoreTokenIds[i]) return false;
  }
  return true;
}

function evaluateFieldMatches(
  field,
  queryTokens,
  coreTokens,
  queryTokenIdfs,
  totalCoreIdf,
  tokenMatchesByIndex,
  recordId,
  docLength,
  docCoreCount
) {
  let matchedCount = 0;
  let coreMatched = 0;
  let strongAnchorCount = 0;
  let highConfFuzzyCore = 0;
  let usedFuzzyOnCore = false;
  let usedApproxOnCore = false;
  let allCoreExact = coreTokens.length > 0;
  let similaritySum = 0;
  let coreSimilaritySum = 0;
  let matchedCoreIdfSum = 0;
  let bm25Score = 0;
  let dlSum = 0;
  let ngSum = 0;
  let tokSum = 0;
  let preSum = 0;
  let phSum = 0;
  let threshMax = 0;
  const matchedPositions = [];
  const tokenMatchDetails = [];
  const exactCoreMatchedSet = new Set();

  for (let i = 0; i < queryTokens.length; i += 1) {
    const qt = queryTokens[i];
    const isCore = !NON_FUZZY_SUFFIXES.has(qt);
    const bestForDoc = tokenMatchesByIndex[i].get(recordId);
    if (!bestForDoc) {
      if (isCore) allCoreExact = false;
      continue;
    }

    const fieldHit = field === 'current' ? bestForDoc.current : bestForDoc.previous;
    if (!fieldHit) {
      if (isCore) allCoreExact = false;
      continue;
    }

    matchedCount += 1;
    if (isCore) {
      coreMatched += 1;
      coreSimilaritySum += fieldHit.similarity;
      matchedCoreIdfSum += fieldHit.similarity * (queryTokenIdfs[i] || 1);
      exactCoreMatchedSet.add(fieldHit.matchedToken);
      if (fieldHit.matchKind !== 'exact') {
        allCoreExact = false;
      }
      if (
        fieldHit.matchKind === 'exact' ||
        (fieldHit.matchKind === 'prefix' && qt.length >= 4 && fieldHit.similarity >= 0.72) ||
        ((fieldHit.matchKind === 'fuzzy' || fieldHit.matchKind === 'split') && fieldHit.highConfidence && fieldHit.similarity >= 0.66)
      ) {
        strongAnchorCount += 1;
      }
      if (fieldHit.matchKind === 'fuzzy' || fieldHit.matchKind === 'split') {
        usedFuzzyOnCore = true;
        if (fieldHit.highConfidence) {
          highConfFuzzyCore += 1;
        } else {
          usedApproxOnCore = true;
        }
      }
      const sig = fieldHit.signals || exactSignals();
      dlSum += sig.dlSim;
      ngSum += sig.ngramSim;
      tokSum += sig.tokenSim;
      preSum += sig.prefixSim;
      phSum += sig.phoneticSim;
      if (fieldHit.threshold > threshMax) threshMax = fieldHit.threshold;
    }

    similaritySum += fieldHit.similarity;
    bm25Score += fieldHit.bm25;
    matchedPositions.push(fieldHit.position);
    tokenMatchDetails.push({
      queryToken: qt,
      matchedToken: fieldHit.matchedToken,
      matchKind: fieldHit.matchKind,
      similarity: Number(fieldHit.similarity.toFixed(4)),
    });
  }

  if (matchedCount === 0) {
    return null;
  }

  const coverage = queryTokens.length > 0 ? matchedCount / queryTokens.length : 0;
  const coreCoverage = coreTokens.length > 0 ? coreMatched / coreTokens.length : coverage;
  const distinctiveCoverage = totalCoreIdf > 0 ? matchedCoreIdfSum / totalCoreIdf : coreCoverage;
  const avgSimilarity = similaritySum / matchedCount;
  const hybridScore = coreTokens.length > 0 ? coreSimilaritySum / coreTokens.length : avgSimilarity;
  const orderScore = computeWordOrderScore(matchedPositions);
  const lengthDelta = Math.abs(docLength - queryTokens.length);
  const docCoreCoverage = docCoreCount > 0 ? exactCoreMatchedSet.size / docCoreCount : 0;

  const exactFullCoreTokenSet =
    allCoreExact &&
    !usedFuzzyOnCore &&
    coreTokens.length > 0 &&
    coreMatched === coreTokens.length &&
    docCoreCount > 0 &&
    exactCoreMatchedSet.size === docCoreCount;

  const denom = coreMatched > 0 ? coreMatched : 1;
  const similarityBreakdown = {
    editDistance: Number((dlSum / denom).toFixed(4)),
    ngram: Number((ngSum / denom).toFixed(4)),
    token: Number((tokSum / denom).toFixed(4)),
    prefix: Number((preSum / denom).toFixed(4)),
    phonetic: Number((phSum / denom).toFixed(4)),
  };

  return {
    field,
    matchedCount,
    coreMatched,
    strongAnchorCount,
    highConfFuzzyCore,
    coverage,
    coreCoverage,
    distinctiveCoverage,
    docCoreCoverage,
    avgSimilarity,
    hybridScore,
    bm25Score,
    orderScore,
    lengthDelta,
    usedFuzzyOnCore,
    usedApproxOnCore,
    exactFullCoreTokenSet,
    similarityBreakdown,
    confidenceThreshold: threshMax,
    tokenMatchDetails,
  };
}

function emptyTelemetry() {
  return {
    candidateCount: 0,
    candidatesRetrieved: 0,
    cheapRankedCount: 0,
    postingEntriesTraversed: 0,
    preRankedCount: 0,
    rerankedCount: 0,
    topKUsed: false,
    companyEvaluations: 0,
    fuzzyTokenComparisons: 0,
    editDistanceCalls: 0,
    ngramScoringCalls: 0,
    fuzzyTelemetry: {
      deletionVariantsGenerated: 0,
      bucketsVisited: 0,
      tokenCandidatesRetrieved: 0,
      editDistanceCalls: 0,
      earlyTerminatedCalls: 0,
      acceptedFuzzyTokens: 0,
      rejectedFuzzyTokens: 0,
      fuzzyCacheHits: 0,
    },
    retrievalSources: {
      cin: 0,
      exactName: 0,
      inverted: 0,
      prefix: 0,
      fuzzyDelete: 0,
      ngram: 0,
      split: 0,
    },
  };
}

function makeBrowseEntry(record) {
  return {
    record,
    score: 0,
    rankingTier: 0,
    exactSequencePriority: 0,
    stageRank: 1,
    matchKey: 'browse_all',
    matchLabel: 'All records',
    matchField: null,
    coreCoverage: 1,
    distinctiveCoverage: 1,
    coverage: 1,
    avgSimilarity: 1,
    hybridScore: 1,
    similarityBreakdown: exactSignals(),
    confidenceThreshold: 0,
    fieldPriority: 0,
    orderScore: 1,
    bm25Score: 0,
    lengthDelta: 0,
    statePriority: 0,
    statusPriority: 0,
  };
}

function makeTailEntry(doc, queryText, cheapScore, state, status) {
  let tier = MATCH_TIERS.STRONG_TOKEN_MATCH;
  let matchField = 'current';
  if (doc.normalizedName.startsWith(queryText)) {
    tier = MATCH_TIERS.CURRENT_NAME_PREFIX;
    matchField = 'current';
  } else if (doc.normalizedOldName && doc.normalizedOldName.startsWith(queryText)) {
    tier = MATCH_TIERS.PREVIOUS_NAME_PREFIX;
    matchField = 'previous';
  } else if (doc.normalizedName.includes(queryText)) {
    tier = MATCH_TIERS.CURRENT_NAME_SUBSTRING;
    matchField = 'current';
  } else if (doc.normalizedOldName && doc.normalizedOldName.includes(queryText)) {
    tier = MATCH_TIERS.PREVIOUS_NAME_SUBSTRING;
    matchField = 'previous';
  }
  return {
    record: doc.record,
    normalizedName: doc.normalizedName,
    score: tier.score,
    rankingTier: tier.score,
    exactSequencePriority: 0,
    stageRank: 0,
    matchKey: tier.key,
    matchLabel: tier.label,
    matchField,
    coreCoverage: 1,
    distinctiveCoverage: 1,
    coverage: 1,
    avgSimilarity: 0,
    hybridScore: 0,
    similarityBreakdown: null,
    confidenceThreshold: 0,
    fieldPriority: matchField === 'current' ? 2 : 1,
    statePriority: state && doc.record.state === state ? 1 : 0,
    statusPriority: status && doc.record.status === status ? 1 : 0,
    orderScore: 0,
    bm25Score: cheapScore,
    lengthDelta: 0,
    matchedTerms: [],
    stageBScored: false,
  };
}

export class SearchEngine {
  constructor(records = [], options = {}) {
    this.maxCacheSize = options.maxCacheSize || DEFAULT_CACHE_LIMIT;
    this.maxFuzzyCandidates = options.maxFuzzyCandidates || DEFAULT_MAX_FUZZY_CANDIDATES;
    this.maxNgramCandidates = options.maxNgramCandidates || DEFAULT_MAX_NGRAM_CANDIDATES;
    this.maxPrefixCandidates = options.maxPrefixCandidates || DEFAULT_MAX_PREFIX_CANDIDATES;
    this.candidateBudget = options.candidateBudget || DEFAULT_CANDIDATE_BUDGET;
    this.rerankBudget = options.rerankBudget || DEFAULT_RERANK_BUDGET;
    this.maxTailMaterialize = options.maxTailMaterialize || DEFAULT_MAX_TAIL_MATERIALIZE;
    this.defaultResultLimit = normalizePositiveLimit(
      options.resultLimit !== undefined ? options.resultLimit : options.limit
    );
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
    if (this.indexes?.fuzzyIndex?.cache) {
      this.indexes.fuzzyIndex.cache.clear();
    }
  }

  getCacheStats() {
    return {
      entries: this.cache.size,
      maxEntries: this.maxCacheSize,
      fuzzyCacheEntries: this.indexes?.fuzzyIndex?.cache?.size || 0,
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

  _passesRecordFilter(recordId, state, status, onlyWithOldName) {
    if (onlyWithOldName && !this.indexes.oldNameMask[recordId]) return false;
    const rec = this.indexes.records[recordId];
    if (state && rec.state !== state) return false;
    if (status && rec.status !== status) return false;
    return true;
  }

  _collectBrowseEntries(state, status, onlyWithOldName) {
    const { records, stateIndex, statusIndex, oldNameMask } = this.indexes;
    if (!state && !status && !onlyWithOldName) {
      const out = new Array(records.length);
      for (let i = 0; i < records.length; i += 1) out[i] = makeBrowseEntry(records[i]);
      return out;
    }

    let seed = null;
    if (state) {
      seed = stateIndex.get(state) || new Int32Array(0);
    }
    if (status) {
      const statusBucket = statusIndex.get(status) || new Int32Array(0);
      if (!seed || statusBucket.length < seed.length) {
        seed = statusBucket;
      }
    }

    const out = [];
    if (seed) {
      for (let i = 0; i < seed.length; i += 1) {
        const id = seed[i];
        if (onlyWithOldName && !oldNameMask[id]) continue;
        const rec = records[id];
        if (state && rec.state !== state) continue;
        if (status && rec.status !== status) continue;
        out.push(makeBrowseEntry(rec));
      }
      return out;
    }

    for (let i = 0; i < records.length; i += 1) {
      if (onlyWithOldName && !oldNameMask[i]) continue;
      out.push(makeBrowseEntry(records[i]));
    }
    return out;
  }

  search(rawQuery = '', options = {}) {
    const start = getNow();
    const {
      state = '',
      status = '',
      onlyWithOldName = false,
      sortBy = 'relevance',
      sortDir = 'asc',
      offset: rawOffset = 0,
      candidateBudget = this.candidateBudget,
      rerankBudget = this.rerankBudget,
    } = options;

    const rawLimit = options.limit !== undefined ? options.limit : options.resultLimit;
    const effectiveLimit = rawLimit === undefined ? this.defaultResultLimit : normalizePositiveLimit(rawLimit);
    const offset = normalizeOffset(rawOffset);

    const tNorm0 = getNow();
    const normalized = normalizeQuery(rawQuery);
    const normalizeMs = getNow() - tNorm0;

    const cacheKey = makeCacheKey(normalized, {
      state,
      status,
      onlyWithOldName,
      sortBy,
      sortDir,
      offset,
      limit: effectiveLimit,
      candidateBudget,
      rerankBudget,
    });
    const cached = this.getFromCache(cacheKey);
    if (cached) {
      const hitLatency = roundMs(getNow() - start);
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
      const tFilt = getNow();
      const filtered = this._collectBrowseEntries(state, status, onlyWithOldName);
      const filterMs = roundMs(getNow() - tFilt);
      const tRank = getNow();
      const effectiveSort = sortBy === 'relevance' ? 'name_asc' : sortBy;
      const totalMatches = filtered.length;
      let pageResults;
      let topKUsed = false;

      if (offset === 0 && effectiveLimit !== null && effectiveLimit < totalMatches) {
        pageResults = selectTopK(filtered, effectiveLimit, getSortComparator(effectiveSort, sortDir));
        topKUsed = true;
      } else {
        const sorted = sortResults(filtered, effectiveSort, sortDir);
        pageResults = effectiveLimit !== null ? sorted.slice(offset, offset + effectiveLimit) : sorted.slice(offset);
      }

      const rankMs = roundMs(getNow() - tRank);
      const hasMore = offset + pageResults.length < totalMatches;
      const telemetry = emptyTelemetry();
      telemetry.candidateCount = this.indexes.records.length;
      telemetry.candidatesRetrieved = this.indexes.records.length;
      telemetry.topKUsed = topKUsed;

      response = {
        results: pageResults,
        totalMatches,
        totalUnfilteredMatches: this.indexes.records.length,
        totalMatchesExact: true,
        offset,
        limit: effectiveLimit,
        hasMore,
        truncated: false,
        candidatesRetrieved: this.indexes.records.length,
        cheapRankedCount: 0,
        rerankedCount: 0,
        queryType: 'empty',
        normalizedQuery: '',
        correctedTerms: [],
        cinCandidate: '',
        candidateCount: this.indexes.records.length,
        fuzzyComparisons: 0,
        telemetry,
        stageTimings: {
          normalizeMs: roundMs(normalizeMs),
          retrievalMs: 0,
          preRankMs: 0,
          scoringMs: 0,
          filterMs,
          topKMs: rankMs,
          totalMs: roundMs(getNow() - start),
        },
        timings: {
          indexLookupMs: 0,
          candidateRetrievalMs: 0,
          candidateFilteringMs: filterMs,
          editDistanceMs: 0,
          ngramScoringMs: 0,
          rankingMs: rankMs,
          totalMs: roundMs(getNow() - start),
        },
        cacheHit: false,
      };
    } else if (normalized.isCin) {
      const tIdx = getNow();
      const exactHit = this.indexes.cinIndex.lookup(normalized.cinCandidate);
      const idxMs = roundMs(getNow() - tIdx);
      const telemetry = emptyTelemetry();
      telemetry.retrievalSources.cin = 1;

      if (!exactHit) {
        response = {
          results: [],
          totalMatches: 0,
          totalUnfilteredMatches: 0,
          totalMatchesExact: true,
          offset,
          limit: effectiveLimit,
          hasMore: false,
          truncated: false,
          candidatesRetrieved: 0,
          cheapRankedCount: 0,
          rerankedCount: 0,
          queryType: 'cin_not_found',
          normalizedQuery: normalized.cinCandidate,
          correctedTerms: [],
          cinCandidate: normalized.cinCandidate.toUpperCase(),
          candidateCount: 0,
          fuzzyComparisons: 0,
          telemetry,
          stageTimings: {
            normalizeMs: roundMs(normalizeMs),
            retrievalMs: idxMs,
            preRankMs: 0,
            scoringMs: 0,
            filterMs: 0,
            topKMs: 0,
            totalMs: roundMs(getNow() - start),
          },
          timings: {
            indexLookupMs: idxMs,
            candidateRetrievalMs: idxMs,
            candidateFilteringMs: 0,
            editDistanceMs: 0,
            ngramScoringMs: 0,
            rankingMs: 0,
            totalMs: roundMs(getNow() - start),
          },
          cacheHit: false,
        };
      } else {
        telemetry.candidateCount = 1;
        telemetry.candidatesRetrieved = 1;
        telemetry.rerankedCount = 1;
        telemetry.companyEvaluations = 1;
        const entry = {
          record: exactHit.record,
          score: MATCH_TIERS.EXACT_CIN.score,
          rankingTier: MATCH_TIERS.EXACT_CIN.score,
          exactSequencePriority: 2,
          stageRank: 1,
          matchKey: MATCH_TIERS.EXACT_CIN.key,
          matchLabel: MATCH_TIERS.EXACT_CIN.label,
          matchField: 'cin',
          coreCoverage: 1,
          distinctiveCoverage: 1,
          coverage: 1,
          avgSimilarity: 1,
          hybridScore: 1,
          similarityBreakdown: exactSignals(),
          confidenceThreshold: 1,
          fieldPriority: 3,
          orderScore: 1,
          bm25Score: 0,
          lengthDelta: 0,
          statePriority: state && exactHit.record.state === state ? 1 : 0,
          statusPriority: status && exactHit.record.status === status ? 1 : 0,
          stageBScored: true,
        };
        const tFilt = getNow();
        const filtered = applyFilters([entry], { state, status, onlyWithOldName });
        const pageResults = effectiveLimit !== null ? filtered.slice(offset, offset + effectiveLimit) : filtered.slice(offset);
        const filterMs = roundMs(getNow() - tFilt);
        response = {
          results: pageResults,
          totalMatches: filtered.length,
          totalUnfilteredMatches: 1,
          totalMatchesExact: true,
          offset,
          limit: effectiveLimit,
          hasMore: offset + pageResults.length < filtered.length,
          truncated: false,
          candidatesRetrieved: 1,
          cheapRankedCount: 0,
          rerankedCount: 1,
          queryType: 'exact_cin',
          normalizedQuery: normalized.cinCandidate,
          correctedTerms: [],
          cinCandidate: normalized.cinCandidate.toUpperCase(),
          candidateCount: 1,
          fuzzyComparisons: 0,
          telemetry,
          stageTimings: {
            normalizeMs: roundMs(normalizeMs),
            retrievalMs: idxMs,
            preRankMs: 0,
            scoringMs: 0,
            filterMs,
            topKMs: 0,
            totalMs: roundMs(getNow() - start),
          },
          timings: {
            indexLookupMs: idxMs,
            candidateRetrievalMs: idxMs,
            candidateFilteringMs: filterMs,
            editDistanceMs: 0,
            ngramScoringMs: 0,
            rankingMs: 0,
            totalMs: roundMs(getNow() - start),
          },
          cacheHit: false,
        };
      }
    } else if (normalized.normalizedText.length < MIN_NAME_QUERY_LENGTH) {
      response = {
        results: [],
        totalMatches: 0,
        totalUnfilteredMatches: 0,
        totalMatchesExact: true,
        offset,
        limit: effectiveLimit,
        hasMore: false,
        truncated: false,
        candidatesRetrieved: 0,
        cheapRankedCount: 0,
        rerankedCount: 0,
        queryType: 'too_short',
        normalizedQuery: normalized.normalizedText,
        correctedTerms: [],
        cinCandidate: '',
        candidateCount: 0,
        fuzzyComparisons: 0,
        telemetry: emptyTelemetry(),
        stageTimings: {
          normalizeMs: roundMs(normalizeMs),
          retrievalMs: 0,
          preRankMs: 0,
          scoringMs: 0,
          filterMs: 0,
          topKMs: 0,
          totalMs: roundMs(getNow() - start),
        },
        timings: {
          indexLookupMs: 0,
          candidateRetrievalMs: 0,
          candidateFilteringMs: 0,
          editDistanceMs: 0,
          ngramScoringMs: 0,
          rankingMs: 0,
          totalMs: roundMs(getNow() - start),
        },
        cacheHit: false,
      };
    } else {
      response = this._executeNameSearch(
        normalized,
        {
          state,
          status,
          onlyWithOldName,
          sortBy,
          sortDir,
          offset,
          limit: effectiveLimit,
          candidateBudget,
          rerankBudget,
          normalizeMs,
        },
        start
      );
    }

    const latencyMs = roundMs(getNow() - start);
    this.lastLatencyMs = latencyMs;
    const payload = { ...response, latencyMs };
    if (payload.timings) payload.timings.totalMs = latencyMs;
    if (payload.stageTimings) payload.stageTimings.totalMs = latencyMs;
    this.saveToCache(cacheKey, payload);

    return {
      ...payload,
      results: payload.results.slice(),
    };
  }

  _trySplitMergedToken(qt, counters, fuzzyCounters) {
    const { invertedIndex, prefixIndex, fuzzyIndex, tokenMeta } = this.indexes;
    if (qt.length < 6 || NON_FUZZY_SUFFIXES.has(qt)) return null;

    const resolveHalf = (piece) => {
      if (piece.length < 3 || NON_FUZZY_SUFFIXES.has(piece)) return null;
      if (invertedIndex.hasTerm(piece)) {
        return { term: piece, score: 1, kind: 'exact', signals: exactSignals() };
      }
      const pHits = prefixIndex.lookup(piece, 4);
      if (pHits.length > 0 && piece.length >= 3) {
        const best = pHits[0];
        if (!NON_FUZZY_SUFFIXES.has(best) && piece.length / best.length >= 0.55) {
          const sim = Math.min(0.92, (piece.length / best.length) * 0.92);
          return {
            term: best,
            score: sim,
            kind: 'prefix',
            signals: { dlSim: sim, ngramSim: sim, tokenSim: sim, prefixSim: 1, phoneticSim: sim },
          };
        }
      }
      if (piece.length >= 4) {
        const fHits = fuzzyIndex.lookup(piece, 4, fuzzyCounters);
        const qSig = prepareQueryTokenSignals(piece);
        let bestMatch = null;
        for (const fh of fHits) {
          counters.fuzzyTokenComparisons += 1;
          const sig = scoreTokenPair(qSig, fh.term, tokenMeta.get(fh.term), counters);
          if (sig && sig.score >= 0.62 && (!bestMatch || sig.score > bestMatch.score)) {
            bestMatch = { term: fh.term, score: sig.score, kind: 'fuzzy', signals: sig };
          }
        }
        return bestMatch;
      }
      return null;
    };

    let bestSplit = null;
    for (let k = 3; k <= qt.length - 3; k += 1) {
      const left = resolveHalf(qt.slice(0, k));
      if (!left) continue;
      const right = resolveHalf(qt.slice(k));
      if (!right) continue;
      const combinedScore = (left.score + right.score) / 2;
      if (!bestSplit || combinedScore > bestSplit.combinedScore) {
        bestSplit = { left, right, combinedScore };
      }
    }
    return bestSplit;
  }

  _addFromCompactPostings(
    compact,
    idf,
    tokenMap,
    candidateIds,
    termMeta,
    budgetCap,
    collectAll,
    overflowIds,
    filterActive,
    state,
    status,
    onlyWithOldName,
    telemetry
  ) {
    const { companyIds, tfCurrent, tfPrevious, firstPosCurrent, firstPosPrevious, documentFrequency } = compact;
    const { invertedIndex } = this.indexes;
    const { matchedToken, matchKind, similarity, highConfidence, signals, threshold, bm25Weight } = termMeta;

    let added = 0;
    let traversed = 0;
    let hitCap = false;

    if (!filterActive || collectAll) {
      for (let idx = 0; idx < documentFrequency; idx += 1) {
        const recordId = companyIds[idx];
        const already = candidateIds.has(recordId);
        if (!collectAll && !already && candidateIds.size >= budgetCap) {
          hitCap = true;
          if (overflowIds) {
            for (let j = idx; j < documentFrequency; j += 1) {
              const oid = companyIds[j];
              if (!candidateIds.has(oid) && overflowIds.size < this.maxTailMaterialize) {
                overflowIds.add(oid);
              } else if (overflowIds.size >= this.maxTailMaterialize) {
                break;
              }
            }
          }
          break;
        }
        traversed += 1;
        if (!already) {
          candidateIds.add(recordId);
          added += 1;
        }
        if (tfCurrent[idx] > 0) {
          const bm25 = invertedIndex.computeBm25ForCompact(recordId, tfCurrent[idx], idf, 'current') * bm25Weight;
          registerFieldHit(tokenMap, recordId, 'current', firstPosCurrent[idx], matchedToken, matchKind, similarity, bm25, highConfidence, signals, threshold);
        }
        if (tfPrevious[idx] > 0) {
          const bm25 = invertedIndex.computeBm25ForCompact(recordId, tfPrevious[idx], idf, 'previous') * bm25Weight;
          registerFieldHit(tokenMap, recordId, 'previous', firstPosPrevious[idx], matchedToken, matchKind, similarity, bm25, highConfidence, signals, threshold);
        }
      }
    } else {
      // Prioritize filter-matching docs so candidateBudget never starves an active state/status filter.
      const overflowPreview = [];
      for (let idx = 0; idx < documentFrequency; idx += 1) {
        const recordId = companyIds[idx];
        if (!this._passesRecordFilter(recordId, state, status, onlyWithOldName)) {
          if (overflowPreview.length < 64) overflowPreview.push(idx);
          continue;
        }
        const already = candidateIds.has(recordId);
        if (!already && candidateIds.size >= budgetCap) {
          hitCap = true;
          if (overflowIds) {
            for (let j = idx; j < documentFrequency; j += 1) {
              const oid = companyIds[j];
              if (this._passesRecordFilter(oid, state, status, onlyWithOldName) && !candidateIds.has(oid)) {
                if (overflowIds.size < this.maxTailMaterialize) {
                  overflowIds.add(oid);
                } else {
                  break;
                }
              }
            }
          }
          break;
        }
        traversed += 1;
        if (!already) {
          candidateIds.add(recordId);
          added += 1;
        }
        if (tfCurrent[idx] > 0) {
          const bm25 = invertedIndex.computeBm25ForCompact(recordId, tfCurrent[idx], idf, 'current') * bm25Weight;
          registerFieldHit(tokenMap, recordId, 'current', firstPosCurrent[idx], matchedToken, matchKind, similarity, bm25, highConfidence, signals, threshold);
        }
        if (tfPrevious[idx] > 0) {
          const bm25 = invertedIndex.computeBm25ForCompact(recordId, tfPrevious[idx], idf, 'previous') * bm25Weight;
          registerFieldHit(tokenMap, recordId, 'previous', firstPosPrevious[idx], matchedToken, matchKind, similarity, bm25, highConfidence, signals, threshold);
        }
      }
      if (added === 0 && overflowPreview.length > 0 && candidateIds.size < budgetCap) {
        for (let k = 0; k < overflowPreview.length; k += 1) {
          const idx = overflowPreview[k];
          const recordId = companyIds[idx];
          if (!candidateIds.has(recordId) && candidateIds.size >= budgetCap) break;
          traversed += 1;
          candidateIds.add(recordId);
          if (tfCurrent[idx] > 0) {
            const bm25 = invertedIndex.computeBm25ForCompact(recordId, tfCurrent[idx], idf, 'current') * bm25Weight;
            registerFieldHit(tokenMap, recordId, 'current', firstPosCurrent[idx], matchedToken, matchKind, similarity, bm25, highConfidence, signals, threshold);
          }
          if (tfPrevious[idx] > 0) {
            const bm25 = invertedIndex.computeBm25ForCompact(recordId, tfPrevious[idx], idf, 'previous') * bm25Weight;
            registerFieldHit(tokenMap, recordId, 'previous', firstPosPrevious[idx], matchedToken, matchKind, similarity, bm25, highConfidence, signals, threshold);
          }
        }
      }
    }

    telemetry.postingEntriesTraversed += traversed;
    return { added, hitCap };
  }

  _probeAnchoredCandidatesForTerms(candidateIds, termSpecs, tokenMap) {
    const {
      invertedIndex,
      currentCoreOffsets,
      currentCoreTokenIds,
      previousCoreOffsets,
      previousCoreTokenIds,
    } = this.indexes;
    let matchedDocs = 0;

    for (const recordId of candidateIds) {
      let hitDoc = false;
      for (let t = 0; t < termSpecs.length; t += 1) {
        const spec = termSpecs[t];
        const tokenId = spec.compact.tokenId;
        const cPos = findCoreTokenPos(currentCoreOffsets, currentCoreTokenIds, recordId, tokenId);
        if (cPos >= 0) {
          const bm25 = invertedIndex.computeBm25ForCompact(recordId, 1, spec.idf, 'current') * spec.bm25Weight;
          registerFieldHit(tokenMap, recordId, 'current', cPos, spec.matchedToken, spec.matchKind, spec.similarity, bm25, spec.highConfidence, spec.signals, spec.threshold);
          hitDoc = true;
        }
        if (previousCoreOffsets[recordId + 1] > previousCoreOffsets[recordId]) {
          const pPos = findCoreTokenPos(previousCoreOffsets, previousCoreTokenIds, recordId, tokenId);
          if (pPos >= 0) {
            const bm25 = invertedIndex.computeBm25ForCompact(recordId, 1, spec.idf, 'previous') * spec.bm25Weight;
            registerFieldHit(tokenMap, recordId, 'previous', pPos, spec.matchedToken, spec.matchKind, spec.similarity, bm25, spec.highConfidence, spec.signals, spec.threshold);
            hitDoc = true;
          }
        }
      }
      if (hitDoc) matchedDocs += 1;
    }

    return matchedDocs;
  }

  _computeCheapPreRankScore(recordId, queryText, queryTokens, tokenMatchesByIndex, exactCurrentIds, exactPreviousIds, filterActive, state, status, onlyWithOldName) {
    if (exactCurrentIds.has(recordId)) return 10000;
    if (exactPreviousIds.has(recordId)) return 9500;

    let score = 0;
    if (filterActive && this._passesRecordFilter(recordId, state, status, onlyWithOldName)) {
      score += 500;
    }

    const doc = this.indexes.precomputed[recordId];
    if (doc.normalizedName.startsWith(queryText)) score += 25;
    else if (doc.normalizedOldName && doc.normalizedOldName.startsWith(queryText)) score += 18;

    let coreCur = 0;
    let corePrev = 0;
    for (let i = 0; i < queryTokens.length; i += 1) {
      const slot = tokenMatchesByIndex[i].get(recordId);
      if (!slot) continue;
      const isCore = !NON_FUZZY_SUFFIXES.has(queryTokens[i]);
      if (slot.current) {
        if (isCore) coreCur += 1;
        score += (isCore ? 10 : 1) * (matchKindRank(slot.current.matchKind) * 2 + slot.current.similarity) + slot.current.bm25;
      }
      if (slot.previous) {
        if (isCore) corePrev += 1;
        score += (isCore ? 9 : 1) * (matchKindRank(slot.previous.matchKind) * 2 + slot.previous.similarity) + slot.previous.bm25 * 0.9;
      }
    }

    score += Math.max(coreCur, corePrev) * 15;
    return score;
  }

  _executeNameSearch(
    normalized,
    { state, status, onlyWithOldName, sortBy, sortDir, offset, limit, candidateBudget, rerankBudget, normalizeMs },
    startTime
  ) {
    const {
      precomputed,
      currentNameIndex,
      previousNameIndex,
      invertedIndex,
      prefixIndex,
      fuzzyIndex,
      ngramIndex,
      suffixFlags,
      currentCoreOffsets,
      currentCoreTokenIds,
      previousCoreOffsets,
      previousCoreTokenIds,
      tokenMeta,
    } = this.indexes;

    const queryText = normalized.normalizedText;
    let queryTokens = normalized.tokens.slice();
    let coreTokens = normalized.coreTokens.slice();
    const isMultiToken = coreTokens.length > 1;
    const filterActive = Boolean(state || status || onlyWithOldName);
    const isRelevanceSort = sortBy === 'relevance';
    // Non-relevance sorts MUST operate across the complete eligible result set (never capped by candidateBudget or rerankBudget).
    const needAllForNonRelevance = !isRelevanceSort;
    // Materialize tail entries when limit is null or pagination goes past rerankBudget.
    const needTailMaterialized = isRelevanceSort && (limit === null || offset + limit > rerankBudget);
    const candidateIds = new Set();
    const overflowIds = needTailMaterialized ? new Set() : null;

    const telemetry = emptyTelemetry();
    const counters = {
      fuzzyTokenComparisons: 0,
      editDistanceCalls: 0,
      ngramScoringCalls: 0,
      editDistanceMs: 0,
      ngramScoringMs: 0,
      earlyTerminatedCalls: 0,
    };
    const fuzzyCounters = {
      deletionVariantsGenerated: 0,
      bucketsVisited: 0,
      tokenCandidatesRetrieved: 0,
      editDistanceCalls: 0,
      earlyTerminatedCalls: 0,
      acceptedFuzzyTokens: 0,
      rejectedFuzzyTokens: 0,
      fuzzyCacheHits: 0,
    };

    const tRetrievalStart = getNow();
    const tIdxStart = getNow();
    const exactCurrentIds = new Set();
    const exactPreviousIds = new Set();
    collectPackedIds(currentNameIndex.get(queryText), exactCurrentIds);
    collectPackedIds(previousNameIndex.get(queryText), exactPreviousIds);
    let indexLookupMs = getNow() - tIdxStart;

    for (const id of exactCurrentIds) candidateIds.add(id);
    for (const id of exactPreviousIds) candidateIds.add(id);
    telemetry.retrievalSources.exactName = exactCurrentIds.size + exactPreviousIds.size;

    const splitOriginals = new Map();
    if (queryTokens.length === 1 && !invertedIndex.hasTerm(queryTokens[0]) && queryTokens[0].length >= 6) {
      const split = this._trySplitMergedToken(queryTokens[0], counters, fuzzyCounters);
      if (split) {
        const orig = queryTokens[0];
        queryTokens = [split.left.term, split.right.term];
        coreTokens = queryTokens.filter((t) => !NON_FUZZY_SUFFIXES.has(t));
        splitOriginals.set(0, { orig, score: Math.min(0.95, split.left.score * 0.96), signals: split.left.signals });
        splitOriginals.set(1, { orig, score: Math.min(0.95, split.right.score * 0.96), signals: split.right.signals });
        telemetry.retrievalSources.split = 2;
      }
    }

    const effectiveMultiToken = coreTokens.length > 1 || isMultiToken;
    const tokenMatchesByIndex = new Array(queryTokens.length);
    const correctedTermsMap = new Map();

    // Compute IDF weights generically for distinctive-token ranking (unknown tokens receive max-IDF weight).
    const maxIdf = Math.log(1 + Math.max(1, invertedIndex.totalDocs));
    const queryTokenIdfs = new Array(queryTokens.length);
    let totalCoreIdf = 0;
    const queryCoreTokenIds = [];
    for (let i = 0; i < queryTokens.length; i += 1) {
      const qt = queryTokens[i];
      if (!NON_FUZZY_SUFFIXES.has(qt)) {
        const idf = invertedIndex.hasTerm(qt) ? invertedIndex.computeIdf(qt) : maxIdf;
        queryTokenIdfs[i] = idf;
        totalCoreIdf += idf;
        queryCoreTokenIds.push(invertedIndex.getTokenId(qt));
      } else {
        queryTokenIdfs[i] = 0;
      }
    }
    const allCoreTokensKnown = queryCoreTokenIds.length > 0 && queryCoreTokenIds.every((id) => id >= 0);

    // Stage 2: Resolve term specs for every query token and measure group document frequency.
    const corePlans = [];
    const suffixIndices = [];

    for (let i = 0; i < queryTokens.length; i += 1) {
      const qt = queryTokens[i];
      tokenMatchesByIndex[i] = new Map();
      const isSuffix = NON_FUZZY_SUFFIXES.has(qt);
      if (isSuffix && coreTokens.length > 0) {
        suffixIndices.push(i);
        continue;
      }

      const tTokIdx = getNow();
      const exactCompact = invertedIndex.getCompactPostings(qt);
      indexLookupMs += getNow() - tTokIdx;

      const termSpecs = [];
      let groupDf = 0;

      if (exactCompact) {
        const splitMeta = splitOriginals.get(i);
        const sim = splitMeta ? splitMeta.score : 1;
        termSpecs.push({
          compact: exactCompact,
          idf: invertedIndex.computeIdf(qt),
          matchedToken: qt,
          matchKind: splitMeta ? 'split' : 'exact',
          similarity: sim,
          bm25Weight: sim,
          highConfidence: true,
          signals: splitMeta ? splitMeta.signals : exactSignals(),
          threshold: 0,
        });
        groupDf += exactCompact.documentFrequency;
        telemetry.retrievalSources.inverted += exactCompact.documentFrequency;
      }

      const isLastToken = i === queryTokens.length - 1;
      if (!isSuffix && qt.length >= 2 && (!exactCompact || isLastToken)) {
        const tPref = getNow();
        const prefixTerms = prefixIndex.lookup(qt, this.maxPrefixCandidates);
        indexLookupMs += getNow() - tPref;
        telemetry.retrievalSources.prefix += prefixTerms.length;

        for (let p = 0; p < prefixTerms.length; p += 1) {
          const term = prefixTerms[p];
          if (term === qt) continue;
          const pCompact = invertedIndex.getCompactPostings(term);
          if (!pCompact) continue;
          const sim = Math.min(0.96, (qt.length / term.length) * 0.96);
          termSpecs.push({
            compact: pCompact,
            idf: invertedIndex.computeIdf(term),
            matchedToken: term,
            matchKind: 'prefix',
            similarity: sim,
            bm25Weight: 0.92,
            highConfidence: true,
            signals: { dlSim: sim, ngramSim: sim, tokenSim: sim, prefixSim: 1, phoneticSim: sim },
            threshold: 0,
          });
          groupDf += pCompact.documentFrequency;
        }
      }

      if (!isSuffix && !exactCompact && qt.length >= 3) {
        const candidateTerms = new Set();
        const tCand = getNow();
        if (qt.length >= 4) {
          const fuzzyHits = fuzzyIndex.lookup(qt, this.maxFuzzyCandidates, fuzzyCounters);
          telemetry.retrievalSources.fuzzyDelete += fuzzyHits.length;
          for (let f = 0; f < fuzzyHits.length; f += 1) {
            candidateTerms.add(fuzzyHits[f].term);
          }
        }
        const ngramHits = ngramIndex.lookup(qt, this.maxNgramCandidates);
        telemetry.retrievalSources.ngram += ngramHits.length;
        for (let n = 0; n < ngramHits.length; n += 1) {
          candidateTerms.add(ngramHits[n].term);
        }
        indexLookupMs += getNow() - tCand;

        if (candidateTerms.size > 0) {
          const qSig = prepareQueryTokenSignals(qt);
          const threshold = getTokenConfidenceThreshold(qt.length, effectiveMultiToken);
          const scoredTerms = [];

          for (const term of candidateTerms) {
            if (term === qt || NON_FUZZY_SUFFIXES.has(term)) continue;
            counters.fuzzyTokenComparisons += 1;
            const signals = scoreTokenPair(qSig, term, tokenMeta.get(term), counters);
            if (!passesTokenConfidence(qt.length, signals, effectiveMultiToken)) {
              fuzzyCounters.rejectedFuzzyTokens += 1;
              continue;
            }
            fuzzyCounters.acceptedFuzzyTokens += 1;
            scoredTerms.push({
              term,
              score: signals.score,
              signals,
              highConfidence: isHighConfidenceToken(qt.length, signals.score),
            });
          }

          scoredTerms.sort((a, b) => b.score - a.score || a.term.localeCompare(b.term));
          const boundedTerms = scoredTerms.slice(0, this.maxFuzzyCandidates);
          if (boundedTerms.length > 0 && !correctedTermsMap.has(qt)) {
            correctedTermsMap.set(qt, boundedTerms[0].term);
          }

          for (let b = 0; b < boundedTerms.length; b += 1) {
            const hit = boundedTerms[b];
            const fCompact = invertedIndex.getCompactPostings(hit.term);
            if (!fCompact) continue;
            termSpecs.push({
              compact: fCompact,
              idf: invertedIndex.computeIdf(hit.term),
              matchedToken: hit.term,
              matchKind: 'fuzzy',
              similarity: hit.score,
              bm25Weight: hit.score,
              highConfidence: hit.highConfidence,
              signals: hit.signals,
              threshold,
            });
            groupDf += fCompact.documentFrequency;
          }
        }
      }

      corePlans.push({
        tokenIndex: i,
        token: qt,
        isSuffix,
        termSpecs,
        groupDf,
      });
    }

    // Stage 3: Rare-token-first candidate retrieval.
    corePlans.sort((a, b) => a.groupDf - b.groupDf || a.tokenIndex - b.tokenIndex);

    let anchoredCoreCount = 0;
    let retrievalHitCap = false;
    let singleExactGroupDf = null;
    const isSuffixOnlyQuery = coreTokens.length === 0;
    const nonEmptyPlans = corePlans.filter((p) => p.termSpecs.length > 0);
    if (nonEmptyPlans.length === 1 && nonEmptyPlans[0].termSpecs.length === 1 && nonEmptyPlans[0].termSpecs[0].matchKind === 'exact') {
      singleExactGroupDf = nonEmptyPlans[0].termSpecs[0].compact.documentFrequency;
    }

    for (let p = 0; p < corePlans.length; p += 1) {
      const plan = corePlans[p];
      if (plan.termSpecs.length === 0) continue;
      const tokenMap = tokenMatchesByIndex[plan.tokenIndex];

      if (anchoredCoreCount === 0 || isSuffixOnlyQuery) {
        const sortedSpecs = plan.termSpecs.slice().sort((a, b) => a.compact.documentFrequency - b.compact.documentFrequency);
        for (let s = 0; s < sortedSpecs.length; s += 1) {
          const spec = sortedSpecs[s];
          const res = this._addFromCompactPostings(
            spec.compact,
            spec.idf,
            tokenMap,
            candidateIds,
            spec,
            candidateBudget,
            needAllForNonRelevance,
            overflowIds,
            filterActive,
            state,
            status,
            onlyWithOldName,
            telemetry
          );
          if (res.hitCap) retrievalHitCap = true;
        }
        if (candidateIds.size > 0) anchoredCoreCount += 1;
      } else {
        const matchedAnchored = this._probeAnchoredCandidatesForTerms(candidateIds, plan.termSpecs, tokenMap);
        if (matchedAnchored === 0) {
          for (let s = 0; s < plan.termSpecs.length; s += 1) {
            const spec = plan.termSpecs[s];
            const res = this._addFromCompactPostings(
              spec.compact,
              spec.idf,
              tokenMap,
              candidateIds,
              spec,
              candidateBudget,
              needAllForNonRelevance,
              overflowIds,
              filterActive,
              state,
              status,
              onlyWithOldName,
              telemetry
            );
            if (res.hitCap) retrievalHitCap = true;
          }
        }
        anchoredCoreCount += 1;
      }
    }

    for (let i = 0; i < corePlans.length; i += 1) {
      const plan = corePlans[i];
      if (plan.termSpecs.length === 0) continue;
      const tokenMap = tokenMatchesByIndex[plan.tokenIndex];
      for (const id of exactCurrentIds) {
        if (!tokenMap.has(id)) {
          this._probeAnchoredCandidatesForTerms([id], plan.termSpecs, tokenMap);
        }
      }
      for (const id of exactPreviousIds) {
        if (!tokenMap.has(id)) {
          this._probeAnchoredCandidatesForTerms([id], plan.termSpecs, tokenMap);
        }
      }
    }

    // Check legal suffixes ("private"/"limited") in O(1) via Uint8Array bit flags.
    for (let s = 0; s < suffixIndices.length; s += 1) {
      const qIdx = suffixIndices[s];
      const qt = queryTokens[qIdx];
      const tokenMap = tokenMatchesByIndex[qIdx];
      const curBit = qt === 'private' ? SUFFIX_FLAG_CUR_PRIVATE : SUFFIX_FLAG_CUR_LIMITED;
      const prevBit = qt === 'private' ? SUFFIX_FLAG_PREV_PRIVATE : SUFFIX_FLAG_PREV_LIMITED;
      const idf = invertedIndex.computeIdf(qt);
      const posOffset = qt === 'private' ? 2 : 1;

      for (const recordId of candidateIds) {
        const flags = suffixFlags[recordId];
        const doc = precomputed[recordId];
        if (flags & curBit) {
          const bm25 = invertedIndex.computeBm25ForCompact(recordId, 1, idf, 'current');
          registerFieldHit(tokenMap, recordId, 'current', Math.max(0, doc.currentLength - posOffset), qt, 'exact', 1, bm25, true, exactSignals(), 0);
        }
        if (flags & prevBit) {
          const bm25 = invertedIndex.computeBm25ForCompact(recordId, 1, idf, 'previous');
          registerFieldHit(tokenMap, recordId, 'previous', Math.max(0, doc.previousLength - posOffset), qt, 'exact', 1, bm25, true, exactSignals(), 0);
        }
      }
    }

    const retrievalMs = getNow() - tRetrievalStart;

    // Stage 4A: Cheap pre-ranking separates rerankBudget from total matching records.
    const tPreRankStart = getNow();
    const candidatesRetrieved = candidateIds.size;
    telemetry.candidateCount = candidatesRetrieved;
    telemetry.candidatesRetrieved = candidatesRetrieved;

    let evalIds = candidateIds;
    let tailPreRanked = [];
    let cheapRankedCount = 0;

    if (isRelevanceSort && candidateIds.size > rerankBudget) {
      cheapRankedCount = candidateIds.size;
      const scoredPre = [];
      for (const recordId of candidateIds) {
        const cheap = this._computeCheapPreRankScore(
          recordId,
          queryText,
          queryTokens,
          tokenMatchesByIndex,
          exactCurrentIds,
          exactPreviousIds,
          filterActive,
          state,
          status,
          onlyWithOldName
        );
        scoredPre.push({ recordId, cheap });
      }
      const preCmp = (a, b) => (b.cheap !== a.cheap ? b.cheap - a.cheap : a.recordId - b.recordId);

      if (needTailMaterialized) {
        scoredPre.sort(preCmp);
        const shortlisted = new Set();
        for (const id of exactCurrentIds) shortlisted.add(id);
        for (const id of exactPreviousIds) shortlisted.add(id);
        for (let i = 0; i < scoredPre.length; i += 1) {
          const item = scoredPre[i];
          if (shortlisted.size < rerankBudget && !shortlisted.has(item.recordId)) {
            shortlisted.add(item.recordId);
          } else if (!shortlisted.has(item.recordId)) {
            tailPreRanked.push(item);
          }
        }
        evalIds = shortlisted;
      } else {
        const kept = selectTopK(scoredPre, rerankBudget, preCmp);
        const shortlisted = new Set();
        for (const id of exactCurrentIds) shortlisted.add(id);
        for (const id of exactPreviousIds) shortlisted.add(id);
        for (let i = 0; i < kept.length; i += 1) shortlisted.add(kept[i].recordId);
        evalIds = shortlisted;

        // Track remaining non-shortlisted retrieved IDs so totalMatches never silently lies at 150!
        for (let i = 0; i < scoredPre.length; i += 1) {
          if (!shortlisted.has(scoredPre[i].recordId)) {
            tailPreRanked.push(scoredPre[i]);
          }
        }
      }
    }
    telemetry.preRankedCount = cheapRankedCount;
    telemetry.cheapRankedCount = cheapRankedCount;
    const preRankMs = getNow() - tPreRankStart;

    // Stage 4B: Precise hybrid scoring over the bounded candidate shortlist (or full set for non-relevance sorts).
    const tScoringStart = getNow();
    const rawEntries = [];
    let hasFullExactOrPrefix = false;
    let hasFullHighConfMatch = false;

    telemetry.rerankedCount = evalIds.size;
    telemetry.fuzzyTokenComparisons = counters.fuzzyTokenComparisons;
    telemetry.editDistanceCalls = counters.editDistanceCalls + fuzzyCounters.editDistanceCalls;
    telemetry.ngramScoringCalls = counters.ngramScoringCalls;
    telemetry.fuzzyTelemetry = {
      ...fuzzyCounters,
      earlyTerminatedCalls: fuzzyCounters.earlyTerminatedCalls + counters.earlyTerminatedCalls,
    };

    for (const recordId of evalIds) {
      telemetry.companyEvaluations += 1;
      const doc = precomputed[recordId];
      const currentEval = evaluateFieldMatches(
        'current',
        queryTokens,
        coreTokens,
        queryTokenIdfs,
        totalCoreIdf,
        tokenMatchesByIndex,
        recordId,
        doc.currentLength,
        doc.currentCoreCount
      );
      const previousEval = doc.normalizedOldName
        ? evaluateFieldMatches(
            'previous',
            queryTokens,
            coreTokens,
            queryTokenIdfs,
            totalCoreIdf,
            tokenMatchesByIndex,
            recordId,
            doc.previousLength,
            doc.previousCoreCount
          )
        : null;

      let tier = null;
      let matchField = null;
      let chosenEval = null;
      let exactSequencePriority = 0;

      if (exactCurrentIds.has(recordId)) {
        tier = MATCH_TIERS.EXACT_CURRENT_NAME;
        matchField = 'current';
        chosenEval = currentEval;
        exactSequencePriority = 2;
      } else if (exactPreviousIds.has(recordId)) {
        tier = MATCH_TIERS.EXACT_PREVIOUS_NAME;
        matchField = 'previous';
        chosenEval = previousEval;
        exactSequencePriority = 1;
      } else if (currentEval?.exactFullCoreTokenSet) {
        tier = MATCH_TIERS.NORMALIZED_FULL_NAME;
        matchField = 'current';
        chosenEval = currentEval;
        if (allCoreTokensKnown && isExactCoreSequence(currentCoreOffsets, currentCoreTokenIds, recordId, queryCoreTokenIds)) {
          exactSequencePriority = 2;
        }
      } else if (previousEval?.exactFullCoreTokenSet) {
        tier = MATCH_TIERS.NORMALIZED_FULL_NAME;
        matchField = 'previous';
        chosenEval = previousEval;
        if (allCoreTokensKnown && isExactCoreSequence(previousCoreOffsets, previousCoreTokenIds, recordId, queryCoreTokenIds)) {
          exactSequencePriority = 1;
        }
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
        if (currentEval && previousEval) {
          if (currentEval.coreMatched > previousEval.coreMatched) {
            chosenEval = currentEval;
          } else if (previousEval.coreMatched > currentEval.coreMatched) {
            chosenEval = previousEval;
          } else if (currentEval.usedFuzzyOnCore !== previousEval.usedFuzzyOnCore) {
            chosenEval = currentEval.usedFuzzyOnCore ? previousEval : currentEval;
          } else if (Math.abs(currentEval.hybridScore - previousEval.hybridScore) > 0.01) {
            chosenEval = currentEval.hybridScore >= previousEval.hybridScore ? currentEval : previousEval;
          } else {
            chosenEval = currentEval;
          }
        } else {
          chosenEval = currentEval || previousEval;
        }

        if (!chosenEval) continue;
        if (coreTokens.length > 0 && chosenEval.coreMatched === 0) continue;

        matchField = chosenEval.field;
        if (!chosenEval.usedFuzzyOnCore && chosenEval.coreCoverage === 1) {
          tier = MATCH_TIERS.STRONG_TOKEN_MATCH;
        } else if (!chosenEval.usedApproxOnCore && chosenEval.coreCoverage === 1) {
          tier = MATCH_TIERS.TYPO_TOLERANT_MATCH;
        } else if (chosenEval.coreCoverage === 1 && chosenEval.hybridScore >= 0.56) {
          tier = MATCH_TIERS.TYPO_TOLERANT_MATCH;
        } else {
          tier = MATCH_TIERS.APPROXIMATE_MATCH;
        }
      }

      const coreCoverage = chosenEval ? chosenEval.coreCoverage : 1;
      const distinctiveCoverage = chosenEval ? chosenEval.distinctiveCoverage : 1;
      const coverage = chosenEval ? chosenEval.coverage : 1;
      const hybridScore = chosenEval ? chosenEval.hybridScore : 1;

      if (tier.score >= MATCH_TIERS.CURRENT_NAME_SUBSTRING.score || (coreCoverage === 1 && tier.score >= MATCH_TIERS.STRONG_TOKEN_MATCH.score)) {
        hasFullExactOrPrefix = true;
      }
      if (coreCoverage === 1 && tier.score >= MATCH_TIERS.TYPO_TOLERANT_MATCH.score) {
        hasFullHighConfMatch = true;
      }

      rawEntries.push({
        record: doc.record,
        normalizedName: doc.normalizedName,
        score: tier.score,
        rankingTier: tier.score,
        exactSequencePriority,
        stageRank: 1,
        matchKey: tier.key,
        matchLabel: tier.label,
        matchField,
        coreMatched: chosenEval ? chosenEval.coreMatched : coreTokens.length,
        strongAnchorCount: chosenEval ? chosenEval.strongAnchorCount : coreTokens.length,
        coreCoverage,
        distinctiveCoverage,
        docCoreCoverage: chosenEval ? chosenEval.docCoreCoverage : 1,
        coverage,
        avgSimilarity: chosenEval ? chosenEval.avgSimilarity : 1,
        hybridScore,
        similarityBreakdown: chosenEval ? chosenEval.similarityBreakdown : exactSignals(),
        confidenceThreshold: chosenEval ? chosenEval.confidenceThreshold : 0,
        fieldPriority: matchField === 'current' ? 2 : 1,
        statePriority: state && doc.record.state === state ? 1 : 0,
        statusPriority: status && doc.record.status === status ? 1 : 0,
        orderScore: chosenEval ? chosenEval.orderScore : 1,
        bm25Score: chosenEval ? chosenEval.bm25Score : 0,
        lengthDelta: chosenEval ? chosenEval.lengthDelta : 0,
        matchedTerms: chosenEval ? chosenEval.tokenMatchDetails : [],
        stageBScored: true,
      });
    }

    let qualifiedEntries = rawEntries;
    if (coreTokens.length > 1) {
      if (hasFullExactOrPrefix || hasFullHighConfMatch) {
        qualifiedEntries = rawEntries.filter(
          (entry) =>
            entry.score >= MATCH_TIERS.CURRENT_NAME_SUBSTRING.score ||
            entry.coreCoverage === 1
        );
      } else {
        const minCore = Math.ceil((coreTokens.length * 2) / 3);
        qualifiedEntries = rawEntries.filter(
          (entry) =>
            entry.coreMatched >= minCore ||
            (entry.strongAnchorCount >= 1 && entry.hybridScore >= 0.34)
        );
      }
    }
    const scoringMs = getNow() - tScoringStart;

    // Stage 5: Secondary filtering BEFORE Top-K/pagination slicing.
    const tFilterStart = getNow();
    const filteredPrimary = applyFilters(qualifiedEntries, { state, status, onlyWithOldName });

    // Never silently drop eligible matches beyond rerankBudget or candidateBudget!
    let eligibleEntries = filteredPrimary;
    let totalMatches = filteredPrimary.length;
    let totalUnfilteredMatches = qualifiedEntries.length;
    let totalMatchesExact = true;

    const tailAllowed =
      tailPreRanked.length > 0 &&
      (coreTokens.length <= 1 || isSuffixOnlyQuery || !hasFullExactOrPrefix);

    if (tailAllowed) {
      if (needTailMaterialized) {
        const tailEntries = [];
        let tailUnfiltered = 0;
        for (let i = 0; i < tailPreRanked.length; i += 1) {
          const item = tailPreRanked[i];
          tailUnfiltered += 1;
          if (filterActive && !this._passesRecordFilter(item.recordId, state, status, onlyWithOldName)) {
            continue;
          }
          tailEntries.push(makeTailEntry(precomputed[item.recordId], queryText, item.cheap, state, status));
        }
        if (overflowIds && overflowIds.size > 0) {
          for (const oid of overflowIds) {
            tailUnfiltered += 1;
            if (filterActive && !this._passesRecordFilter(oid, state, status, onlyWithOldName)) {
              continue;
            }
            tailEntries.push(makeTailEntry(precomputed[oid], queryText, 0, state, status));
          }
        }
        tailEntries.sort(compareRankedEntries);
        eligibleEntries = filteredPrimary.concat(tailEntries);
        totalMatches = eligibleEntries.length;
        totalUnfilteredMatches += tailUnfiltered;
        if (retrievalHitCap && singleExactGroupDf !== null && !filterActive) {
          totalMatches = singleExactGroupDf;
          totalUnfilteredMatches = singleExactGroupDf;
          totalMatchesExact = true;
        } else if (retrievalHitCap && overflowIds && overflowIds.size >= this.maxTailMaterialize) {
          totalMatchesExact = false;
        }
      } else {
        // Fast count-only path for Top-K (e.g., resultLimit=10, offset=0) without allocating tail objects!
        let extraFiltered = 0;
        for (let i = 0; i < tailPreRanked.length; i += 1) {
          if (!filterActive || this._passesRecordFilter(tailPreRanked[i].recordId, state, status, onlyWithOldName)) {
            extraFiltered += 1;
          }
        }
        totalMatches = filteredPrimary.length + extraFiltered;
        totalUnfilteredMatches += tailPreRanked.length;
        if (retrievalHitCap) {
          if (singleExactGroupDf !== null && !filterActive) {
            totalMatches = singleExactGroupDf;
            totalUnfilteredMatches = singleExactGroupDf;
            totalMatchesExact = true;
          } else {
            totalMatchesExact = false;
          }
        }
      }
    } else if (retrievalHitCap) {
      if (singleExactGroupDf !== null && !filterActive) {
        totalMatches = singleExactGroupDf;
        totalUnfilteredMatches = singleExactGroupDf;
        totalMatchesExact = true;
      } else {
        totalMatchesExact = false;
      }
    }
    const filterMs = getNow() - tFilterStart;

    // Stage 6: Bounded O(C log K) Top-K selection for offset=0 Top-K; deterministic full sort for pagination/unlimited.
    const tTopKStart = getNow();
    let finalResults;
    if (isRelevanceSort) {
      if (offset === 0 && limit !== null && limit < filteredPrimary.length && !needTailMaterialized) {
        finalResults = selectTopK(filteredPrimary, limit, compareRankedEntries);
        telemetry.topKUsed = true;
      } else if (needTailMaterialized) {
        // Primary (Stage B) and tail (cheap-ranked) are kept strictly ordered: Stage B wins first, then deterministic tail.
        filteredPrimary.sort(compareRankedEntries);
        const merged = eligibleEntries === filteredPrimary ? filteredPrimary : filteredPrimary.concat(eligibleEntries.slice(filteredPrimary.length));
        finalResults = limit !== null ? merged.slice(offset, offset + limit) : merged.slice(offset);
      } else if (offset === 0 && limit !== null && limit < eligibleEntries.length) {
        finalResults = selectTopK(eligibleEntries, limit, compareRankedEntries);
        telemetry.topKUsed = true;
      } else {
        const sorted = eligibleEntries.slice().sort(compareRankedEntries);
        finalResults = limit !== null ? sorted.slice(offset, offset + limit) : sorted.slice(offset);
      }
    } else {
      const cmp = getSortComparator(sortBy, sortDir);
      if (offset === 0 && limit !== null && limit < eligibleEntries.length) {
        finalResults = selectTopK(eligibleEntries, limit, cmp);
        telemetry.topKUsed = true;
      } else {
        const sorted = eligibleEntries.slice().sort(cmp);
        finalResults = limit !== null ? sorted.slice(offset, offset + limit) : sorted.slice(offset);
      }
    }
    const topKMs = getNow() - tTopKStart;

    const correctedTerms = [];
    for (const [from, to] of correctedTermsMap.entries()) {
      correctedTerms.push({ from, to });
    }

    const hasMore = offset + finalResults.length < totalMatches || !totalMatchesExact;
    const truncated =
      !totalMatchesExact ||
      (limit !== null && (offset + finalResults.length < totalMatches || (retrievalHitCap && totalMatches > finalResults.length))) ||
      (limit === null && retrievalHitCap && finalResults.length < totalMatches);

    const topTier = finalResults.length > 0 ? finalResults[0].matchKey : 'no_results';

    return {
      results: finalResults,
      totalMatches,
      totalUnfilteredMatches,
      totalMatchesExact,
      offset,
      limit,
      hasMore,
      truncated,
      candidatesRetrieved,
      cheapRankedCount,
      rerankedCount: telemetry.rerankedCount,
      queryType: topTier,
      normalizedQuery: queryText,
      correctedTerms,
      cinCandidate: '',
      candidateCount: candidatesRetrieved,
      fuzzyComparisons: telemetry.fuzzyTokenComparisons,
      telemetry,
      stageTimings: {
        normalizeMs: roundMs(normalizeMs),
        retrievalMs: roundMs(retrievalMs),
        preRankMs: roundMs(preRankMs),
        scoringMs: roundMs(scoringMs),
        filterMs: roundMs(filterMs),
        topKMs: roundMs(topKMs),
        totalMs: roundMs(getNow() - startTime),
      },
      timings: {
        indexLookupMs: roundMs(indexLookupMs),
        candidateRetrievalMs: roundMs(retrievalMs),
        candidateFilteringMs: roundMs(filterMs),
        editDistanceMs: roundMs(counters.editDistanceMs),
        ngramScoringMs: roundMs(counters.ngramScoringMs),
        rankingMs: roundMs(topKMs),
        totalMs: roundMs(getNow() - startTime),
      },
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

    const searchOut = this.search(rawQuery, { sortBy: 'relevance', resultLimit: limit * 2 });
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
          item.matchKey === 'typo_tolerant_match' || item.matchKey === 'approximate_match' ? 'Did you mean' : 'Company'
        );
      }
    }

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
