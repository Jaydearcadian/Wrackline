// Runs in <head>, before first paint, so a visitor who turned Calm water on never sees a frame of motion. It is a file,
// not an inline script, so the pages' Content Security Policy can say script-src 'self' (audit F-13).
try { if (localStorage.getItem("wl-calm") === "1") document.documentElement.dataset.calm = ""; } catch { /* storage blocked: motion follows the OS setting */ }
