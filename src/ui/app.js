// VibeCam (was VibeCad) app shell: start screen, modes, routes, tabs, events.
import { S, cfg, saveCfg, $, esc, fx, toast, load, save, setRender, render, go, rows, row, msg } from './util.js';
import * as grid from './grid.js';
import * as paths from './paths.js';
import * as jobs from './jobs.js';
import * as ai from './ai.js';
import { TP } from '../core/toolpaths.js';
import { DRILLS } from '../core/haas.js';

const MODES = { mac: { n: 'Macros', c: '#c8102e' }, mz: { n: 'Mazatrol', c: '#c95300' } };
const TABS = {
  mac: { home: 'Home', print: 'Print', paths: 'Toolpaths', jobs: 'Jobs', more: 'More' },
  mz: { home: 'Home', print: 'Print', units: 'Units', progs: 'Programs', more: 'More' },
};
const PARENT = { manual: 'print', setup: 'print', pick: 'print', tpl: 'paths', job: 'jobs', jobnew: 'jobs', tools: 'more', settings: 'more', finders: 'more', airead: 'print' };
const TITLE = { manual: 'Draw', setup: 'Setup', pick: 'Toolpaths for shape', tpl: 'Templates', job: 'Job', jobnew: 'New project', tools: 'Tools', settings: 'Settings', finders: 'Finders', jobs: 'Jobs', airead: 'AI read' };
const ALLOW = {
  mac: ['home', 'print', 'manual', 'setup', 'pick', 'paths', 'tpl', 'jobs', 'job', 'jobnew', 'more', 'tools', 'settings', 'finders', 'airead'],
  mz: ['home', 'print', 'manual', 'setup', 'units', 'progs', 'more', 'jobs', 'job', 'jobnew', 'tools', 'settings', 'airead'],
};

// ---------- tools ----------
const frac = (a, b, s) => { const r = []; for (let v = a; v <= b + 1e-9; v += s) r.push(v); return r; };
const fname = v => { for (const d of [2, 4, 8, 16, 32, 64]) if (Math.abs(v * d - Math.round(v * d)) < 1e-9) { const n = Math.round(v * d), w = Math.floor(n / d), m = n % d; return (w ? w + (m ? '-' : '') : '') + (m ? `${m}/${d}` : ''); } return fx(v); };
const SIZES = {
  'End mill': frac(1 / 16, 1, 1 / 16).map(v => [fname(v), v]),
  'Ball mill': frac(1 / 16, 1, 1 / 16).map(v => [fname(v), v]),
  'Drill': DRILLS.map(([n, v]) => [n, v]),
  'Spot drill': [0.25, 0.375, 0.5, 0.625, 0.75, 1].map(v => [fname(v), v]),
  'Reamer': frac(1 / 16, 1, 1 / 64).map(v => [fname(v), +v.toFixed(4)]),
  'Face mill': [1, 1.5, 2, 2.5, 3, 4].map(v => [fname(v), v]),
};
let TD = { t: 'T1', type: 'End mill', size: '1/2', dia: 0.5, made: null };
function toolsHTML() {
  const sz = SIZES[TD.type], ts = Array.from({ length: 30 }, (_, i) => 'T' + (i + 1));
  return `<div class="grp"><div class="ghd"><b>Step 1 · Type</b></div><div class="chips" style="padding:4px 0 6px">${Object.keys(SIZES).map(k => `<button class="chip${k === TD.type ? ' on' : ''}" data-ttype="${k}">${k}</button>`).join('')}</div></div>
  <div class="grp"><div class="ghd"><b>Step 2 · Size</b></div>
  <div class="fl"><label for="tsize">Standard size</label><select id="tsize" data-tsize="1">${sz.map(([n, v]) => `<option value="${esc(n)}"${n === TD.size ? ' selected' : ''}>${esc(n)} (${fx(v)})</option>`).join('')}</select></div>
  <div class="fl"><label for="tdia">Dia</label><input id="tdia" data-tdia="1" inputmode="decimal" value="${esc(TD.dia)}"></div>
  <div class="fl"><label for="tnum">Pocket</label><select id="tnum" data-tnum="1">${ts.map(t => `<option${t === TD.t ? ' selected' : ''}>${t}</option>`).join('')}</select></div></div>
  <button class="btn" data-tool="make">Create tool</button>
  ${TD.made ? `${msg('ok', `${TD.made.t} · ${TD.made.name} · Dia ${fx(TD.made.dia)}`)}<button class="btn" data-tool="save">Save to my tools</button>` : ''}
  <div class="grp"><div class="ghd"><b>My tools</b><i class="sm">${cfg.tools.length}</i></div>${cfg.tools.map((t, i) => `<div class="ghd"><span>${esc(t.t)} · ${esc(t.name)} · ${fx(t.dia)}</span><button class="chip" data-tdel="${i}" aria-label="Remove ${esc(t.t)}">&times;</button></div>`).join('') || '<div class="sm">None saved. A saved pocket fills Dia on toolpath pages.</div>'}</div>`;
}
function toolClick(d) {
  if (d.ttype) { TD.type = d.ttype; const s = SIZES[d.ttype].find(x => x[1] >= 0.5) || SIZES[d.ttype][0]; TD.size = s[0]; TD.dia = s[1]; TD.made = null; return render(); }
  if (d.tdel !== undefined) { cfg.tools.splice(+d.tdel, 1); saveCfg(); return render(); }
  if (d.tool === 'make') { const dia = parseFloat(TD.dia); if (!(dia > 0)) return toast('Dia?'); TD.made = { t: TD.t, type: TD.type, dia, name: `${TD.size} ${TD.type}`.toUpperCase() }; return render(); }
  if (d.tool === 'save' && TD.made) { cfg.tools = cfg.tools.filter(t => t.t !== TD.made.t); cfg.tools.push(TD.made); cfg.tools.sort((a, b) => +a.t.slice(1) - +b.t.slice(1)); saveCfg(); TD.made = null; toast('Saved'); return render(); }
}
function toolInput(t) {
  if (t.dataset.tsize) { TD.size = t.value; TD.dia = SIZES[TD.type].find(x => x[0] === t.value)[1]; $('#tdia').value = TD.dia; TD.made = null; return true; }
  if (t.dataset.tdia) { TD.dia = t.value; return true; }
  if (t.dataset.tnum) { TD.t = t.value; return true; }
  return false;
}

// ---------- settings ----------
const seg = (k, opts, v) => `<div class="seg">${opts.map(([o, l]) => `<button data-cfg="${k}" data-v="${o}" class="${String(v) === String(o) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const settingsHTML = () => `<div class="grp"><div class="fl wide"><label>Control</label>${seg('control', [['NGC', 'NGC'], ['Classic', 'Classic']], cfg.control)}</div>
  <div class="fl wide"><label>Setting 40</label>${seg('s40', [[1, 'Diameter'], [0, 'Radius']], cfg.s40)}</div>
  <div class="fl"><label for="ost">O number start</label><input id="ost" data-cfgn="ostart" inputmode="numeric" value="${esc(cfg.ostart)}"></div>
  <div class="sm">Used O numbers: ${cfg.used.length}. O9000-O9999 are skipped.</div></div>
  <div class="grp"><div class="ghd"><b>Install</b></div><div class="sm">Phone: browser menu, Add to Home screen. PC: install icon in the address bar. Works offline after the first load.</div></div>`;

// ---------- views ----------
const tile = (r, l) => `<button class="tile" data-go="${r}">${l}</button>`;
const V = {
  home: () => `${S.job ? `<div class="chips"><button class="chip on" data-go="job">Job: ${esc(S.job.part)}</button></div>` : ''}<div class="tiles">${S.mode === 'mz' ? tile('print', 'Print') + tile('manual', 'Draw') + tile('units', 'Units') + tile('progs', 'Programs') : tile('print', 'Print') + tile('manual', 'Draw') + tile('paths', 'Toolpaths') + tile('jobs', 'Jobs')}</div>`,
  print: () => grid.gridHTML('print'),
  manual: () => grid.gridHTML('draw'),
  setup: () => grid.setupHTML(),
  pick: () => paths.pickHTML(grid.pickList()),
  paths: () => paths.listHTML(),
  tpl: () => paths.tplHTML(),
  jobs: () => jobs.listHTML(),
  job: () => jobs.jobHTML(),
  jobnew: () => jobs.newHTML(),
  more: () => rows((S.mode === 'mz' ? [['jobs', 'Jobs'], ['tools', 'Tools'], ['settings', 'Settings']] : [['tpl', 'Templates'], ['tools', 'Tools'], ['settings', 'Settings'], ['finders', 'Finders']]).map(([r, l]) => row(`data-go="${r}"`, l, '&rsaquo;'))),
  tools: toolsHTML,
  settings: () => settingsHTML() + ai.settingsHTML() + '<p style="margin:14px 20px 4px;font-size:12px;opacity:.6">Version <span data-app-version></span></p>',
  airead: ai.readHTML,
  finders: () => rows([row('data-act="soon" data-what="Material Finder"', 'Material Finder'), row('data-act="soon" data-what="Tool Finder"', 'Tool Finder')]),
  units: () => msg('bad', 'Mazatrol units wait on the saved program format from the control') + rows(['Face', 'Pocket', 'Line', 'Point (drill)'].map(l => row(`data-act="soon" data-what="${l}"`, l))),
  progs: () => msg('bad', 'Mazatrol programs wait on the saved program format from the control') + rows([row('data-act="soon" data-what="Programs"', 'New program')]),
};

function draw() {
  const app = $('#app'), nav = $('#nav');
  document.documentElement.dataset.mode = S.mode || '';
  THEME.content = S.mode ? MODES[S.mode].c : '#ffffff';
  if (!S.mode) {
    app.innerHTML = `<div class="start"><h1>VibeCam</h1>${Object.entries(MODES).reverse().map(([k, m]) => `<button data-mode="${k}" style="background:${m.c}">${m.n}</button>`).join('')}</div>`;
    nav.innerHTML = ''; nav.style.display = 'none'; document.body.classList.remove('cadp'); return save();
  }
  nav.style.display = '';
  let h = (location.hash || '#home').slice(1);
  const tp = h.startsWith('tp-') && S.mode === 'mac' ? TP.find(t => t.id === h.slice(3)) : null;
  if (!tp && !ALLOW[S.mode].includes(h)) h = 'home';
  if (h === 'job' && !S.job) h = 'jobs';
  const tabs = TABS[S.mode], title = tp ? tp.n : TITLE[h] || tabs[h];
  const cad = h === 'print' || h === 'manual'; document.body.classList.toggle('cadp', cad);
  app.innerHTML = `<header><h1>${MODES[S.mode].n}${cad ? ' · ' + esc(title) : ''}</h1><button class="pill" data-act="switch">Switch</button></header><h2 class="pt">${esc(title)}</h2><main>${tp ? paths.tpHTML(tp.id) : V[h]()}</main>`;
  if (h === 'print' || h === 'manual') grid.bind();
  const on = tp ? 'paths' : S.mode === 'mz' && /^job/.test(h) ? 'more' : PARENT[h] || h;
  nav.innerHTML = Object.entries(tabs).map(([r, l]) => `<button data-tab="${r}" class="${on === r ? 'on' : ''}">${l}</button>`).join('');
  save();
}
setRender(draw);
const THEME = document.querySelector('meta[name=theme-color]');
// Screen changes: the new page slides in. Only on a real page change; in-page re-renders make fresh elements without the class.
// (View Transitions were tried: they swallow taps while they run.)
const swap = () => { draw(); document.querySelectorAll('#app > .pt, #app > main, #app > .start').forEach(e => e.classList.add('enter')); };
addEventListener('hashchange', swap);
const buzz = () => { try { navigator.vibrate?.(8); } catch { /* no haptics */ } };

// Bottom bar: press a tab and slide to another, lift to go.
// Only a press that starts on a tab button counts: the bar's edges, gaps and bottom strip do nothing
// (they used to snap to the nearest tab, so a stray tap at the left edge went Home).
// Sliding over a gap keeps the last tab; lifting well off the bar cancels.
let TDN = null;
const nv = $('#nav');
// Wide screens stack the tabs down the left side: then the slide runs on y and lifting well right of the bar cancels.
const vert = r => r.length > 1 && r[1].top >= r[0].bottom - 1;
const tabAt = (x, y) => {
  const r = TDN.rects, v = vert(r), p = v ? y : x, lo = v ? 'top' : 'left', hi = v ? 'bottom' : 'right';
  const i = r.findIndex(b => p >= b[lo] && p < b[hi]); return i < 0 ? (p < r[0][lo] ? 0 : p >= r[r.length - 1][hi] ? r.length - 1 : TDN.i) : i;
};
const tabHov = i => { if (i === TDN.i) return; TDN.i = i; TDN.bs.forEach((b, j) => b.classList.toggle('on', j === i)); };
const offBar = (x, y) => { const r = nv.getBoundingClientRect(); return TDN && vert(TDN.rects) ? x > r.right + 40 : y < r.top - 40; };
nv.addEventListener('pointerdown', e => {
  e.preventDefault();
  const hitB = e.target.closest?.('nav button'); if (!hitB) return;
  const bs = [...nv.querySelectorAll('button')]; if (!bs.length) return;
  nv.setPointerCapture?.(e.pointerId); TDN = { bs, rects: bs.map(b => b.getBoundingClientRect()), i: null }; tabHov(bs.indexOf(hitB));
});
nv.addEventListener('pointermove', e => { if (TDN) tabHov(tabAt(e.clientX, e.clientY)); });
nv.addEventListener('pointerup', e => { if (!TDN) return; const r = TDN.bs[TDN.i]?.dataset.tab, off = offBar(e.clientX, e.clientY); TDN = null; if (!r || off) return draw(); if (location.hash !== '#' + r) buzz(); go(r); });
nv.addEventListener('pointercancel', () => { TDN = null; draw(); });

const SEL = '[data-go],[data-mode],[data-act],[data-tab],[data-gt],[data-gz],[data-gabs],[data-gs],[data-gh],[data-gact],[data-glay],[data-oc],[data-om],[data-oact],[data-sact],[data-sdel],[data-sop],[data-tp],[data-tv],[data-seg],[data-gen],[data-pickf],[data-tpl],[data-tpldel],[data-tact],[data-j],[data-jid],[data-pexp],[data-fdxf],[data-jpart],[data-jok],[data-ttype],[data-tool],[data-tdel],[data-cfg],[data-ai],[data-gsk],[data-gan],[data-gfly]';
const GRID = '[data-gt],[data-gz],[data-gabs],[data-gs],[data-gh],[data-gact],[data-glay],[data-gfly],[data-oc],[data-om],[data-oact],[data-sact],[data-sdel],[data-sop],[data-gsk],[data-gan]';
document.addEventListener('click', async e => {
  // Only real controls inside the app or the tab bar. <html> carries data-mode for theming, so without the
  // contains() check a tap on empty space matched [data-mode] there and ran "pick mode", which went Home.
  const b = e.target.closest(SEL); if (!b || !($('#app').contains(b) || $('#nav').contains(b))) return;
  const d = b.dataset, was = grid.closeFly();
  // A tap anywhere closes an open flyout; grid controls decide for themselves (toggles keep theirs open).
  if (was && !b.matches(GRID)) { document.querySelectorAll('.fly').forEach(x => x.remove()); document.querySelectorAll('[data-gfly].on').forEach(x => x.classList.remove('on')); }
  try {
    if (d.tab) { if (e.detail === 0) go(d.tab); return; }
    if (d.mode) { S.mode = d.mode; buzz(); if (location.hash === '#home') { swap(); return scrollTo(0, 0); } return go('home'); }
    if (d.act === 'switch') { S.mode = null; return swap(); }
    if (d.act === 'soon') return toast(`${d.what}: not built yet`);
    if (d.go) return go(d.go);
    if (d.ai) return await ai.click(d);
    if (d.cfg) { cfg[d.cfg] = d.cfg === 's40' ? +d.v : d.v; saveCfg(); return draw(); }
    if (d.ttype || d.tool || d.tdel !== undefined) return toolClick(d);
    if (d.j || d.jid || d.pexp !== undefined || d.fdxf !== undefined || d.jpart !== undefined || d.jok !== undefined)return await jobs.click(d);
    if (d.tp || d.tv || d.seg || d.gen || d.pickf || d.tpl !== undefined || d.tpldel !== undefined || d.tact) return await paths.click(d, b);
    return grid.click(d, was);
  } catch (err) { console.error(err); toast('Error: ' + err.message); }
});

// Name pop-up: a tap on an icon button shows its 1-2 word name for a moment (above it on a phone, beside the
// left toolbar on a PC); a mouse shows it on hover too.
const TIPEL = $('#tip'); let tipT = 0;
const hideTip = () => { clearTimeout(tipT); TIPEL?.classList.remove('show'); };
function showTip(text, r, side) {
  if (!TIPEL || !text) return; TIPEL.textContent = text; TIPEL.classList.add('show');
  const w = TIPEL.offsetWidth, h = TIPEL.offsetHeight, vw = document.documentElement.clientWidth;
  let x, y;
  if (side) { x = r.right + 8; y = r.top + r.height / 2 - h / 2; }
  else { x = r.left + r.width / 2 - w / 2; y = r.top - h - 8; if (y < 4) y = r.bottom + 8; }
  TIPEL.style.left = Math.max(4, Math.min(vw - w - 4, x)) + 'px'; TIPEL.style.top = Math.max(4, y) + 'px';
  clearTimeout(tipT); tipT = setTimeout(hideTip, 1200);
}
const tipFor = b => { const r = b.getBoundingClientRect(), side = matchMedia('(min-width:900px)').matches && !!b.closest('.rail'); return [b.dataset.tip, r, side]; };
document.addEventListener('click', e => {
  hideTip(); const b = e.target.closest?.('[data-tip]'); if (!b || !$('#app').contains(b)) return;
  const t = tipFor(b); setTimeout(() => showTip(...t), 0);
}, { capture: true });
document.addEventListener('pointerover', e => { if (e.pointerType !== 'mouse') return; const b = e.target.closest?.('[data-tip]'); if (b) showTip(...tipFor(b)); });
document.addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && e.target.closest?.('[data-tip]') && !e.relatedTarget?.closest?.('[data-tip]')) hideTip(); });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.cfgn) { const v = parseInt(t.value); if (v > 0 && v < 100000) { cfg[t.dataset.cfgn] = v; saveCfg(); } return; }
  if (ai.input(t) || toolInput(t) || jobs.input(t) || paths.input(t)) return;
  grid.input(t);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && grid.enterKey(e.target)) return e.preventDefault();
  if (grid.key(e)) return e.preventDefault();
  // Desktop keys: 1-5 pick a tab, Esc goes up one page. Never while typing.
  if (!S.mode || e.ctrlKey || e.metaKey || e.altKey || e.repeat || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
  const tabs = Object.keys(TABS[S.mode]);
  if (/^[1-5]$/.test(e.key) && tabs[e.key - 1]) { e.preventDefault(); return go(tabs[e.key - 1]); }
  if (e.key === 'Escape') { const h = (location.hash || '#home').slice(1), up = h.startsWith('tp-') ? 'paths' : PARENT[h]; if (up) { e.preventDefault(); go(up); } }
});
document.addEventListener('focusin', e => grid.focusEdit(e.target));
document.addEventListener('touchstart', () => {}, { passive: true });

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  // A new version took over: reload quietly the next time the app is out of sight on a page with no work open,
  // so it is current when he comes back. Pages with work in progress wait for a later chance (or the next launch).
  const had = !!navigator.serviceWorker.controller, IDLE = ['', 'home', 'more', 'jobs', 'paths', 'progs', 'units'];
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    document.addEventListener('visibilitychange', () => { if (document.hidden && (!S.mode || IDLE.includes((location.hash || '#home').slice(1)))) { save(); setTimeout(() => location.reload(), 200); } });
  });
}

load();
(async () => {
  try { if (S.jobId) await jobs.openJob(S.jobId); await jobs.refresh(); } catch (e) { console.error(e); }
  draw();
})();
