import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boundedLevenshtein, maxEditDistanceForLength } from '../js/search/levenshtein.js';
import { SearchEngine } from '../js/search/search-engine.js';

assert.equal(maxEditDistanceForLength(3), 0);
assert.equal(maxEditDistanceForLength(6), 1);
assert.equal(maxEditDistanceForLength(10), 2);
assert.equal(boundedLevenshtein('logistcs', 'logistics', 2), 1);
assert.equal(boundedLevenshtein('textils', 'textiles', 1), 1);
assert.equal(boundedLevenshtein('abc', 'xyz', 1), 2);

const records = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
const engine = new SearchEngine(records);

// Required typo query: Manthan Logistcs
const res = engine.search('Manthan Logistcs');
assert.ok(res.results.length >= 1, 'Expected matches for Manthan Logistcs');
assert.ok(res.results[0].record.name.includes('Manthan Logistics'), 'Top result should be a Manthan Logistics record');

// Single-word typos
const chem = engine.search('Chemiclas');
assert.ok(chem.results.length >= 1, 'Expected matches for Chemiclas');
assert.ok(chem.results.some((r) => r.record.name.includes('Chemicals') || r.record.old_name.includes('Chemicals')));

const textils = engine.search('Textils');
assert.ok(textils.results.length >= 1, 'Expected matches for Textils');
assert.ok(textils.results.some((r) => r.record.name.includes('Textiles') || r.record.old_name.includes('Textiles')));

console.log('PASS test-fuzzy-search');
