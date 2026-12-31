import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { SearchEngine } from '../js/search/search-engine.js';

const tLoadStart = performance.now();
const raw = fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8');
const records = JSON.parse(raw);
const loadMs = performance.now() - tLoadStart;

const engine = new SearchEngine(records);
const stats = engine.getStats();
const buildMs = stats.buildTimeMs;

function measure(label, query, runs = 5) {
  let total = 0;
  let lastCount = 0;
  for (let i = 0; i < runs; i += 1) {
    engine.invalidateCache();
    const res = engine.search(query);
    total += res.latencyMs;
    lastCount = res.results.length;
  }
  const avg = total / runs;
  console.log(`${label}: avg=${avg.toFixed(3)}ms, results=${lastCount}`);
  return avg;
}

console.log(`Dataset load + parse: ${loadMs.toFixed(3)}ms (${records.length} records)`);
console.log(`Index build time: ${buildMs.toFixed(3)}ms`);
console.log(`Index stats:`, JSON.stringify(stats));

const cinMs = measure('Exact CIN lookup', 'U33701WB2020PTC143155');
const exactNameMs = measure('Exact current name', 'Manthan Logistics Private Limited');
const prevNameMs = measure('Exact previous name', 'Indrayani Steels Limited');
const prefixMs = measure('Prefix search', 'Udayan Elect');
const fuzzyMs = measure('Fuzzy typo search', 'Manthan Logistcs');

const cachedRes = engine.search('Manthan Logistcs');
console.log(`Cached query lookup: ${cachedRes.latencyMs.toFixed(3)}ms (cacheHit=${cachedRes.cacheHit})`);

const mem = process.memoryUsage();
console.log(`Node heapUsed: ${(mem.heapUsed / 1024 / 1024).toFixed(2)} MB`);

if (buildMs >= 500 || cinMs >= 20 || exactNameMs >= 100 || fuzzyMs >= 200) {
  console.error('PERFORMANCE TARGET EXCEEDED');
  process.exit(1);
}
console.log('PASS test-performance');
