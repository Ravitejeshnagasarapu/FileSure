import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SearchEngine } from '../js/search/search-engine.js';

const records = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
const engine = new SearchEngine(records);

// Exact current name outranks substring/partial/fuzzy
const r1 = engine.search('Manthan Logistics Private Limited');
assert.equal(r1.results[0].score, 95);
for (let i = 0; i < 4; i += 1) {
  assert.equal(r1.results[i].record.name, 'Manthan Logistics Private Limited');
  // Deterministic CIN ascending tie-break inside identical score/signals
  assert.ok(r1.results[i].record.company_number.localeCompare(r1.results[i + 1].record.company_number) < 0);
}

// Repeated calls yield identical ordering
const r2 = engine.search('Manthan Logistics Private Limited');
assert.deepEqual(
  r1.results.map((x) => x.record.company_number),
  r2.results.map((x) => x.record.company_number)
);

// Exact CIN outranks everything else
const rCin = engine.search('U10578RJ2006PTC147813');
assert.equal(rCin.results[0].score, 100);
assert.equal(rCin.results[0].record.company_number, 'U10578RJ2006PTC147813');

// Indrayani Steels Limited: exact current name (95) outranks exact previous name (90)
const rInd = engine.search('Indrayani Steels Limited');
assert.equal(rInd.results[0].score, 95);
assert.equal(rInd.results[0].record.company_number, 'U80811WB2021PLC107124');
assert.equal(rInd.results[1].score, 90);
assert.equal(rInd.results[1].record.company_number, 'U96644TG2011PLC145073');

console.log('PASS test-ranking');
