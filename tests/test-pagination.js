import assert from 'node:assert/strict';
import { buildPageList, paginate } from '../js/features/pagination.js';

const items = Array.from({ length: 600 }, (_, i) => i + 1);

const p1 = paginate(items, 1, 20);
assert.equal(p1.totalItems, 600);
assert.equal(p1.totalPages, 30);
assert.equal(p1.startItem, 1);
assert.equal(p1.endItem, 20);
assert.equal(p1.hasPrevious, false);
assert.equal(p1.hasNext, true);
assert.equal(p1.items.length, 20);

const p30 = paginate(items, 30, 20);
assert.equal(p30.startItem, 581);
assert.equal(p30.endItem, 600);
assert.equal(p30.hasPrevious, true);
assert.equal(p30.hasNext, false);

// Out-of-bounds page clamps cleanly
const clamped = paginate(items, 999, 20);
assert.equal(clamped.currentPage, 30);

const empty = paginate([], 1, 20);
assert.equal(empty.totalItems, 0);
assert.equal(empty.totalPages, 1);
assert.equal(empty.startItem, 0);
assert.equal(empty.endItem, 0);

const pages = buildPageList(15, 30);
assert.ok(pages.includes(1) && pages.includes(15) && pages.includes(30));

// Every record appears exactly once across all pages with no gaps or duplicates
const seenAcrossPages = [];
for (let p = 1; p <= 30; p += 1) {
  seenAcrossPages.push(...paginate(items, p, 20).items);
}
assert.equal(seenAcrossPages.length, 600);
assert.equal(new Set(seenAcrossPages).size, 600);

// Narrowed filtered subset clamps a previously high page back to a valid page
const narrowed = paginate(items.slice(0, 9), 15, 20);
assert.equal(narrowed.currentPage, 1);
assert.equal(narrowed.totalPages, 1);
assert.equal(narrowed.endItem, 9);

console.log('PASS test-pagination');
