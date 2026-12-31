import { commonPrefixRatio, damerauSimilarity, lcsLength } from './levenshtein.js';
import { diceCoefficient, extractCharNgrams, jaccardSimilarity, setOverlapCount } from './ngram-index.js';
import { consonantSkeleton, phoneticCode, phoneticSimilarity } from './phonetic.js';

// Calibrated hybrid similarity weights (sum = 1.00).
// Starting proposal was 0.35 / 0.30 / 0.20 / 0.10 / 0.05; calibration against 750+ generated
// typo queries and 22 unrelated negatives retained 0% false positives while improving multi-edit
// recall (especially missing-head and double-edit short/medium tokens).
export const SIMILARITY_WEIGHTS = Object.freeze({
  damerauLevenshtein: 0.34,
  ngram: 0.30,
  token: 0.22,
  prefix: 0.09,
  phonetic: 0.05,
});

export function maxHybridEditDistance(qLen, cLen) {
  const maxLen = Math.max(qLen, cLen);
  if (maxLen <= 2) return 0;
  if (maxLen === 3) return 1;
  if (maxLen <= 7) return 2;
  if (maxLen <= 11) return 3;
  return 4;
}

export function prepareQueryTokenSignals(queryToken) {
  return {
    token: queryToken,
    bigrams: extractCharNgrams(queryToken, 2),
    trigrams: queryToken.length >= 3 ? extractCharNgrams(queryToken, 3) : new Set(),
    phonetic: phoneticCode(queryToken),
    skeleton: consonantSkeleton(queryToken),
  };
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function scoreTokenPair(querySig, candidateToken, candidateMeta, counters = null) {
  const q = querySig.token;
  const c = candidateToken;

  if (q === c) {
    return {
      score: 1,
      dlSim: 1,
      ngramSim: 1,
      tokenSim: 1,
      prefixSim: 1,
      phoneticSim: 1,
    };
  }

  const maxLen = Math.max(q.length, c.length);
  const minLen = Math.min(q.length, c.length);
  const maxDist = maxHybridEditDistance(q.length, c.length);

  // Length guard prevents extreme mismatch pairs from passing even before DP runs.
  if (Math.abs(q.length - c.length) > maxDist) {
    return null;
  }

  const tEd0 = counters ? nowMs() : 0;
  const dlSim = damerauSimilarity(q, c, maxDist, counters);
  if (counters) {
    counters.editDistanceCalls += 1;
    counters.editDistanceMs += nowMs() - tEd0;
  }

  const tNg0 = counters ? nowMs() : 0;
  const cBigrams = candidateMeta?.bigrams || extractCharNgrams(c, 2);
  const cTrigrams = candidateMeta?.trigrams || (c.length >= 3 ? extractCharNgrams(c, 3) : new Set());

  const biInter = setOverlapCount(querySig.bigrams, cBigrams);
  const biDice = diceCoefficient(querySig.bigrams, cBigrams, biInter);
  const biJac = jaccardSimilarity(querySig.bigrams, cBigrams, biInter);

  let triScore = biDice * 0.7 + biJac * 0.3;
  if (querySig.trigrams.size > 0 && cTrigrams.size > 0) {
    const triInter = setOverlapCount(querySig.trigrams, cTrigrams);
    const triDice = diceCoefficient(querySig.trigrams, cTrigrams, triInter);
    const triJac = jaccardSimilarity(querySig.trigrams, cTrigrams, triInter);
    triScore = triDice * 0.75 + triJac * 0.25;
  }
  const ngramSim = 0.55 * triScore + 0.45 * (biDice * 0.75 + biJac * 0.25);
  if (counters) {
    counters.ngramScoringCalls += 1;
    counters.ngramScoringMs += nowMs() - tNg0;
  }

  const lcs = lcsLength(q, c);
  const tokenSim = (lcs / maxLen) * 0.75 + (minLen / maxLen) * 0.25;
  const prefixSim = commonPrefixRatio(q, c);

  const cPhonetic = candidateMeta?.phonetic ?? phoneticCode(c);
  const cSkeleton = candidateMeta?.skeleton ?? consonantSkeleton(c);
  const phoneticSim = phoneticSimilarity(querySig.phonetic, querySig.skeleton, cPhonetic, cSkeleton);

  const score =
    SIMILARITY_WEIGHTS.damerauLevenshtein * dlSim +
    SIMILARITY_WEIGHTS.ngram * ngramSim +
    SIMILARITY_WEIGHTS.token * tokenSim +
    SIMILARITY_WEIGHTS.prefix * prefixSim +
    SIMILARITY_WEIGHTS.phonetic * phoneticSim;

  return {
    score,
    dlSim,
    ngramSim,
    tokenSim,
    prefixSim,
    phoneticSim,
  };
}

export function getTokenConfidenceThreshold(qLen, isMultiTokenContext = false) {
  if (qLen <= 2) return 1.0;
  if (qLen === 3) return isMultiTokenContext ? 0.58 : 0.68;
  if (qLen === 4) return isMultiTokenContext ? 0.50 : 0.64;
  if (qLen <= 7) return isMultiTokenContext ? 0.46 : 0.50;
  return isMultiTokenContext ? 0.44 : 0.49;
}

// Length-aware dynamic confidence threshold for a single fuzzy query-to-vocabulary token match.
// Prevents unrelated short strings or phonetic-only hits from passing while keeping realistic
// multi-edit typos (e.g. length 4-7 with 2 edits) eligible.
export function passesTokenConfidence(qLen, signals, isMultiTokenContext = false) {
  if (!signals) return false;
  // Require real lexical/structural support; phonetic similarity alone must never pass.
  if (signals.dlSim === 0 && signals.ngramSim < 0.30) {
    return false;
  }

  if (qLen <= 2) return false;
  if (qLen === 3) {
    return signals.score >= (isMultiTokenContext ? 0.58 : 0.68) && signals.dlSim >= 0.60;
  }
  if (qLen === 4) {
    // Allow 2-edit pairs (e.g. missing head + extra tail or vowel/consonant swap) when
    // lexical/structural overlap is solid, especially in anchored multi-token queries.
    return (
      (signals.score >= (isMultiTokenContext ? 0.50 : 0.64) && signals.ngramSim >= 0.38) ||
      (isMultiTokenContext && signals.dlSim >= 0.58 && signals.tokenSim >= 0.62 && signals.score >= 0.43)
    );
  }
  if (qLen <= 7) {
    return (
      (signals.score >= (isMultiTokenContext ? 0.46 : 0.50) && (signals.dlSim >= 0.45 || signals.ngramSim >= 0.35)) ||
      (signals.dlSim >= 0.66 && signals.tokenSim >= 0.68 && signals.score >= 0.45)
    );
  }
  // Length 8+: slightly greater tolerance for realistic multi-character typos.
  return signals.score >= (isMultiTokenContext ? 0.44 : 0.49) && (signals.dlSim >= 0.42 || signals.ngramSim >= 0.32);
}

// Tier threshold separating high-confidence fuzzy matches from moderate approximate matches.
export function isHighConfidenceToken(qLen, score) {
  if (qLen <= 4) return score >= 0.66;
  if (qLen <= 7) return score >= 0.56;
  return score >= 0.52;
}
