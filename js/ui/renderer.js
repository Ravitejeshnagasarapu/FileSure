import { buildPageList } from "../features/pagination.js";
import {
  formatDateReadable,
  formatInrExact,
  getStatusClassName,
} from "./formatters.js";

export function populateSelectOptions(selectEl, defaultLabel, values) {
  if (!selectEl) return;
  const previousValue = selectEl.value;
  const fragment = document.createDocumentFragment();

  const allOption = document.createElement("option");
  allOption.value = "";
  allOption.textContent = defaultLabel;
  fragment.appendChild(allOption);

  for (const value of values) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = value;
    fragment.appendChild(option);
  }

  selectEl.textContent = "";
  selectEl.appendChild(fragment);

  if (previousValue && values.includes(previousValue)) {
    selectEl.value = previousValue;
  }
}

export function renderResultSummary(elements, outcome, paginationState, params) {
  const {
    summaryFigure,
    summaryText,
    summaryRange,
    matchPill,
    latencyText,
    correctionNotice,
  } = elements;
  const total = paginationState.totalItems;
  const hasQuery = Boolean(params.query && params.query.trim() !== "");

  if (outcome.queryType === "too_short") {
    if (summaryFigure) summaryFigure.textContent = "--";
    summaryText.textContent = "Enter at least 2 characters or a full CIN";
    if (summaryRange) {
      summaryRange.hidden = true;
      summaryRange.textContent = "";
    }
  } else if (outcome.queryType === "cin_not_found") {
    if (summaryFigure) summaryFigure.textContent = "0";
    summaryText.textContent = `companies matched CIN ${outcome.cinCandidate}`;
    if (summaryRange) {
      summaryRange.hidden = true;
      summaryRange.textContent = "";
    }
  } else if (total === 0) {
    if (summaryFigure) summaryFigure.textContent = "0";
    summaryText.textContent = "matching companies";
    if (summaryRange) {
      summaryRange.hidden = true;
      summaryRange.textContent = "";
    }
  } else {
    const exact = outcome.totalMatchesExact !== false;
    const displayTotal = Number.isFinite(outcome.totalMatches) ? outcome.totalMatches : total;
    if (summaryFigure) summaryFigure.textContent = exact ? String(displayTotal) : `${displayTotal}+`;
    const baseLabel =
      displayTotal === 1
        ? hasQuery
          ? "matching company"
          : "company record"
        : hasQuery
          ? "matching companies"
          : "company records";
    summaryText.textContent =
      !exact || (outcome.truncated && displayTotal > outcome.results.length)
        ? `${baseLabel} (partial ranked set; refine query)`
        : baseLabel;
    if (summaryRange) {
      summaryRange.textContent = `Showing ${paginationState.startItem}-${paginationState.endItem}`;
      summaryRange.hidden = false;
    }
  }

  if (matchPill) {
    if (outcome.results.length > 0 && params.query && params.query.trim() !== "") {
      matchPill.hidden = false;
      matchPill.textContent = outcome.results[0].matchLabel;
      matchPill.dataset.tier = outcome.results[0].matchKey;
    } else {
      matchPill.hidden = true;
      matchPill.textContent = "";
      delete matchPill.dataset.tier;
    }
  }

  if (latencyText) {
    const cacheNote = outcome.cacheHit ? " (cached)" : "";
    latencyText.textContent = `${outcome.latencyMs.toFixed(outcome.latencyMs < 1 ? 2 : 1)} ms${cacheNote}`;
  }

  if (correctionNotice) {
    if (outcome.correctedTerms && outcome.correctedTerms.length > 0) {
      const pairs = outcome.correctedTerms
        .map((item) => `"${item.from}" to "${item.to}"`)
        .join(", ");
      correctionNotice.textContent = `Typo-tolerant match applied: ${pairs}.`;
      correctionNotice.hidden = false;
    } else {
      correctionNotice.textContent = "";
      correctionNotice.hidden = true;
    }
  }
}

export function renderActiveFilterChips(container, params, handlers) {
  if (!container) return;
  container.textContent = "";

  const chips = [];
  if (params.query && params.query.trim() !== "") {
    chips.push({
      label: `Search: "${params.query.trim()}"`,
      removeLabel: "Remove search query",
      onRemove: handlers.onRemoveQuery,
    });
  }
  if (params.onlyWithOldName) {
    chips.push({
      label: "Scope: Previous names only",
      removeLabel: "Show all records including without previous name",
      onRemove: handlers.onRemoveScope,
    });
  }
  if (params.state) {
    chips.push({
      label: `State: ${params.state}`,
      removeLabel: `Remove state filter ${params.state}`,
      onRemove: handlers.onRemoveState,
    });
  }
  if (params.status) {
    chips.push({
      label: `Status: ${params.status}`,
      removeLabel: `Remove status filter ${params.status}`,
      onRemove: handlers.onRemoveStatus,
    });
  }

  if (chips.length === 0) {
    container.hidden = true;
    return;
  }

  const fragment = document.createDocumentFragment();
  for (const chip of chips) {
    const pill = document.createElement("span");
    pill.className = "active-chip";

    const label = document.createElement("span");
    label.textContent = chip.label;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "active-chip-remove";
    btn.setAttribute("aria-label", chip.removeLabel);
    btn.textContent = "\u00d7";
    btn.addEventListener("click", chip.onRemove);

    pill.appendChild(label);
    pill.appendChild(btn);
    fragment.appendChild(pill);
  }

  container.hidden = false;
  container.appendChild(fragment);
}

function getCompanyInitials(name) {
  if (!name || typeof name !== "string") return "CO";
  const words = name.replace(/[()]/g, " ").trim().split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function renderResultsTable(container, items, onSelectRecord) {
  const tableWrap = document.createElement("div");
  tableWrap.className = "table-wrap";

  const table = document.createElement("table");
  table.className = "results-table";

  const caption = document.createElement("caption");
  caption.className = "sr-only";
  caption.textContent =
    "Matching Indian company records. Activate a company row to inspect all seven source fields.";
  table.appendChild(caption);

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  const columns = [
    { text: "Company", className: "col-name" },
    { text: "CIN", className: "col-cin" },
    { text: "State", className: "col-state" },
    { text: "Status", className: "col-status" },
    { text: "Incorporated", className: "col-date" },
    { text: "Paid-up capital", className: "col-capital align-right" },
    { text: "Details", className: "col-action", srOnly: true },
  ];

  for (const col of columns) {
    const th = document.createElement("th");
    th.scope = "col";
    th.className = col.className;
    if (col.srOnly) {
      const sr = document.createElement("span");
      sr.className = "sr-only";
      sr.textContent = col.text;
      th.appendChild(sr);
    } else {
      th.textContent = col.text;
    }
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement("tbody");
  const rowsFragment = document.createDocumentFragment();

  for (const entry of items) {
    const record = entry.record || entry;
    const tr = document.createElement("tr");
    tr.className = "result-row";

    const tdName = document.createElement("td");
    tdName.className = "cell-name";
    tdName.setAttribute("data-label", "Company name");

    const nameStack = document.createElement("div");
    nameStack.className = "company-cell-stack";

    const monogram = document.createElement("span");
    monogram.className = "company-monogram";
    monogram.setAttribute("aria-hidden", "true");
    monogram.textContent = getCompanyInitials(record.name);

    const nameMeta = document.createElement("div");
    nameMeta.className = "company-cell-meta";

    const nameBtn = document.createElement("button");
    nameBtn.type = "button";
    nameBtn.className = "company-row-btn";
    nameBtn.textContent = record.name;
    nameBtn.addEventListener("click", () => onSelectRecord(entry, nameBtn));
    nameMeta.appendChild(nameBtn);

    if (record.old_name && record.old_name.trim() !== "") {
      const prevLine = document.createElement("span");
      prevLine.className =
        entry.matchField === "previous"
          ? "row-prev-name is-highlighted"
          : "row-prev-name";
      prevLine.textContent = `Formerly ${record.old_name}`;
      nameMeta.appendChild(prevLine);
    }

    nameStack.appendChild(monogram);
    nameStack.appendChild(nameMeta);
    tdName.appendChild(nameStack);

    const tdCin = document.createElement("td");
    tdCin.className = "cell-cin tabular";
    tdCin.setAttribute("data-label", "CIN");
    tdCin.textContent = record.company_number;

    const tdState = document.createElement("td");
    tdState.className = "cell-state";
    tdState.setAttribute("data-label", "State");
    tdState.textContent = record.state;

    const tdStatus = document.createElement("td");
    tdStatus.className = "cell-status";
    tdStatus.setAttribute("data-label", "Status");
    const badge = document.createElement("span");
    badge.className = `status-badge ${getStatusClassName(record.status)}`;
    const dot = document.createElement("span");
    dot.className = "status-dot";
    dot.setAttribute("aria-hidden", "true");
    badge.appendChild(dot);
    badge.appendChild(document.createTextNode(record.status));
    tdStatus.appendChild(badge);

    const tdDate = document.createElement("td");
    tdDate.className = "cell-date tabular";
    tdDate.setAttribute("data-label", "Incorporated");
    tdDate.textContent = formatDateReadable(record.incorporated);
    tdDate.title = record.incorporated;

    const tdCap = document.createElement("td");
    tdCap.className = "cell-capital align-right tabular";
    tdCap.setAttribute("data-label", "Paid-up capital");
    tdCap.textContent = formatInrExact(record.paid_up_capital_inr);

    const tdAction = document.createElement("td");
    tdAction.className = "cell-action";
    const chevron = document.createElement("span");
    chevron.className = "row-chevron";
    chevron.setAttribute("aria-hidden", "true");
    chevron.textContent = "\u203a";
    tdAction.appendChild(chevron);

    tr.addEventListener("click", (event) => {
      if (event.target.closest("button")) return;
      onSelectRecord(entry, nameBtn);
    });

    tr.append(tdName, tdCin, tdState, tdStatus, tdDate, tdCap, tdAction);
    rowsFragment.appendChild(tr);
  }

  tbody.appendChild(rowsFragment);
  table.appendChild(tbody);
  tableWrap.appendChild(table);
  container.textContent = "";
  container.appendChild(tableWrap);
}

export function renderPagination(container, paginationState, onPageChange) {
  if (!container) return;
  container.textContent = "";

  if (paginationState.totalItems === 0 || paginationState.totalPages <= 1) {
    container.hidden = true;
    return;
  }

  container.hidden = false;

  const meta = document.createElement("p");
  meta.className = "pagination-meta tabular";
  meta.textContent = `Page ${paginationState.currentPage} of ${paginationState.totalPages} (${paginationState.totalItems} results)`;

  const controls = document.createElement("div");
  controls.className = "pagination-controls";
  const fragment = document.createDocumentFragment();

  const prevBtn = document.createElement("button");
  prevBtn.type = "button";
  prevBtn.className = "page-btn page-nav";
  prevBtn.textContent = "Previous";
  prevBtn.disabled = !paginationState.hasPrevious;
  prevBtn.addEventListener("click", () =>
    onPageChange(paginationState.currentPage - 1),
  );
  fragment.appendChild(prevBtn);

  const pageList = buildPageList(
    paginationState.currentPage,
    paginationState.totalPages,
    7,
  );
  for (const item of pageList) {
    if (item === "ellipsis") {
      const gap = document.createElement("span");
      gap.className = "page-ellipsis";
      gap.setAttribute("aria-hidden", "true");
      gap.textContent = "...";
      fragment.appendChild(gap);
      continue;
    }

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      item === paginationState.currentPage
        ? "page-btn is-current tabular"
        : "page-btn tabular";
    btn.textContent = String(item);
    btn.setAttribute("aria-label", `Go to page ${item}`);
    if (item === paginationState.currentPage) {
      btn.setAttribute("aria-current", "page");
    }
    btn.addEventListener("click", () => {
      if (item !== paginationState.currentPage) {
        onPageChange(item);
      }
    });
    fragment.appendChild(btn);
  }

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "page-btn page-nav";
  nextBtn.textContent = "Next";
  nextBtn.disabled = !paginationState.hasNext;
  nextBtn.addEventListener("click", () =>
    onPageChange(paginationState.currentPage + 1),
  );
  fragment.appendChild(nextBtn);

  controls.appendChild(fragment);
  container.append(meta, controls);
}

export function renderQuickTabs(container, tabs, activeKey, onSelectTab) {
  if (!container) return;
  const fragment = document.createDocumentFragment();

  for (const tab of tabs) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = tab.key === activeKey ? "window-tab is-active" : "window-tab";
    btn.setAttribute("role", "tab");
    btn.setAttribute("aria-selected", String(tab.key === activeKey));
    btn.dataset.quickTab = tab.key;

    const label = document.createElement("span");
    label.textContent = tab.label;

    const count = document.createElement("span");
    count.className = "window-tab-count tabular";
    count.textContent = String(tab.count);

    btn.append(label, count);
    btn.addEventListener("click", () => onSelectTab(tab));
    fragment.appendChild(btn);
  }

  container.textContent = "";
  container.appendChild(fragment);
}

export function renderSearchHint(dropdownEl, { title, description }) {
  if (!dropdownEl) return;
  dropdownEl.textContent = "";

  const panel = document.createElement("div");
  panel.className = "suggestion-panel";
  panel.setAttribute("role", "status");

  const heading = document.createElement("p");
  heading.className = "suggestion-panel-title";
  heading.textContent = title;

  const desc = document.createElement("p");
  desc.className = "suggestion-panel-copy";
  desc.textContent = description;

  panel.append(heading, desc);
  dropdownEl.appendChild(panel);
  dropdownEl.hidden = false;
}

export function renderSearchEmpty(
  dropdownEl,
  { query, isCin, onlyWithOldName, onSwitchScope },
) {
  if (!dropdownEl) return;
  dropdownEl.textContent = "";

  const panel = document.createElement("div");
  panel.className = "suggestion-panel";
  panel.setAttribute("role", "status");

  const line1 = document.createElement("p");
  line1.className = "suggestion-panel-message";
  line1.textContent = isCin
    ? `No company matches CIN \u201C${query}\u201D.`
    : `No company matches \u201C${query}\u201D.`;

  const line2 = document.createElement("p");
  line2.className = "suggestion-panel-copy";
  line2.textContent = isCin
    ? "CIN lookups require an exact 21-character identifier and are never fuzzy-matched."
    : "Check the spelling, or search by previous name or CIN.";

  panel.append(line1, line2);

  if (typeof onSwitchScope === "function" && !isCin) {
    const actionBtn = document.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "suggestion-panel-action";
    actionBtn.textContent = onlyWithOldName
      ? "Search all companies instead"
      : "Search previous names instead";
    actionBtn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      onSwitchScope(onlyWithOldName ? "all" : "renamed");
    });
    panel.appendChild(actionBtn);
  }

  dropdownEl.appendChild(panel);
  dropdownEl.hidden = false;
}

export function renderSuggestions(dropdownEl, suggestions, activeIndex, onSelect) {
  if (!dropdownEl) return;
  dropdownEl.textContent = "";

  if (!suggestions || suggestions.length === 0) {
    dropdownEl.hidden = true;
    return;
  }

  const list = document.createElement("ul");
  list.className = "suggestion-list";
  list.setAttribute("role", "listbox");
  list.id = "search-suggestions-listbox";
  const fragment = document.createDocumentFragment();

  suggestions.forEach((item, index) => {
    const li = document.createElement("li");
    li.className = "suggestion-item";
    li.setAttribute("role", "option");
    li.id = `suggestion-opt-${index}`;
    li.setAttribute("aria-selected", String(index === activeIndex));

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      index === activeIndex ? "suggestion-btn is-active" : "suggestion-btn";
    btn.tabIndex = -1;

    const main = document.createElement("span");
    main.className = "suggestion-main";

    const title = document.createElement("span");
    title.className = "suggestion-text";
    title.textContent = item.text;

    const meta = document.createElement("span");
    meta.className = "suggestion-meta";
    meta.textContent = item.meta;

    main.append(title, meta);

    const tag = document.createElement("span");
    tag.className = "suggestion-tag";
    tag.textContent = item.type;

    btn.append(main, tag);

    btn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      onSelect(item);
    });

    li.appendChild(btn);
    fragment.appendChild(li);
  });

  list.appendChild(fragment);
  dropdownEl.appendChild(list);
  dropdownEl.hidden = false;
}
