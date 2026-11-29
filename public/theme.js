// Applies a saved light/dark choice before first paint (no flash).
(function () {
  try {
    var t = localStorage.getItem('gn-theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) { /* storage unavailable: follow the OS setting */ }
})();
