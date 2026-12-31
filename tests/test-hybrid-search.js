import assert from 'node:assert/strict';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { boundedDamerauLevenshtein } from '../js/search/levenshtein.js';
import { NgramIndex, diceCoefficient, extractCharNgrams, jaccardSimilarity } from '../js/search/ngram-index.js';
import { phoneticCode } from '../js/search/phonetic.js';
import { SearchEngine } from '../js/search/search-engine.js';

const records = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));
const engine = new SearchEngine(records);

// 1. Primitive algorithm checks
assert.equal(boundedDamerauLevenshtein('logistics', 'lgoistics', 2), 1, 'Adjacent transposition must cost 1');
assert.equal(boundedDamerauLevenshtein('arogan', 'aarohan', 2), 2, 'Double edit distance');
assert.equal(boundedDamerauLevenshtein('abcdef', 'xyzuvw', 2), 3, 'Early exit exceeds bound');
assert.equal(phoneticCode('Aarohan'), phoneticCode('Arohan'), 'Double vowel collapses identically');
assert.equal(phoneticCode('Agroo'), phoneticCode('Agro'), 'Trailing double vowel collapses identically');

const ngA = extractCharNgrams('agro', 2);
const ngB = extractCharNgrams('groo', 2);
assert.ok(diceCoefficient(ngA, ngB) > 0.6 && jaccardSimilarity(ngA, ngB) >= 0.5);

const ngIndex = new NgramIndex();
ngIndex.build(['aarohan', 'agro', 'manthan', 'logistics', 'kaveriya', 'foods']);
assert.ok(ngIndex.lookup('groo').some((x) => x.term === 'agro'));
assert.ok(ngIndex.lookup('arogan').some((x) => x.term === 'aarohan'));

// 2. Permanent regression queries (generic engine, zero hardcoded aliases)
const mustFindTop1 = [
  ['aarohan groo', 'Aarohan Agro'],
  ['arogan', 'Aarohan Agro'],
  ['arohanagro', 'Aarohan Agro'],
  ['Arohan Agro', 'Aarohan Agro'],
  ['Manthan Logistcs', 'Manthan Logistics'],
  ['mnahtan logstics', 'Manthan Logistics'],
  ['Aarohan Agroo', 'Aarohan Agro'],
  ['kaverya fuds', 'Kaveriya Foods'],
  ['sahyadrya texils', 'Sahyadriya Textiles'],
  ['bluepek softwre', 'Bluepeak Software'],
  ['harborly trding', 'Harbourly Trading'],
  ['devgri chemcals', 'Devgiri Chemicals'],
  ['tarangin fuds', 'Tarangini Foods'],
  ['nilgiria fuds', 'Nilgirica Foods'],
  ['everlin insa', 'India'],
];
for (const [query, expectedSub] of mustFindTop1) {
  engine.invalidateCache();
  const out = engine.search(query);
  assert.ok(out.results.length >= 1, `Expected results for "${query}"`);
  assert.ok(
    out.results[0].record.name.toLowerCase().includes(expectedSub.toLowerCase()),
    `Expected top result for "${query}" to include "${expectedSub}", got "${out.results[0].record.name}"`
  );
}

// 3. Exact precedence & deterministic tie-breaking
const exactCin = engine.search('U84883GJ2013PLC125071');
const exactName = engine.search('Indrayani Steels Limited');
const reordered = engine.search('Steels Indrayani');
assert.equal(exactCin.results[0].score, 100);
assert.equal(exactName.results[0].score, 95);
assert.equal(exactName.results[1].score, 90);
assert.ok(exactCin.results[0].score > exactName.results[0].score);
assert.ok(exactName.results[0].score > exactName.results[1].score);
assert.ok(exactName.results[1].score > reordered.results[0].score);

const rA = engine.search('arogan');
engine.invalidateCache();
const rB = engine.search('arogan');
assert.deepEqual(
  rA.results.map((x) => x.record.company_number),
  rB.results.map((x) => x.record.company_number),
  'Hybrid fuzzy ranking must be deterministic across runs'
);

// 4. Filters work seamlessly with hybrid fuzzy results
const filteredFuzzy = engine.search('aarohan groo', { state: 'Gujarat' });
assert.equal(filteredFuzzy.results.length, 1);
assert.equal(filteredFuzzy.results[0].record.company_number, 'U84883GJ2013PLC125071');

// 5. Unrelated negatives & invalid CIN produce zero false positives (and suffix-only scan stays 0)
const negatives = [
  'West Bengal',
  'Uttar Pradesh',
  'Tamil Nadu',
  'Reliance Industries Limited',
  'Relience',
  'Infosys Technologies',
  'Quantum Blockchain',
  'Limted',
  'Prvate',
  'U33701WB2020PTC143154',
  'Zzqqxxwvut Nonexistent Corp',
];
for (const neg of negatives) {
  engine.invalidateCache();
  const out = engine.search(neg);
  assert.equal(out.results.length, 0, `Expected 0 results for negative query "${neg}", got ${out.results.length}`);
}
assert.equal(engine.search('Reliance Industries Limited').candidateCount, 0, 'Suffix-only query must not pull all 600 records');

// 6. Dataset-driven typo generator regression across diverse companies
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = makeRng(424242);
const NON_CORE = new Set(['private', 'limited', 'pvt', 'ltd', 'india']);
const coreOf = (s) => s.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').split(/\s+/).filter((t) => t.length >= 3 && !NON_CORE.has(t));
const del = (w) => {
  const i = Math.floor(rng() * w.length);
  return w.length > 3 ? w.slice(0, i) + w.slice(i + 1) : w;
};
const swap = (w) => {
  const i = Math.floor(rng() * (w.length - 1));
  return w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
};
const dup = (w) => {
  const i = Math.min(w.length - 1, 1 + Math.floor(rng() * (w.length - 1)));
  return w.slice(0, i) + w[i] + w.slice(i);
};

let checked = 0;
let r1 = 0;
let r10 = 0;
const lat = [];

const sampled = records.filter((_, idx) => idx % 20 === 0); // 30 diverse companies
for (const rec of sampled) {
  const core = coreOf(rec.name);
  if (core.length < 2) continue;
  const sig = core.slice(0, 2).join(' ');
  const relevant = new Set(
    records
      .filter((r) => coreOf(r.name).join(' ').startsWith(sig) || coreOf(r.old_name || '').join(' ').startsWith(sig))
      .map((r) => r.company_number)
  );
  const queries = [
    `${swap(core[0])} ${core[1]}`,
    `${del(core[0])} ${dup(core[1])}`,
    `${core[0]} ${core[1].slice(1)}`,
    `${core[0]}${core[1]}`,
    `${core[1]} ${core[0]}`,
  ];
  for (const q of queries) {
    engine.invalidateCache();
    const t0 = performance.now();
    const out = engine.search(q);
    lat.push(performance.now() - t0);
    const rank = out.results.findIndex((x) => relevant.has(x.record.company_number));
    checked += 1;
    if (rank === 0) r1 += 1;
    if (rank >= 0 && rank < 10) r10 += 1;
  }
}

lat.sort((a, b) => a - b);
const p95 = lat[Math.min(lat.length - 1, Math.floor(0.95 * lat.length))];
assert.ok(r1 / checked >= 0.95, `Expected Recall@1 >= 95%, got ${((r1 / checked) * 100).toFixed(1)}%`);
assert.ok(r10 / checked >= 0.98, `Expected Recall@10 >= 98%, got ${((r10 / checked) * 100).toFixed(1)}%`);
assert.ok(p95 < 200, `Expected fuzzy p95 < 200ms, got ${p95.toFixed(2)}ms`);

// Suffix preceding core token must still resolve aligned queryTokens cleanly (regression test)
const suffixFirst = engine.search('Limited Indrayani Steels');
assert.ok(suffixFirst.results.length >= 2);
assert.equal(suffixFirst.results[0].rankingTier, 88, 'Exact core token set out of order should hit normalized_full_name tier 88');
assert.ok(suffixFirst.results[0].similarityBreakdown && typeof suffixFirst.results[0].hybridScore === 'number');
assert.ok(suffixFirst.telemetry && typeof suffixFirst.telemetry.editDistanceCalls === 'number');
assert.ok(suffixFirst.timings && typeof suffixFirst.timings.rankingMs === 'number');

console.log(
  `PASS test-hybrid-search (${checked} generated queries: R@1=${((r1 / checked) * 100).toFixed(1)}%, R@10=${((r10 / checked) * 100).toFixed(1)}%, p95=${p95.toFixed(2)}ms)`
);
