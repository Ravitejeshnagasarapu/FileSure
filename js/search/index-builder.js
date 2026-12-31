import { CinIndex } from './cin-index.js';
import { InvertedIndex } from './inverted-index.js';
import { PrefixIndex } from './prefix-index.js';
import { FuzzyIndex } from './fuzzy-search.js';
import { normalizeCin, normalizeCompanyName, tokenize } from './normalizer.js';

function getNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function buildSearchIndexes(records) {
  const start = getNow();

  const cinIndex = new CinIndex();
  const currentNameIndex = new Map();
  const previousNameIndex = new Map();
  const invertedIndex = new InvertedIndex();
  const prefixIndex = new PrefixIndex(2, 14);
  const fuzzyIndex = new FuzzyIndex();

  const precomputed = new Array(records.length);
  const uniqueDisplayCurrent = new Map();
  const uniqueDisplayPrevious = new Map();
  let populatedOldNames = 0;

  for (let recordId = 0; recordId < records.length; recordId += 1) {
    const record = records[recordId];
    const normalizedCin = normalizeCin(record.company_number);
    const normalizedName = normalizeCompanyName(record.name);
    const normalizedOldName = record.old_name ? normalizeCompanyName(record.old_name) : '';

    const currentTokens = tokenize(normalizedName);
    const previousTokens = normalizedOldName ? tokenize(normalizedOldName) : [];

    precomputed[recordId] = {
      recordId,
      record,
      normalizedCin,
      normalizedName,
      normalizedOldName,
      currentTokens,
      previousTokens,
    };

    cinIndex.add(recordId, record);

    if (normalizedName) {
      if (!currentNameIndex.has(normalizedName)) {
        currentNameIndex.set(normalizedName, []);
      }
      currentNameIndex.get(normalizedName).push(recordId);

      const currentDisplay = uniqueDisplayCurrent.get(normalizedName);
      if (currentDisplay) {
        currentDisplay.count += 1;
      } else {
        uniqueDisplayCurrent.set(normalizedName, {
          text: record.name,
          normalized: normalizedName,
          source: 'name',
          count: 1,
        });
      }
    }

    if (normalizedOldName) {
      populatedOldNames += 1;
      if (!previousNameIndex.has(normalizedOldName)) {
        previousNameIndex.set(normalizedOldName, []);
      }
      previousNameIndex.get(normalizedOldName).push(recordId);

      const prevDisplay = uniqueDisplayPrevious.get(normalizedOldName);
      if (prevDisplay) {
        prevDisplay.count += 1;
      } else {
        uniqueDisplayPrevious.set(normalizedOldName, {
          text: record.old_name,
          normalized: normalizedOldName,
          source: 'old_name',
          count: 1,
        });
      }
    }

    invertedIndex.addDocument(recordId, currentTokens, previousTokens);
  }

  const vocabulary = invertedIndex.getTerms();
  prefixIndex.build(vocabulary);
  fuzzyIndex.build(vocabulary);

  const buildTimeMs = Number((getNow() - start).toFixed(2));

  return {
    records,
    precomputed,
    cinIndex,
    currentNameIndex,
    previousNameIndex,
    invertedIndex,
    prefixIndex,
    fuzzyIndex,
    displayNames: {
      current: [...uniqueDisplayCurrent.values()],
      previous: [...uniqueDisplayPrevious.values()],
    },
    stats: {
      recordCount: records.length,
      uniqueCinCount: cinIndex.size,
      uniqueCurrentNames: currentNameIndex.size,
      uniquePreviousNames: previousNameIndex.size,
      populatedOldNames,
      uniqueTokens: invertedIndex.size,
      totalPostings: invertedIndex.totalPostings,
      prefixEntries: prefixIndex.size,
      fuzzyTerms: fuzzyIndex.termCount,
      fuzzyDeleteEntries: fuzzyIndex.deleteEntryCount,
      buildTimeMs,
    },
  };
}
