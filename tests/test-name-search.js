import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SearchEngine } from '../js/search/search-engine.js';

const records = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
const engine = new SearchEngine(records);

// Empty query returns all 600 records
const empty = engine.search('');
assert.equal(empty.results.length, 600);
assert.equal(empty.queryType, 'empty');

// Single-char query rejected cleanly
const short = engine.search('a');
assert.equal(short.results.length, 0);

// Exact current name with duplicates: Manthan Logistics Private Limited
const manthanExact = engine.search('Manthan Logistics Private Limited');
const exactMatches = manthanExact.results.filter((r) => r.record.name === 'Manthan Logistics Private Limited');
assert.equal(exactMatches.length, 5, 'All 5 duplicate-named Manthan Logistics Private Limited records must be returned');
assert.equal(manthanExact.results[0].score, 95);

// Indrayani Steels Limited matches BOTH current-name record (95) and previous-name Girnar Trading Limited (90)
const indrayani = engine.search('Indrayani Steels Limited');
assert.ok(indrayani.results.length >= 2);
const currentHit = indrayani.results.find((r) => r.record.company_number === 'U80811WB2021PLC107124');
const prevHit = indrayani.results.find((r) => r.record.company_number === 'U96644TG2011PLC145073');
assert.ok(currentHit, 'Expected exact current-name hit U80811WB2021PLC107124');
assert.equal(currentHit.score, 95);
assert.ok(prevHit, 'Expected previous-name hit U96644TG2011PLC145073 (Girnar Trading Limited)');
assert.equal(prevHit.record.name, 'Girnar Trading Limited');
assert.equal(prevHit.score, 90);
assert.ok(indrayani.results.indexOf(currentHit) < indrayani.results.indexOf(prevHit), 'Exact current name (95) must outrank exact previous name (90)');

// Abbreviated company name
const abbr = engine.search('Everline Software Pvt Ltd');
assert.ok(abbr.results.some((r) => r.record.company_number === 'U51533UP2022PTC151375'));

// Reversed word order
const reversed = engine.search('Steels Indrayani');
assert.ok(reversed.results.some((r) => r.record.company_number === 'U96644TG2011PLC145073'));

// Prefix matching
const prefix = engine.search('Udayan Elect');
assert.ok(prefix.results.some((r) => r.record.company_number === 'U33701WB2020PTC143155'));

// Nonexistent company
const none = engine.search('Zzqqxxwvut Nonexistent Corp');
assert.equal(none.results.length, 0);

// No duplicate CINs in any result list
const seen = new Set(manthanExact.results.map((r) => r.record.company_number));
assert.equal(seen.size, manthanExact.results.length, 'Search results must not contain duplicate records');

console.log('PASS test-name-search');
