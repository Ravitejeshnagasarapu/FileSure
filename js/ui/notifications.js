export class NotificationManager {
  constructor(container) {
    this.container = container;
    this.timers = new Set();
  }

  show(message, tone = "info", durationMs = 3400) {
    if (!this.container) return;

    const toast = document.createElement("div");
    toast.className = `toast toast-${tone}`;
    toast.setAttribute("role", tone === "error" ? "alert" : "status");

    const text = document.createElement("span");
    text.className = "toast-message";
    text.textContent = message;

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "toast-close";
    closeBtn.setAttribute("aria-label", "Dismiss notification");
    closeBtn.textContent = "\u00d7";

    let timer = null;
    let removeTimer = null;
    const removeToast = () => {
      if (timer !== null) {
        clearTimeout(timer);
        this.timers.delete(timer);
        timer = null;
      }
      toast.classList.remove("is-visible");
      if (removeTimer !== null) return;
      removeTimer = setTimeout(() => {
        this.timers.delete(removeTimer);
        if (toast.parentNode) {
          toast.parentNode.removeChild(toast);
        }
      }, 180);
      this.timers.add(removeTimer);
    };

    closeBtn.addEventListener("click", removeToast);
    toast.appendChild(text);
    toast.appendChild(closeBtn);
    this.container.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.add("is-visible");
    });

    timer = setTimeout(() => {
      this.timers.delete(timer);
      timer = null;
      removeToast();
    }, durationMs);
    this.timers.add(timer);
  }

  destroy() {
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}
