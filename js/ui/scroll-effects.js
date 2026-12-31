export function initScrollEffects() {
  const reducedMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const revealNodes = [...document.querySelectorAll("[data-reveal]")];

  const scrollTo = (target, offset = 0) => {
    const behavior = reducedMotion ? "auto" : "smooth";
    if (typeof target === "number") {
      window.scrollTo({ top: Math.max(0, target + offset), behavior });
      return;
    }
    if (target && typeof target.getBoundingClientRect === "function") {
      requestAnimationFrame(() => {
        const top = window.scrollY + target.getBoundingClientRect().top + offset;
        window.scrollTo({ top: Math.max(0, top), behavior });
      });
    }
  };

  if (reducedMotion || typeof IntersectionObserver === "undefined") {
    for (const node of revealNodes) {
      node.classList.add("in");
    }
    return {
      scrollTo,
      stop() {},
      start() {},
      destroy() {},
    };
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08, rootMargin: "0px 0px -4% 0px" },
  );

  for (const node of revealNodes) {
    observer.observe(node);
  }

  return {
    scrollTo,
    stop() {},
    start() {},
    destroy() {
      observer.disconnect();
    },
  };
}
