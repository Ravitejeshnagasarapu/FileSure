export class SearchController {
  constructor(searchEngine, options = {}) {
    this.searchEngine = searchEngine;
    this.debounceMs =
      typeof options.debounceMs === "number" ? options.debounceMs : 180;
    this.onResults =
      typeof options.onResults === "function" ? options.onResults : () => {};
    this.onPendingChange =
      typeof options.onPendingChange === "function"
        ? options.onPendingChange
        : () => {};

    this.timerId = null;
    this.queryVersion = 0;
    this.abortController = null;
    this.lastExecutedSignature = null;
    this.currentState = {
      query: "",
      state: "",
      status: "",
      onlyWithOldName: false,
      sortBy: "relevance",
      sortDir: "asc",
    };
  }

  _buildSignature(params) {
    return JSON.stringify([
      (params.query || "").trim(),
      params.state || "",
      params.status || "",
      Boolean(params.onlyWithOldName),
      params.sortBy || "relevance",
      params.sortDir || "asc",
    ]);
  }

  cancelPending() {
    if (this.timerId !== null) {
      clearTimeout(this.timerId);
      this.timerId = null;
    }
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.onPendingChange(false);
  }

  handleQueryInput(query) {
    this.currentState.query = query;
    this.cancelPending();

    if (!query || query.trim() === "") {
      this.executeNow(true, "clear");
      return;
    }

    const nextSignature = this._buildSignature(this.currentState);
    if (nextSignature === this.lastExecutedSignature) {
      return;
    }

    this.onPendingChange(true);
    const scheduledVersion = ++this.queryVersion;
    this.timerId = setTimeout(() => {
      this.timerId = null;
      if (scheduledVersion !== this.queryVersion) return;
      this.onPendingChange(false);
      this._run(scheduledVersion, "debounced");
    }, this.debounceMs);
  }

  updateOptions(partial = {}, reason = "filter") {
    this.currentState = { ...this.currentState, ...partial };
    this.executeNow(true, reason);
  }

  executeNow(force = false, reason = "immediate") {
    this.cancelPending();
    const signature = this._buildSignature(this.currentState);
    if (!force && signature === this.lastExecutedSignature) {
      return null;
    }
    const version = ++this.queryVersion;
    return this._run(version, reason);
  }

  _run(version, reason) {
    if (typeof AbortController !== "undefined") {
      this.abortController = new AbortController();
    }

    const params = { ...this.currentState };
    const signature = this._buildSignature(params);
    const resultOrPromise = this.searchEngine.search(params.query, {
      state: params.state,
      status: params.status,
      onlyWithOldName: Boolean(params.onlyWithOldName),
      sortBy: params.sortBy,
      sortDir: params.sortDir,
    });

    const finalize = (outcome) => {
      if (version !== this.queryVersion) {
        return null;
      }
      this.lastExecutedSignature = signature;
      this.onResults(outcome, params, reason);
      return outcome;
    };

    if (resultOrPromise && typeof resultOrPromise.then === "function") {
      return resultOrPromise
        .then(finalize)
        .catch(() => null);
    }

    return finalize(resultOrPromise);
  }

  destroy() {
    this.cancelPending();
  }
}
