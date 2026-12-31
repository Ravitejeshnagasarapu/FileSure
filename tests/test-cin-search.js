import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SearchEngine } from '../js/search/search-engine.js';

const records = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
const engine = new SearchEngine(records);

// Exact CIN
const exact = engine.search('U33701WB2020PTC143155');
assert.equal(exact.queryType, 'exact_cin');
assert.equal(exact.results.length, 1);
assert.equal(exact.results[0].record.name, 'Udayan Electricals Private Limited');
assert.equal(exact.results[0].score, 100);

// Lowercase CIN
const lower = engine.search('u96644tg2011plc145073');
assert.equal(lower.queryType, 'exact_cin');
assert.equal(lower.results.length, 1);
assert.equal(lower.results[0].record.name, 'Girnar Trading Limited');

// Nonexistent CIN must NOT fall back to fuzzy name matching
const missing = engine.search('U99999MH2099PTC999999');
assert.equal(missing.queryType, 'cin_not_found');
assert.equal(missing.results.length, 0);

// Repeated query hits cache
const cached = engine.search('u96644tg2011plc145073');
assert.equal(cached.cacheHit, true);
assert.equal(cached.results.length, 1);

console.log('PASS test-cin-search');
