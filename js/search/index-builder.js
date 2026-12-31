import { CinIndex } from './cin-index.js';
import { InvertedIndex } from './inverted-index.js';
import { PrefixIndex } from './prefix-index.js';
import { FuzzyIndex } from './fuzzy-search.js';
import { NgramIndex } from './ngram-index.js';
import { consonantSkeleton, phoneticCode } from './phonetic.js';
import { NON_FUZZY_SUFFIXES, normalizeCompanyName, tokenize } from './normalizer.js';

function getNow() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function packIdMap(tempMap) {
  const packed = new Map();
  for (const [key, list] of tempMap.entries()) {
    packed.set(key, list.length === 1 ? list[0] : Int32Array.from(list));
  }
  tempMap.clear();
  return packed;
}

// Bit flags in suffixFlags Uint8Array avoid scanning massive "private"/"limited" posting lists.
export const SUFFIX_FLAG_CUR_PRIVATE = 1;
export const SUFFIX_FLAG_CUR_LIMITED = 2;
export const SUFFIX_FLAG_PREV_PRIVATE = 4;
export const SUFFIX_FLAG_PREV_LIMITED = 8;

export function buildSearchIndexes(records) {
  const start = getNow();
  const count = records.length;

  const cinIndex = new CinIndex();
  const currentNameBuckets = new Map();
  const previousNameBuckets = new Map();
  const invertedIndex = new InvertedIndex();
  const prefixIndex = new PrefixIndex(2, 14);
  const fuzzyIndex = new FuzzyIndex();
  const ngramIndex = new NgramIndex();

  // Secondary filter indexes avoid scanning all N companies for state/status/old_name filters.
  const stateBuckets = new Map();
  const statusBuckets = new Map();
  const oldNameMask = new Uint8Array(count);
  const suffixFlags = new Uint8Array(count);

  const precomputed = new Array(count);
  const curCoreLists = new Array(count);
  const prevCoreLists = new Array(count);
  const displayPreviousMap = new Map();
  let populatedOldNames = 0;
  let totalCurCoreIds = 0;
  let totalPrevCoreIds = 0;

  for (let recordId = 0; recordId < count; recordId += 1) {
    const record = records[recordId];
    const normalizedName = normalizeCompanyName(record.name);
    const normalizedOldName = record.old_name ? normalizeCompanyName(record.old_name) : '';

    const currentTokens = tokenize(normalizedName);
    const previousTokens = normalizedOldName ? tokenize(normalizedOldName) : [];

    let flags = 0;
    const curCoreUnique = [];
    for (let i = 0; i < currentTokens.length; i += 1) {
      const t = currentTokens[i];
      if (t === 'private') flags |= SUFFIX_FLAG_CUR_PRIVATE;
      else if (t === 'limited') flags |= SUFFIX_FLAG_CUR_LIMITED;
      else if (!curCoreUnique.includes(t)) curCoreUnique.push(t);
    }

    const prevCoreUnique = [];
    for (let i = 0; i < previousTokens.length; i += 1) {
      const t = previousTokens[i];
      if (t === 'private') flags |= SUFFIX_FLAG_PREV_PRIVATE;
      else if (t === 'limited') flags |= SUFFIX_FLAG_PREV_LIMITED;
      else if (!prevCoreUnique.includes(t)) prevCoreUnique.push(t);
    }

    suffixFlags[recordId] = flags;
    curCoreLists[recordId] = curCoreUnique;
    prevCoreLists[recordId] = prevCoreUnique;
    totalCurCoreIds += curCoreUnique.length;
    totalPrevCoreIds += prevCoreUnique.length;

    precomputed[recordId] = {
      recordId,
      record,
      normalizedName,
      normalizedOldName,
      currentLength: currentTokens.length,
      previousLength: previousTokens.length,
      currentCoreCount: curCoreUnique.length,
      previousCoreCount: prevCoreUnique.length,
    };

    if (record.state) {
      let sb = stateBuckets.get(record.state);
      if (!sb) {
        sb = [];
        stateBuckets.set(record.state, sb);
      }
      sb.push(recordId);
    }

    if (record.status) {
      let ub = statusBuckets.get(record.status);
      if (!ub) {
        ub = [];
        statusBuckets.set(record.status, ub);
      }
      ub.push(recordId);
    }

    cinIndex.add(recordId, record);

    if (normalizedName) {
      let list = currentNameBuckets.get(normalizedName);
      if (!list) {
        list = [];
        currentNameBuckets.set(normalizedName, list);
      }
      list.push(recordId);
    }

    if (normalizedOldName) {
      populatedOldNames += 1;
      oldNameMask[recordId] = 1;
      let list = previousNameBuckets.get(normalizedOldName);
      if (!list) {
        list = [];
        previousNameBuckets.set(normalizedOldName, list);
      }
      list.push(recordId);

      if (!displayPreviousMap.has(normalizedOldName)) {
        displayPreviousMap.set(normalizedOldName, {
          text: record.old_name,
          normalized: normalizedOldName,
        });
      }
    }

    invertedIndex.addDocument(recordId, currentTokens, previousTokens);
  }

  // Pack posting lists into typed Int32Arrays and release temporary build arrays.
  invertedIndex.compact();

  // Pack flat per-document core token IDs (~1-2 MB at N=100k instead of ~30+ MB of JS Sets).
  const currentCoreOffsets = new Int32Array(count + 1);
  const currentCoreTokenIds = new Int32Array(totalCurCoreIds);
  const previousCoreOffsets = new Int32Array(count + 1);
  const previousCoreTokenIds = new Int32Array(totalPrevCoreIds);

  let curCursor = 0;
  let prevCursor = 0;
  for (let recordId = 0; recordId < count; recordId += 1) {
    currentCoreOffsets[recordId] = curCursor;
    const cList = curCoreLists[recordId];
    for (let i = 0; i < cList.length; i += 1) {
      currentCoreTokenIds[curCursor++] = invertedIndex.getTokenId(cList[i]);
    }
    curCoreLists[recordId] = null;

    previousCoreOffsets[recordId] = prevCursor;
    const pList = prevCoreLists[recordId];
    for (let i = 0; i < pList.length; i += 1) {
      previousCoreTokenIds[prevCursor++] = invertedIndex.getTokenId(pList[i]);
    }
    prevCoreLists[recordId] = null;
  }
  currentCoreOffsets[count] = curCursor;
  previousCoreOffsets[count] = prevCursor;

  const currentNameIndex = packIdMap(currentNameBuckets);
  const previousNameIndex = packIdMap(previousNameBuckets);

  const stateIndex = new Map();
  for (const [k, arr] of stateBuckets.entries()) stateIndex.set(k, Int32Array.from(arr));
  stateBuckets.clear();

  const statusIndex = new Map();
  for (const [k, arr] of statusBuckets.entries()) statusIndex.set(k, Int32Array.from(arr));
  statusBuckets.clear();

  const vocabulary = invertedIndex.getTerms();
  prefixIndex.build(vocabulary);
  fuzzyIndex.build(vocabulary);
  ngramIndex.build(vocabulary);

  const tokenMeta = new Map();
  for (const term of vocabulary) {
    if (NON_FUZZY_SUFFIXES.has(term)) continue;
    const ng = ngramIndex.getTokenNgrams(term);
    tokenMeta.set(term, {
      term,
      bigrams: ng ? ng.bigrams : null,
      trigrams: ng ? ng.trigrams : null,
      phonetic: phoneticCode(term),
      skeleton: consonantSkeleton(term),
    });
  }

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
    ngramIndex,
    stateIndex,
    statusIndex,
    oldNameMask,
    suffixFlags,
    currentCoreOffsets,
    currentCoreTokenIds,
    previousCoreOffsets,
    previousCoreTokenIds,
    tokenMeta,
    displayNames: {
      previous: [...displayPreviousMap.values()],
    },
    stats: {
      recordCount: count,
      uniqueCinCount: cinIndex.size,
      uniqueCurrentNames: currentNameIndex.size,
      uniquePreviousNames: previousNameIndex.size,
      populatedOldNames,
      uniqueTokens: invertedIndex.size,
      totalPostings: invertedIndex.totalPostings,
      prefixEntries: prefixIndex.size,
      prefixPostings: prefixIndex.postingCount,
      fuzzyTerms: fuzzyIndex.termCount,
      fuzzyDeleteEntries: fuzzyIndex.deleteEntryCount,
      fuzzyDeletePostings: fuzzyIndex.deletePostingCount,
      ngramBigramEntries: ngramIndex.bigramCount,
      ngramBigramPostings: ngramIndex.bigramPostingCount,
      ngramTrigramEntries: ngramIndex.trigramCount,
      ngramTrigramPostings: ngramIndex.trigramPostingCount,
      stateBuckets: stateIndex.size,
      statusBuckets: statusIndex.size,
      buildTimeMs,
    },
  };
}
