(() => {
  const KEY = "filesure-theme";
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const read = () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  };
  const current = () => (root.dataset.theme === "dark" ? "dark" : "light");

  function apply(theme, save) {
    root.dataset.theme = theme;
    root.classList.toggle("dark", theme === "dark");
    root.style.colorScheme = theme;
    if (save) {
      try {
        localStorage.setItem(KEY, theme);
      } catch {}
    }
    dispatchEvent(new CustomEvent("themechange", { detail: theme }));
  }

  system.addEventListener("change", (e) => {
    if (!read()) apply(e.matches ? "dark" : "light");
  });
  addEventListener("storage", (e) => {
    if (e.key === KEY && (e.newValue === "dark" || e.newValue === "light")) {
      apply(e.newValue);
    }
  });

  const polygon = (pts) =>
    `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(",")})`;

  function spread({ x, y }, w, h) {
    const steps = 96;
    const frames = 40;
    const max = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 4;
    const random = (a, b) => a + Math.random() * (b - a);
    const waves = [
      [2, 0.34],
      [3, 0.28],
      [5, 0.2],
      [7, 0.12],
      [11, 0.06],
    ].map(([k, amp]) => ({
      k,
      amp: amp * random(0.7, 1.3),
      phase: random(0, Math.PI * 2),
      drift: random(2.5, 7) * (Math.random() < 0.5 ? -1 : 1),
    }));
    return Array.from({ length: frames + 1 }, (_, f) => {
      const t = f / frames;
      const radius = max * (1 - Math.pow(1 - t, 1.6));
      const rough = 0.24 * (1 - t * t);
      return {
        clipPath: polygon(
          Array.from({ length: steps }, (_, i) => {
            const a = (i / steps) * Math.PI * 2;
            const n = waves.reduce(
              (s, v) => s + v.amp * Math.sin(v.k * a + v.phase + v.drift * t),
              0,
            );
            const r = radius * (1 + rough * n);
            return [x + r * Math.cos(a), y + r * Math.sin(a)];
          }),
        ),
      };
    });
  }

  let running = null;
  let named = null;

  function toggle(source) {
    const flip = () => apply(current() === "dark" ? "light" : "dark", true);
    if (!document.startViewTransition || reduced.matches || document.hidden) {
      return flip();
    }

    running?.skipTransition();
    const box = source?.getBoundingClientRect();
    const origin = box
      ? { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      : { x: innerWidth, y: 0 };
    if (named) named.style.viewTransitionName = "";
    named = source || null;
    if (named) named.style.viewTransitionName = "fs-toggle";
    root.dataset.switching = "spread";

    const transition = (running = document.startViewTransition(flip));
    let animation;
    transition.ready
      .then(() => {
        animation = root.animate(spread(origin, innerWidth, innerHeight), {
          delay: 150,
          duration: 700,
          easing: "linear",
          fill: "both",
          pseudoElement: "::view-transition-new(root)",
        });
      })
      .catch(() => {});
    transition.finished.finally(() => {
      animation?.cancel();
      if (running !== transition) return;
      running = null;
      if (named) named.style.viewTransitionName = "";
      named = null;
      delete root.dataset.switching;
    });
  }

  window.FileSureTheme = { get: current, set: (t) => apply(t, true), toggle };

  const rays = Array.from(
    { length: 8 },
    (_, i) => `<path d="M0 -31V-41" transform="rotate(${i * 45})"/>`,
  ).join("");
  const star = (x, y, s) =>
    `<path transform="translate(${x} ${y}) scale(${s})" d="M0-9Q1.5-1.5 9 0Q1.500 1.500 0 9Q-1.500 1.500-9 0Q-1.500-1.5 0-9Z"/>`;
  const grad = (id, stops, x2 = 1, y2 = 1) =>
    `<linearGradient id="${id}" x2="${x2}" y2="${y2}">${stops
      .map(
        ([o, c, a = 1]) =>
          `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`,
      )
      .join("")}</linearGradient>`;
  const pill = 'x="2" y="2" width="384" height="152" rx="76"';
  const wave1 =
    "M105 156C150 140 170 112 212 111C255 112 280 52 334 52C362 52 376 70 390 84V156Z";
  const wave2 =
    "M80 156C130 150 150 120 185 122C220 126 235 142 275 128C320 108 355 92 390 102V156Z";

  const shadowCss = `
    :host { display:inline-block; }
    button { all:unset; display:block; width:100%; height:100%; cursor:pointer; border-radius:999px;
      -webkit-tap-highlight-color:transparent; box-shadow:0 3px 10px #4b4f9a26;
      transition:box-shadow .3s ease, transform .3s ease; }
    button:hover, button.hover { transform:translateY(-1px); box-shadow:0 0 0 1px #5570f5, 0 0 14px 2px #4766ff88; }
    .dark:hover, .dark.hover { box-shadow:0 0 0 1px #c3c2ff, 0 0 14px 2px #7b6cff99; }
    button:focus-visible { outline:2px solid #5b6cff; outline-offset:3px; }
    button:active { transform:scale(.97); }
    svg { display:block; width:100%; height:100%; overflow:visible; }
    .night, .wave, .rim { transition:opacity .35s ease .25s, filter .3s, stroke .35s; }
    .sun, .moon { transition:filter .3s; }
    .sun { transform:translate(92px,78px); }
    .moon { transform:translate(312px,78px); }
    .night, .moon, .dark .sun { opacity:0; }
    .dark .night, .dark .moon { opacity:1; }
    .sun { fill:#2f55ee; stroke:#2f55ee; stroke-width:7; stroke-linecap:round; }
    .moon { fill:url(#moonFill); filter:drop-shadow(0 0 7px #9d9bffaa); }
    button:hover .moon, .hover .moon { filter:drop-shadow(0 0 13px #c0bdff); }
    button:hover .wave, .hover .wave { filter:brightness(1.12) saturate(1.2); }
    .rim { fill:none; stroke:#c9cbe6; stroke-width:4; }
    .dark .rim { stroke:#4a4d70; }
    .fx, .orb { opacity:0; }
    .orb-ball { filter:drop-shadow(0 0 10px #fff); }
    @media (prefers-reduced-motion:reduce) { * { transition:none !important; } }
  `;

  const svgMarkup = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 388 156" aria-hidden="true">
    <defs>
      <clipPath id="clip"><rect ${pill}/></clipPath>
      ${grad("day", [
        [0, "#fbfbff"],
        [1, "#dfe4ff"],
      ])}
      ${grad("nightFill", [
        [0, "#1b1f3f"],
        [0.6, "#20244c"],
        [1, "#2d2b68"],
      ])}
      ${grad(
        "dayWave",
        [
          [0, "#8fa6ff", 0.65],
          [1, "#cfd6ff", 0.5],
        ],
        0,
        1,
      )}
      ${grad(
        "nightWave",
        [
          [0, "#514fbc", 0.9],
          [1, "#282c68", 0.8],
        ],
        0,
        1,
      )}
      ${grad("moonFill", [
        [0, "#fff"],
        [1, "#b9bcff"],
      ])}
      ${grad(
        "toDark",
        [
          [0, "#eef0ff"],
          [0.38, "#dfe2ff"],
          [0.64, "#535ac4"],
          [1, "#2a3175"],
        ],
        1,
        0,
      )}
      ${grad(
        "toLight",
        [
          [0, "#171b3a"],
          [0.4, "#292e68"],
          [0.66, "#8b8cf2"],
          [1, "#babcff"],
        ],
        1,
        0,
      )}
      ${grad(
        "trail",
        [
          [0, "#fff", 0.85],
          [1, "#fff", 0],
        ],
        1,
        0,
      )}
      <radialGradient id="ball" cx=".4" cy=".35"><stop stop-color="#fff"/><stop offset="1" stop-color="#d9dbff"/></radialGradient>
    </defs>
    <g clip-path="url(#clip)">
      <rect ${pill} fill="url(#day)"/>
      <g class="wave" fill="url(#dayWave)"><path d="${wave1}"/><path d="${wave2}" opacity=".55"/></g>
      <g class="night">
        <rect ${pill} fill="url(#nightFill)"/>
        <g class="wave" fill="url(#nightWave)"><path d="${wave1}"/><path d="${wave2}" opacity=".6"/></g>
        <g fill="#dcdcff">${star(172, 42, 0.8)}${star(250, 52, 0.45)}${star(208, 80, 0.2)}${star(314, 98, 0.3)}</g>
      </g>
      <rect class="fx" ${pill}/>
    </g>
    <rect class="rim" ${pill}/>
    <path d="M34 42Q52 13 92 9H300" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" opacity=".35"/>
    <g class="sun"><circle r="23" stroke="none"/>${rays}</g>
    <g class="moon"><path d="M4-33A33 33 0 1 0 33 14A27 27 0 0 1 4-33Z"/></g>
    <g class="orb">
      <g class="trail" fill="url(#trail)"><rect x="24" y="-23" width="95" height="7" rx="3"/><rect x="34" y="-3" width="100" height="7" rx="3"/><rect x="24" y="18" width="80" height="6" rx="3"/></g>
      <circle r="50" fill="#c5c8ff" opacity=".35"/>
      <circle r="39" fill="url(#ball)" class="orb-ball"/>
    </g>
  </svg>`;

  const sheet =
    typeof CSSStyleSheet === "function" ? new CSSStyleSheet() : null;
  if (sheet && typeof sheet.replaceSync === "function") {
    sheet.replaceSync(shadowCss);
  }
  const parser = new DOMParser();
  const at = (x, extra = "") => `translate(${x}px,78px) ${extra}`;
  const ease = "cubic-bezier(.45,.05,.25,1)";

  class ThemeToggle extends HTMLElement {
    connectedCallback() {
      if (!this.shadowRoot) {
        const shadow = this.attachShadow({ mode: "open" });
        if (sheet && "adoptedStyleSheets" in shadow) {
          shadow.adoptedStyleSheets = [sheet];
        } else {
          const styleEl = document.createElement("style");
          styleEl.textContent = shadowCss;
          shadow.appendChild(styleEl);
        }
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("role", "switch");
        button.setAttribute("aria-label", "Dark mode");
        const svgDoc = parser.parseFromString(svgMarkup, "image/svg+xml");
        button.appendChild(document.importNode(svgDoc.documentElement, true));
        shadow.appendChild(button);
        this.button = button;
        this.button.addEventListener("click", () => toggle(this));
      }
      this.demo = this.getAttribute("demo");
      this.render(this.getAttribute("mode") || current());
      this.onTheme = (e) => {
        if (!this.demo) this.render(e.detail, true);
      };
      addEventListener("themechange", this.onTheme);
      if (this.demo === "hover") this.button.classList.add("hover");
      if (this.demo === "active") {
        this.play(this.mode, 0.35);
        this.shadowRoot.querySelector(".rim").style.stroke =
          this.mode === "dark" ? "#c9cbe6" : "#4a4d70";
      }
      if (this.demo) {
        this.button.tabIndex = -1;
        this.style.pointerEvents = "none";
        this.setAttribute("aria-hidden", "true");
      }
    }

    disconnectedCallback() {
      removeEventListener("themechange", this.onTheme);
    }

    render(mode, animate) {
      const changed = this.mode && this.mode !== mode;
      this.mode = mode;
      this.button.classList.toggle("dark", mode === "dark");
      this.button.setAttribute("aria-checked", String(mode === "dark"));
      if (animate && changed && !reduced.matches) this.play(mode);
    }

    play(mode, freeze) {
      const q = (s) => this.shadowRoot.querySelector(s);
      const dark = mode === "dark";
      const SUN = 92;
      const MOON = 312;
      const from = dark ? SUN : MOON;
      const to = dark ? MOON : SUN;
      const incoming = q(dark ? ".moon" : ".sun");
      const outgoing = q(dark ? ".sun" : ".moon");
      const orb = q(".orb");
      const fx = q(".fx");

      const busy = this.anims?.some((a) => a.playState === "running");
      const now = (el, rest) =>
        busy ? Number(getComputedStyle(el).opacity) : rest;
      const x0 = busy
        ? new DOMMatrix(getComputedStyle(orb).transform).m41
        : from;
      const start = {
        orb: now(orb, 0),
        fx: now(fx, 0),
        in: now(incoming, 0),
        out: now(outgoing, 1),
      };
      this.anims?.forEach((a) => a.cancel());
      this.anims = [];

      fx.setAttribute("fill", `url(#${dark ? "toDark" : "toLight"})`);
      q(".trail").style.transform = `scaleX(${dark ? -1 : 1})`;
      const run = (el, frames) => {
        const a = el.animate(frames, { duration: 850, easing: ease });
        if (freeze) {
          a.pause();
          a.currentTime = 850 * freeze;
        }
        this.anims.push(a);
      };
      run(fx, [
        { opacity: start.fx },
        { opacity: 1, offset: 0.25 },
        { opacity: 1, offset: 0.55 },
        { opacity: 0 },
      ]);
      run(orb, [
        { opacity: start.orb, transform: at(x0, busy ? "" : "scale(.5)") },
        { opacity: 1, transform: at((x0 + to) / 2), offset: 0.42 },
        { opacity: 1, transform: at(to), offset: 0.75 },
        { opacity: 0, transform: at(to, "scale(.6)") },
      ]);
      run(outgoing, [
        { opacity: start.out, transform: at(from) },
        { opacity: start.out, transform: at(from), offset: 0.12 },
        {
          opacity: 0,
          transform: at(from, "rotate(90deg) scale(.4)"),
          offset: 0.45,
        },
        { opacity: 0, transform: at(from, "scale(.4)") },
      ]);
      run(incoming, [
        { opacity: start.in, transform: at(to, "rotate(-90deg) scale(.4)") },
        {
          opacity: start.in,
          transform: at(to, "rotate(-90deg) scale(.4)"),
          offset: 0.6,
        },
        { opacity: 1, transform: at(to) },
      ]);
    }
  }

  if (!customElements.get("theme-toggle")) {
    customElements.define("theme-toggle", ThemeToggle);
  }
})();
