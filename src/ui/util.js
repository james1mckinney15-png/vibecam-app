// Shared UI state and helpers.
export const $ = s => document.querySelector(s);
export const esc = x => String(x ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
export const fx = v => String(+(+v).toFixed(4));

// Storage keys keep the old VibeCad names on purpose: same origin, so saved work carries over.
const KEY = 'vibecad.state.v1', CFG = 'vibecad.cfg.v1';
export const G0 = () => ({
  ents: [], tool: 'sel', layer: 'part', last: null, start: null, pend: [], ref: [0, 0], abs: true,
  snap: { grid: true, ends: true, mid: true, cen: true }, gs: 0.25, view: { x: 1.5, y: 1, k: 60 }, pick: [], selAt: null,
  size: 0.125, ang: 90, cnt: 6, chk: null, res: null, undo: [], redo: [],
  offs: [{ n: 'G54', p: [0, 0], ang: 0, feat: 'Grid origin' }], oc: 0, omode: null, onew: 'G55', opick: false, opanel: false, showAng: false, ops: [],
});
export const S = { mode: null, g: G0(), vals: {}, var: {}, res: {}, open: {}, geo: null, job: null, pickFor: null, tpl: null, jobId: null };
export const cfg = Object.assign({ control: 'NGC', s40: 1, ostart: 5000, used: [], tools: [] }, JSON.parse(localStorage.getItem(CFG) || '{}'));
export const saveCfg = () => localStorage.setItem(CFG, JSON.stringify(cfg));

export function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d) { Object.assign(S, d, { job: null, res: {} }); S.g = Object.assign(G0(), d.g || {}); S.g.undo = []; S.g.redo = []; S.g.shp = null; S.g.win = null; }
  } catch { /* fresh start */ }
}
let st = null;
export function save() { clearTimeout(st); st = setTimeout(() => { const { g, job, res, ...rest } = S; localStorage.setItem(KEY, JSON.stringify({ ...rest, g: { ...g, undo: [], redo: [], win: null } })); }, 150); }

export function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('show'), 1800); }
let R = () => 0;
export const setRender = f => { R = f; };
export const render = () => R();
export const go = r => { if (location.hash === '#' + r) render(); else location.hash = r; scrollTo(0, 0); };
export const rows = a => `<div class="list">${a.join('')}</div>`;
export const row = (attrs, l, r = '') => `<button class="row" ${attrs}><span>${esc(l)}</span><i>${r}</i></button>`;
export const msg = (kind, t) => `<div class="msg ${kind}" role="status">${esc(t)}</div>`;

// PC file dialogs (File System Access). One id for every VibeCam dialog: Chrome reopens the folder used last.
const FID = 'vibecam-files';
const IMG = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
// accept string ('.dxf', 'image/*,.dxf', '.json,application/json') -> picker types
export function fsTypes(accept) {
  const t = String(accept || '').split(',').map(s => s.trim()).filter(Boolean), ex = t.filter(s => s.startsWith('.')), mi = t.filter(s => s.includes('/'));
  const acc = {};
  mi.forEach(m => { acc[m] = m.startsWith('image/') ? IMG : m === 'application/json' ? ['.json'] : []; });
  const rest = ex.filter(e => !Object.values(acc).some(a => a.includes(e)));
  if (rest.length) acc[rest.includes('.dxf') ? 'application/dxf' : 'application/octet-stream'] = rest;
  return Object.keys(acc).length ? [{ description: 'Files', accept: acc }] : undefined;
}
// Save a text file: PC (File System Access) picks a place, starting in the last folder; else a download.
export async function saveFile(name, text, type = 'text/plain') {
  if (window.showSaveFilePicker) {
    try {
      const ext = (name.match(/\.[^.]+$/) || [''])[0], types = ext ? [{ description: ext.slice(1).toUpperCase() + ' file', accept: { [type]: [ext] } }] : undefined;
      let h; try { h = await showSaveFilePicker({ id: FID, suggestedName: name, types }); } catch (e) { if (e.name !== 'TypeError') throw e; h = await showSaveFilePicker({ suggestedName: name }); }
      const w = await h.createWritable(); await w.write(text); await w.close(); return true;
    } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000); return true;
}
export const readFile = (file, as = 'text') => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = bad; as === 'url' ? r.readAsDataURL(file) : r.readAsText(file); });
// Pick files. PC with a mouse: the system file dialog (opens in the last folder used); phone, or no File System
// Access: the browser's file input (upload).
export async function pickFile(accept, multiple = false) {
  const pc = window.showOpenFilePicker && window.matchMedia?.('(hover:hover) and (pointer:fine)').matches;
  if (pc) {
    try { const hs = await showOpenFilePicker({ id: FID, multiple, types: fsTypes(accept) }); return Promise.all(hs.map(h => h.getFile())); }
    catch (e) { if (e.name === 'AbortError') return []; }
  }
  return new Promise(ok => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.onchange = () => ok([...i.files]); i.click(); });
}
