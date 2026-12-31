import {
  formatCompactInr,
  formatDateReadable,
  formatInrExact,
  getStatusClassName,
} from "../ui/formatters.js";

function getFocusableElements(container) {
  return [
    ...container.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  ];
}

export class CompanyDrawer {
  constructor({
    overlay,
    panel,
    closeButton,
    contentContainer,
    onCopyCin,
    onOpenChange,
  }) {
    this.overlay = overlay;
    this.panel = panel;
    this.closeButton = closeButton;
    this.contentContainer = contentContainer;
    this.onCopyCin = typeof onCopyCin === "function" ? onCopyCin : () => {};
    this.onOpenChange =
      typeof onOpenChange === "function" ? onOpenChange : () => {};

    this.isOpen = false;
    this.lastTrigger = null;
    this.activeRecord = null;
    this.closeTimer = null;
    this.copyTimer = null;
    this._handleKeyDown = this._handleKeyDown.bind(this);
    this._handleOverlayClick = this._handleOverlayClick.bind(this);
    this._handleCloseClick = this._handleCloseClick.bind(this);
  }

  init() {
    if (this.closeButton) {
      this.closeButton.addEventListener("click", this._handleCloseClick);
    }
    if (this.overlay) {
      this.overlay.addEventListener("click", this._handleOverlayClick);
    }
  }

  open(entry, triggerElement = null) {
    const record = entry && entry.record ? entry.record : entry;
    if (!record) return;

    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }

    this.activeRecord = record;
    this.lastTrigger = triggerElement || document.activeElement;
    this._renderRecord(entry);
    this.contentContainer.scrollTop = 0;

    this.overlay.hidden = false;
    this.panel.hidden = false;
    this.overlay.setAttribute("aria-hidden", "false");
    this.panel.setAttribute("aria-hidden", "false");

    requestAnimationFrame(() => {
      this.overlay.classList.add("is-open");
      this.panel.classList.add("is-open");
    });

    this.isOpen = true;
    document.documentElement.classList.add("drawer-open");
    document.body.classList.add("drawer-open");
    this.onOpenChange(true, record);
    document.addEventListener("keydown", this._handleKeyDown);

    requestAnimationFrame(() => {
      if (this.closeButton) {
        this.closeButton.focus({ preventScroll: true });
      } else {
        this.panel.focus({ preventScroll: true });
      }
    });
  }

  close() {
    if (!this.isOpen) return;

    const closedRecord = this.activeRecord;
    this.isOpen = false;
    this.activeRecord = null;
    this.overlay.classList.remove("is-open");
    this.panel.classList.remove("is-open");
    document.documentElement.classList.remove("drawer-open");
    document.body.classList.remove("drawer-open");
    this.onOpenChange(false, closedRecord);
    document.removeEventListener("keydown", this._handleKeyDown);

    const finishHide = () => {
      this.closeTimer = null;
      if (this.isOpen) return;
      this.overlay.hidden = true;
      this.panel.hidden = true;
      this.overlay.setAttribute("aria-hidden", "true");
      this.panel.setAttribute("aria-hidden", "true");
    };

    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduced) {
      finishHide();
    } else {
      this.closeTimer = setTimeout(finishHide, 240);
    }

    if (
      this.lastTrigger &&
      typeof this.lastTrigger.focus === "function" &&
      document.contains(this.lastTrigger)
    ) {
      this.lastTrigger.focus();
    }
    this.lastTrigger = null;
  }

  _handleOverlayClick(event) {
    if (event.target === this.overlay) {
      this.close();
    }
  }

  _handleCloseClick() {
    this.close();
  }

  _handleKeyDown(event) {
    if (!this.isOpen) return;

    if (event.key === "Escape") {
      event.preventDefault();
      this.close();
      return;
    }

    if (event.key === "Tab") {
      const focusable = getFocusableElements(this.panel);
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  _createFieldRow(label, valueNode, extraClass = "") {
    const row = document.createElement("div");
    row.className = extraClass ? `drawer-field ${extraClass}` : "drawer-field";

    const dt = document.createElement("dt");
    dt.className = "drawer-field-label";
    dt.textContent = label;

    const dd = document.createElement("dd");
    dd.className = "drawer-field-value";
    if (typeof valueNode === "string") {
      dd.textContent = valueNode;
    } else {
      dd.appendChild(valueNode);
    }

    row.append(dt, dd);
    return row;
  }

  _renderRecord(entry) {
    const record = entry && entry.record ? entry.record : entry;
    this.contentContainer.textContent = "";
    const fragment = document.createDocumentFragment();

    const identity = document.createElement("div");
    identity.className = "drawer-identity";

    const metaRow = document.createElement("div");
    metaRow.className = "drawer-meta-row";

    const statusBadge = document.createElement("span");
    statusBadge.className = `status-badge ${getStatusClassName(record.status)}`;
    const dot = document.createElement("span");
    dot.className = "status-dot";
    dot.setAttribute("aria-hidden", "true");
    statusBadge.append(dot, document.createTextNode(record.status));
    metaRow.appendChild(statusBadge);

    if (
      entry &&
      entry.matchLabel &&
      entry.matchKey &&
      entry.matchKey !== "browse_all"
    ) {
      const matchNote = document.createElement("span");
      matchNote.className = "drawer-match-note tabular";
      const tier = entry.rankingTier ?? entry.score;
      const simText =
        typeof entry.hybridScore === "number" && entry.hybridScore < 1
          ? `, sim ${entry.hybridScore.toFixed(2)}`
          : "";
      matchNote.textContent = `${entry.matchLabel} (tier ${tier}${simText})`;
      metaRow.appendChild(matchNote);
    }

    identity.appendChild(metaRow);

    const title = document.createElement("h2");
    title.id = "company-drawer-title";
    title.className = "drawer-company-name";
    title.textContent = record.name;
    identity.appendChild(title);

    if (record.old_name && record.old_name.trim() !== "") {
      const former = document.createElement("p");
      former.className = "drawer-former-line";
      former.textContent = `Formerly ${record.old_name}`;
      identity.appendChild(former);
    }

    fragment.appendChild(identity);

    const highlights = document.createElement("div");
    highlights.className = "drawer-highlights";

    const capCell = document.createElement("div");
    capCell.className = "drawer-highlight-cell";
    const capLabel = document.createElement("span");
    capLabel.className = "drawer-highlight-label";
    capLabel.textContent = "Paid-up capital";
    const capFigure = document.createElement("span");
    capFigure.className = "drawer-highlight-figure tabular";
    capFigure.textContent = formatInrExact(record.paid_up_capital_inr);
    const capSub = document.createElement("span");
    capSub.className = "drawer-highlight-sub tabular";
    capSub.textContent = formatCompactInr(record.paid_up_capital_inr);
    capCell.append(capLabel, capFigure, capSub);

    const dateCell = document.createElement("div");
    dateCell.className = "drawer-highlight-cell";
    const dateLabel = document.createElement("span");
    dateLabel.className = "drawer-highlight-label";
    dateLabel.textContent = "Incorporated";
    const dateFigure = document.createElement("span");
    dateFigure.className = "drawer-highlight-figure tabular";
    dateFigure.textContent = formatDateReadable(record.incorporated);
    const dateSub = document.createElement("span");
    dateSub.className = "drawer-highlight-sub is-muted tabular";
    dateSub.textContent = record.incorporated;
    dateCell.append(dateLabel, dateFigure, dateSub);

    highlights.append(capCell, dateCell);
    fragment.appendChild(highlights);

    const cinBar = document.createElement("div");
    cinBar.className = "drawer-cin-bar";

    const cinMeta = document.createElement("div");
    cinMeta.className = "drawer-cin-meta";
    const cinLabel = document.createElement("span");
    cinLabel.className = "drawer-cin-label";
    cinLabel.textContent = "Company number (CIN)";
    const cinValue = document.createElement("span");
    cinValue.className = "drawer-cin-code";
    cinValue.textContent = record.company_number;
    cinMeta.append(cinLabel, cinValue);

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "drawer-copy-btn";
    copyBtn.textContent = "Copy CIN";
    copyBtn.setAttribute("aria-label", `Copy CIN ${record.company_number}`);
    copyBtn.addEventListener("click", () => {
      this._copyText(record.company_number, copyBtn);
    });

    cinBar.append(cinMeta, copyBtn);
    fragment.appendChild(cinBar);

    const listTitle = document.createElement("h3");
    listTitle.className = "drawer-section-title";
    listTitle.textContent = "All 7 source fields";
    fragment.appendChild(listTitle);

    const dl = document.createElement("dl");
    dl.className = "drawer-field-list";

    dl.appendChild(this._createFieldRow("Current company name", record.name));

    if (record.old_name && record.old_name.trim() !== "") {
      dl.appendChild(
        this._createFieldRow("Previous company name", record.old_name),
      );
    } else {
      const emptyOld = document.createElement("span");
      emptyOld.className = "drawer-muted-value";
      emptyOld.textContent = "None recorded";
      dl.appendChild(this._createFieldRow("Previous company name", emptyOld));
    }

    dl.appendChild(
      this._createFieldRow("Company number", record.company_number, "is-mono"),
    );
    dl.appendChild(this._createFieldRow("State", record.state));

    const statusValue = document.createElement("span");
    statusValue.className = `status-badge ${getStatusClassName(record.status)}`;
    const statusDot2 = document.createElement("span");
    statusDot2.className = "status-dot";
    statusDot2.setAttribute("aria-hidden", "true");
    statusValue.append(statusDot2, document.createTextNode(record.status));
    dl.appendChild(this._createFieldRow("Company status", statusValue));

    const dateWrap = document.createElement("div");
    dateWrap.className = "drawer-compound-value";
    const readableDate = document.createElement("span");
    readableDate.textContent = formatDateReadable(record.incorporated);
    const isoDate = document.createElement("span");
    isoDate.className = "drawer-sub-value tabular";
    isoDate.textContent = `ISO: ${record.incorporated}`;
    dateWrap.append(readableDate, isoDate);
    dl.appendChild(this._createFieldRow("Incorporation date", dateWrap));

    const capWrap = document.createElement("div");
    capWrap.className = "drawer-compound-value";
    const exactCap = document.createElement("span");
    exactCap.className = "tabular";
    exactCap.textContent = formatInrExact(record.paid_up_capital_inr);
    const compactCap = document.createElement("span");
    compactCap.className = "drawer-sub-value tabular";
    compactCap.textContent = `Raw INR: ${record.paid_up_capital_inr}`;
    capWrap.append(exactCap, compactCap);
    dl.appendChild(this._createFieldRow("Paid-up capital (INR)", capWrap));

    fragment.appendChild(dl);
    this.contentContainer.appendChild(fragment);
  }

  async _copyText(text, button) {
    try {
      if (
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(text);
      } else {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.className = "sr-only";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        document.body.removeChild(helper);
      }
      if (this.copyTimer !== null) {
        clearTimeout(this.copyTimer);
      }
      const prev = "Copy CIN";
      button.textContent = "Copied";
      button.classList.add("is-copied");
      this.onCopyCin(text, true);
      this.copyTimer = setTimeout(() => {
        this.copyTimer = null;
        button.textContent = prev;
        button.classList.remove("is-copied");
      }, 1600);
    } catch {
      this.onCopyCin(text, false);
    }
  }

  destroy() {
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    if (this.copyTimer !== null) {
      clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
    document.removeEventListener("keydown", this._handleKeyDown);
    if (this.closeButton) {
      this.closeButton.removeEventListener("click", this._handleCloseClick);
    }
    if (this.overlay) {
      this.overlay.removeEventListener("click", this._handleOverlayClick);
    }
  }
}
