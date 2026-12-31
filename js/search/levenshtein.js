export function maxEditDistanceForLength(length) {
  if (length <= 3) return 0;
  if (length <= 7) return 1;
  return 2;
}

export function maxFuzzyDistanceForLength(length) {
  if (length <= 2) return 0;
  if (length === 3) return 1;
  return 2;
}

// Reusable typed-array scratch buffers avoid per-call allocations in hot DP loops.
let _bufCap = 64;
let _rowPrev2 = new Int32Array(_bufCap);
let _rowPrev = new Int32Array(_bufCap);
let _rowCurr = new Int32Array(_bufCap);

function ensureDpBuffers(needed) {
  if (needed <= _bufCap) return;
  let nextCap = _bufCap;
  while (nextCap < needed) nextCap <<= 1;
  _bufCap = nextCap;
  _rowPrev2 = new Int32Array(_bufCap);
  _rowPrev = new Int32Array(_bufCap);
  _rowCurr = new Int32Array(_bufCap);
}

export function boundedLevenshtein(source, target, maxDistance) {
  if (source === target) return 0;

  const sourceLen = source.length;
  const targetLen = target.length;

  if (Math.abs(sourceLen - targetLen) > maxDistance) {
    return maxDistance + 1;
  }
  if (sourceLen === 0) return targetLen;
  if (targetLen === 0) return sourceLen;

  let a = source;
  let b = target;
  let lenA = sourceLen;
  let lenB = targetLen;
  if (lenA > lenB) {
    a = target;
    b = source;
    lenA = targetLen;
    lenB = sourceLen;
  }

  ensureDpBuffers(lenA + 1);
  let prev = _rowPrev;
  let curr = _rowCurr;
  const INF = maxDistance + 1;

  for (let i = 0; i <= lenA; i += 1) {
    prev[i] = i;
  }

  for (let j = 1; j <= lenB; j += 1) {
    const chB = b.charCodeAt(j - 1);
    const start = Math.max(1, j - maxDistance);
    const end = Math.min(lenA, j + maxDistance);

    curr[0] = j;
    if (start > 1) {
      curr[start - 1] = INF;
    }

    let rowMin = curr[0];

    for (let i = start; i <= end; i += 1) {
      const cost = a.charCodeAt(i - 1) === chB ? 0 : 1;
      const deletion = prev[i] + 1;
      const insertion = curr[i - 1] + 1;
      const substitution = prev[i - 1] + cost;
      let val = deletion < insertion ? deletion : insertion;
      if (substitution < val) val = substitution;
      curr[i] = val;
      if (val < rowMin) rowMin = val;
    }

    if (end < lenA) {
      curr[end + 1] = INF;
    }

    if (rowMin > maxDistance) {
      return INF;
    }

    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenA] <= maxDistance ? prev[lenA] : INF;
}

// Banded Optimal String Alignment (restricted Damerau-Levenshtein) reusing Int32Array scratch buffers.
// Insertions, deletions, substitutions, and adjacent transpositions all cost 1 edit.
export function boundedDamerauLevenshtein(source, target, maxDistance, counters = null) {
  if (source === target) return 0;

  const lenA = source.length;
  const lenB = target.length;

  if (Math.abs(lenA - lenB) > maxDistance) {
    if (counters) counters.earlyTerminatedCalls = (counters.earlyTerminatedCalls || 0) + 1;
    return maxDistance + 1;
  }
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  ensureDpBuffers(lenA + 1);
  let prev2 = _rowPrev2;
  let prev = _rowPrev;
  let curr = _rowCurr;
  const INF = maxDistance + 1;

  for (let i = 0; i <= lenA; i += 1) {
    prev[i] = i;
  }

  for (let j = 1; j <= lenB; j += 1) {
    const chB = target.charCodeAt(j - 1);
    const prevChB = j > 1 ? target.charCodeAt(j - 2) : -1;
    const start = Math.max(1, j - maxDistance);
    const end = Math.min(lenA, j + maxDistance);

    curr[0] = j;
    if (start > 1) {
      curr[start - 1] = INF;
    }

    let rowMin = curr[0];

    for (let i = start; i <= end; i += 1) {
      const chA = source.charCodeAt(i - 1);
      const cost = chA === chB ? 0 : 1;
      const deletion = prev[i] + 1;
      const insertion = curr[i - 1] + 1;
      const substitution = prev[i - 1] + cost;
      let val = deletion < insertion ? deletion : insertion;
      if (substitution < val) val = substitution;

      if (i > 1 && j > 1 && chA === prevChB && source.charCodeAt(i - 2) === chB) {
        const transposition = prev2[i - 2] + 1;
        if (transposition < val) val = transposition;
      }

      curr[i] = val;
      if (val < rowMin) rowMin = val;
    }

    if (end < lenA) {
      curr[end + 1] = INF;
    }

    if (rowMin > maxDistance) {
      if (counters) counters.earlyTerminatedCalls = (counters.earlyTerminatedCalls || 0) + 1;
      return INF;
    }

    const tmp = prev2;
    prev2 = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[lenA] <= maxDistance ? prev[lenA] : INF;
}

export function editSimilarity(source, target, distance) {
  const maxLen = Math.max(source.length, target.length);
  if (maxLen === 0) return 1;
  return Math.max(0, 1 - distance / maxLen);
}

export function damerauSimilarity(source, target, maxDistance = null, counters = null) {
  const maxLen = Math.max(source.length, target.length);
  if (maxLen === 0) return 1;
  const bound = maxDistance === null ? maxLen : maxDistance;
  const dist = boundedDamerauLevenshtein(source, target, bound, counters);
  if (dist > bound) return 0;
  return Math.max(0, 1 - dist / maxLen);
}

export function commonPrefixRatio(source, target) {
  const minLen = Math.min(source.length, target.length);
  if (minLen === 0) return 0;
  let i = 0;
  while (i < minLen && source.charCodeAt(i) === target.charCodeAt(i)) {
    i += 1;
  }
  return i / minLen;
}

export function lcsLength(source, target) {
  const lenA = source.length;
  const lenB = target.length;
  if (lenA === 0 || lenB === 0) return 0;

  let a = source;
  let b = target;
  let m = lenA;
  let n = lenB;
  if (m > n) {
    a = target;
    b = source;
    m = lenB;
    n = lenA;
  }

  ensureDpBuffers(m + 1);
  let prev = _rowPrev;
  let curr = _rowCurr;
  prev.fill(0, 0, m + 1);
  curr[0] = 0;

  for (let j = 1; j <= n; j += 1) {
    const chB = b.charCodeAt(j - 1);
    for (let i = 1; i <= m; i += 1) {
      if (a.charCodeAt(i - 1) === chB) {
        curr[i] = prev[i - 1] + 1;
      } else {
        curr[i] = prev[i] > curr[i - 1] ? prev[i] : curr[i - 1];
      }
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[m];
}
