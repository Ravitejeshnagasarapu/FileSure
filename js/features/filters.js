export function extractFilterOptions(records) {
  const stateSet = new Set();
  const statusSet = new Set();

  for (let i = 0; i < records.length; i += 1) {
    const rec = records[i];
    if (rec.state) stateSet.add(rec.state);
    if (rec.status) statusSet.add(rec.status);
  }

  return {
    states: [...stateSet].sort((a, b) => a.localeCompare(b)),
    statuses: [...statusSet].sort((a, b) => a.localeCompare(b)),
  };
}

export function applyFilters(entries, { state = '', status = '', onlyWithOldName = false } = {}) {
  if (!state && !status && !onlyWithOldName) {
    return entries.slice();
  }

  const out = [];
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const rec = entry.record || entry;
    if (state && rec.state !== state) continue;
    if (status && rec.status !== status) continue;
    if (onlyWithOldName && (!rec.old_name || rec.old_name.trim() === '')) continue;
    out.push(entry);
  }
  return out;
}

export function countActiveFilters({ query = '', state = '', status = '', onlyWithOldName = false } = {}) {
  let count = 0;
  if (query && query.trim() !== '') count += 1;
  if (state) count += 1;
  if (status) count += 1;
  if (onlyWithOldName) count += 1;
  return count;
}
