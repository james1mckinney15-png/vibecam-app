// Version label and "Update ready" notice (same file in every app; master copy: drew-scripts/tools/app-version/ver.js).
// The running version comes from <meta name="app-version">, which tools/app-version.mjs stamps from sw.js on every
// commit, so the label always matches the service-worker cache name. Any element with data-app-version shows it.
// When the service worker serving this app is newer than the page, a small pill offers one tap to reload into it.
(function () {
  var m = document.querySelector('meta[name=app-version]'), mine = m ? m.content : '';
  window.APP_VERSION = mine;
  var num = function (v) { var x = /(\d+)$/.exec(v || ''); return x ? +x[1] : 0; };
  var base = function (v) { return String(v || '').replace(/\d+$/, ''); };
  var fill = function () { var es = document.querySelectorAll('[data-app-version]'); for (var i = 0; i < es.length; i++) if (es[i].textContent !== mine) es[i].textContent = mine; };
  // Apps redraw their pages, so fill new labels as they appear.
  var start = function () { fill(); new MutationObserver(fill).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  if (!('serviceWorker' in navigator) || !mine) return;
  var sw = navigator.serviceWorker, shown = false;
  var ask = function (w) {
    return new Promise(function (res) {
      if (!w) return res('');
      var ch = new MessageChannel(), t = setTimeout(function () { res(''); }, 3000);
      ch.port1.onmessage = function (e) { clearTimeout(t); res(String(e.data || '')); };
      try { w.postMessage({ type: 'version' }, [ch.port2]); } catch (e) { res(''); }
    });
  };
  var show = function (v) {
    if (shown) return; shown = true;
    var b = document.createElement('button');
    b.id = 'app-update'; b.type = 'button'; b.title = 'New version ' + v + ' is saved. Tap to switch to it.';
    b.innerHTML = 'Update ready <b>Reload</b>';
    b.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top, 0px) + 8px);z-index:2147483647;' +
      'font:600 13px/1 system-ui,sans-serif;color:#fff;background:#1f6feb;border:0;border-radius:999px;padding:9px 14px;' +
      'box-shadow:0 2px 10px rgba(0,0,0,.35);cursor:pointer;white-space:nowrap;max-width:calc(100vw - 24px)';
    b.querySelector('b').style.cssText = 'margin-left:8px;text-decoration:underline';
    b.addEventListener('click', function () { b.disabled = true; location.reload(); });
    document.body.appendChild(b);
  };
  var check = function () {
    if (shown) return;
    sw.getRegistration().then(function (reg) { return ask(sw.controller || (reg && reg.active)); }).then(function (v) {
      if (v && base(v) === base(mine) && num(v) > num(mine)) show(v);
    }).catch(function () {});
  };
  sw.addEventListener('controllerchange', check);
  // Look for a new version on every open and every return to the app, so one open is enough.
  var look = function () { sw.getRegistration().then(function (reg) { if (reg) return reg.update(); }).catch(function () {}).then(check); };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) look(); });
  sw.ready.then(check);
  setTimeout(look, 4000);
})();
