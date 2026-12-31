const LIGHT_PAPER = "#eef1f6";
const DARK_PAPER = "#0a0a0a";
const FRAME_INTERVAL_MS = 1000 / 30;
const ALPHA_BUCKETS = 6;
const TWO_PI = Math.PI * 2;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export function initSignalParticles(canvas, options = {}) {
  if (!canvas || typeof canvas.getContext !== "function") return null;

  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const speed = clamp(
    typeof options.speed === "number" ? options.speed : 1.0,
    0,
    3,
  );
  const size = clamp(
    typeof options.size === "number" ? options.size : 1.0,
    0.05,
    4,
  );
  const length = clamp(
    typeof options.length === "number" ? options.length : 1.0,
    0.35,
    2.5,
  );
  const hue = clamp(typeof options.hue === "number" ? options.hue : 0, -180, 180);
  const saturation = clamp(
    typeof options.saturation === "number" ? options.saturation : 1.0,
    0,
    2,
  );
  const brightness = clamp(
    typeof options.brightness === "number" ? options.brightness : 1.0,
    0.35,
    1.65,
  );

  const spacing = Math.max(6, Math.round(16 / Math.max(0.35, length)));
  const dotRadius = Number((1.5 * size).toFixed(2));

  if (hue !== 0 || saturation !== 1 || brightness !== 1) {
    canvas.style.filter = `hue-rotate(${hue}deg) saturate(${saturation}) brightness(${brightness})`;
  } else {
    canvas.style.filter = "";
  }

  const reducedMotionQuery =
    typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)")
      : { matches: false };

  let width = 0;
  let height = 0;
  let cols = 0;
  let rows = 0;
  let offsetX = 0;
  let offsetY = 0;
  let dpr = 1;
  let time = 0;
  let rafId = null;
  let bootTimer = null;
  let idleId = null;
  let lastFrameAt = 0;
  let paused = false;
  let destroyed = false;
  let gridHighlight = new Uint8Array(0);
  let rowCos = new Float32Array(0);
  const bucketCoords = Array.from({ length: ALPHA_BUCKETS }, () => []);
  const blueCoords = [];
  const violetCoords = [];
  const darkBucketColors = Array.from({ length: ALPHA_BUCKETS }, (_, b) => {
    const alpha = (((b + 0.5) / ALPHA_BUCKETS) * 0.6).toFixed(3);
    return `rgba(148, 163, 184, ${alpha})`;
  });
  const lightBucketColors = Array.from({ length: ALPHA_BUCKETS }, (_, b) => {
    const alpha = (((b + 0.5) / ALPHA_BUCKETS) * 0.6).toFixed(3);
    return `rgba(36, 48, 68, ${alpha})`;
  });

  const resolveMode = () => {
    if (options.mode === "light" || options.mode === "dark") {
      return options.mode;
    }
    return document.documentElement.dataset.theme === "light"
      ? "light"
      : "dark";
  };

  let currentMode = resolveMode();

  const applyCanvasBg = () => {
    canvas.style.backgroundColor =
      currentMode === "light" ? LIGHT_PAPER : DARK_PAPER;
  };

  const resize = () => {
    width = window.innerWidth || 1;
    height = window.innerHeight || 1;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    cols = Math.floor(width / spacing);
    rows = Math.floor(height / spacing);
    offsetX = (width - cols * spacing) / 2;
    offsetY = (height - rows * spacing) / 2;

    rowCos = new Float32Array(rows + 1);
    const total = (cols + 1) * (rows + 1);
    gridHighlight = new Uint8Array(total);
    let idx = 0;
    for (let i = 0; i <= cols; i += 1) {
      const sinI = Math.sin(i * 12.34);
      for (let j = 0; j <= rows; j += 1) {
        const highlight = sinI * Math.cos(j * 56.78);
        if (highlight > 0.98) {
          gridHighlight[idx] = 1;
        } else if (highlight < -0.98) {
          gridHighlight[idx] = 2;
        }
        idx += 1;
      }
    }
  };

  const drawCoords = (coords, fillStyle) => {
    if (coords.length === 0) return;
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    for (let k = 0; k < coords.length; k += 2) {
      const x = coords[k];
      const y = coords[k + 1];
      ctx.moveTo(x + dotRadius, y);
      ctx.arc(x, y, dotRadius, 0, TWO_PI);
    }
    ctx.fill();
  };

  const drawFrame = () => {
    if (destroyed) return;
    if (width === 0 || height === 0) resize();
    ctx.clearRect(0, 0, width, height);

    const isLight = currentMode === "light";
    for (let b = 0; b < ALPHA_BUCKETS; b += 1) {
      bucketCoords[b].length = 0;
    }
    blueCoords.length = 0;
    violetCoords.length = 0;

    const t1 = time * 0.5;
    const t2 = time * 0.3;
    const t3 = time * 0.8;

    for (let j = 0; j <= rows; j += 1) {
      rowCos[j] = Math.cos(j * 0.1 - t2);
    }

    let idx = 0;
    for (let i = 0; i <= cols; i += 1) {
      const x = offsetX + i * spacing;
      const nx = i * 0.1;
      const sinWave = Math.sin(nx + t1);
      const halfNx = nx * 0.5 + t3;
      for (let j = 0; j <= rows; j += 1) {
        const value = sinWave * rowCos[j] + Math.sin(halfNx - j * 0.05);
        if (value > 0.1) {
          const y = offsetY + j * spacing;
          const kind = gridHighlight[idx];
          if (kind === 1) {
            blueCoords.push(x, y);
          } else if (kind === 2) {
            violetCoords.push(x, y);
          } else {
            const alpha = Math.min(0.6, (value - 0.1) * 0.8);
            const bucket = Math.min(
              ALPHA_BUCKETS - 1,
              Math.max(0, Math.floor((alpha / 0.6) * ALPHA_BUCKETS)),
            );
            bucketCoords[bucket].push(x, y);
          }
        }
        idx += 1;
      }
    }

    const palette = isLight ? lightBucketColors : darkBucketColors;
    for (let b = 0; b < ALPHA_BUCKETS; b += 1) {
      drawCoords(bucketCoords[b], palette[b]);
    }

    drawCoords(blueCoords, isLight ? "#1d4ed8" : "#3b82f6");
    drawCoords(violetCoords, isLight ? "#5b21b6" : "#8b5cf6");
  };

  const loop = (now) => {
    rafId = null;
    if (destroyed || paused || reducedMotionQuery.matches || document.hidden) {
      return;
    }
    if (now - lastFrameAt >= FRAME_INTERVAL_MS) {
      lastFrameAt = now;
      drawFrame();
      time += 0.04 * speed;
    }
    rafId = requestAnimationFrame(loop);
  };

  const start = () => {
    if (destroyed || paused || rafId !== null) return;
    if (reducedMotionQuery.matches) {
      drawFrame();
      return;
    }
    if (!document.hidden) {
      lastFrameAt = 0;
      rafId = requestAnimationFrame(loop);
    }
  };

  const stop = () => {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (bootTimer !== null) {
      clearTimeout(bootTimer);
      bootTimer = null;
    }
    if (idleId !== null && typeof cancelIdleCallback === "function") {
      cancelIdleCallback(idleId);
      idleId = null;
    }
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      stop();
    } else {
      start();
    }
  };

  const onResize = () => {
    resize();
    drawFrame();
  };

  const observer = new MutationObserver(() => {
    const nextMode = resolveMode();
    if (nextMode !== currentMode) {
      currentMode = nextMode;
      applyCanvasBg();
      drawFrame();
    }
  });
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  window.addEventListener("resize", onResize, { passive: true });
  document.addEventListener("visibilitychange", onVisibilityChange);

  const scheduleStart = () => {
    if (destroyed || paused || reducedMotionQuery.matches) return;
    bootTimer = setTimeout(() => {
      bootTimer = null;
      start();
    }, 350);
  };

  applyCanvasBg();
  bootTimer = setTimeout(() => {
    bootTimer = null;
    if (destroyed || paused) return;
    resize();
    rafId = requestAnimationFrame(() => {
      rafId = null;
      drawFrame();
      if (typeof requestIdleCallback === "function") {
        idleId = requestIdleCallback(
          () => {
            idleId = null;
            scheduleStart();
          },
          { timeout: 600 },
        );
      } else {
        scheduleStart();
      }
    });
  }, 60);

  return {
    pause() {
      paused = true;
      stop();
    },
    resume() {
      paused = false;
      start();
    },
    destroy() {
      destroyed = true;
      stop();
      observer.disconnect();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    },
  };
}
