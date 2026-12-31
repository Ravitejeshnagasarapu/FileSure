// Compact positional inverted index storing integer company IDs and typed arrays.
// Call compact() once after indexing completes to release temporary JS arrays and objects.
export class InvertedIndex {
  constructor() {
    this.tokenToId = new Map();
    this.idToToken = [];
    this._buildBuckets = [];
    this.compactLists = null;

    this.currentLengths = [];
    this.previousLengths = [];
    this.totalDocs = 0;
    this.docsWithCurrent = 0;
    this.docsWithPrevious = 0;
    this.totalCurrentTokens = 0;
    this.totalPreviousTokens = 0;
    this._totalPostings = 0;
  }

  _ensureTokenId(token) {
    let id = this.tokenToId.get(token);
    if (id === undefined) {
      id = this.idToToken.length;
      this.tokenToId.set(token, id);
      this.idToToken.push(token);
      this._buildBuckets.push({
        companyIds: [],
        tfCurrent: [],
        tfPrevious: [],
        firstPosCurrent: [],
        firstPosPrevious: [],
      });
    }
    return id;
  }

  addDocument(recordId, currentTokens, previousTokens) {
    this.compactLists = null;
    this.totalDocs += 1;
    this.currentLengths[recordId] = currentTokens.length;
    this.previousLengths[recordId] = previousTokens.length;

    if (currentTokens.length > 0) {
      this.docsWithCurrent += 1;
      this.totalCurrentTokens += currentTokens.length;
    }
    if (previousTokens.length > 0) {
      this.docsWithPrevious += 1;
      this.totalPreviousTokens += previousTokens.length;
    }

    const docEntries = new Map();

    for (let pos = 0; pos < currentTokens.length; pos += 1) {
      const token = currentTokens[pos];
      let entry = docEntries.get(token);
      if (!entry) {
        entry = { tfC: 0, tfP: 0, firstC: pos, firstP: -1 };
        docEntries.set(token, entry);
      } else if (entry.firstC === -1) {
        entry.firstC = pos;
      }
      entry.tfC += 1;
    }

    for (let pos = 0; pos < previousTokens.length; pos += 1) {
      const token = previousTokens[pos];
      let entry = docEntries.get(token);
      if (!entry) {
        entry = { tfC: 0, tfP: 0, firstC: -1, firstP: pos };
        docEntries.set(token, entry);
      } else if (entry.firstP === -1) {
        entry.firstP = pos;
      }
      entry.tfP += 1;
    }

    for (const [token, entry] of docEntries.entries()) {
      const tokenId = this._ensureTokenId(token);
      const bucket = this._buildBuckets[tokenId];
      bucket.companyIds.push(recordId);
      bucket.tfCurrent.push(entry.tfC > 255 ? 255 : entry.tfC);
      bucket.tfPrevious.push(entry.tfP > 255 ? 255 : entry.tfP);
      bucket.firstPosCurrent.push(entry.firstC > 32767 ? 32767 : entry.firstC);
      bucket.firstPosPrevious.push(entry.firstP > 32767 ? 32767 : entry.firstP);
      this._totalPostings += 1;
    }
  }

  compact() {
    const count = this.idToToken.length;
    const lists = new Array(count);
    for (let id = 0; id < count; id += 1) {
      const b = this._buildBuckets[id];
      lists[id] = {
        tokenId: id,
        token: this.idToToken[id],
        documentFrequency: b.companyIds.length,
        companyIds: Int32Array.from(b.companyIds),
        tfCurrent: Uint8Array.from(b.tfCurrent),
        tfPrevious: Uint8Array.from(b.tfPrevious),
        firstPosCurrent: Int16Array.from(b.firstPosCurrent),
        firstPosPrevious: Int16Array.from(b.firstPosPrevious),
      };
    }
    this.compactLists = lists;
    this._buildBuckets = null;
    this.currentLengths = Uint16Array.from(this.currentLengths);
    this.previousLengths = Uint16Array.from(this.previousLengths);
  }

  getTokenId(token) {
    const id = this.tokenToId.get(token);
    return id === undefined ? -1 : id;
  }

  getCompactPostings(token) {
    const id = this.tokenToId.get(token);
    if (id === undefined) return null;
    if (this.compactLists) return this.compactLists[id];
    const b = this._buildBuckets[id];
    return {
      tokenId: id,
      token,
      documentFrequency: b.companyIds.length,
      companyIds: b.companyIds,
      tfCurrent: b.tfCurrent,
      tfPrevious: b.tfPrevious,
      firstPosCurrent: b.firstPosCurrent,
      firstPosPrevious: b.firstPosPrevious,
    };
  }

  getPostingSummary(token) {
    const p = this.getCompactPostings(token);
    if (!p) return null;
    return {
      token: p.token,
      documentFrequency: p.documentFrequency,
      companyIds: p.companyIds,
    };
  }

  // Backward-compatible object-materializing accessor for legacy callers/tests.
  getPostings(token) {
    const compact = this.getCompactPostings(token);
    if (!compact) return [];
    const len = compact.documentFrequency;
    const out = new Array(len);
    for (let i = 0; i < len; i += 1) {
      const fc = compact.firstPosCurrent[i];
      const fp = compact.firstPosPrevious[i];
      out[i] = {
        recordId: compact.companyIds[i],
        currentPositions: fc >= 0 ? [fc] : [],
        previousPositions: fp >= 0 ? [fp] : [],
        tfCurrent: compact.tfCurrent[i],
        tfPrevious: compact.tfPrevious[i],
      };
    }
    return out;
  }

  hasTerm(token) {
    return this.tokenToId.has(token);
  }

  getTerms() {
    return this.idToToken.slice();
  }

  getDocumentFrequency(token) {
    const id = this.tokenToId.get(token);
    if (id === undefined) return 0;
    if (this.compactLists) return this.compactLists[id].documentFrequency;
    return this._buildBuckets[id].companyIds.length;
  }

  computeIdf(token) {
    const df = this.getDocumentFrequency(token);
    if (df === 0 || this.totalDocs === 0) return 0;
    return Math.log(1 + (this.totalDocs - df + 0.5) / (df + 0.5));
  }

  computeBm25ForCompact(recordId, tf, idf, field, k1 = 1.2, b = 0.75) {
    if (idf === 0 || tf === 0) return 0;
    const isPrevious = field === 'previous';
    const docLen = isPrevious ? (this.previousLengths[recordId] || 1) : (this.currentLengths[recordId] || 1);
    const avgLen = isPrevious
      ? (this.docsWithPrevious > 0 ? this.totalPreviousTokens / this.docsWithPrevious : 1)
      : (this.docsWithCurrent > 0 ? this.totalCurrentTokens / this.docsWithCurrent : 1);
    const numerator = tf * (k1 + 1);
    const denominator = tf + k1 * (1 - b + b * (docLen / Math.max(avgLen, 1)));
    return idf * (numerator / denominator);
  }

  computeBm25ForPosting(posting, token, field, k1 = 1.2, b = 0.75) {
    const tf = field === 'previous' ? posting.tfPrevious : posting.tfCurrent;
    return this.computeBm25ForCompact(posting.recordId, tf, this.computeIdf(token), field, k1, b);
  }

  get size() {
    return this.idToToken.length;
  }

  get totalPostings() {
    return this._totalPostings;
  }
}
