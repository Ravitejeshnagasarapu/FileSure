const SVG_NS = "http://www.w3.org/2000/svg";
const MENU_GAP = 6;
const VIEWPORT_PAD = 8;
const MAX_MENU_HEIGHT = 300;
const MIN_SPACE_BELOW = 180;

const openInstances = new Set();

function createSvgIcon(paths, className, size = 16) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 20 20");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add(className);
  for (const d of paths) {
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "1.8");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.appendChild(path);
  }
  return svg;
}

export function closeAllCustomSelects(except = null) {
  for (const instance of openInstances) {
    if (instance !== except) {
      instance.close({ restoreFocus: false });
    }
  }
}

export class CustomSelect {
  constructor(selectEl, { onBeforeOpen } = {}) {
    this.select = selectEl;
    this.onBeforeOpen =
      typeof onBeforeOpen === "function" ? onBeforeOpen : () => {};
    this.id = selectEl.id || `fs-select-${Math.random().toString(36).slice(2, 8)}`;
    this.listboxId = `${this.id}-listbox`;
    this.isOpen = false;
    this.activeIndex = -1;
    this.options = [];
    this.optionButtons = [];
    this.typeBuffer = "";
    this.typeTimer = null;
    this.closeTimer = null;
    this.posRaf = null;
    this.menu = null;
    this.list = null;

    this._onDocumentPointerDown = this._onDocumentPointerDown.bind(this);
    this._onDocumentKeyDown = this._onDocumentKeyDown.bind(this);
    this._onWindowResize = this._onWindowResize.bind(this);
    this._onWindowScroll = this._onWindowScroll.bind(this);
    this._onTriggerClick = this._onTriggerClick.bind(this);
    this._onTriggerKeyDown = this._onTriggerKeyDown.bind(this);
    this._onNativeChange = () => this.syncValue();

    this._buildTrigger();
    this.sync();
  }

  _resolveLabelText() {
    if (this.select.id) {
      const label = document.querySelector(`label[for="${this.select.id}"]`);
      if (label && label.textContent) {
        return label.textContent.trim();
      }
    }
    return this.select.getAttribute("aria-label") || "Select option";
  }

  _buildTrigger() {
    const parent = this.select.parentNode;
    this.wrapper = document.createElement("div");
    this.wrapper.className = "fs-select";

    this.trigger = document.createElement("button");
    this.trigger.type = "button";
    this.trigger.className = "fs-select-trigger";
    this.trigger.id = `${this.id}-trigger`;
    this.trigger.setAttribute("role", "combobox");
    this.trigger.setAttribute("aria-haspopup", "listbox");
    this.trigger.setAttribute("aria-expanded", "false");
    this.trigger.setAttribute("aria-controls", this.listboxId);
    this.trigger.setAttribute("aria-label", this._resolveLabelText());

    this.valueEl = document.createElement("span");
    this.valueEl.className = "fs-select-value";

    this.chevronEl = createSvgIcon(
      ["M5.5 7.75L10 12.25L14.5 7.75"],
      "fs-select-chevron",
      16,
    );

    this.trigger.append(this.valueEl, this.chevronEl);
    this.trigger.addEventListener("click", this._onTriggerClick);
    this.trigger.addEventListener("keydown", this._onTriggerKeyDown);

    this.select.addEventListener("change", this._onNativeChange);
    this.select.classList.add("fs-select-native");
    this.select.tabIndex = -1;
    this.select.setAttribute("aria-hidden", "true");

    if (parent) {
      parent.insertBefore(this.wrapper, this.select);
      this.wrapper.append(this.select, this.trigger);
    }
  }

  sync() {
    const disabled = Boolean(this.select.disabled);
    this.trigger.disabled = disabled;
    this.wrapper.classList.toggle("is-disabled", disabled);
    if (disabled && this.isOpen) {
      this.close({ restoreFocus: false });
    }
    this.syncValue();
    if (this.isOpen) {
      this._readOptions();
      this._renderOptions();
      this._positionMenu();
    }
  }

  _readOptions() {
    this.options = [...this.select.options].map((opt, index) => ({
      index,
      value: opt.value,
      label: opt.textContent ? opt.textContent.trim() : opt.value,
      disabled: opt.disabled,
    }));
  }

  syncValue() {
    const selectedIndex = this.select.selectedIndex;
    const selected =
      selectedIndex >= 0 && this.select.options[selectedIndex]
        ? this.select.options[selectedIndex]
        : this.select.options[0];
    const label = selected
      ? selected.textContent.trim()
      : "";
    this.valueEl.textContent = label;
    const isNonDefault =
      Boolean(this.select.value) && this.select.selectedIndex > 0;
    this.wrapper.classList.toggle("has-value", isNonDefault);
    this.trigger.setAttribute(
      "aria-label",
      `${this._resolveLabelText()}: ${label}`,
    );
    if (this.isOpen && this.optionButtons.length > 0) {
      this._syncOptionStates();
    }
  }

  _ensureMenu() {
    if (this.menu) return;
    const menu = document.createElement("div");
    menu.className = "fs-select-menu";
    menu.dataset.placement = "bottom";
    menu.hidden = true;

    const list = document.createElement("ul");
    list.className = "fs-select-list";
    list.id = this.listboxId;
    list.setAttribute("role", "listbox");
    list.setAttribute("aria-label", this._resolveLabelText());
    list.tabIndex = -1;

    menu.appendChild(list);
    this.menu = menu;
    this.list = list;
  }

  _renderOptions() {
    this._ensureMenu();
    const list = this.list;
    list.textContent = "";
    this.optionButtons = [];
    const currentValue = this.select.value;
    const fragment = document.createDocumentFragment();

    for (const opt of this.options) {
      const li = document.createElement("li");
      li.className = "fs-select-option";
      li.id = `${this.id}-opt-${opt.index}`;
      li.setAttribute("role", "option");
      const isSelected = opt.value === currentValue;
      li.setAttribute("aria-selected", String(isSelected));
      if (opt.disabled) {
        li.setAttribute("aria-disabled", "true");
        li.classList.add("is-disabled");
      }

      const text = document.createElement("span");
      text.className = "fs-select-option-label";
      text.textContent = opt.label;
      li.appendChild(text);

      if (isSelected) {
        const check = createSvgIcon(
          ["M4.5 10.5L8.25 14.25L15.5 6.25"],
          "fs-select-check",
          15,
        );
        li.appendChild(check);
      }

      li.addEventListener("pointerenter", () => {
        if (opt.disabled) return;
        this._setActiveIndex(opt.index, { scroll: false });
      });

      li.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });

      li.addEventListener("click", () => {
        if (opt.disabled) return;
        this._selectIndex(opt.index);
      });

      this.optionButtons.push(li);
      fragment.appendChild(li);
    }

    list.appendChild(fragment);
    this._syncOptionStates();
  }

  _syncOptionStates() {
    const currentValue = this.select.value;
    for (let i = 0; i < this.optionButtons.length; i += 1) {
      const li = this.optionButtons[i];
      const opt = this.options[i];
      const isSelected = Boolean(opt && opt.value === currentValue);
      li.setAttribute("aria-selected", String(isSelected));
      li.classList.toggle("is-selected", isSelected);
      li.classList.toggle("is-active", i === this.activeIndex);
      const existingCheck = li.querySelector(".fs-select-check");
      if (isSelected && !existingCheck) {
        li.appendChild(
          createSvgIcon(
            ["M4.5 10.5L8.25 14.25L15.5 6.25"],
            "fs-select-check",
            15,
          ),
        );
      } else if (!isSelected && existingCheck) {
        existingCheck.remove();
      }
    }
    if (this.activeIndex >= 0 && this.optionButtons[this.activeIndex]) {
      this.trigger.setAttribute(
        "aria-activedescendant",
        this.optionButtons[this.activeIndex].id,
      );
    } else {
      this.trigger.removeAttribute("aria-activedescendant");
    }
  }

  _setActiveIndex(nextIndex, { scroll = true } = {}) {
    if (nextIndex < 0 || nextIndex >= this.options.length) return;
    if (this.options[nextIndex].disabled) return;
    this.activeIndex = nextIndex;
    this._syncOptionStates();
    if (scroll && this.optionButtons[nextIndex]) {
      this.optionButtons[nextIndex].scrollIntoView({ block: "nearest" });
    }
  }

  _findNextEnabled(start, step) {
    const len = this.options.length;
    if (len === 0) return -1;
    let idx = start;
    for (let i = 0; i < len; i += 1) {
      idx = (idx + step + len) % len;
      if (!this.options[idx].disabled) return idx;
    }
    return -1;
  }

  _findSelectedEnabledIndex() {
    const sel = this.select.selectedIndex;
    if (sel >= 0 && this.options[sel] && !this.options[sel].disabled) {
      return sel;
    }
    return this._findNextEnabled(-1, 1);
  }

  _positionMenu() {
    if (!this.menu || !this.isOpen) return;
    const rect = this.trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const spaceBelow = vh - rect.bottom - MENU_GAP - VIEWPORT_PAD;
    const spaceAbove = rect.top - MENU_GAP - VIEWPORT_PAD;
    const openUpward =
      spaceBelow < MIN_SPACE_BELOW && spaceAbove > spaceBelow;

    const availableHeight = Math.max(
      120,
      Math.min(MAX_MENU_HEIGHT, openUpward ? spaceAbove : spaceBelow),
    );
    const minWidth = Math.max(rect.width, 196);
    const maxWidth = Math.max(160, vw - VIEWPORT_PAD * 2);
    const menuWidth = Math.min(minWidth, maxWidth);

    let left = rect.left;
    if (left + menuWidth > vw - VIEWPORT_PAD) {
      left = Math.max(VIEWPORT_PAD, vw - VIEWPORT_PAD - menuWidth);
    }
    if (left < VIEWPORT_PAD) {
      left = VIEWPORT_PAD;
    }

    this.menu.dataset.placement = openUpward ? "top" : "bottom";
    this.menu.style.width = `${Math.round(menuWidth)}px`;
    this.menu.style.left = `${Math.round(left)}px`;
    this.list.style.maxHeight = `${Math.round(availableHeight)}px`;

    if (openUpward) {
      this.menu.style.top = "auto";
      this.menu.style.bottom = `${Math.round(vh - rect.top + MENU_GAP)}px`;
    } else {
      this.menu.style.bottom = "auto";
      this.menu.style.top = `${Math.round(rect.bottom + MENU_GAP)}px`;
    }
  }

  open(initialIndex = null) {
    if (this.select.disabled || this.isOpen) return;
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }

    this.onBeforeOpen();
    closeAllCustomSelects(this);
    this._ensureMenu();
    if (!this.menu.isConnected) {
      document.body.appendChild(this.menu);
    }

    this.isOpen = true;
    openInstances.add(this);
    this._readOptions();
    this.activeIndex =
      typeof initialIndex === "number"
        ? initialIndex
        : this._findSelectedEnabledIndex();
    this._renderOptions();
    this.menu.hidden = false;
    this.trigger.setAttribute("aria-expanded", "true");
    this.wrapper.classList.add("is-open");

    this._positionMenu();
    if (this.activeIndex >= 0 && this.optionButtons[this.activeIndex]) {
      this.optionButtons[this.activeIndex].scrollIntoView({ block: "nearest" });
    }

    requestAnimationFrame(() => {
      if (this.isOpen && this.menu) {
        this.menu.classList.add("is-open");
      }
    });

    document.addEventListener("pointerdown", this._onDocumentPointerDown, true);
    document.addEventListener("keydown", this._onDocumentKeyDown, true);
    window.addEventListener("resize", this._onWindowResize, { passive: true });
    window.addEventListener("scroll", this._onWindowScroll, {
      passive: true,
      capture: true,
    });
  }

  close({ restoreFocus = false } = {}) {
    if (!this.isOpen) return;
    this.isOpen = false;
    openInstances.delete(this);

    this.trigger.setAttribute("aria-expanded", "false");
    this.trigger.removeAttribute("aria-activedescendant");
    this.wrapper.classList.remove("is-open");
    this.activeIndex = -1;

    document.removeEventListener(
      "pointerdown",
      this._onDocumentPointerDown,
      true,
    );
    document.removeEventListener("keydown", this._onDocumentKeyDown, true);
    window.removeEventListener("resize", this._onWindowResize);
    window.removeEventListener("scroll", this._onWindowScroll, true);

    if (this.posRaf !== null) {
      cancelAnimationFrame(this.posRaf);
      this.posRaf = null;
    }

    if (this.menu) {
      this.menu.classList.remove("is-open");
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const hideMenu = () => {
        this.closeTimer = null;
        if (!this.isOpen && this.menu) {
          this.menu.hidden = true;
        }
      };
      if (reduced) {
        hideMenu();
      } else {
        this.closeTimer = setTimeout(hideMenu, 170);
      }
    }

    if (restoreFocus && typeof this.trigger.focus === "function") {
      this.trigger.focus({ preventScroll: true });
    }
  }

  _selectIndex(index) {
    const opt = this.options[index];
    if (!opt || opt.disabled) return;
    const changed = this.select.value !== opt.value;
    this.select.value = opt.value;
    this.syncValue();
    this.close({ restoreFocus: true });
    if (changed) {
      this.select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  _onTriggerClick() {
    if (this.isOpen) {
      this.close({ restoreFocus: true });
    } else {
      this.open();
    }
  }

  _handleTypeAhead(key) {
    if (key.length !== 1 || key === " ") return;
    if (this.typeTimer !== null) {
      clearTimeout(this.typeTimer);
    }
    this.typeBuffer += key.toLowerCase();
    this.typeTimer = setTimeout(() => {
      this.typeTimer = null;
      this.typeBuffer = "";
    }, 550);

    const start = this.activeIndex >= 0 ? this.activeIndex : -1;
    const len = this.options.length;
    for (let i = 1; i <= len; i += 1) {
      const idx = (start + i) % len;
      const opt = this.options[idx];
      if (!opt.disabled && opt.label.toLowerCase().startsWith(this.typeBuffer)) {
        if (!this.isOpen) {
          this.open(idx);
        } else {
          this._setActiveIndex(idx);
        }
        return;
      }
    }
  }

  _onTriggerKeyDown(event) {
    const { key } = event;
    if (key === "ArrowDown") {
      event.preventDefault();
      if (!this.isOpen) {
        this.open();
      } else {
        this._setActiveIndex(this._findNextEnabled(this.activeIndex, 1));
      }
      return;
    }

    if (key === "ArrowUp") {
      event.preventDefault();
      if (!this.isOpen) {
        this.open();
      } else {
        this._setActiveIndex(this._findNextEnabled(this.activeIndex, -1));
      }
      return;
    }

    if (key === "Home" && this.isOpen) {
      event.preventDefault();
      this._setActiveIndex(this._findNextEnabled(-1, 1));
      return;
    }

    if (key === "End" && this.isOpen) {
      event.preventDefault();
      this._setActiveIndex(this._findNextEnabled(0, -1));
      return;
    }

    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (!this.isOpen) {
        this.open();
      } else if (this.activeIndex >= 0) {
        this._selectIndex(this.activeIndex);
      } else {
        this.close({ restoreFocus: true });
      }
      return;
    }

    if (key === "Escape" && this.isOpen) {
      event.preventDefault();
      event.stopPropagation();
      this.close({ restoreFocus: true });
      return;
    }

    if (key === "Tab" && this.isOpen) {
      this.close({ restoreFocus: false });
      return;
    }

    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      this._handleTypeAhead(key);
    }
  }

  _onDocumentKeyDown(event) {
    if (!this.isOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      this.close({ restoreFocus: true });
    }
  }

  _onDocumentPointerDown(event) {
    if (!this.isOpen) return;
    if (
      this.wrapper.contains(event.target) ||
      (this.menu && this.menu.contains(event.target))
    ) {
      return;
    }
    this.close({ restoreFocus: false });
  }

  _onWindowResize() {
    if (!this.isOpen) return;
    if (this.posRaf !== null) return;
    this.posRaf = requestAnimationFrame(() => {
      this.posRaf = null;
      this._positionMenu();
    });
  }

  _onWindowScroll(event) {
    if (!this.isOpen) return;
    if (this.menu && this.menu.contains(event.target)) return;
    if (this.posRaf !== null) return;
    this.posRaf = requestAnimationFrame(() => {
      this.posRaf = null;
      if (!this.isOpen) return;
      const rect = this.trigger.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > window.innerHeight) {
        this.close({ restoreFocus: false });
        return;
      }
      this._positionMenu();
    });
  }

  destroy() {
    this.close({ restoreFocus: false });
    if (this.typeTimer !== null) {
      clearTimeout(this.typeTimer);
      this.typeTimer = null;
    }
    if (this.closeTimer !== null) {
      clearTimeout(this.closeTimer);
      this.closeTimer = null;
    }
    this.trigger.removeEventListener("click", this._onTriggerClick);
    this.trigger.removeEventListener("keydown", this._onTriggerKeyDown);
    this.select.removeEventListener("change", this._onNativeChange);
    if (this.menu && this.menu.parentNode) {
      this.menu.parentNode.removeChild(this.menu);
    }
    this.menu = null;
    this.list = null;
    if (this.wrapper && this.wrapper.parentNode) {
      this.select.classList.remove("fs-select-native");
      this.select.removeAttribute("aria-hidden");
      this.select.removeAttribute("tabindex");
      this.wrapper.parentNode.insertBefore(this.select, this.wrapper);
      this.wrapper.parentNode.removeChild(this.wrapper);
    }
  }
}

export function initCustomSelects(selectElements, options = {}) {
  return selectElements
    .filter(Boolean)
    .map((el) => new CustomSelect(el, options));
}
