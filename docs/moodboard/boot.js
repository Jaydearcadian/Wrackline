// Runs in <head>, before first paint, so the page never shows a frame in the wrong theme or with motion the visitor turned
// off. It is a file, not an inline script, so the pages' Content Security Policy can say script-src 'self' (audit F-13).
// Theme: dark unless the visitor chose light ("wl-theme"); the OS colour scheme is not consulted (skill decisions.md).
// The app (docs/moodboard/app) reads and writes the same attribute and key.
{ // a block, so nothing leaks into the global scope the other classic scripts share
  const root = document.documentElement;
  try { root.dataset.theme = localStorage.getItem("wl-theme") === "light" ? "light" : "dark"; } catch { root.dataset.theme = "dark"; /* storage blocked */ }
  try { if (localStorage.getItem("wl-calm") === "1") root.dataset.calm = ""; } catch { /* storage blocked: motion follows the OS setting */ }
}
