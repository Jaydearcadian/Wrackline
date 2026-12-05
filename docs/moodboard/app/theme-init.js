// The site-wide theme before the first paint: <html data-theme="dark|light">, default "dark", stored under "wl-theme"
// (shared with the landing, the docs and the moodboard). An external file because the CSP refuses inline scripts.
(function () {
  var t = "dark";
  try {
    var s = window.localStorage.getItem("wl-theme");
    if (s === "light" || s === "dark") t = s;
  } catch (e) {
    /* storage blocked: the default */
  }
  document.documentElement.setAttribute("data-theme", t);
})();
