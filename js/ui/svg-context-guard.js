const SVG_NS = "http://www.w3.org/2000/svg";
const SVG_EXT_RE = /\.svg(?:$|[?#])/i;
const SVG_DATA_RE = /^data:image\/svg\+xml\b/i;

let installed = false;

function isSvgNode(node) {
  if (!node || typeof node !== "object") return false;
  if (node.namespaceURI === SVG_NS) return true;
  if (typeof node.tagName !== "string") return false;

  const tag = node.tagName.toLowerCase();
  if (tag === "svg") return true;

  if (tag === "img") {
    const src = node.currentSrc || (node.getAttribute && node.getAttribute("src")) || "";
    return SVG_EXT_RE.test(src) || SVG_DATA_RE.test(src);
  }

  if (tag === "object" || tag === "embed") {
    const ref =
      (node.getAttribute && (node.getAttribute("data") || node.getAttribute("src"))) ||
      "";
    const type = ((node.getAttribute && node.getAttribute("type")) || "").toLowerCase();
    return SVG_EXT_RE.test(ref) || SVG_DATA_RE.test(ref) || type.includes("svg");
  }

  return false;
}

function isSvgContextEvent(event) {
  if (typeof event.composedPath === "function") {
    const path = event.composedPath();
    for (let i = 0; i < path.length; i += 1) {
      if (isSvgNode(path[i])) return true;
    }
    return false;
  }

  let node = event.target;
  while (node) {
    if (isSvgNode(node)) return true;
    node = node.parentNode;
  }
  return false;
}

function handleSvgEvent(event) {
  if (isSvgContextEvent(event)) {
    event.preventDefault();
  }
}

export function installSvgContextGuard() {
  if (installed || typeof document === "undefined") return;
  installed = true;
  document.addEventListener("contextmenu", handleSvgEvent);
  document.addEventListener("dragstart", handleSvgEvent);
}
