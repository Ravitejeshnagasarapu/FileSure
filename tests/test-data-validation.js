import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EXPECTED_FIELDS, validateDataset } from '../js/data/data-validator.js';

const raw = fs.readFileSync(new URL('../data/companies.json', import.meta.url), 'utf8');
const records = JSON.parse(raw);

const { valid, errors, warnings, report } = validateDataset(records);
assert.equal(valid, true, `Expected valid dataset, got errors: ${errors.join(', ')}`);
assert.equal(report.totalRecords, 600, 'Expected 600 records');
assert.equal(report.uniqueCinCount, 600, 'Expected 600 unique CINs');
assert.equal(report.duplicateCins.length, 0, 'Expected zero duplicate CINs');
assert.equal(report.missingFields.length, 0, 'Expected zero missing fields');
assert.equal(report.unexpectedFields.length, 0, 'Expected zero unexpected fields');
assert.equal(report.invalidDates.length, 0, 'Expected zero invalid dates');
assert.equal(report.invalidCapital.length, 0, 'Expected zero invalid capital values');
assert.equal(report.exactDuplicates.length, 0, 'Expected zero exact duplicates');

for (const rec of records) {
  assert.deepEqual(Object.keys(rec), [...EXPECTED_FIELDS]);
}

// Verify duplicate CINs are rejected
const withDup = [records[0], { ...records[1], company_number: records[0].company_number }];
const dupResult = validateDataset(withDup);
assert.equal(dupResult.valid, false);
assert.equal(dupResult.report.duplicateCins.length, 1);

console.log(`PASS test-data-validation (${report.totalRecords} records, ${report.uniqueCinCount} unique CINs, ${report.repeatedNameGroups} repeated names, ${report.populatedOldNames} with old_name, ${warnings.length} warnings)`);
