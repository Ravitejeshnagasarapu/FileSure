import { initSignalParticles } from "../ui/signal-particles.js";
import { installSvgContextGuard } from "../ui/svg-context-guard.js";

function syncThemeTooltip(tooltipEl, theme) {
  if (!tooltipEl) return;
  const current = theme || document.documentElement.dataset.theme || "dark";
  tooltipEl.textContent =
    current === "dark" ? "Switch to light mode" : "Switch to dark mode";
}

function canGoBackSafely() {
  if (window.history.length <= 1) return false;
  if (!document.referrer) return false;
  try {
    const refUrl = new URL(document.referrer);
    if (refUrl.href === window.location.href) return false;
    return true;
  } catch {
    return false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  installSvgContextGuard();
  const tooltipEl = document.getElementById("theme-toggle-tooltip");
  const backBtn = document.getElementById("go-back-btn");
  const canvas = document.getElementById("particle-canvas");

  syncThemeTooltip(tooltipEl);
  window.addEventListener("themechange", (event) => {
    syncThemeTooltip(tooltipEl, event.detail);
  });

  if (backBtn) {
    backBtn.addEventListener("click", () => {
      if (canGoBackSafely()) {
        window.history.back();
        return;
      }
      window.location.assign("/");
    });
  }

  const particles = initSignalParticles(canvas, {
    speed: 1.0,
    hue: 0,
    saturation: 1.0,
    brightness: 1.0,
  });

  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    syncThemeTooltip(tooltipEl);
    if (particles && typeof particles.resume === "function") {
      particles.resume();
    }
  });
});
