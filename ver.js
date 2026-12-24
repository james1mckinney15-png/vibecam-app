// Version label and update check (same file in every app; master copy: drew-scripts/tools/app-version/ver.js).
// The running version comes from <meta name="app-version">, which tools/app-version.mjs stamps from sw.js on every
// commit, so the label always matches the service-worker cache name. Any element with data-app-version shows it.
// On every open and every return to the app it reads the live sw.js (no-store; sw.js lets ?live= through to the
// network) and asks the browser to check too. Newer: a popup asks "Download it now?" Yes / No. No asks again next open.
// Yes = clean reinstall: unregister this app's service worker, delete this app's caches, drop the storage names listed in
// <meta name="app-clean" content="name name prefix*"> (pairing keys and data kept nowhere else are never listed),
// refresh every app file past the browser's cache, then load the new version fresh.
(function () {
  var m = document.querySelector('meta[name=app-version]'), mine = m ? m.content : '';
  window.APP_VERSION = mine;
  var num = function (v) { var x = /(\d+)$/.exec(v || ''); return x ? +x[1] : 0; };
  var base = function (v) { return String(v || '').replace(/\d+$/, ''); };
  var fill = function () { var es = document.querySelectorAll('[data-app-version]'); for (var i = 0; i < es.length; i++) if (es[i].textContent !== mine) es[i].textContent = mine; };
  // Apps redraw their pages, so fill new labels as they appear.
  var start = function () { fill(); new MutationObserver(fill).observe(document.body, { childList: true, subtree: true }); };
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  // Drop the one-time ?fresh= mark a clean reinstall leaves in the address.
  if (/[?&]fresh=/.test(location.search)) try { history.replaceState(null, '', location.pathname + location.hash); } catch (e) {}

  if (!('serviceWorker' in navigator) || !mine) return;
  var sw = navigator.serviceWorker, open = false, declined = false, busy = false;
  var VER_RE = /const (?:VERSION|V) = '([A-Za-z-]+?\d+)'/;
  var newer = function (v) { return v && base(v) === base(mine) && num(v) > num(mine); };
  var live = function () {
    return fetch('sw.js?live=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (t) { var x = VER_RE.exec(t); return { v: x ? x[1] : '', text: t }; }).catch(function () { return { v: '', text: '' }; });
  };
  var ask = function (w) {
    return new Promise(function (res) {
      if (!w) return res('');
      var ch = new MessageChannel(), t = setTimeout(function () { res(''); }, 3000);
      ch.port1.onmessage = function (e) { clearTimeout(t); res(String(e.data || '')); };
      try { w.postMessage({ type: 'version' }, [ch.port2]); } catch (e) { res(''); }
    });
  };
  var btn = function (label, bg) {
    var b = document.createElement('button'); b.type = 'button'; b.textContent = label;
    b.style.cssText = 'flex:1;min-height:48px;font:600 16px/1 system-ui,sans-serif;border:0;border-radius:10px;cursor:pointer;color:#fff;background:' + bg;
    return b;
  };
  var clean = function (text, note) {
    if (busy) return; busy = true;
    note.textContent = 'Updating…';
    var drop = ((document.querySelector('meta[name=app-clean]') || {}).content || '').split(/\s+/).filter(Boolean);
    var files = [];
    var fm = /FILES = \[([\s\S]*?)\]/.exec(text || '');
    if (fm) fm[1].replace(/['"]([^'"]+)['"]/g, function (_, f) { files.push(f); });
    var pre = base(mine);
    sw.getRegistration().then(function (reg) { return reg && reg.unregister(); }).catch(function () {})
      .then(function () { return window.caches ? caches.keys() : []; })
      .then(function (ks) { return Promise.all(ks.filter(function (k) { return k.indexOf(pre) === 0; }).map(function (k) { return caches.delete(k); })); })
      .catch(function () {})
      .then(function () {
        try {
          for (var i = localStorage.length - 1; i >= 0; i--) {
            var k = localStorage.key(i);
            if (drop.some(function (d) { return d.slice(-1) === '*' ? k.indexOf(d.slice(0, -1)) === 0 : k === d; })) localStorage.removeItem(k);
          }
        } catch (e) {}
        // Pull every app file past the browser's own cache, so the fresh load never mixes in an old file.
        return Promise.all(files.map(function (f) { return fetch(f, { cache: 'reload' }).catch(function () {}); }));
      })
      .then(function () { location.replace(location.pathname + '?fresh=' + Date.now() + location.hash); });
  };
  var popup = function (v, text) {
    if (open || declined || document.getElementById('app-update')) return; open = true;
    var bg = document.createElement('div'); bg.id = 'app-update';
    bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true'); bg.setAttribute('aria-labelledby', 'app-update-t');
    bg.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box';
    var box = document.createElement('div');
    box.style.cssText = 'background:#1b2130;color:#eef1f6;border-radius:14px;padding:20px;max-width:360px;width:100%;box-sizing:border-box;box-shadow:0 8px 30px rgba(0,0,0,.5);font:16px/1.4 system-ui,sans-serif';
    var t = document.createElement('p'); t.id = 'app-update-t'; t.style.cssText = 'margin:0 0 6px;font-weight:700;font-size:18px';
    t.textContent = 'A new update is available for this app. Download it now?';
    var note = document.createElement('p'); note.style.cssText = 'margin:0 0 16px;color:#aab3c2;font-size:14px';
    note.textContent = 'Version ' + v + ' (this phone has ' + mine + ').';
    var row = document.createElement('div'); row.style.cssText = 'display:flex;gap:10px';
    var yes = btn('Yes', '#1f6feb'), no = btn('No', '#3a4254'); yes.id = 'app-update-yes'; no.id = 'app-update-no';
    yes.addEventListener('click', function () { yes.disabled = no.disabled = true; clean(text, note); });
    no.addEventListener('click', function () { declined = true; open = false; bg.remove(); });
    row.appendChild(yes); row.appendChild(no); box.appendChild(t); box.appendChild(note); box.appendChild(row); bg.appendChild(box);
    document.body.appendChild(bg); yes.focus();
  };
  var check = function () {
    if (open || declined || busy) return;
    live().then(function (l) {
      if (newer(l.v)) return popup(l.v, l.text);
      // No signal or a blocked read: fall back to what the browser's own update check installed.
      return sw.getRegistration().then(function (reg) { return reg && ask(reg.waiting || reg.active); })
        .then(function (v) { if (newer(v)) live().then(function (l2) { popup(v, l2.text); }); });
    }).catch(function () {});
  };
  var look = function () { sw.getRegistration().then(function (reg) { if (reg) return reg.update(); }).catch(function () {}); check(); };
  // "No" holds for this open only; the next open (a fresh page load) asks again.
  document.addEventListener('visibilitychange', function () { if (!document.hidden) look(); });
  sw.addEventListener('controllerchange', check);
  if (document.readyState === 'complete') look(); else window.addEventListener('load', look);
})();
