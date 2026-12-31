import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyFilters, countActiveFilters } from '../js/features/filters.js';
import { sortResults } from '../js/features/sorting.js';
import { SearchEngine } from '../js/search/search-engine.js';

const records = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
const engine = new SearchEngine(records);
const all = engine.search('').results;

assert.equal(countActiveFilters({ state: '', status: '' }), 0);
assert.equal(countActiveFilters({ state: 'Delhi', status: '' }), 1);
assert.equal(countActiveFilters({ state: 'Delhi', status: 'Active' }), 2);

// State filter alone
const delhi = applyFilters(all, { state: 'Delhi', status: '' });
assert.equal(delhi.length, 70);
assert.ok(delhi.every((x) => x.record.state === 'Delhi'));

// Status filter alone
const active = applyFilters(all, { state: '', status: 'Active' });
assert.equal(active.length, 339);
assert.ok(active.every((x) => x.record.status === 'Active'));

// Combined state + status filter
const combined = applyFilters(all, { state: 'Rajasthan', status: 'Amalgamated' });
assert.ok(combined.length >= 1);
assert.ok(combined.every((x) => x.record.state === 'Rajasthan' && x.record.status === 'Amalgamated'));

// Search + filter together
const manthanRj = engine.search('Manthan Logistics', { state: 'Rajasthan' }).results;
assert.ok(manthanRj.some((x) => x.record.company_number === 'U10578RJ2006PTC147813'));
assert.ok(manthanRj.some((x) => x.record.company_number === 'U42931RJ2008PTC175761'));

// Verify cache respects filter differences
const manthanTg = engine.search('Manthan Logistics', { state: 'Telangana' }).results;
assert.ok(manthanTg.some((x) => x.record.company_number === 'U98736TG2000PTC157129'));
assert.ok(manthanTg.every((x) => x.record.state === 'Telangana'));

// Sorting tests
const byCapDesc = sortResults(all, 'capital_desc');
assert.ok(byCapDesc[0].record.paid_up_capital_inr >= byCapDesc[byCapDesc.length - 1].record.paid_up_capital_inr);

const byCapAsc = sortResults(all, 'capital_asc');
assert.ok(byCapAsc[0].record.paid_up_capital_inr <= byCapAsc[byCapAsc.length - 1].record.paid_up_capital_inr);

const byDateDesc = sortResults(all, 'date_desc');
assert.ok(byDateDesc[0].record.incorporated >= byDateDesc[byDateDesc.length - 1].record.incorporated);

const byDateAsc = sortResults(all, 'date_asc');
assert.ok(byDateAsc[0].record.incorporated <= byDateAsc[byDateAsc.length - 1].record.incorporated);

const byNameAsc = sortResults(all, 'name_asc');
assert.ok(
  byNameAsc.every(
    (entry, i) =>
      i === 0 ||
      byNameAsc[i - 1].record.name.localeCompare(entry.record.name, 'en', { sensitivity: 'base' }) <= 0
  ),
  'name_asc sorting must order records alphabetically'
);

console.log('PASS test-filters');
