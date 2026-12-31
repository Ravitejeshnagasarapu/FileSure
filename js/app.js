import { isCinLike } from "./search/normalizer.js";
import { SearchController } from "./search/search-controller.js";
import { countActiveFilters } from "./features/filters.js";
import { DEFAULT_PAGE_SIZE, paginate } from "./features/pagination.js";
import { NotificationManager } from "./ui/notifications.js";
import {
  renderEmptyState,
  renderErrorState,
  renderLoadingState,
} from "./ui/loading-states.js";
import {
  populateSelectOptions,
  renderActiveFilterChips,
  renderPagination,
  renderQuickTabs,
  renderResultSummary,
  renderResultsTable,
  renderSearchEmpty,
  renderSearchHint,
  renderSuggestions,
} from "./ui/renderer.js";
import { bindAppEvents } from "./ui/events.js";
import { initScrollEffects } from "./ui/scroll-effects.js";
import { initSignalParticles } from "./ui/signal-particles.js";
import { installSvgContextGuard } from "./ui/svg-context-guard.js";
import {
  DEFAULT_SEARCH_SUGGESTIONS,
  renderTrySearchingBar,
} from "./ui/search-suggestions.js";

class WorkerSearchClient {
  constructor(workerUrl) {
    this.worker = new Worker(workerUrl);
    this.seq = 0;
    this.pending = new Map();
    this.worker.addEventListener("message", (event) => {
      const data = event.data || {};
      const entry = this.pending.get(data.id);
      if (!entry) return;
      this.pending.delete(data.id);
      if (data.ok) {
        entry.resolve(data.payload);
      } else {
        entry.reject(new Error(data.error || "Worker request failed."));
      }
    });
    this.worker.addEventListener("error", (event) => {
      const err = new Error(event.message || "Search worker crashed.");
      for (const entry of this.pending.values()) {
        entry.reject(err);
      }
      this.pending.clear();
    });
  }

  _send(type, payload) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, type, payload });
    });
  }

  init(url) {
    return this._send("init", { url });
  }

  search(query, options) {
    return this._send("search", { query, options });
  }

  getSuggestions(query, limit = 6) {
    return this._send("suggest", { query, limit });
  }

  destroy() {
    for (const entry of this.pending.values()) {
      entry.reject(new Error("Search worker terminated."));
    }
    this.pending.clear();
    this.worker.terminate();
  }
}

function getElements() {
  return {
    particleCanvas: document.getElementById("particle-canvas"),
    siteHeader: document.getElementById("site-header"),
    quickTabsContainer: document.getElementById("quick-tabs"),
    scopeSwitchBar: document.querySelector(".scope-switch-bar"),
    scopeIndicator: document.getElementById("scope-indicator"),
    scopeTabs: [...document.querySelectorAll("[data-scope]")],
    dockActionBtns: [...document.querySelectorAll("[data-dock-action]")],
    footerActionBtns: [...document.querySelectorAll("[data-footer-action]")],
    footerStatusBtns: [...document.querySelectorAll("[data-footer-status]")],
    footerQueryBtns: [...document.querySelectorAll("[data-footer-query]")],
    searchForm: document.getElementById("search-form"),
    searchInput: document.getElementById("search-input"),
    searchPending: document.getElementById("search-pending"),
    clearInputBtn: document.getElementById("clear-input-btn"),
    searchSubmitBtn: document.getElementById("search-submit-btn"),
    suggestionsDropdown: document.getElementById("suggestions-dropdown"),
    trySearchingBar: document.getElementById("try-searching-bar"),
    stateFilter: document.getElementById("state-filter"),
    statusFilter: document.getElementById("status-filter"),
    sortSelect: document.getElementById("sort-select"),
    clearFiltersBtn: document.getElementById("clear-filters-btn"),
    activeFiltersBar: document.getElementById("active-filters-bar"),
    summaryFigure: document.getElementById("summary-figure"),
    summaryText: document.getElementById("summary-text"),
    summaryRange: document.getElementById("summary-range"),
    matchPill: document.getElementById("match-pill"),
    latencyText: document.getElementById("latency-text"),
    correctionNotice: document.getElementById("correction-notice"),
    resultsToolbar: document.getElementById("results-toolbar"),
    resultsContainer: document.getElementById("results-container"),
    paginationContainer: document.getElementById("pagination-container"),
    themeToggleTooltip: document.getElementById("theme-toggle-tooltip"),
    drawerOverlay: document.getElementById("company-drawer-overlay"),
    drawerPanel: document.getElementById("company-drawer"),
    drawerCloseBtn: document.getElementById("company-drawer-close"),
    drawerContent: document.getElementById("company-drawer-content"),
    toastContainer: document.getElementById("toast-container"),
  };
}

class FileSureApp {
  constructor() {
    this.elements = getElements();
    this.quickTabs = [];
    this.searchBackend = null;
    this.searchController = null;
    this.currentPage = 1;
    this.lastOutcome = null;
    this.lastParams = {
      query: "",
      state: "",
      status: "",
      onlyWithOldName: false,
      sortBy: "relevance",
      sortDir: "asc",
    };
    this.lastFilterSignature = "";
    this.suggestions = [];
    this.activeSuggestionIndex = -1;
    this.suggestVersion = 0;
    this.blurTimer = null;
    this.cleanupEvents = null;
    this.scrollEffects = null;
    this.signalParticles = null;
    this.defaultTitle = document.title;
    const descEl =
      typeof document.querySelector === "function"
        ? document.querySelector('meta[name="description"]')
        : null;
    this.metaDescriptionEl = descEl;
    this.defaultDescription = descEl ? descEl.getAttribute("content") || "" : "";

    this.notifications = new NotificationManager(this.elements.toastContainer);
    this.customSelects = [];
    this._customSelectMod = null;
    this._customSelectPromise = null;
    this._customSelectIdleId = null;
    this._customSelectTimer = null;
    this.drawer = null;
    this._drawerPromise = null;
    this._drawerCssPromise = null;
    this._drawerOpenSeq = 0;
    this._lastScopeKey = "all";
    this._directoryInView = false;
    this._directoryObserver = null;
    this._scrollY = 0;
    this._headerScrolled = false;
    this._scrollRaf = null;

    this._onThemeChange = (event) => this._syncThemeTooltip(event.detail);
    this._onResize = () => {
      if (
        this.elements.scopeSwitchBar &&
        this.elements.scopeSwitchBar.dataset.indicatorReady === "true"
      ) {
        this._syncScopeIndicator();
      }
    };
    this._onScopeBarIntent = () => this._syncScopeIndicator();
    this._onPageShow = (event) => {
      if (!event.persisted) return;
      this._syncThemeTooltip();
      if (
        this.elements.scopeSwitchBar &&
        this.elements.scopeSwitchBar.dataset.indicatorReady === "true"
      ) {
        this._syncScopeIndicator();
      }
      this._syncDockNav(this.lastParams);
      if (
        this.signalParticles &&
        !this.isDrawerOpen &&
        typeof this.signalParticles.resume === "function"
      ) {
        this.signalParticles.resume();
      }
    };
  }

  get isDrawerOpen() {
    return Boolean(this.drawer && this.drawer.isOpen);
  }

  _ensureDrawerCss() {
    if (this._drawerCssPromise) return this._drawerCssPromise;
    const cssMeta = this._resolveMetaUrl("filesure-drawer-css");
    const cssUrl = cssMeta
      ? new URL(cssMeta, window.location.href).href
      : new URL("./css/drawer.css", window.location.href).href;

    const existing =
      typeof document.querySelector === "function"
        ? document.querySelector('link[data-filesure-drawer-css="true"]')
        : null;
    if (existing) {
      this._drawerCssPromise = Promise.resolve();
      return this._drawerCssPromise;
    }

    this._drawerCssPromise = new Promise((resolve) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = cssUrl;
      link.dataset.filesureDrawerCss = "true";
      link.addEventListener("load", () => resolve(), { once: true });
      link.addEventListener("error", () => resolve(), { once: true });
      document.head.appendChild(link);
    });
    return this._drawerCssPromise;
  }

  _ensureDrawer() {
    if (this.drawer) return Promise.resolve(this.drawer);
    if (this._drawerPromise) return this._drawerPromise;

    const jsMeta = this._resolveMetaUrl("filesure-drawer-js");
    const jsUrl = jsMeta
      ? new URL(jsMeta, window.location.href).href
      : "./features/company-drawer.js";

    this._drawerPromise = Promise.all([
      this._ensureDrawerCss(),
      import(jsUrl),
    ])
      .then(([, mod]) => {
        const drawer = new mod.CompanyDrawer({
          overlay: this.elements.drawerOverlay,
          panel: this.elements.drawerPanel,
          closeButton: this.elements.drawerCloseBtn,
          contentContainer: this.elements.drawerContent,
          onCopyCin: (cin, ok) => {
            if (ok) {
              this.notifications.show(
                `Copied CIN ${cin} to clipboard.`,
                "success",
              );
            } else {
              this.notifications.show(
                "Unable to copy CIN automatically.",
                "error",
              );
            }
          },
          onOpenChange: (isOpen, record) => {
            if (this.signalParticles) {
              if (isOpen && typeof this.signalParticles.pause === "function") {
                this.signalParticles.pause();
              } else if (
                !isOpen &&
                typeof this.signalParticles.resume === "function"
              ) {
                this.signalParticles.resume();
              }
            }
            this._syncDocumentMetadata(isOpen ? record : null);
          },
        });
        drawer.init();
        this.drawer = drawer;
        return drawer;
      })
      .catch((error) => {
        this._drawerPromise = null;
        throw error;
      });
    return this._drawerPromise;
  }

  async _openDrawer(entry, trigger) {
    const seq = ++this._drawerOpenSeq;
    try {
      const drawer = await this._ensureDrawer();
      if (seq !== this._drawerOpenSeq) return;
      drawer.open(entry, trigger);
    } catch {
      this.notifications.show("Could not open company details.", "error");
    }
  }

  _syncDocumentMetadata(record) {
    if (record && record.name && record.company_number) {
      document.title = `${record.name} (${record.company_number}) | FileSure`;
      if (this.metaDescriptionEl) {
        this.metaDescriptionEl.setAttribute(
          "content",
          `${record.name} (${record.company_number}), ${record.status}, incorporated ${record.incorporated} in ${record.state}.`,
        );
      }
      return;
    }
    document.title = this.defaultTitle;
    if (this.metaDescriptionEl) {
      this.metaDescriptionEl.setAttribute("content", this.defaultDescription);
    }
  }

  _observeDirectory() {
    if (
      !this.elements.resultsToolbar ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }
    this._directoryObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          this._directoryInView =
            entry.isIntersecting || entry.boundingClientRect.top <= 0;
        }
        this._syncDockNav(this.lastParams);
      },
      { threshold: 0, rootMargin: "0px 0px -45% 0px" },
    );
    this._directoryObserver.observe(this.elements.resultsToolbar);
  }

  async init() {
    this._syncThemeTooltip();
    window.addEventListener("themechange", this._onThemeChange);
    window.addEventListener("pageshow", this._onPageShow);
    this._bindEvents();
    renderTrySearchingBar(this.elements.trySearchingBar, {
      label: "Try searching:",
      suggestions: DEFAULT_SEARCH_SUGGESTIONS,
      onSelect: (query) => this._applyExample(query, { focusInput: false }),
    });
    if (this.elements.scopeSwitchBar) {
      this.elements.scopeSwitchBar.addEventListener(
        "pointerenter",
        this._onScopeBarIntent,
        { once: true, passive: true },
      );
      this.elements.scopeSwitchBar.addEventListener(
        "focusin",
        this._onScopeBarIntent,
        { once: true },
      );
    }
    window.addEventListener("resize", this._onResize, { passive: true });
    this._observeDirectory();
    this._syncDockNav(this.lastParams);
    this.scrollEffects = initScrollEffects();
    this.signalParticles = initSignalParticles(this.elements.particleCanvas, {
      speed: 1.0,
      hue: 0,
      saturation: 1.0,
      brightness: 1.0,
    });
    await this.loadAndBootstrap();
    this._scheduleCustomSelects();
  }

  _scheduleCustomSelects() {
    const startLoad = () => {
      this._customSelectIdleId = null;
      this._customSelectTimer = null;
      this._ensureCustomSelects();
    };
    if (this.elements.resultsToolbar) {
      this.elements.resultsToolbar.addEventListener(
        "pointerenter",
        startLoad,
        { once: true, passive: true },
      );
      this.elements.resultsToolbar.addEventListener("focusin", startLoad, {
        once: true,
      });
    }
    this._customSelectTimer = setTimeout(() => {
      this._customSelectTimer = null;
      if (typeof requestIdleCallback === "function") {
        this._customSelectIdleId = requestIdleCallback(startLoad, {
          timeout: 800,
        });
      } else {
        startLoad();
      }
    }, 250);
  }

  _ensureCustomSelects() {
    if (this.customSelects.length > 0) {
      return Promise.resolve(this.customSelects);
    }
    if (this._customSelectPromise) return this._customSelectPromise;

    const metaUrl = this._resolveMetaUrl("filesure-select-js");
    const selectUrl = metaUrl
      ? new URL(metaUrl, window.location.href).href
      : "./ui/custom-select.js";

    this._customSelectPromise = import(selectUrl)
      .then((mod) => {
        this._customSelectMod = mod;
        this.customSelects = mod.initCustomSelects(
          [
            this.elements.stateFilter,
            this.elements.statusFilter,
            this.elements.sortSelect,
          ],
          { onBeforeOpen: () => this._closeSuggestions() },
        );
        this._syncCustomSelects();
        return this.customSelects;
      })
      .catch(() => {
        this._customSelectPromise = null;
        return [];
      });
    return this._customSelectPromise;
  }

  _closeCustomSelects() {
    if (
      this._customSelectMod &&
      typeof this._customSelectMod.closeAllCustomSelects === "function"
    ) {
      this._customSelectMod.closeAllCustomSelects();
    }
  }

  _resolveMetaUrl(name) {
    if (typeof document.querySelector !== "function") return null;
    const meta = document.querySelector(`meta[name="${name}"]`);
    return meta ? meta.getAttribute("content") : null;
  }

  _buildQuickTabs(recordCount, populatedOldNames, statuses, statusCounts) {
    return [
      {
        key: "all",
        label: "All records",
        count: recordCount,
        status: "",
        onlyWithOldName: false,
      },
      {
        key: "renamed",
        label: "Previous names",
        count: populatedOldNames,
        status: "",
        onlyWithOldName: true,
      },
      ...statuses.map((st) => ({
        key: `status:${st}`,
        label: st,
        count: statusCounts[st] || 0,
        status: st,
        onlyWithOldName: false,
      })),
    ];
  }

  async _initBackend(dataUrl) {
    const workerUrl = this._resolveMetaUrl("filesure-worker");
    if (workerUrl && typeof Worker === "function") {
      try {
        const client = new WorkerSearchClient(workerUrl);
        const meta = await client.init(dataUrl);
        return { backend: client, meta };
      } catch {}
    }

    const fallbackMeta = this._resolveMetaUrl("filesure-fallback");
    const fallbackUrl = fallbackMeta
      ? new URL(fallbackMeta, window.location.href).href
      : "./search/fallback-loader.js";
    const mod = await import(fallbackUrl);
    return mod.createMainThreadBackend(dataUrl);
  }

  async _applyInitialUrlState() {
    if (typeof window.location === "undefined" || !this.searchController) {
      return;
    }
    const params = new URLSearchParams(window.location.search || "");
    const initialQuery = (params.get("q") || "").trim();
    const initialCin = (params.get("cin") || "").trim();

    if (initialQuery) {
      this.elements.searchInput.value = initialQuery;
      this._updateClearInputButton(initialQuery);
      this.searchController.currentState.query = initialQuery;
      await this.searchController.executeNow(true, "initial");
      this._scrollToResults();
      return;
    }

    if (initialCin) {
      this.elements.searchInput.value = initialCin;
      this._updateClearInputButton(initialCin);
      this.searchController.currentState.query = initialCin;
      const outcome = await this.searchController.executeNow(true, "initial");
      if (outcome && outcome.results && outcome.results.length > 0) {
        await this._openDrawer(outcome.results[0], this.elements.searchInput);
      }
      return;
    }

    await this.searchController.executeNow(true, "initial");
  }

  async loadAndBootstrap() {
    if (this.elements.summaryFigure) {
      this.elements.summaryFigure.textContent = "--";
    }
    if (this.elements.summaryRange) {
      this.elements.summaryRange.hidden = true;
      this.elements.summaryRange.textContent = "";
    }
    this.elements.summaryText.textContent = "Loading dataset...";
    this._setControlsEnabled(false);
    this._setIndexingState(true);
    renderLoadingState(this.elements.resultsContainer);

    try {
      const dataUrl = new URL("./data/companies.json", window.location.href)
        .href;
      if (
        this.searchBackend &&
        typeof this.searchBackend.destroy === "function"
      ) {
        this.searchBackend.destroy();
      }
      const { backend, meta } = await this._initBackend(dataUrl);
      this.searchBackend = backend;

      populateSelectOptions(
        this.elements.stateFilter,
        "All states",
        meta.states,
      );
      populateSelectOptions(
        this.elements.statusFilter,
        "All statuses",
        meta.statuses,
      );

      this.quickTabs = this._buildQuickTabs(
        meta.recordCount,
        meta.stats.populatedOldNames,
        meta.statuses,
        meta.statusCounts,
      );

      if (this.searchController) {
        this.searchController.destroy();
      }
      this.searchController = new SearchController(this.searchBackend, {
        debounceMs: 180,
        onPendingChange: (pending) => this._setPendingIndicator(pending),
        onResults: (outcome, params, reason) =>
          this._handleSearchResults(outcome, params, reason),
      });

      this._setControlsEnabled(true);
      await this._applyInitialUrlState();
      document.body.dataset.appReady = "true";

      if (meta.warnings && meta.warnings.length > 0) {
        this.notifications.show(
          `Dataset loaded with ${meta.warnings.length} validation warning(s).`,
          "warning",
        );
      }
    } catch (error) {
      document.body.dataset.appReady = "error";
      if (this.elements.summaryFigure) {
        this.elements.summaryFigure.textContent = "--";
      }
      this.elements.summaryText.textContent = "Dataset failed to load";
      renderErrorState(this.elements.resultsContainer, error.message, () => {
        this.loadAndBootstrap();
      });
      this.notifications.show("Could not load company dataset.", "error", 5000);
    } finally {
      this._setIndexingState(false);
    }
  }

  _setControlsEnabled(enabled) {
    for (const tab of this.elements.scopeTabs) {
      tab.disabled = !enabled;
    }
    const controls = [
      this.elements.searchInput,
      this.elements.searchSubmitBtn,
      this.elements.stateFilter,
      this.elements.statusFilter,
      this.elements.sortSelect,
    ];
    for (const el of controls) {
      if (el) el.disabled = !enabled;
    }
    this._syncCustomSelects();
    if (this.elements.trySearchingBar) {
      for (const pill of this.elements.trySearchingBar.querySelectorAll(
        ".try-searching-pill",
      )) {
        pill.disabled = !enabled;
      }
    }
  }

  _setIndexingState(active) {
    if (this.elements.searchForm) {
      this.elements.searchForm.classList.toggle("is-indexing", Boolean(active));
    }
  }

  _setPendingIndicator(pending) {
    if (this.elements.searchPending) {
      this.elements.searchPending.hidden = !pending;
    }
    this._setIndexingState(pending);
    if (this.elements.resultsContainer) {
      this.elements.resultsContainer.setAttribute("aria-busy", String(pending));
    }
  }

  _updateClearInputButton(value) {
    if (this.elements.clearInputBtn) {
      this.elements.clearInputBtn.hidden = !value || value.length === 0;
    }
  }

  _updateClearFiltersButton(params) {
    const activeCount = countActiveFilters(params);
    if (this.elements.clearFiltersBtn) {
      this.elements.clearFiltersBtn.disabled = activeCount === 0;
      this.elements.clearFiltersBtn.textContent =
        activeCount > 0 ? `Clear filters (${activeCount})` : "Clear filters";
    }
  }

  _setInputListboxExpanded(expanded, hasListbox = false) {
    if (!this.elements.searchInput) return;
    this.elements.searchInput.setAttribute("aria-expanded", String(expanded));
    if (hasListbox) {
      this.elements.searchInput.setAttribute(
        "aria-controls",
        "search-suggestions-listbox",
      );
    } else {
      this.elements.searchInput.removeAttribute("aria-controls");
    }
    this.elements.searchInput.removeAttribute("aria-activedescendant");
  }

  _renderSuggestionsResult(trimmed, cinQuery, onlyWithOldName, items) {
    if (!this.elements.suggestionsDropdown) return;
    if (!items || items.length === 0) {
      this.suggestions = [];
      this.activeSuggestionIndex = -1;
      renderSearchEmpty(this.elements.suggestionsDropdown, {
        query: trimmed,
        isCin: cinQuery,
        onlyWithOldName,
        onSwitchScope: (nextScope) => {
          this._applyScopeChange(nextScope);
          this._updateSuggestions(this.elements.searchInput.value);
        },
      });
      this._setInputListboxExpanded(true, false);
      return;
    }

    this.suggestions = items;
    this.activeSuggestionIndex = -1;
    renderSuggestions(
      this.elements.suggestionsDropdown,
      items,
      this.activeSuggestionIndex,
      (item) => this._selectSuggestion(item),
    );
    this._setInputListboxExpanded(true, true);
  }

  _updateSuggestions(query = "") {
    if (!this.searchBackend || !this.elements.suggestionsDropdown) {
      this._closeSuggestions();
      return;
    }
    this._closeCustomSelects();

    const requestId = ++this.suggestVersion;
    const trimmed = typeof query === "string" ? query.trim() : "";
    const onlyWithOldName = Boolean(
      this.searchController
        ? this.searchController.currentState.onlyWithOldName
        : this.lastParams.onlyWithOldName,
    );
    const cinQuery = isCinLike(trimmed);

    this.suggestions = [];
    this.activeSuggestionIndex = -1;

    if (!trimmed) {
      renderSearchHint(this.elements.suggestionsDropdown, {
        title: onlyWithOldName
          ? "Type a previous company name"
          : "Type a company\u2019s name",
        description: onlyWithOldName
          ? "Search companies by an earlier recorded name, or paste a 21-character CIN."
          : "Or paste a previous name or 21-character CIN to jump straight to its record.",
      });
      this._setInputListboxExpanded(true, false);
      return;
    }

    if (!cinQuery && trimmed.length < 2) {
      renderSearchHint(this.elements.suggestionsDropdown, {
        title: "Keep typing to search",
        description:
          "Enter at least 2 characters, or paste a full 21-character CIN.",
      });
      this._setInputListboxExpanded(true, false);
      return;
    }

    const resultOrPromise = this.searchBackend.getSuggestions(trimmed, 6);
    if (resultOrPromise && typeof resultOrPromise.then === "function") {
      resultOrPromise
        .then((items) => {
          if (requestId !== this.suggestVersion) return;
          this._renderSuggestionsResult(
            trimmed,
            cinQuery,
            onlyWithOldName,
            items,
          );
        })
        .catch(() => {});
      return;
    }

    this._renderSuggestionsResult(
      trimmed,
      cinQuery,
      onlyWithOldName,
      resultOrPromise,
    );
  }

  _syncCustomSelects() {
    for (const select of this.customSelects) {
      select.sync();
    }
  }

  _applyScopeChange(scope) {
    if (!this.searchController) return;
    const onlyWithOldName = scope === "renamed";
    if (onlyWithOldName) {
      this.elements.statusFilter.value = "";
      this._syncCustomSelects();
      this.searchController.updateOptions(
        { status: "", onlyWithOldName: true },
        "scope-tab",
      );
      this.notifications.show(
        "Showing companies with a recorded previous name.",
        "info",
        2600,
      );
    } else {
      this.searchController.updateOptions(
        { onlyWithOldName: false },
        "scope-tab",
      );
    }
  }

  _closeSuggestions() {
    this.suggestVersion += 1;
    this.suggestions = [];
    this.activeSuggestionIndex = -1;
    if (this.elements.suggestionsDropdown) {
      this.elements.suggestionsDropdown.hidden = true;
      this.elements.suggestionsDropdown.textContent = "";
    }
    this._setInputListboxExpanded(false, false);
  }

  _selectSuggestion(item) {
    if (!item || !this.searchController) return;
    this.elements.searchInput.value = item.queryValue;
    this._updateClearInputButton(item.queryValue);
    this._closeSuggestions();
    this.searchController.updateOptions(
      { query: item.queryValue },
      "suggestion",
    );
  }

  _syncThemeTooltip(theme) {
    if (!this.elements.themeToggleTooltip) return;
    const current = theme || document.documentElement.dataset.theme || "light";
    this.elements.themeToggleTooltip.textContent =
      current === "dark" ? "Switch to light mode" : "Switch to dark mode";
  }

  _isDirectoryInView() {
    if (this._directoryObserver) {
      return this._directoryInView || this._scrollY > 180;
    }
    return this._scrollY > 180;
  }

  _scrollToTop() {
    if (
      this.scrollEffects &&
      typeof this.scrollEffects.scrollTo === "function"
    ) {
      this.scrollEffects.scrollTo(0, 0);
      return;
    }
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
  }

  _scrollToResults() {
    const target = this.elements.resultsToolbar;
    if (!target) return;
    if (
      this.scrollEffects &&
      typeof this.scrollEffects.scrollTo === "function"
    ) {
      this.scrollEffects.scrollTo(target, -96);
      return;
    }
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "start",
    });
  }

  _syncScopeIndicator() {
    if (this._scopeRaf) {
      cancelAnimationFrame(this._scopeRaf);
    }
    this._scopeRaf = requestAnimationFrame(() => {
      this._scopeRaf = null;
      const bar = this.elements.scopeSwitchBar;
      const indicator = this.elements.scopeIndicator;
      if (!bar || !indicator) return;
      const activeTab = this.elements.scopeTabs.find((tab) =>
        tab.classList.contains("is-active"),
      );
      if (!activeTab || activeTab.offsetWidth === 0) return;
      indicator.style.transform = `translateX(${activeTab.offsetLeft}px)`;
      indicator.style.width = `${activeTab.offsetWidth}px`;
      bar.dataset.indicatorReady = "true";
    });
  }

  _syncScopeTabs(onlyWithOldName) {
    const activeScope = onlyWithOldName ? "renamed" : "all";
    const changed = activeScope !== this._lastScopeKey;
    this._lastScopeKey = activeScope;
    for (const tab of this.elements.scopeTabs) {
      const isActive = tab.getAttribute("data-scope") === activeScope;
      tab.classList.toggle("is-active", isActive);
      tab.setAttribute("aria-pressed", String(isActive));
    }
    if (
      changed ||
      (this.elements.scopeSwitchBar &&
        this.elements.scopeSwitchBar.dataset.indicatorReady === "true")
    ) {
      this._syncScopeIndicator();
    }
  }

  _syncDockNav(params = this.lastParams) {
    const onlyWithOldName = Boolean(params && params.onlyWithOldName);
    const hasStatus = Boolean(params && params.status);
    const inDirectory = this._isDirectoryInView();

    const homeActive = !inDirectory;
    const directoryActive = inDirectory && !onlyWithOldName && !hasStatus;

    for (const btn of this.elements.dockActionBtns) {
      if (!btn.classList.contains("dock-btn")) continue;
      const action = btn.getAttribute("data-dock-action");
      if (action === "home") {
        btn.classList.toggle("is-active", homeActive);
        if (homeActive) {
          btn.setAttribute("aria-current", "location");
        } else {
          btn.removeAttribute("aria-current");
        }
      } else if (action === "directory") {
        btn.classList.toggle("is-active", directoryActive);
        btn.setAttribute("aria-pressed", String(directoryActive));
      }
    }
  }

  _handleSearchResults(outcome, params, reason) {
    const nextFilterSig = JSON.stringify([
      params.query.trim(),
      params.state,
      params.status,
      Boolean(params.onlyWithOldName),
    ]);
    if (nextFilterSig !== this.lastFilterSignature) {
      this.currentPage = 1;
      this.lastFilterSignature = nextFilterSig;
    }

    this.lastOutcome = outcome;
    this.lastParams = { ...params };
    this._syncScopeTabs(Boolean(params.onlyWithOldName));
    this._syncDockNav(this.lastParams);
    this._syncQuickTabs(params);
    this._renderCurrentView();

    const scrollTriggers =
      reason === "submit" || reason === "example" || reason === "suggestion";
    if (scrollTriggers && this.elements.resultsToolbar) {
      requestAnimationFrame(() => {
        const rect = this.elements.resultsToolbar.getBoundingClientRect();
        if (rect.top > window.innerHeight - 160) {
          this._scrollToResults();
        }
      });
    }
  }

  _renderCurrentView() {
    if (!this.lastOutcome) return;

    const outcome = this.lastOutcome;
    const params = this.lastParams;
    const paginationState = paginate(
      outcome.results,
      this.currentPage,
      DEFAULT_PAGE_SIZE,
    );
    this.currentPage = paginationState.currentPage;

    renderResultSummary(
      {
        summaryFigure: this.elements.summaryFigure,
        summaryText: this.elements.summaryText,
        summaryRange: this.elements.summaryRange,
        matchPill: this.elements.matchPill,
        latencyText: this.elements.latencyText,
        correctionNotice: this.elements.correctionNotice,
      },
      outcome,
      paginationState,
      params,
    );

    renderActiveFilterChips(this.elements.activeFiltersBar, params, {
      onRemoveQuery: () => {
        this.elements.searchInput.value = "";
        this._updateClearInputButton("");
        this._closeSuggestions();
        this.searchController.updateOptions({ query: "" }, "chip-remove");
        this.elements.searchInput.focus();
      },
      onRemoveState: () => {
        this.elements.stateFilter.value = "";
        this._syncCustomSelects();
        this.searchController.updateOptions({ state: "" }, "chip-remove");
      },
      onRemoveStatus: () => {
        this.elements.statusFilter.value = "";
        this._syncCustomSelects();
        this.searchController.updateOptions({ status: "" }, "chip-remove");
      },
      onRemoveScope: () => {
        this.searchController.updateOptions(
          { onlyWithOldName: false },
          "chip-remove",
        );
      },
    });

    this._updateClearFiltersButton(params);

    if (outcome.results.length === 0) {
      renderEmptyState(this.elements.resultsContainer, {
        queryType: outcome.queryType,
        query: params.query.trim(),
        cinCandidate: outcome.cinCandidate,
        state: params.state,
        status: params.status,
        onlyWithOldName: Boolean(params.onlyWithOldName),
        onClearFilters: () => this._clearAllFilters(),
        onTryExample: (exampleQuery) => this._applyExample(exampleQuery),
      });
      this.elements.paginationContainer.hidden = true;
      this.elements.paginationContainer.textContent = "";
      return;
    }

    renderResultsTable(
      this.elements.resultsContainer,
      paginationState.items,
      (entry, trigger) => {
        this._openDrawer(entry, trigger);
      },
    );

    renderPagination(
      this.elements.paginationContainer,
      paginationState,
      (nextPage) => {
        this.currentPage = nextPage;
        this._renderCurrentView();
        this._scrollToResults();
      },
    );
  }

  _clearAllFilters({ silent = false, focus = true } = {}) {
    this.elements.searchInput.value = "";
    this.elements.stateFilter.value = "";
    this.elements.statusFilter.value = "";
    this.elements.sortSelect.value = "relevance";
    this._syncCustomSelects();
    this._updateClearInputButton("");
    this._closeSuggestions();

    if (this.searchController) {
      this.searchController.updateOptions(
        {
          query: "",
          state: "",
          status: "",
          onlyWithOldName: false,
          sortBy: "relevance",
        },
        "clear-all",
      );
    }
    if (!silent) {
      this.notifications.show("Cleared search query and filters.", "info");
    }
    if (focus) {
      this.elements.searchInput.focus({ preventScroll: true });
    }
  }

  _applyExample(exampleQuery, { focusInput = true } = {}) {
    if (!this.searchController) return;
    this.elements.searchInput.value = exampleQuery;
    this._updateClearInputButton(exampleQuery);
    this._closeSuggestions();
    this.searchController.updateOptions({ query: exampleQuery }, "example");
    if (focusInput) {
      this.elements.searchInput.focus({ preventScroll: true });
      this._closeSuggestions();
    }
  }

  _syncQuickTabs(params) {
    if (!this.elements.quickTabsContainer || this.quickTabs.length === 0) {
      return;
    }
    let activeKey = "all";
    if (params.onlyWithOldName && !params.status) {
      activeKey = "renamed";
    } else if (params.status && !params.onlyWithOldName) {
      activeKey = `status:${params.status}`;
    } else if (params.status && params.onlyWithOldName) {
      activeKey = "";
    }
    renderQuickTabs(
      this.elements.quickTabsContainer,
      this.quickTabs,
      activeKey,
      (tab) => {
        if (!this.searchController) return;
        this.elements.statusFilter.value = tab.status;
        this._syncCustomSelects();
        this.searchController.updateOptions(
          { status: tab.status, onlyWithOldName: tab.onlyWithOldName },
          "quick-tab",
        );
      },
    );
  }

  _updateScrollChrome() {
    if (this._scrollRaf !== null) return;
    this._scrollRaf = requestAnimationFrame(() => {
      this._scrollRaf = null;
      this._scrollY = window.scrollY;
      const scrolled = this._scrollY > 8;
      if (scrolled !== this._headerScrolled && this.elements.siteHeader) {
        this._headerScrolled = scrolled;
        this.elements.siteHeader.classList.toggle("is-scrolled", scrolled);
      }
      this._syncDockNav(this.lastParams);
    });
  }

  _bindEvents() {
    this.cleanupEvents = bindAppEvents(this.elements, {
      onSubmitSearch: () => {
        if (!this.searchController) return;
        const val = this.elements.searchInput.value;
        this.searchController.currentState.query = val;
        const resultOrPromise = this.searchController.executeNow(
          true,
          "submit",
        );
        const handleAfter = (outcome) => {
          if (!val.trim() || (outcome && outcome.results.length === 0)) {
            this._updateSuggestions(val);
          } else {
            this._closeSuggestions();
          }
        };
        if (resultOrPromise && typeof resultOrPromise.then === "function") {
          resultOrPromise.then(handleAfter).catch(() => {});
        } else {
          handleAfter(resultOrPromise);
        }
      },
      onQueryInput: (value) => {
        this._updateClearInputButton(value);
        if (!this.searchController) return;
        this.searchController.handleQueryInput(value);
        this._updateSuggestions(value);
      },
      onSearchKeyDown: (event) => {
        const dropdownOpen = Boolean(
          this.elements.suggestionsDropdown &&
          !this.elements.suggestionsDropdown.hidden,
        );
        if (this.suggestions.length === 0) {
          if (event.key === "Escape") {
            if (dropdownOpen) {
              event.preventDefault();
              this._closeSuggestions();
            } else if (this.elements.searchInput.value) {
              event.preventDefault();
              this.elements.searchInput.value = "";
              this._updateClearInputButton("");
              this.searchController.updateOptions(
                { query: "" },
                "escape-clear",
              );
            }
          }
          return;
        }

        if (event.key === "ArrowDown") {
          event.preventDefault();
          this.activeSuggestionIndex =
            (this.activeSuggestionIndex + 1) % this.suggestions.length;
          renderSuggestions(
            this.elements.suggestionsDropdown,
            this.suggestions,
            this.activeSuggestionIndex,
            (item) => this._selectSuggestion(item),
          );
          this.elements.searchInput.setAttribute(
            "aria-activedescendant",
            `suggestion-opt-${this.activeSuggestionIndex}`,
          );
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          this.activeSuggestionIndex =
            this.activeSuggestionIndex <= 0
              ? this.suggestions.length - 1
              : this.activeSuggestionIndex - 1;
          renderSuggestions(
            this.elements.suggestionsDropdown,
            this.suggestions,
            this.activeSuggestionIndex,
            (item) => this._selectSuggestion(item),
          );
          this.elements.searchInput.setAttribute(
            "aria-activedescendant",
            `suggestion-opt-${this.activeSuggestionIndex}`,
          );
        } else if (event.key === "Enter" && this.activeSuggestionIndex >= 0) {
          event.preventDefault();
          this._selectSuggestion(this.suggestions[this.activeSuggestionIndex]);
        } else if (event.key === "Escape") {
          event.preventDefault();
          this._closeSuggestions();
        }
      },
      onSearchFocus: () => {
        if (this.blurTimer !== null) {
          clearTimeout(this.blurTimer);
          this.blurTimer = null;
        }
        this._updateSuggestions(this.elements.searchInput.value);
      },
      onSearchBlur: () => {
        if (this.blurTimer !== null) {
          clearTimeout(this.blurTimer);
        }
        this.blurTimer = setTimeout(() => {
          this.blurTimer = null;
          this._closeSuggestions();
        }, 120);
      },
      onClearInput: () => {
        this.elements.searchInput.value = "";
        this._updateClearInputButton("");
        if (this.searchController) {
          this.searchController.updateOptions({ query: "" }, "clear-input");
        }
        this.elements.searchInput.focus({ preventScroll: true });
        this._updateSuggestions("");
      },
      onStateChange: (state) => {
        if (!this.searchController) return;
        this.searchController.updateOptions({ state }, "state-filter");
      },
      onStatusChange: (status) => {
        if (!this.searchController) return;
        this.searchController.updateOptions({ status }, "status-filter");
      },
      onSortChange: (sortBy) => {
        if (!this.searchController) return;
        this.searchController.updateOptions({ sortBy }, "sort");
      },
      onClearAllFilters: () => {
        this._clearAllFilters();
      },
      onScopeChange: (scope) => {
        this._applyScopeChange(scope);
      },
      onDockAction: (action) => {
        if (action === "home") {
          if (document.activeElement === this.elements.searchInput) {
            this.elements.searchInput.blur();
          }
          this._scrollToTop();
        } else if (action === "directory") {
          if (this.searchController) {
            this._clearAllFilters({ silent: true, focus: false });
          }
          this._scrollToResults();
        }
      },
      onFooterAction: (action) => {
        if (action === "home") {
          this._scrollToTop();
          return;
        }
        if (action === "focus-search") {
          this._scrollToTop();
          requestAnimationFrame(() => {
            this.elements.searchInput.focus({ preventScroll: true });
          });
          return;
        }
        if (!this.searchController) return;
        if (action === "all") {
          this._clearAllFilters({ silent: true, focus: false });
          this._scrollToResults();
        } else if (action === "renamed") {
          this.elements.searchInput.value = "";
          this.elements.stateFilter.value = "";
          this.elements.statusFilter.value = "";
          this._syncCustomSelects();
          this._updateClearInputButton("");
          this._closeSuggestions();
          this.searchController.updateOptions(
            { query: "", state: "", status: "", onlyWithOldName: true },
            "quick-tab",
          );
          this._scrollToResults();
        } else if (action === "active") {
          this.elements.searchInput.value = "";
          this.elements.stateFilter.value = "";
          this.elements.statusFilter.value = "Active";
          this._syncCustomSelects();
          this._updateClearInputButton("");
          this._closeSuggestions();
          this.searchController.updateOptions(
            { query: "", state: "", status: "Active", onlyWithOldName: false },
            "quick-tab",
          );
          this._scrollToResults();
        } else if (action === "typo") {
          this.elements.stateFilter.value = "";
          this.elements.statusFilter.value = "";
          this.elements.searchInput.value = "Manthan Logistcs";
          this._syncCustomSelects();
          this._updateClearInputButton("Manthan Logistcs");
          this._closeSuggestions();
          this.searchController.updateOptions(
            {
              query: "Manthan Logistcs",
              state: "",
              status: "",
              onlyWithOldName: false,
            },
            "example",
          );
          this._scrollToResults();
        }
      },
      onFooterStatus: (status) => {
        if (!this.searchController || !status) return;
        this.elements.searchInput.value = "";
        this.elements.stateFilter.value = "";
        this.elements.statusFilter.value = status;
        this._syncCustomSelects();
        this._updateClearInputButton("");
        this._closeSuggestions();
        this.searchController.updateOptions(
          { query: "", state: "", status, onlyWithOldName: false },
          "quick-tab",
        );
        this._scrollToResults();
      },
      onFooterQuery: (query) => {
        if (!this.searchController || !query) return;
        this.elements.stateFilter.value = "";
        this.elements.statusFilter.value = "";
        this.elements.searchInput.value = query;
        this._syncCustomSelects();
        this._updateClearInputButton(query);
        this._closeSuggestions();
        this.searchController.updateOptions(
          { query, state: "", status: "", onlyWithOldName: false },
          "example",
        );
        this._scrollToResults();
      },
      onGlobalKeyDown: (event) => {
        if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) {
          return;
        }
        if (this.isDrawerOpen) return;
        const tag =
          (document.activeElement && document.activeElement.tagName) || "";
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        event.preventDefault();
        this._closeCustomSelects();
        this.elements.searchInput.focus();
      },
      onWindowScroll: () => {
        this._updateScrollChrome();
      },
    });
  }

  destroy() {
    if (this.blurTimer !== null) {
      clearTimeout(this.blurTimer);
      this.blurTimer = null;
    }
    if (this._scopeRaf) {
      cancelAnimationFrame(this._scopeRaf);
      this._scopeRaf = null;
    }
    if (this._scrollRaf !== null) {
      cancelAnimationFrame(this._scrollRaf);
      this._scrollRaf = null;
    }
    window.removeEventListener("themechange", this._onThemeChange);
    window.removeEventListener("pageshow", this._onPageShow);
    window.removeEventListener("resize", this._onResize);
    if (this.elements.scopeSwitchBar) {
      this.elements.scopeSwitchBar.removeEventListener(
        "pointerenter",
        this._onScopeBarIntent,
      );
      this.elements.scopeSwitchBar.removeEventListener(
        "focusin",
        this._onScopeBarIntent,
      );
    }
    if (this._directoryObserver) {
      this._directoryObserver.disconnect();
      this._directoryObserver = null;
    }
    if (this.cleanupEvents) this.cleanupEvents();
    if (this.scrollEffects) this.scrollEffects.destroy();
    if (this.signalParticles) this.signalParticles.destroy();
    if (this.searchController) this.searchController.destroy();
    if (this.searchBackend && typeof this.searchBackend.destroy === "function") {
      this.searchBackend.destroy();
    }
    if (this._customSelectTimer !== null) {
      clearTimeout(this._customSelectTimer);
      this._customSelectTimer = null;
    }
    if (
      this._customSelectIdleId !== null &&
      typeof cancelIdleCallback === "function"
    ) {
      cancelIdleCallback(this._customSelectIdleId);
      this._customSelectIdleId = null;
    }
    if (this.drawer) this.drawer.destroy();
    for (const select of this.customSelects) {
      select.destroy();
    }
    this.customSelects = [];
    this.notifications.destroy();
  }
}

document.addEventListener("DOMContentLoaded", () => {
  installSvgContextGuard();
  const app = new FileSureApp();
  app.init();
  window.__FILESURE_APP__ = app;
});
