// The docs pages' behaviour. The nav is the landing page's (dropNav in shared.js); everything else here is docs-only:
// search, the "On this page" highlight, copy buttons, code tabs, the phone sidebar and focusable scroll regions.
// No inline script runs (CSP script-src 'self'), and nothing here writes markup from data: results are built with h().
import { pauseOffscreen } from "../art.js";
import { $, calmToggle, themeToggle, drawLogo, dropNav, h, paintArrows, rove, slidingHighlight } from "../shared.js";

const live = $("#docs-live");
const say = (text) => { live.textContent = ""; setTimeout(() => (live.textContent = text), 60); };

// ---------------------------------------------------------------- Nav (shared with the landing page)
paintArrows();
calmToggle($("#calm"));
themeToggle($("#theme"));
dropNav();
drawLogo($(".nav .logo .mark"), 0.15);
pauseOffscreen(".ft"); // the footer's tide lines drift only while it is on screen
const navLinks = $("#nav-links");
const hl = slidingHighlight(navLinks, [...navLinks.querySelectorAll("a, .trig")]);
const current = navLinks.querySelector("[data-current]");
document.fonts?.ready.then(() => hl.set(current ?? null));

// ---------------------------------------------------------------- Sidebar on phones: a disclosure
const side = $("#side"), sideBtn = side?.querySelector(".side-toggle");
// The sidebar scrolls on its own: bring the current page into view (the SDK API pages sit low in the list).
const here = side?.querySelector('[aria-current="page"]');
if (here && side.scrollHeight > side.clientHeight) side.scrollTop = Math.max(0, here.offsetTop - side.clientHeight / 2);
sideBtn?.addEventListener("click", () => {
  const open = sideBtn.getAttribute("aria-expanded") !== "true";
  sideBtn.setAttribute("aria-expanded", String(open));
  side.classList.toggle("open", open);
});

// ---------------------------------------------------------------- Scroll regions that really scroll become focusable
// axe "scrollable-region-focusable": a keyboard user must be able to reach a table or code block that scrolls sideways.
function markScrollers() {
  let n = 0;
  document.querySelectorAll(".table-wrap, .code pre").forEach((el) => {
    const scrolls = el.scrollWidth > el.clientWidth + 1;
    if (scrolls && !el.hasAttribute("tabindex")) {
      el.tabIndex = 0;
      el.setAttribute("role", "region");
      // Each region needs its own name (axe landmark-unique).
      const head = el.closest(".prose") && [...document.querySelectorAll(".prose h2, .prose h3")].filter((x) => x.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING).pop();
      el.setAttribute("aria-label", `${el.matches("pre") ? "Code" : "Table"} ${++n}${head ? ` in ${head.textContent.replace(/#$/, "")}` : ""}, scrolls sideways`);
    } else if (scrolls) { n++; } else if (el.getAttribute("tabindex") === "0") {
      el.removeAttribute("tabindex"); el.removeAttribute("role"); el.removeAttribute("aria-label");
    }
  });
}
let resizeT;
addEventListener("resize", () => { clearTimeout(resizeT); resizeT = setTimeout(markScrollers, 150); });
markScrollers();
document.fonts?.ready.then(markScrollers);

// ---------------------------------------------------------------- Copy buttons on code blocks
document.querySelectorAll(".code .copy-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const code = btn.closest(".code").querySelector("code").textContent;
    try {
      await navigator.clipboard.writeText(code);
      btn.textContent = "Copied";
      say("Copied the code to the clipboard.");
    } catch {
      // No clipboard access (an insecure page, or the permission was refused): select the code instead.
      const range = document.createRange();
      range.selectNodeContents(btn.closest(".code").querySelector("code"));
      getSelection().removeAllRanges(); getSelection().addRange(range);
      btn.textContent = "Selected";
      say("Couldn't reach the clipboard. The code is selected: press Control C or Command C to copy it.");
    }
    setTimeout(() => (btn.textContent = "Copy"), 1600);
  });
});

// ---------------------------------------------------------------- Code tabs (SDK / MCP / API)
document.querySelectorAll("[data-tabset]").forEach((set) => {
  const list = set.querySelector('[role="tablist"]'), tabs = [...list.querySelectorAll('[role="tab"]')];
  const pill = slidingHighlight(list, []);
  const select = (tab) => {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1;
      document.getElementById(t.getAttribute("aria-controls")).hidden = !on;
    });
    pill.set(tab);
    markScrollers();
  };
  tabs.forEach((t) => t.addEventListener("click", () => select(t)));
  list.addEventListener("keydown", (e) => rove(tabs, e, select));
  document.fonts?.ready.then(() => pill.set(tabs.find((t) => t.getAttribute("aria-selected") === "true")));
});

// ---------------------------------------------------------------- "On this page": the section being read
const tocLinks = [...document.querySelectorAll(".toc a")];
const heads = tocLinks.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1)))).filter(Boolean);
let ticking = false;
function spy() {
  ticking = false;
  let i = 0;
  heads.forEach((el, k) => { if (el.getBoundingClientRect().top < 140) i = k; });
  if (innerHeight + scrollY >= document.documentElement.scrollHeight - 4) i = heads.length - 1; // the last short section
  tocLinks.forEach((a, k) => (k === i ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current")));
}
if (heads.length) { addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(spy); } }, { passive: true }); spy(); }

// ---------------------------------------------------------------- Search: a modal dialog with a combobox over a JSON index
// "/" or Cmd/Ctrl+K opens it. ArrowUp/ArrowDown move through the results (aria-activedescendant), Enter opens one,
// Escape closes it and focus goes back to where it was. The index is fetched once, on first open.
const dlg = $("#search"), input = $("#search-input"), listEl = $("#search-list"), empty = $("#search-empty"), status = $("#search-status");
const indexUrl = new URL("search-index.json", import.meta.url);
let index = null, results = [], active = -1, opener = null;
const load = () => (index ??= fetch(indexUrl).then((r) => r.json()).catch(() => { index = null; return null; }));
const words = (q) => q.toLowerCase().split(/\s+/).filter(Boolean);

function score(entry, terms, pages) {
  const [pi, head, , text] = entry, page = pages[pi];
  const t = page.t.toLowerCase(), hd = head.toLowerCase(), x = text.toLowerCase();
  let s = 0;
  for (const w of terms) {
    const inT = t.includes(w), inH = hd.includes(w), inX = x.includes(w);
    if (!inT && !inH && !inX) return 0; // every word must match somewhere
    const start = (str) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(str);
    if (inT) s += start(t) ? 12 : 6;
    if (inH) s += hd === w ? 16 : start(hd) ? 9 : 5;
    if (inX) s += 1 + Math.min(4, x.split(w).length - 1) * 0.5;
  }
  if (!head) s += 2; // the page's own entry, before its sections
  return s;
}
/** Text with each matched word wrapped in <mark>, as DOM nodes. */
function marked(text, terms) {
  const out = [], lower = text.toLowerCase();
  let i = 0;
  while (i < text.length) {
    let best = -1, len = 0;
    for (const w of terms) { const j = lower.indexOf(w, i); if (j >= 0 && (best < 0 || j < best)) { best = j; len = w.length; } }
    if (best < 0) { out.push(text.slice(i)); break; }
    if (best > i) out.push(text.slice(i, best));
    out.push(h("mark", {}, text.slice(best, best + len)));
    i = best + len;
  }
  return out;
}
function snippet(text, terms) {
  const lower = text.toLowerCase(), at = Math.min(...terms.map((w) => { const j = lower.indexOf(w); return j < 0 ? Infinity : j; }));
  if (!Number.isFinite(at)) return text.slice(0, 150);
  const from = Math.max(0, at - 50);
  return (from ? "…" : "") + text.slice(from, from + 170) + (from + 170 < text.length ? "…" : "");
}
async function run() {
  const terms = words(input.value);
  const data = await load();
  if (!data) { show([], terms, "The search index couldn't be loaded."); return; }
  if (!terms.length) { show([], terms, ""); return; }
  results = data.entries.map((e) => [score(e, terms, data.pages), e]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, 20)
    .map(([, e]) => ({ page: data.pages[e[0]], head: e[1], anchor: e[2], text: e[3] }));
  show(results, terms);
}
function show(list, terms, message) {
  active = list.length ? 0 : -1;
  listEl.replaceChildren(...list.map((r, k) => h("li", { role: "option", id: `sr-${k}`, "aria-selected": String(k === 0) },
    h("span", { class: "r-h" }, ...marked(r.head || r.page.t, terms)),
    h("span", { class: "r-p" }, r.head ? `${r.page.s} · ${r.page.t}` : r.page.s),
    r.text && h("span", { class: "r-x" }, ...marked(snippet(r.text, terms), terms)))));
  listEl.hidden = !list.length;
  empty.hidden = !!list.length || !terms.length || message !== undefined;
  input.setAttribute("aria-expanded", String(list.length > 0));
  if (active >= 0) input.setAttribute("aria-activedescendant", "sr-0"); else input.removeAttribute("aria-activedescendant");
  status.textContent = message ?? (terms.length ? (list.length ? `${list.length} result${list.length === 1 ? "" : "s"}.` : "Nothing found.") : "");
}
function move(to) {
  if (!results.length) return;
  active = (to + results.length) % results.length;
  [...listEl.children].forEach((li, k) => li.setAttribute("aria-selected", String(k === active)));
  input.setAttribute("aria-activedescendant", `sr-${active}`);
  listEl.children[active].scrollIntoView({ block: "nearest" });
}
function go(k) {
  const r = results[k];
  if (!r) return;
  const url = new URL(r.page.u + (r.anchor ? `#${r.anchor}` : ""), indexUrl);
  dlg.close();
  location.assign(url.href);
}
function openSearch() {
  if (dlg.open) { input.focus(); input.select(); return; }
  opener = document.activeElement;
  dlg.showModal();
  input.focus(); input.select();
  load().then(() => { if (input.value) run(); });
}
dlg.addEventListener("close", () => { if (opener?.isConnected) opener.focus({ preventScroll: true }); opener = null; });
dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); }); // a click on the backdrop
$("#search-close").addEventListener("click", () => dlg.close());
input.addEventListener("input", run);
input.addEventListener("keydown", (e) => {
  if (e.key === "ArrowDown") { e.preventDefault(); move(active + 1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); move(active - 1); }
  else if (e.key === "Enter") { e.preventDefault(); go(active < 0 ? 0 : active); }
});
listEl.addEventListener("mousemove", (e) => { const li = e.target.closest("li"); if (li) move([...listEl.children].indexOf(li)); });
listEl.addEventListener("click", (e) => { const li = e.target.closest("li"); if (li) go([...listEl.children].indexOf(li)); });
document.querySelectorAll("#search-open, [data-search-open]").forEach((b) => b.addEventListener("click", openSearch));
addEventListener("keydown", (e) => {
  const typing = e.target.closest?.("input, textarea, select, [contenteditable='true']");
  if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
  else if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); openSearch(); }
});
