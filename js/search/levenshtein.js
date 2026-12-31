export function maxEditDistanceForLength(length) {
  if (length <= 3) return 0;
  if (length <= 7) return 1;
  return 2;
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

  // Ensure inner loop iterates over the shorter string to minimize memory.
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

  const INF = maxDistance + 1;
  let prev = new Int32Array(lenA + 1);
  let curr = new Int32Array(lenA + 1);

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

export function editSimilarity(source, target, distance) {
  const maxLen = Math.max(source.length, target.length);
  if (maxLen === 0) return 1;
  return Math.max(0, 1 - distance / maxLen);
}
