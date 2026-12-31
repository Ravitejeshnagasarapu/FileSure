import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SearchEngine } from '../js/search/search-engine.js';

const realRecords = JSON.parse(fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8'));

// 1. Verify zero silent 150-result truncation on real 600-record dataset.
const realEngine = new SearchEngine(realRecords);
const priv = realEngine.search('Private');
assert.equal(priv.totalMatches, 506, `Expected 506 matches for "Private", got ${priv.totalMatches}`);
assert.equal(priv.results.length, 506, 'Unlimited query (limit=null) must return all 506 matches, never silently cap at 150');
assert.equal(priv.totalMatchesExact, true);
assert.equal(priv.truncated, false);
assert.equal(priv.hasMore, false);
assert.equal(priv.offset, 0);
assert.equal(priv.limit, null);
assert.equal(priv.rerankedCount, 150, 'Stage B reranking stays bounded at 150 while tail preserves remaining eligible matches');
assert.equal(new Set(priv.results.map((r) => r.record.company_number)).size, 506);

const lim = realEngine.search('Limited');
assert.equal(lim.totalMatches, 600);
assert.equal(lim.results.length, 600);
assert.equal(lim.totalMatchesExact, true);
assert.equal(lim.truncated, false);

const twoChar = realEngine.search('in');
assert.ok(twoChar.totalMatches > 150, `Expected >150 matches for "in", got ${twoChar.totalMatches}`);
assert.equal(twoChar.results.length, twoChar.totalMatches, 'No silent 150 cap for 2-char prefix');

// Top-10 explicit limit reports exact totalMatches, hasMore=true, truncated=true honestly.
const privTop10 = realEngine.search('Private', { resultLimit: 10 });
assert.equal(privTop10.results.length, 10);
assert.equal(privTop10.totalMatches, 506);
assert.equal(privTop10.totalMatchesExact, true);
assert.equal(privTop10.hasMore, true);
assert.equal(privTop10.truncated, true);
assert.equal(privTop10.limit, 10);

// 2. Mandatory 5,000+ matching companies pagination test suite.
const STATES = ['Delhi', 'Gujarat', 'Karnataka', 'Kerala', 'Maharashtra'];
const STATUSES = ['Active', 'Amalgamated', 'Strike Off', 'Under Liquidation'];
const bigRecords = [];
for (let i = 0; i < 5200; i += 1) {
  const num = String(i).padStart(6, '0');
  bigRecords.push({
    company_number: `U${String(10000 + (i % 89999))}MH${1990 + (i % 35)}PTC${num}`,
    name: `Apex${String(i % 250).padStart(3, '0')} Agro Private Limited`,
    old_name: i % 10 === 0 ? `Former${String(i % 100).padStart(3, '0')} Traders Limited` : '',
    state: STATES[i % STATES.length],
    incorporated: `${1990 + (i % 35)}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`,
    status: STATUSES[i % STATUSES.length],
    paid_up_capital_inr: (10 + (i % 90)) * 100000,
  });
}
const bigEngine = new SearchEngine(bigRecords);

// > 150 and > 1,000 matches: full search with limit=null returns all 5,200!
const allAgro = bigEngine.search('Agro');
assert.equal(allAgro.totalMatches, 5200);
assert.equal(allAgro.totalMatchesExact, true);
assert.equal(allAgro.results.length, 5200);
assert.equal(allAgro.truncated, false);
assert.equal(new Set(allAgro.results.map((r) => r.record.company_number)).size, 5200);

// First, middle, last pages + complete pagination with zero duplicates or missing CINs.
const pageSize = 200;
const seenBrowse = new Set();
const totalPages = Math.ceil(5200 / pageSize);
for (let p = 0; p < totalPages; p += 1) {
  const page = bigEngine.search('', { offset: p * pageSize, limit: pageSize });
  assert.equal(page.totalMatches, 5200);
  assert.equal(page.totalMatchesExact, true);
  assert.equal(page.offset, p * pageSize);
  assert.equal(page.limit, pageSize);
  assert.equal(page.hasMore, p < totalPages - 1);
  assert.equal(page.truncated, false);
  for (const item of page.results) {
    assert.ok(!seenBrowse.has(item.record.company_number), `Duplicate CIN on browse page ${p}`);
    seenBrowse.add(item.record.company_number);
  }
}
assert.equal(seenBrowse.size, 5200, 'Every eligible CIN must appear across browse pages');

// Complete relevance pagination across 5,200 matches (crossing both rerankBudget=150 and candidateBudget=1000).
const seenAgro = new Set();
const agroPageSize = 100;
for (let off = 0; off < 5200; off += agroPageSize) {
  const page = bigEngine.search('Agro', { offset: off, limit: agroPageSize });
  assert.equal(page.totalMatches, 5200);
  assert.equal(page.totalMatchesExact, true);
  assert.equal(page.offset, off);
  assert.equal(page.hasMore, off + agroPageSize < 5200);
  for (const item of page.results) {
    assert.ok(!seenAgro.has(item.record.company_number), `Duplicate CIN at offset ${off}: ${item.record.company_number}`);
    seenAgro.add(item.record.company_number);
  }
}
assert.equal(seenAgro.size, 5200, 'Zero missing CINs across relevance pagination past 150 and 1,000');

// Non-relevance sorting (name_asc, cin_asc, state_asc, status_asc) covers ALL 5,200 eligible records.
for (const sortBy of ['name_asc', 'cin_asc', 'state_asc', 'status_asc']) {
  const s = bigEngine.search('Agro', { sortBy });
  assert.equal(s.totalMatches, 5200, `${sortBy} must cover complete eligible set`);
  assert.equal(s.results.length, 5200);
  assert.equal(s.totalMatchesExact, true);
  assert.equal(s.truncated, false);
}
const cinSorted = bigEngine.search('Agro', { sortBy: 'cin_asc' }).results;
for (let i = 1; i < cinSorted.length; i += 1) {
  assert.ok(cinSorted[i - 1].record.company_number < cinSorted[i].record.company_number);
}
const stateSorted = bigEngine.search('Agro', { sortBy: 'state_asc' }).results;
assert.equal(stateSorted[0].record.state, 'Delhi');
assert.equal(stateSorted[stateSorted.length - 1].record.state, 'Maharashtra');
const statusSorted = bigEngine.search('Agro', { sortBy: 'status_asc' }).results;
assert.equal(statusSorted[0].record.status, 'Active');
assert.equal(statusSorted[statusSorted.length - 1].record.status, 'Under Liquidation');

// Filter changes after pagination keep counts exact (no candidateBudget/rerankBudget starvation).
const gujAgro = bigEngine.search('Agro', { state: 'Gujarat' });
assert.equal(gujAgro.totalMatches, 1040);
assert.equal(gujAgro.results.length, 1040);
assert.equal(gujAgro.totalMatchesExact, true);
assert.ok(gujAgro.results.every((r) => r.record.state === 'Gujarat'));

// Stable ordering across repeated uncached searches.
const rep1 = bigEngine.search('Agro', { offset: 140, limit: 40 });
bigEngine.invalidateCache();
const rep2 = bigEngine.search('Agro', { offset: 140, limit: 40 });
assert.deepEqual(
  rep1.results.map((r) => r.record.company_number),
  rep2.results.map((r) => r.record.company_number)
);

// Different offset must not hit the same cache entry.
const off0 = bigEngine.search('Agro', { offset: 0, limit: 20 });
const off20 = bigEngine.search('Agro', { offset: 20, limit: 20 });
assert.equal(off20.cacheHit, false);
assert.notEqual(off0.results[0].record.company_number, off20.results[0].record.company_number);

// Cache invalidation after dataset replacement.
bigEngine.setDataset(bigRecords.slice(0, 50));
const afterReplace = bigEngine.search('Agro');
assert.equal(afterReplace.totalMatches, 50);
assert.equal(afterReplace.results.length, 50);
assert.equal(afterReplace.cacheHit, false);

// 3. Exact entity ranking hierarchy (exact current seq > exact prev seq > reordered; IDF distinctive weighting).
const hierarchyDataset = [
  {
    company_number: 'U10001MH2020PTC000001',
    name: 'Nova India Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Active',
    paid_up_capital_inr: 100000,
  },
  {
    company_number: 'U10002MH2020PTC000002',
    name: 'Alpha India Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Active',
    paid_up_capital_inr: 100000,
  },
  {
    company_number: 'U10003MH2020PTC000003',
    name: 'Delta Beta Private Limited',
    old_name: 'Gamma Omega Limited',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Active',
    paid_up_capital_inr: 100000,
  },
  {
    company_number: 'U10004MH2020PTC000004',
    name: 'Omega Gamma Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Active',
    paid_up_capital_inr: 100000,
  },
  {
    company_number: 'U10005MH2020PTC000005',
    name: 'Gamma Omega India Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Active',
    paid_up_capital_inr: 100000,
  },
  {
    company_number: 'U10006MH2020PTC000006',
    name: 'Gamma Omega Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Active',
    paid_up_capital_inr: 100000,
  },
  {
    company_number: 'U10007MH2020PTC000007',
    name: 'Zeta India Private Limited',
    old_name: '',
    state: 'Maharashtra',
    incorporated: '2020-01-01',
    status: 'Active',
    paid_up_capital_inr: 100000,
  },
];
const hEngine = new SearchEngine(hierarchyDataset);
// Exact current (95) > exact previous (90) > normalized full token set (88) ordered: current seq (2) > prev seq (1) > reordered (0) > prefix/token
const hRes = hEngine.search('Gamma Omega');
assert.equal(hRes.results[0].record.company_number, 'U10006MH2020PTC000006', 'Exact current core sequence first');
assert.equal(hRes.results[0].exactSequencePriority, 2);
assert.equal(hRes.results[1].record.company_number, 'U10003MH2020PTC000003', 'Exact previous core sequence second');
assert.equal(hRes.results[1].exactSequencePriority, 1);
assert.equal(hRes.results[2].record.company_number, 'U10004MH2020PTC000004', 'Reordered full core set third');
assert.equal(hRes.results[2].exactSequencePriority, 0);

// Exact previous name outranks approximate current-name matches.
const prevExact = hEngine.search('Gamma Omega Limited');
const prevHit = prevExact.results.find((r) => r.record.company_number === 'U10003MH2020PTC000003');
assert.equal(prevHit.score, 90);
assert.ok(prevHit.score > 88);

// Exact distinctive-token IDF check: rare "Nova" outweighs frequent "India".
const idfRes = hEngine.search('Nova India');
assert.equal(idfRes.results[0].record.company_number, 'U10001MH2020PTC000001');
assert.ok(idfRes.results[0].distinctiveCoverage >= 0.99);

console.log('PASS test-pagination-and-contract.js');
