import { compareCinAsc, compareRankedEntries } from '../search/ranking.js';

export const SORT_OPTIONS = Object.freeze([
  { value: 'relevance', label: 'Relevance' },
  { value: 'name_asc', label: 'Company name (A to Z)' },
  { value: 'date_desc', label: 'Newest incorporation date' },
  { value: 'date_asc', label: 'Oldest incorporation date' },
  { value: 'capital_desc', label: 'Highest paid-up capital' },
  { value: 'capital_asc', label: 'Lowest paid-up capital' },
]);

function compareNameAsc(a, b) {
  const cmp = (a.name || '').localeCompare(b.name || '', 'en', { sensitivity: 'base' });
  return cmp !== 0 ? cmp : compareCinAsc(a, b);
}

function compareDateDesc(a, b) {
  const dA = a.incorporated || '';
  const dB = b.incorporated || '';
  if (dB > dA) return 1;
  if (dB < dA) return -1;
  return compareCinAsc(a, b);
}

function compareDateAsc(a, b) {
  const dA = a.incorporated || '';
  const dB = b.incorporated || '';
  if (dA > dB) return 1;
  if (dA < dB) return -1;
  return compareCinAsc(a, b);
}

function compareCapitalDesc(a, b) {
  const diff = (b.paid_up_capital_inr || 0) - (a.paid_up_capital_inr || 0);
  return diff !== 0 ? diff : compareCinAsc(a, b);
}

function compareCapitalAsc(a, b) {
  const diff = (a.paid_up_capital_inr || 0) - (b.paid_up_capital_inr || 0);
  return diff !== 0 ? diff : compareCinAsc(a, b);
}

export function sortResults(entries, sortBy = 'relevance') {
  const copy = entries.slice();

  switch (sortBy) {
    case 'relevance':
      return copy.sort(compareRankedEntries);
    case 'name_asc':
      return copy.sort((a, b) => compareNameAsc(a.record || a, b.record || b));
    case 'date_desc':
      return copy.sort((a, b) => compareDateDesc(a.record || a, b.record || b));
    case 'date_asc':
      return copy.sort((a, b) => compareDateAsc(a.record || a, b.record || b));
    case 'capital_desc':
      return copy.sort((a, b) => compareCapitalDesc(a.record || a, b.record || b));
    case 'capital_asc':
      return copy.sort((a, b) => compareCapitalAsc(a.record || a, b.record || b));
    default:
      return copy.sort(compareRankedEntries);
  }
}
