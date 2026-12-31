import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SearchEngine } from '../js/search/search-engine.js';
import { selectTopK } from '../js/search/top-k.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const records = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/companies.json'), 'utf8'));

function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 1. Randomized Top-K vs full sort equality (including ties and edge cases).
const cmpItem = (a, b) => {
  if (b.score !== a.score) return b.score - a.score;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
};

assert.deepEqual(selectTopK([], 5, cmpItem), []);
assert.deepEqual(selectTopK([{ score: 1, id: 'a' }], 0, cmpItem), [{ score: 1, id: 'a' }]);

const rng = makeRng(2026);
for (let trial = 0; trial < 120; trial += 1) {
  const len = 1 + Math.floor(rng() * 120);
  const k = 1 + Math.floor(rng() * Math.min(30, len + 5));
  const items = [];
  for (let i = 0; i < len; i += 1) {
    items.push({
      score: Math.floor(rng() * 7),
      id: `C${String(i).padStart(4, '0')}`,
    });
  }
  const fullTop = items.slice().sort(cmpItem).slice(0, k);
  const heapTop = selectTopK(items, k, cmpItem);
  assert.deepEqual(heapTop, fullTop, `Top-K mismatch on trial ${trial} (len=${len}, k=${k})`);
}

// 2. Duplicate-company deterministic ranking (no fabricated popularity).
const dupDataset = [
  {
    company_number: 'U10002MH2020PTC000002',
    name: 'Zeta Core Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Strike Off',
    paid_up_capital_inr: 100000,
  },
  {
    company_number: 'U10001MH2020PTC000001',
    name: 'Zeta Core Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2021-01-01',
    status: 'Active',
    paid_up_capital_inr: 500000,
  },
  {
    company_number: 'U10003GJ2020PTC000003',
    name: 'Zeta Core Private Limited',
    old_name: '',
    state: 'Gujarat',
    incorporated: '2022-01-01',
    status: 'Active',
    paid_up_capital_inr: 200000,
  },
  {
    company_number: 'U10004KA2020PTC000004',
    name: 'Nova Labs Private Limited',
    old_name: 'Zeta Core Private Limited',
    state: 'Karnataka',
    incorporated: '2019-01-01',
    status: 'Active',
    paid_up_capital_inr: 300000,
  },
];

const dupEngine = new SearchEngine(dupDataset);
const dupOut = dupEngine.search('Zeta Core Private Limited');
assert.equal(dupOut.results.length, 4);
assert.equal(dupOut.results[0].record.company_number, 'U10001MH2020PTC000001', 'Exact current name ordered deterministically by CIN');
assert.equal(dupOut.results[1].record.company_number, 'U10002MH2020PTC000002');
assert.equal(dupOut.results[2].record.company_number, 'U10003GJ2020PTC000003');
assert.equal(dupOut.results[3].record.company_number, 'U10004KA2020PTC000004', 'Previous-name match follows exact current name');
assert.equal(dupOut.results[3].matchField, 'previous');

const dupCin = dupEngine.search('U10003GJ2020PTC000003');
assert.equal(dupCin.results.length, 1);
assert.equal(dupCin.results[0].rankingTier, 100);

const dupState = dupEngine.search('Zeta Core Private Limited', { state: 'Gujarat' });
assert.equal(dupState.results.length, 1);
assert.equal(dupState.results[0].record.company_number, 'U10003GJ2020PTC000003');

const dupStatus = dupEngine.search('Zeta Core Private Limited', { status: 'Strike Off' });
assert.equal(dupStatus.results.length, 1);
assert.equal(dupStatus.results[0].record.company_number, 'U10002MH2020PTC000002');

// 3. Rare-token-first candidate retrieval avoids traversing common-token posting lists.
const rareSynthetic = [];
for (let i = 0; i < 400; i += 1) {
  rareSynthetic.push({
    company_number: `U${String(10000 + i)}MH2020PTC${String(100000 + i).slice(-6)}`,
    name: `${i < 2 ? 'Quorvax' : 'Commonco'} Industries Private Limited`,
    old_name: '',
    state: i === 1 ? 'Gujarat' : 'Maharashtra',
    incorporated: '2020-05-01',
    status: i === 1 ? 'Active' : 'Strike Off',
    paid_up_capital_inr: 100000,
  });
}
const rareEngine = new SearchEngine(rareSynthetic);
const rareOut = rareEngine.search('Quorvax Industries Private Limited');
assert.equal(rareOut.results.length, 2);
assert.ok(
  rareOut.telemetry.postingEntriesTraversed <= 4,
  `Expected rare-token-first traversal <= 4, got ${rareOut.telemetry.postingEntriesTraversed}`
);

// 4. Secondary filter indexes match exact filtered counts on real 600-record dataset.
const engine = new SearchEngine(records);
assert.equal(engine.indexes.stateIndex.size, 10);
assert.equal(engine.indexes.statusIndex.size, 4);
assert.equal(engine.indexes.oldNameMask.reduce((acc, v) => acc + v, 0), 90);

const browseState = engine.search('', { state: 'Gujarat' });
const expectedState = records.filter((r) => r.state === 'Gujarat').length;
assert.equal(browseState.results.length, expectedState);

const browseBoth = engine.search('', { state: 'Maharashtra', status: 'Active', onlyWithOldName: true });
const expectedBoth = records.filter((r) => r.state === 'Maharashtra' && r.status === 'Active' && r.old_name).length;
assert.equal(browseBoth.results.length, expectedBoth);

// Filter must not be starved by a small candidateBudget.
const tightBudget = engine.search('Industries', { state: 'Gujarat', candidateBudget: 2, rerankBudget: 2 });
assert.ok(tightBudget.results.every((e) => e.record.state === 'Gujarat'));

// 5. resultLimit cache-key isolation and Top-K activation.
engine.invalidateCache();
const lim3 = engine.search('Agro', { resultLimit: 3 });
assert.equal(lim3.results.length, 3);
assert.equal(lim3.telemetry.topKUsed, true);
assert.equal(lim3.cacheHit, false);

const lim10 = engine.search('Agro', { resultLimit: 10 });
assert.equal(lim10.results.length, 10);
assert.equal(lim10.cacheHit, false, 'Different resultLimit must not hit lim=3 cache entry');

const lim3Cached = engine.search('Agro', { resultLimit: 3 });
assert.equal(lim3Cached.results.length, 3);
assert.equal(lim3Cached.cacheHit, true);

// 6. Fuzzy telemetry populates on misspelled query and hits fuzzy token LRU cache on repeat.
engine.invalidateCache();
const fz1 = engine.search('Aarohan Groo');
assert.ok(fz1.results.length > 0);
assert.ok(fz1.telemetry.fuzzyTelemetry.deletionVariantsGenerated > 0);
assert.ok(fz1.telemetry.fuzzyTelemetry.bucketsVisited > 0);
assert.ok(fz1.telemetry.fuzzyTelemetry.tokenCandidatesRetrieved > 0);
assert.ok(fz1.telemetry.fuzzyTelemetry.acceptedFuzzyTokens > 0);
assert.equal(fz1.telemetry.fuzzyTelemetry.fuzzyCacheHits, 0);

// Clear only query cache (keep fuzzyIndex LRU cache) to verify fuzzy token cache hit.
engine.cache.clear();
const fz2 = engine.search('Aarohan Groo');
assert.ok(fz2.telemetry.fuzzyTelemetry.fuzzyCacheHits >= 1);

// 7. Stage timings shape and cache invalidation on setDataset().
assert.ok(typeof fz1.stageTimings.normalizeMs === 'number');
assert.ok(typeof fz1.stageTimings.retrievalMs === 'number');
assert.ok(typeof fz1.stageTimings.preRankMs === 'number');
assert.ok(typeof fz1.stageTimings.scoringMs === 'number');
assert.ok(typeof fz1.stageTimings.filterMs === 'number');
assert.ok(typeof fz1.stageTimings.topKMs === 'number');
assert.ok(typeof fz1.stageTimings.totalMs === 'number');

engine.setDataset(dupDataset);
assert.equal(engine.getCacheStats().entries, 0);
assert.equal(engine.getCacheStats().fuzzyCacheEntries, 0);

console.log('PASS test-pipeline-optimizations.js (7 groups)');
