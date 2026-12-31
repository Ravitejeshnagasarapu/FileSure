import assert from 'node:assert/strict';
import { isCinLike, isExactCinFormat, normalizeCin, normalizeCompanyName, normalizeQuery, tokenize } from '../js/search/normalizer.js';

assert.equal(normalizeCompanyName('Everline Software Pvt Ltd'), 'everline software private limited');
assert.equal(normalizeCompanyName('Everline Software Pvt. Ltd.'), 'everline software private limited');
assert.equal(normalizeCompanyName('  Manthan   Logistics,  Pvt.  Ltd! '), 'manthan logistics private limited');
assert.equal(normalizeCompanyName('Harbourly Trading Ltd.'), 'harbourly trading limited');

assert.deepEqual(tokenize(normalizeCompanyName('Girnar Trading Limited')), ['girnar', 'trading', 'limited']);

assert.equal(normalizeCin('  u33701wb2020ptc143155 '), 'u33701wb2020ptc143155');
assert.equal(isExactCinFormat('u33701wb2020ptc143155'), true);
assert.equal(isExactCinFormat('Reliance Industries'), false);
assert.equal(isCinLike('u33701wb2020ptc143155'), true);
assert.equal(isCinLike('U99999XX9999PTC999999'), true);
assert.equal(isCinLike('Manthan'), false);
assert.equal(isCinLike('Everline Software Pvt Ltd'), false);

const parsed = normalizeQuery('Everline Software Pvt. Ltd.');
assert.equal(parsed.isCin, false);
assert.equal(parsed.normalizedText, 'everline software private limited');
assert.deepEqual(parsed.coreTokens, ['everline', 'software']);

console.log('PASS test-normalizer');
