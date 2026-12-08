/* scroll-chain.js (Dec 8 2026) — shared by all apps.
 * Mouse wheel inside a scrollable table/box: when it hits the top/bottom edge, keep scrolling the PAGE.
 * Popups (fixed overlays) are left alone so the page behind them doesn't move. */
(function () {
  if (window.__scrollChain) return; window.__scrollChain = 1;
  function canY(el) { var s = getComputedStyle(el); return /(auto|scroll|overlay)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1; }
  function inFixed(el) { for (var e = el; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true; return false; }
  window.addEventListener('wheel', function (ev) {
    if (ev.ctrlKey || ev.shiftKey || Math.abs(ev.deltaY) < Math.abs(ev.deltaX)) return;
    var dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaMode === 2 ? ev.deltaY * innerHeight : ev.deltaY, box = null;
    for (var el = ev.target; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.nodeType !== 1 || !canY(el)) continue;
      var atTop = el.scrollTop <= 0, atBot = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
      if ((dy < 0 && !atTop) || (dy > 0 && !atBot)) return;   // box can still scroll → browser handles it
      box = el;
    }
    if (!box || inFixed(ev.target)) return;   // not inside a scroll box → normal page scroll already works
    var se = document.scrollingElement || document.documentElement, y = se.scrollTop;
    if ((dy < 0 && y <= 0) || (dy > 0 && y + innerHeight >= se.scrollHeight - 1)) return;
    ev.preventDefault(); window.scrollBy(0, dy);
  }, { passive: false, capture: true });
})();
