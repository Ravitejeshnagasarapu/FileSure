export const MATCH_TIERS = Object.freeze({
  EXACT_CIN: { score: 100, key: 'exact_cin', label: 'Exact CIN' },
  EXACT_CURRENT_NAME: { score: 95, key: 'exact_current_name', label: 'Exact company name' },
  EXACT_PREVIOUS_NAME: { score: 90, key: 'exact_previous_name', label: 'Exact previous name' },
  NORMALIZED_FULL_NAME: { score: 88, key: 'normalized_full_name', label: 'Normalized name match' },
  CURRENT_NAME_PREFIX: { score: 85, key: 'current_name_prefix', label: 'Name prefix match' },
  PREVIOUS_NAME_PREFIX: { score: 80, key: 'previous_name_prefix', label: 'Previous name prefix' },
  CURRENT_NAME_SUBSTRING: { score: 75, key: 'current_name_substring', label: 'Name phrase match' },
  PREVIOUS_NAME_SUBSTRING: { score: 70, key: 'previous_name_substring', label: 'Previous name phrase' },
  STRONG_TOKEN_MATCH: { score: 65, key: 'strong_token_match', label: 'Token match' },
  TYPO_TOLERANT_MATCH: { score: 60, key: 'typo_tolerant_match', label: 'Typo-tolerant match' },
  APPROXIMATE_MATCH: { score: 52, key: 'approximate_match', label: 'Approximate match' },
});

export function computeWordOrderScore(matchedPositions) {
  if (!matchedPositions || matchedPositions.length <= 1) {
    return 1;
  }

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

  // Within normalized_full_name (tier 88): exact current core sequence (2) > exact previous core sequence (1) > reordered (0).
  if ((b.exactSequencePriority ?? 0) !== (a.exactSequencePriority ?? 0)) {
    return (b.exactSequencePriority ?? 0) - (a.exactSequencePriority ?? 0);
  }

  // Stage B fully scored candidates always precede cheap-ranked deterministic tail entries.
  const stageDiff = (b.stageRank ?? 1) - (a.stageRank ?? 1);
  if (stageDiff !== 0) return stageDiff;

  // Explicit filter matches break ties deterministically when relevance tier matches.
  if ((b.statePriority ?? 0) !== (a.statePriority ?? 0)) return (b.statePriority ?? 0) - (a.statePriority ?? 0);
  if ((b.statusPriority ?? 0) !== (a.statusPriority ?? 0)) return (b.statusPriority ?? 0) - (a.statusPriority ?? 0);

  const coreDiff = Math.round(((b.coreCoverage ?? 0) - (a.coreCoverage ?? 0)) * 1e6);
  if (coreDiff !== 0) return coreDiff;

  // IDF-weighted distinctive-token coverage prioritizes rare brand words over common words naturally.
  const distinctDiff = Math.round(((b.distinctiveCoverage ?? b.coreCoverage ?? 0) - (a.distinctiveCoverage ?? a.coreCoverage ?? 0)) * 1e6);
  if (distinctDiff !== 0) return distinctDiff;

  const hybridDiff = Math.round(((b.hybridScore ?? b.avgSimilarity ?? 0) - (a.hybridScore ?? a.avgSimilarity ?? 0)) * 1e6);
  if (hybridDiff !== 0) return hybridDiff;

  const covDiff = Math.round(((b.coverage ?? 0) - (a.coverage ?? 0)) * 1e6);
  if (covDiff !== 0) return covDiff;

  const simDiff = Math.round(((b.avgSimilarity ?? 0) - (a.avgSimilarity ?? 0)) * 1e6);
  if (simDiff !== 0) return simDiff;

  if ((b.fieldPriority ?? 0) !== (a.fieldPriority ?? 0)) return (b.fieldPriority ?? 0) - (a.fieldPriority ?? 0);

  const orderDiff = Math.round(((b.orderScore ?? 0) - (a.orderScore ?? 0)) * 1e6);
  if (orderDiff !== 0) return orderDiff;

  const bm25Diff = Math.round(((b.bm25Score ?? 0) - (a.bm25Score ?? 0)) * 1e6);
  if (bm25Diff !== 0) return bm25Diff;

  if ((a.lengthDelta ?? 0) !== (b.lengthDelta ?? 0)) return (a.lengthDelta ?? 0) - (b.lengthDelta ?? 0);

  const nameA = (a.normalizedName || a.record?.name || '').toLowerCase();
  const nameB = (b.normalizedName || b.record?.name || '').toLowerCase();
  if (nameA < nameB) return -1;
  if (nameA > nameB) return 1;

  return compareCinAsc(a.record, b.record);
}
