export const MATCH_TIERS = Object.freeze({
  EXACT_CIN: { score: 100, key: 'exact_cin', label: 'Exact CIN' },
  EXACT_CURRENT_NAME: { score: 95, key: 'exact_current_name', label: 'Exact company name' },
  EXACT_PREVIOUS_NAME: { score: 90, key: 'exact_previous_name', label: 'Exact previous name' },
  CURRENT_NAME_PREFIX: { score: 85, key: 'current_name_prefix', label: 'Name prefix match' },
  PREVIOUS_NAME_PREFIX: { score: 80, key: 'previous_name_prefix', label: 'Previous name prefix' },
  CURRENT_NAME_SUBSTRING: { score: 75, key: 'current_name_substring', label: 'Name phrase match' },
  PREVIOUS_NAME_SUBSTRING: { score: 70, key: 'previous_name_substring', label: 'Previous name phrase' },
  STRONG_TOKEN_MATCH: { score: 65, key: 'strong_token_match', label: 'Token match' },
  TYPO_TOLERANT_MATCH: { score: 60, key: 'typo_tolerant_match', label: 'Typo-tolerant match' },
});

export function computeWordOrderScore(matchedPositions) {
  if (!matchedPositions || matchedPositions.length <= 1) {
    return 1;
  }

  // Count how many adjacent query tokens appear in non-decreasing document position order,
  // with a small bonus for tight adjacency.
  let orderedPairs = 0;
  let adjacentPairs = 0;
  const totalPairs = matchedPositions.length - 1;

  for (let i = 0; i < totalPairs; i += 1) {
    const prev = matchedPositions[i];
    const curr = matchedPositions[i + 1];
    if (curr > prev) {
      orderedPairs += 1;
      if (curr - prev === 1) {
        adjacentPairs += 1;
      }
    }
  }

  const orderRatio = orderedPairs / totalPairs;
  const adjacencyRatio = adjacentPairs / totalPairs;
  return orderRatio * 0.75 + adjacencyRatio * 0.25;
}

export function compareCinAsc(a, b) {
  const cinA = a.company_number || '';
  const cinB = b.company_number || '';
  if (cinA < cinB) return -1;
  if (cinA > cinB) return 1;
  return 0;
}

export function compareRankedEntries(a, b) {
  if (b.score !== a.score) return b.score - a.score;

  const coreDiff = Math.round((b.coreCoverage - a.coreCoverage) * 1e6);
  if (coreDiff !== 0) return coreDiff;

  const covDiff = Math.round((b.coverage - a.coverage) * 1e6);
  if (covDiff !== 0) return covDiff;

  const simDiff = Math.round((b.avgSimilarity - a.avgSimilarity) * 1e6);
  if (simDiff !== 0) return simDiff;

  if (b.fieldPriority !== a.fieldPriority) return b.fieldPriority - a.fieldPriority;

  const orderDiff = Math.round((b.orderScore - a.orderScore) * 1e6);
  if (orderDiff !== 0) return orderDiff;

  const bm25Diff = Math.round((b.bm25Score - a.bm25Score) * 1e6);
  if (bm25Diff !== 0) return bm25Diff;

  if (a.lengthDelta !== b.lengthDelta) return a.lengthDelta - b.lengthDelta;

  return compareCinAsc(a.record, b.record);
}
