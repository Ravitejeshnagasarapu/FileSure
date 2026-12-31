import { compareCinAsc, compareRankedEntries } from '../search/ranking.js';

export const SORT_OPTIONS = Object.freeze([
  { value: 'relevance', label: 'Relevance' },
  { value: 'name_asc', label: 'Company name (A to Z)' },
  { value: 'cin_asc', label: 'CIN (A to Z)' },
  { value: 'state_asc', label: 'State (A to Z)' },
  { value: 'status_asc', label: 'Status (A to Z)' },
  { value: 'date_desc', label: 'Newest incorporation date' },
  { value: 'date_asc', label: 'Oldest incorporation date' },
  { value: 'capital_desc', label: 'Highest paid-up capital' },
  { value: 'capital_asc', label: 'Lowest paid-up capital' },
]);

function compareNameAsc(a, b) {
  const cmp = (a.name || '').localeCompare(b.name || '', 'en', { sensitivity: 'base' });
  return cmp !== 0 ? cmp : compareCinAsc(a, b);
}

function compareStateAsc(a, b) {
  const cmp = (a.state || '').localeCompare(b.state || '', 'en', { sensitivity: 'base' });
  return cmp !== 0 ? cmp : compareCinAsc(a, b);
}

function compareStatusAsc(a, b) {
  const cmp = (a.status || '').localeCompare(b.status || '', 'en', { sensitivity: 'base' });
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

export function getSortComparator(sortBy = 'relevance', sortDir = 'asc') {
  const dirMult = sortDir === 'desc' ? -1 : 1;
  switch (sortBy) {
    case 'relevance':
      return compareRankedEntries;
    case 'name_asc':
      return (a, b) => dirMult * compareNameAsc(a.record || a, b.record || b);
    case 'name_desc':
      return (a, b) => -compareNameAsc(a.record || a, b.record || b);
    case 'cin_asc':
      return (a, b) => dirMult * compareCinAsc(a.record || a, b.record || b);
    case 'cin_desc':
      return (a, b) => -compareCinAsc(a.record || a, b.record || b);
    case 'state_asc':
      return (a, b) => dirMult * compareStateAsc(a.record || a, b.record || b);
    case 'status_asc':
      return (a, b) => dirMult * compareStatusAsc(a.record || a, b.record || b);
    case 'date_desc':
      return (a, b) => compareDateDesc(a.record || a, b.record || b);
    case 'date_asc':
      return (a, b) => compareDateAsc(a.record || a, b.record || b);
    case 'capital_desc':
      return (a, b) => compareCapitalDesc(a.record || a, b.record || b);
    case 'capital_asc':
      return (a, b) => compareCapitalAsc(a.record || a, b.record || b);
    default:
      return compareRankedEntries;
  }
}

export function sortResults(entries, sortBy = 'relevance', sortDir = 'asc') {
  return entries.slice().sort(getSortComparator(sortBy, sortDir));
}
