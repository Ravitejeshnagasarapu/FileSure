export class InvertedIndex {
  constructor() {
    this.postings = new Map();
    this.currentLengths = [];
    this.previousLengths = [];
    this.totalDocs = 0;
    this.docsWithCurrent = 0;
    this.docsWithPrevious = 0;
    this.totalCurrentTokens = 0;
    this.totalPreviousTokens = 0;
  }

  addDocument(recordId, currentTokens, previousTokens) {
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
      if (!docEntries.has(token)) {
        docEntries.set(token, {
          recordId,
          currentPositions: [],
          previousPositions: [],
        });
      }
      docEntries.get(token).currentPositions.push(pos);
    }

    for (let pos = 0; pos < previousTokens.length; pos += 1) {
      const token = previousTokens[pos];
      if (!docEntries.has(token)) {
        docEntries.set(token, {
          recordId,
          currentPositions: [],
          previousPositions: [],
        });
      }
      docEntries.get(token).previousPositions.push(pos);
    }

    for (const [token, entry] of docEntries.entries()) {
      if (!this.postings.has(token)) {
        this.postings.set(token, []);
      }
      this.postings.get(token).push({
        recordId: entry.recordId,
        currentPositions: entry.currentPositions,
        previousPositions: entry.previousPositions,
        tfCurrent: entry.currentPositions.length,
        tfPrevious: entry.previousPositions.length,
      });
    }
  }

  getPostings(token) {
    return this.postings.get(token) || [];
  }

  hasTerm(token) {
    return this.postings.has(token);
  }

  getTerms() {
    return [...this.postings.keys()];
  }

  getDocumentFrequency(token) {
    const list = this.postings.get(token);
    return list ? list.length : 0;
  }

  computeIdf(token) {
    const df = this.getDocumentFrequency(token);
    if (df === 0 || this.totalDocs === 0) return 0;
    return Math.log(1 + (this.totalDocs - df + 0.5) / (df + 0.5));
  }

  computeBm25ForPosting(posting, token, field, k1 = 1.2, b = 0.75) {
    const idf = this.computeIdf(token);
    if (idf === 0) return 0;

    const isPrevious = field === 'previous';
    const tf = isPrevious ? posting.tfPrevious : posting.tfCurrent;
    if (tf === 0) return 0;

    const docLen = isPrevious
      ? this.previousLengths[posting.recordId] || 1
      : this.currentLengths[posting.recordId] || 1;
    const avgLen = isPrevious
      ? (this.docsWithPrevious > 0 ? this.totalPreviousTokens / this.docsWithPrevious : 1)
      : (this.docsWithCurrent > 0 ? this.totalCurrentTokens / this.docsWithCurrent : 1);

    const numerator = tf * (k1 + 1);
    const denominator = tf + k1 * (1 - b + b * (docLen / Math.max(avgLen, 1)));
    return idf * (numerator / denominator);
  }

  get size() {
    return this.postings.size;
  }

  get totalPostings() {
    let total = 0;
    for (const list of this.postings.values()) {
      total += list.length;
    }
    return total;
  }
}
