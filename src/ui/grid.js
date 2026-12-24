// Drawing grid (Print and Draw), work offsets, X direction dial, setup sheet, DXF import.
import { S, $, esc, fx, toast, render, go, save, readFile, pickFile, msg } from './util.js';
import { snap as coreSnap, circ3, hit, corner, mirrorX, rotateE, copyE, offsetE, analyze, ends, dist, r4, AP, rotP, mapE, chainOf, isPart, clone } from '../core/geom.js';
import { OFFN, setZero as coreSetZero, typedZero, dialSnap, toLocal } from '../core/offsets.js';
import { trimLine, moveE } from '../core/edit.js';
import { dxfToEnts } from '../core/dxf.js';
import { hasAI } from './ai.js';
import { geoOf, fitsFor, TN } from '../core/toolpaths.js';

const W = 360, HH = 300, GS = [0.0625, 0.125, 0.25, 0.5, 1];
const g = () => S.g;
const Z = () => { const o = g().offs[g().oc]; return o ? o.p : [0, 0]; };
const axisOf = l => /^C?X/.test(l) ? 0 : /^C?Y/.test(l) ? 1 : -1;
let snapKind = 'Point';

export function push() { const G = g(); G.undo.push(JSON.stringify(G.ents)); if (G.undo.length > 60) G.undo.shift(); G.chk = null; G.res = null; }
function snap(w, force) {
  const G = g(), r = coreSnap(w, G.ents, { tol: 14 / G.view.k, z: Z(), gs: G.gs, grid: force || G.snap.grid, endsOn: force || G.snap.ends, cen: force || G.snap.cen, extra: [...(G.last ? [G.last] : []), ...G.pend] });
  snapKind = r.kind; return r.p;
}
function add(e) { e.layer = g().layer; g().ents.push(e); }
function place(p) {
  const G = g(), t = G.tool;
  if (t === 'pt') { push(); add({ t: 'pt', p }); }
  else if (t === 'line') {
    if (!G.last) { G.last = p; G.start = p; }
    else if (dist(G.last, p) < 1e-9) return toast('Same point');
    else { push(); add({ t: 'line', a: G.last, b: p }); if (G.start && dist(p, G.start) < 1e-9 && G.ents.length > 1) { G.last = null; G.start = null; } else G.last = p; }
  } else if (t === 'arc') {
    const pts = [...(G.last ? [G.last] : []), ...G.pend, p];
    if (pts.length < 3) G.pend = G.last ? pts.slice(1) : pts;
    else { const a = circ3(pts[0], pts[1], pts[2]); G.pend = []; if (!a) { toast('Points in a line'); return draw(); } push(); add(a); G.last = pts[1]; if (!G.start) G.start = pts[0]; }
  } else if (t === 'circ' || t === 'pat') {
    if (!G.pend.length) G.pend = [p];
    else {
      const c = G.pend[0], r = dist(c, p); G.pend = []; if (r < 1e-9) { toast('Zero radius'); return draw(); } push();
      if (t === 'circ') add({ t: 'circ', c, r: r4(r) });
      else { const n = Math.max(2, Math.min(36, parseInt(G.cnt) || 6)), b = Math.atan2(p[1] - c[1], p[0] - c[0]); for (let i = 0; i < n; i++) add({ t: 'pt', p: AP(c, r, b + i * 2 * Math.PI / n) }); }
    }
  }
  G.ref = p; draw();
}
const EF = {
  line: [['X1', e => e.a[0], (e, v) => e.a[0] = v], ['Y1', e => e.a[1], (e, v) => e.a[1] = v], ['X2', e => e.b[0], (e, v) => e.b[0] = v], ['Y2', e => e.b[1], (e, v) => e.b[1] = v]],
  arc: [['CX', e => e.c[0], (e, v) => e.c[0] = v], ['CY', e => e.c[1], (e, v) => e.c[1] = v], ['R', e => e.r, (e, v) => v > 0 && (e.r = v)], ['Start', e => e.a0 * 180 / Math.PI, (e, v) => e.a0 = v * Math.PI / 180], ['Sweep', e => e.sw * 180 / Math.PI, (e, v) => v && Math.abs(v) < 360 && (e.sw = v * Math.PI / 180)]],
  circ: [['CX', e => e.c[0], (e, v) => e.c[0] = v], ['CY', e => e.c[1], (e, v) => e.c[1] = v], ['R', e => e.r, (e, v) => v > 0 && (e.r = v)]],
  pt: [['X', e => e.p[0], (e, v) => e.p[0] = v], ['Y', e => e.p[1], (e, v) => e.p[1] = v]],
};
const TL = { line: 'Line', arc: 'Arc', circ: 'Circle', pt: 'Point' };
const sel = () => { const G = g(); return G.pick.length ? G.pick[G.pick.length - 1] : null; };

function helper(h) {
  const G = g(), i = sel(), e = G.ents[i]; if (!e) return;
  const n = (id) => parseFloat($(id)?.value);
  if (h === 'fillet' || h === 'chamfer') { const r = corner(G.ents, i, G.selAt, h[0], parseFloat(G.size)); if (r.err) return toast(r.err); push(); G.ents = r.ents; }
  else if (h === 'del') { push(); const idx = new Set(G.pick); G.ents = G.ents.filter((_, j) => !idx.has(j)); G.pick = []; }
  else if (h === 'mirror') { push(); G.ents.push(mirrorX(e, Z())); }
  else if (h === 'rotate') { const a = parseFloat(G.ang); if (isNaN(a)) return toast('Angle?'); push(); G.ents[i] = rotateE(e, Z(), a); }
  else if (h === 'copy' || h === 'move') { const dx = n('#gx'), dy = n('#gy'); if (isNaN(dx) || isNaN(dy) || (!dx && !dy)) return toast('Set X Y'); push(); if (h === 'copy') G.ents.push(copyE(e, dx, dy)); else G.pick.forEach(j => { G.ents[j] = moveE(G.ents[j], dx, dy); }); }
  else if (h === 'offset') { const d = parseFloat(G.size); if (!(d > 0)) return toast('Size?'); const o = offsetE(e, d); if (!o) return toast("Can't offset"); push(); G.ents.push(o); }
  else if (h === 'trim') { const r = trimLine(G.ents, i, G.selAt || ends(e)[1]); if (r.err) return toast(r.err); push(); G.ents = r.ents; G.pick = []; }
  draw(); panel();
}

function svgInner() {
  const G = g(), v = G.view, k = v.k, X = x => (W / 2 + (x - v.x) * k).toFixed(1), Y = y => (HH / 2 - (y - v.y) * k).toFixed(1);
  const x0 = v.x - W / 2 / k, x1 = v.x + W / 2 / k, y0 = v.y - HH / 2 / k, y1 = v.y + HH / 2 / k; let s = '', st = G.gs; while (st * k < 10) st *= 2;
  const z = Z();
  for (let x = Math.ceil((x0 - z[0]) / st) * st + z[0], i = 0; x <= x1 && i < 200; x += st, i++) { const q = x - z[0], m = Math.abs(q - Math.round(q)) < 1e-6; s += `<line x1="${X(x)}" x2="${X(x)}" y1="0" y2="${HH}" stroke="var(--line)" stroke-width="${m ? 1.2 : .5}"/>`; }
  for (let y = Math.ceil((y0 - z[1]) / st) * st + z[1], i = 0; y <= y1 && i < 200; y += st, i++) { const q = y - z[1], m = Math.abs(q - Math.round(q)) < 1e-6; s += `<line y1="${Y(y)}" y2="${Y(y)}" x1="0" x2="${W}" stroke="var(--line)" stroke-width="${m ? 1.2 : .5}"/>`; }
  s += `<line x1="${X(z[0])}" x2="${X(z[0])}" y1="0" y2="${HH}" stroke="var(--bt)" stroke-width="1.2" opacity=".7"/><line y1="${Y(z[1])}" y2="${Y(z[1])}" x1="0" x2="${W}" stroke="var(--bt)" stroke-width="1" opacity=".6"/>`;
  const hl = new Set(G.pick.flatMap(i => { const e = G.ents[i]; if (!e) return []; if (e.t === 'pt' || e.t === 'circ' || !isPart(e)) return [i]; return chainOf(G.ents, i)?.idx || [i]; }));
  const shape = (e, c, w, extra = '') => {
    if (e.t === 'line') return `<line x1="${X(e.a[0])}" y1="${Y(e.a[1])}" x2="${X(e.b[0])}" y2="${Y(e.b[1])}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${extra}/>`;
    if (e.t === 'circ') return `<circle cx="${X(e.c[0])}" cy="${Y(e.c[1])}" r="${(e.r * k).toFixed(1)}" fill="none" stroke="${c}" stroke-width="${w}"${extra}/>`;
    if (e.t === 'arc') { const [p, q] = ends(e); return `<path d="M${X(p[0])} ${Y(p[1])}A${(e.r * k).toFixed(1)} ${(e.r * k).toFixed(1)} 0 ${Math.abs(e.sw) > Math.PI ? 1 : 0} ${e.sw > 0 ? 0 : 1} ${X(q[0])} ${Y(q[1])}" fill="none" stroke="${c}" stroke-width="${w}"${extra}/>`; }
    return `<circle cx="${X(e.p[0])}" cy="${Y(e.p[1])}" r="${w + 2}" fill="${c}"${extra}/>`;
  };
  G.ents.forEach((e, i) => {
    const on = hl.has(i);
    if (e.layer === 'stock') s += shape(e, on ? 'var(--hi)' : '#7a8490', on ? 3.5 : 2, ' stroke-dasharray="2 4"');
    else if (!isPart(e)) s += shape(e, '#000', on ? 6 : 4.5) + shape(e, 'var(--hi)', on ? 3.5 : 2.5, ' stroke-dasharray="6 5"');
    else s += shape(e, on ? 'var(--hi)' : 'var(--ink)', on ? 4 : 2.2);
  });
  G.pend.forEach(p => s += `<rect x="${X(p[0]) - 5}" y="${Y(p[1]) - 5}" width="10" height="10" fill="none" stroke="var(--hi)" stroke-width="2"/>`);
  if (G.last) s += `<circle cx="${X(G.last[0])}" cy="${Y(G.last[1])}" r="7" fill="none" stroke="var(--hi)" stroke-width="2.5"/>`;
  G.offs.forEach((o, i) => { const cx = +X(o.p[0]), cy = +Y(o.p[1]); s += `<circle cx="${cx}" cy="${cy}" r="${i === G.oc ? 7 : 5}" fill="${i === G.oc ? 'var(--hi)' : 'none'}" stroke="var(--bt)" stroke-width="2"/><text x="${cx + 9}" y="${cy - 8}" class="ol">${o.n}</text>`; });
  { const o = G.offs[G.oc], b = (90 - (o ? o.ang : 0)) * Math.PI / 180, ex = (34 + 18 * Math.cos(b)).toFixed(1), ey = (34 - 18 * Math.sin(b)).toFixed(1); s += `<circle cx="34" cy="34" r="22" fill="var(--bg)" opacity=".85"/><line x1="34" y1="34" x2="${ex}" y2="${ey}" stroke="var(--bt)" stroke-width="3" stroke-linecap="round"/><circle cx="${ex}" cy="${ey}" r="3.5" fill="var(--bt)"/><text x="34" y="70" text-anchor="middle" class="ol">Column</text>`; }
  if (G.chk) G.chk.open.forEach(p => s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="9" fill="none" stroke="var(--warn)" stroke-width="3" stroke-dasharray="4 3"/><text x="${+X(p[0]) + 11}" y="${+Y(p[1]) - 9}" class="wl">!</text>`);
  return s;
}
export function panel() {
  const G = g(), i = sel(), e = G.ents[i], el = $('#gpanel'); if (!el) return;
  if (!e || S.pickFor) { el.innerHTML = ''; return; }
  const geo = geoOf(G.ents, G.pick);
  el.innerHTML = `<div class="grp"><div class="ghd"><b>${TL[e.t]}${isPart(e) ? '' : e.layer === 'stock' ? ' · Stock' : ' · Path'}</b><span>${geo && isPart(e) ? `<span class="tag in">${TN[geo.type]}</span>` : ''}<button class="chip" data-gh="del">Delete</button></span></div>
  <div class="gf">${EF[e.t].map((f, j) => `<label>${f[0]}<input data-ge="${j}" inputmode="decimal" value="${fx(f[1](e) - (axisOf(f[0]) < 0 ? 0 : Z()[axisOf(f[0])]))}"></label>`).join('')}</div>
  <div class="chips gh">${[['fillet', 'Fillet'], ['chamfer', 'Chamfer'], ['offset', 'Offset'], ['trim', 'Trim'], ['move', 'Move'], ['mirror', 'Mirror'], ['rotate', 'Rotate'], ['copy', 'Copy']].map(([k, l]) => `<button class="chip" data-gh="${k}">${l}</button>`).join('')}</div>
  <div class="gf"><label>Size<input data-gv="size" inputmode="decimal" value="${esc(G.size)}"></label><label>Angle<input data-gv="ang" inputmode="decimal" value="${esc(G.ang)}"></label></div>
  ${geo && isPart(e) && S.mode === 'mac' ? '<button class="btn" data-gact="paths">Toolpath</button>' : ''}</div>`;
}
export function draw() {
  const G = g(), s = $('#gsvg'); if (!s) return; s.innerHTML = svgInner();
  const rd = $('#gread'); if (rd) rd.textContent = `X ${fx(G.ref[0] - Z()[0])} Y ${fx(G.ref[1] - Z()[1])}`;
  const m = $('#gmsg'); if (m) m.innerHTML = G.res || ''; save();
}
export function fit() {
  const G = g(), p = []; G.ents.forEach(e => { if (e.p) p.push(e.p); if (e.a) p.push(e.a, e.b); if (e.c) p.push([e.c[0] - e.r, e.c[1] - e.r], [e.c[0] + e.r, e.c[1] + e.r]); });
  if (!p.length) { G.view = { x: 1.5, y: 1, k: 60 }; return; }
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), mx = Math.min(...xs), Mx = Math.max(...xs), my = Math.min(...ys), My = Math.max(...ys);
  G.view = { x: (mx + Mx) / 2, y: (my + My) / 2, k: Math.max(8, Math.min(2000, 0.8 * Math.min(W / ((Mx - mx) || 1), HH / ((My - my) || 1)))) };
}
function zoom(f, cx = W / 2, cy = HH / 2) { const v = g().view, wx = v.x + (cx - W / 2) / v.k, wy = v.y - (cy - HH / 2) / v.k; v.k = Math.max(8, Math.min(2000, v.k * f)); v.x = wx - (cx - W / 2) / v.k; v.y = wy + (cy - HH / 2) / v.k; }
function typed() {
  const x = parseFloat($('#gx').value), y = parseFloat($('#gy').value), G = g(); if (isNaN(x) || isNaN(y)) return toast('X Y?');
  const p = G.abs ? [r4(x + Z()[0]), r4(y + Z()[1])] : [r4(G.ref[0] + x), r4(G.ref[1] + y)];
  if (S.pickFor) return pickDone(p);
  if (G.tool === 'sel') return toast('Pick a tool');
  place(p);
}
export function bind() {
  const s = $('#gsvg'); if (!s) return; const P = new Map(); let st = null, moved = false, pin = null;
  const loc = e => { const r = s.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * HH / r.height]; };
  s.addEventListener('pointerdown', e => { s.setPointerCapture?.(e.pointerId); P.set(e.pointerId, loc(e)); const v = g().view; if (P.size === 1) { moved = false; st = { p: loc(e), x: v.x, y: v.y }; } else if (P.size === 2) { const [a, b] = [...P.values()]; pin = { d: dist(a, b), k: v.k }; moved = true; } });
  s.addEventListener('pointermove', e => { if (!P.has(e.pointerId)) return; P.set(e.pointerId, loc(e)); const v = g().view; if (P.size === 1 && st) { const p = loc(e), dx = p[0] - st.p[0], dy = p[1] - st.p[1]; if (Math.hypot(dx, dy) > 6) moved = true; if (moved) { v.x = st.x - dx / v.k; v.y = st.y + dy / v.k; s.innerHTML = svgInner(); } } else if (P.size === 2 && pin) { const [a, b] = [...P.values()]; v.k = Math.max(8, Math.min(2000, pin.k * dist(a, b) / pin.d)); s.innerHTML = svgInner(); } });
  const up = e => { if (!P.has(e.pointerId)) return; if (P.size === 1 && !moved) { const p = loc(e), v = g().view; tap([v.x + (p[0] - W / 2) / v.k, v.y - (p[1] - HH / 2) / v.k]); } P.delete(e.pointerId); if (!P.size) { st = null; pin = null; save(); } };
  s.addEventListener('pointerup', up); s.addEventListener('pointercancel', e => { P.delete(e.pointerId); moved = true; });
  s.addEventListener('wheel', e => { e.preventDefault(); const p = loc(e); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, p[0], p[1]); s.innerHTML = svgInner(); }, { passive: false });
  const d = $('#dial'); if (d) bindDial(d);
  panel();
}
function tap(w) {
  const G = g();
  if (S.pickFor) { eatClick(); return pickDone(snap(w, true)); }
  if (G.opick) { const p = snap(w, true); return setZero(p, snapKind); }
  if (G.tool === 'sel') {
    const i = hit(w, G.ents, 12 / G.view.k); G.selAt = w;
    if (i === null) G.pick = [];
    else {
      const e = G.ents[i], multi = G.pick.length && G.pick.every(j => G.ents[j] && (G.ents[j].t === 'pt' || G.ents[j].t === 'circ')) && (e.t === 'pt' || e.t === 'circ');
      if (G.pick.includes(i)) G.pick = G.pick.filter(j => j !== i);
      else G.pick = multi ? [...G.pick, i] : [i];
    }
    panel(); draw();
  } else place(snap(w));
}
// The page changes on pointerup; drop the click that follows so it can't hit the new page.
function eatClick() {
  const f = e => { e.stopPropagation(); e.preventDefault(); };
  addEventListener('click', f, { capture: true, once: true }); setTimeout(() => removeEventListener('click', f, { capture: true }), 500);
}
// Pick a point on the drawing for a toolpath field; stored on the toolpath layer.
function pickDone(p) {
  const pf = S.pickFor, o = g().offs.find(x => x.n === (S.vals[pf.tp + '_wo'] || 'G54')) || g().offs[0], L = toLocal(p, o);
  S.vals[pf.tp + '_' + pf.fx] = L[0]; S.vals[pf.tp + '_' + pf.fy] = L[1];
  g().ents.push({ t: 'pt', p, layer: 'tp', for: pf.tp + ':' + pf.fx });
  S.pickFor = null; toast(`${fx(L[0])}, ${fx(L[1])}`); go('tp-' + pf.tp);
}

export function gridHTML(kind) {
  const G = g(), tl = [['sel', 'Select'], ['line', 'Line'], ['arc', 'Arc'], ['circ', 'Circle'], ['pt', 'Point'], ['pat', 'Pattern']];
  const top = S.pickFor ? `<div class="chips"><span class="tag in">Pick ${esc(S.pickFor.label)}</span><button class="chip" data-gact="unpick">Cancel</button></div>`
    : kind === 'print' ? `<div class="chips"><button class="chip" data-gact="dxf">DXF</button>${hasAI() ? '<button class="chip" data-ai="read">AI read</button>' : ''}<button class="chip" data-go="manual">Draw</button><button class="chip" data-gact="fit">Fit</button></div>`
      : `<div class="chips"><div class="seg lay"><button data-glay="part" class="${G.layer === 'part' ? 'on' : ''}">Part</button><button data-glay="tp" class="${G.layer === 'tp' ? 'on' : ''}">Path</button><button data-glay="stock" class="${G.layer === 'stock' ? 'on' : ''}">Stock</button></div></div><div class="chips gtools">${tl.map(([k, l]) => `<button class="chip${G.tool === k ? ' on' : ''}" data-gt="${k}">${l}</button>`).join('')}</div>`;
  const tools = kind === 'print' || S.pickFor ? '' : `<div class="chips"><button class="chip" data-gact="grid">Grid ${fx(G.gs)}</button>${[['grid', 'Snap grid'], ['ends', 'Ends'], ['cen', 'Centers']].map(([k, l]) => `<button class="chip${G.snap[k] ? ' on' : ''}" data-gs="${k}">${l}</button>`).join('')}</div>
  <div class="chips"><button class="chip" data-gact="end">End</button><button class="chip" data-gact="undo">Undo</button><button class="chip" data-gact="clear">Clear</button><button class="chip" data-gact="check">Check</button><button class="chip" data-gact="dxf">DXF</button></div>`;
  return `${top}
  <div class="gwrap"><svg id="gsvg" class="draw grid" viewBox="0 0 ${W} ${HH}" role="img" aria-label="Drawing">${svgInner()}</svg>
  <div class="gzoom"><button data-gz="in" aria-label="Zoom in">+</button><button data-gz="out" aria-label="Zoom out">&minus;</button><button data-gz="fit">Fit</button></div><span class="gread" id="gread">X ${fx(G.ref[0] - Z()[0])} Y ${fx(G.ref[1] - Z()[1])}</span></div>
  <div class="gentry"><div class="seg"><button data-gabs="1" class="${G.abs ? 'on' : ''}">Abs</button><button data-gabs="0" class="${G.abs ? '' : 'on'}">Inc</button></div>
  <input id="gx" placeholder="X" inputmode="decimal" aria-label="X"><input id="gy" placeholder="Y" inputmode="decimal" aria-label="Y">${G.tool === 'pat' && kind !== 'print' ? `<input id="gcnt" data-gv="cnt" inputmode="numeric" aria-label="Count" value="${esc(G.cnt)}">` : '<span></span>'}<button class="chip on" data-gact="add">Add</button></div>
  ${tools}
  <div class="chips"><button class="chip${G.opanel ? ' on' : ''}" data-gact="off">Offset ${G.offs[G.oc].n}</button><button class="chip" data-go="setup">Setup</button></div>${offHTML()}
  <div id="gpanel"></div><div id="gmsg">${G.res || ''}</div>`;
}

export function addEnts(ents) { push(); g().ents.push(...ents); fit(); save(); }
export function loadDxfText(txt) {
  try {
    const parsed = new window.DxfParser().parseSync(txt), r = dxfToEnts(parsed);
    if (!r.ents.length) { toast('No shapes found'); return false; }
    push(); g().ents.push(...r.ents); fit();
    const sk = Object.entries(r.skipped).map(([k, n]) => `${n} ${k}`).join(', ');
    g().res = sk ? msg('bad', `Skipped ${sk}`) : '';
    toast(`${r.ents.length} shapes${r.units === 'mm' ? ', mm to in' : ''}`);
    return true;
  } catch (e) { g().res = msg('bad', "Can't read DXF: " + e.message); return false; }
}
async function importDxf() {
  const [f] = await pickFile('.dxf'); if (!f) return;
  const txt = await readFile(f);
  if (loadDxfText(txt) && S.job && !S.job.files.some(x => x.name === f.name)) {
    S.job.files.push({ name: f.name, type: 'application/dxf', data: txt });
    const { putJob } = await import('./jobs.js'); await putJob(S.job);
  }
  render();
}

export function click(d) {
  const G = g();
  if (d.oc !== undefined || d.om || d.oact) return oClick(d);
  if (d.sact || d.sdel !== undefined || d.sop !== undefined) return sClick(d);
  if (d.glay) { G.layer = d.glay; if (G.tool === 'sel') G.tool = 'pt'; return render(); }
  if (d.gt) { G.tool = d.gt; G.pend = []; if (['sel', 'pt', 'circ', 'pat'].includes(d.gt)) { G.last = null; G.start = null; } if (d.gt !== 'sel') G.pick = []; return render(); }
  if (d.gz) { if (d.gz === 'fit') fit(); else zoom(d.gz === 'in' ? 1.5 : 1 / 1.5); return draw(); }
  if (d.gabs) { G.abs = d.gabs === '1'; return render(); }
  if (d.gs) { G.snap[d.gs] = !G.snap[d.gs]; return render(); }
  if (d.gh) return helper(d.gh);
  const a = d.gact;
  if (a === 'add') return typed();
  if (a === 'fit') { fit(); return draw(); }
  if (a === 'dxf') return importDxf();
  if (a === 'unpick') { const t = S.pickFor.tp; S.pickFor = null; return go('tp-' + t); }
  if (a === 'off') { G.opanel = !G.opanel; if (!G.opanel) { G.omode = null; G.opick = false; } return render(); }
  if (a === 'grid') { G.gs = GS[(GS.indexOf(G.gs) + 1) % GS.length]; return render(); }
  if (a === 'end') { G.last = null; G.start = null; G.pend = []; return draw(); }
  if (a === 'undo') { if (!G.undo.length) return toast('Nothing to undo'); G.ents = JSON.parse(G.undo.pop()); G.pick = []; G.chk = null; G.res = null; G.last = null; G.start = null; G.pend = []; panel(); return draw(); }
  if (a === 'clear') { if (!G.ents.length) return; push(); G.ents = []; G.pick = []; G.last = null; G.start = null; G.pend = []; panel(); return draw(); }
  if (a === 'check') { const r = analyze(G.ents); G.chk = r; G.res = !r.n ? msg('bad', 'Nothing drawn') : !r.type ? msg('bad', r.open.length ? r.open.length + ' open ends' : 'Mixed shapes') : msg('ok', r.type === 'loop' ? 'Closed' : TN[r.type]); return draw(); }
  if (a === 'paths') {
    const geo = geoOf(G.ents, G.pick); if (!geo) return toast('Pick a shape');
    if (['loop', 'outer'].includes(geo.type) || geo.type === 'hole') { /* closed: ok */ }
    S.geo = { ...clone(geo), wo: G.offs[G.oc].n }; return go('pick');
  }
}
export function input(t) {
  const G = g();
  if (t.dataset.ge !== undefined) { const e = G.ents[sel()], v = parseFloat(t.value); if (e && !isNaN(v)) { const f = EF[e.t][+t.dataset.ge], ax = axisOf(f[0]); f[2](e, ax < 0 ? v : r4(v + Z()[ax])); G.chk = null; G.res = null; draw(); } return true; }
  if (t.dataset.oang) { const v = parseFloat(t.value); if (!isNaN(v) && v >= 0 && v <= 360) setAng(v); return true; }
  if (t.dataset.gv) { G[t.dataset.gv] = t.value; save(); return true; }
}
export const enterKey = t => (t.id === 'gx' || t.id === 'gy') && (typed(), true);
export const focusEdit = t => t.dataset?.ge !== undefined && push();

// ---------- offsets and dial ----------
function setZero(p, feat) {
  const G = g(), r = coreSetZero(G.offs, G.oc, G.omode === 'new' ? 'new' : 'chg', G.onew || 'G55', p, feat);
  G.offs = r.offs; G.oc = r.oc; G.opick = false; G.omode = null; G.res = null; G.chk = null; toast(`${G.offs[G.oc].n}: ${feat}`); render();
}
function dialSVG(a) {
  const cx = 110, cy = 120, R = 78; let s = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="var(--zone)" stroke="var(--line)" stroke-width="2"/>`;
  for (let t = 0; t < 360; t += 15) { const m = t % 45 === 0, dd = Math.min(Math.abs(t - a), 360 - Math.abs(t - a)), L = m ? 10 + Math.max(0, 14 - dd) : 5, rad = t * Math.PI / 180, x1 = cx + R * Math.cos(rad), y1 = cy - R * Math.sin(rad), x2 = cx + (R - L) * Math.cos(rad), y2 = cy - (R - L) * Math.sin(rad); s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${m && dd < 14 ? 'var(--bt)' : 'var(--mute)'}" stroke-width="${m ? 3 : 1.2}" stroke-linecap="round"/>`; }
  const rad = a * Math.PI / 180, hx = cx + (R - 16) * Math.cos(rad), hy = cy - (R - 16) * Math.sin(rad);
  s += `<line x1="${cx}" y1="${cy}" x2="${hx.toFixed(1)}" y2="${hy.toFixed(1)}" stroke="var(--bt)" stroke-width="4" stroke-linecap="round"/><circle cx="${hx.toFixed(1)}" cy="${hy.toFixed(1)}" r="11" fill="var(--blue)"/><circle cx="${cx}" cy="${cy}" r="5" fill="var(--bt)"/>`;
  s += `<text x="${cx}" y="22" text-anchor="middle" class="dl">Column</text><text x="${cx}" y="232" text-anchor="middle" class="dl">Doors</text><text x="${cx}" y="${cy + 36}" text-anchor="middle" class="dv">${a.toFixed(1)}&deg;</text>`;
  return s;
}
function bindDial(s) {
  let on = false;
  const set = e => { const r = s.getBoundingClientRect(), x = (e.clientX - r.left) * 220 / r.width - 110, y = (e.clientY - r.top) * 240 / r.height - 120; if (Math.hypot(x, y) < 12) return; setAng(Math.atan2(-y, x) * 180 / Math.PI); };
  s.addEventListener('pointerdown', e => { on = true; s.setPointerCapture?.(e.pointerId); set(e); });
  s.addEventListener('pointermove', e => { if (on) set(e); });
  s.addEventListener('pointerup', () => { on = false; save(); }); s.addEventListener('pointercancel', () => on = false);
}
function setAng(a) { const G = g(), o = G.offs[G.oc]; if (!o) return; o.ang = dialSnap(a); const d = $('#dial'); if (d) d.innerHTML = dialSVG(o.ang); const i = $('#oang'); if (i && document.activeElement !== i) i.value = o.ang.toFixed(1); const s = $('#gsvg'); if (s) s.innerHTML = svgInner(); save(); }
function offHTML() {
  const G = g(), o = G.offs[G.oc]; if (!G.opanel) return '';
  return `<div class="grp"><div class="chips op">${G.offs.map((x, i) => `<button class="chip${i === G.oc ? ' on' : ''}" data-oc="${i}">${x.n}</button>`).join('')}</div>
  <div class="seg" style="margin:8px 0"><button data-om="new" class="${G.omode === 'new' ? 'on' : ''}">New</button><button data-om="chg" class="${G.omode === 'chg' ? 'on' : ''}">Change</button></div>
  ${G.omode ? `${G.omode === 'new' ? `<div class="fl"><label for="onew">Name</label><select id="onew" data-gv="onew">${OFFN.map(n => `<option${n === G.onew ? ' selected' : ''}>${n}</option>`).join('')}</select></div>` : ''}
  <div class="gentry" style="padding:4px 0"><button class="chip${G.opick ? ' on' : ''}" data-oact="tap">Tap zero</button><input id="ox" placeholder="X" inputmode="decimal" aria-label="Zero X"><input id="oy" placeholder="Y" inputmode="decimal" aria-label="Zero Y"><span></span><button class="chip" data-oact="set">Set</button></div>` : ''}
  <div class="dialw"><svg id="dial" viewBox="0 0 220 240" role="slider" aria-label="X direction" aria-valuemin="0" aria-valuemax="360" aria-valuenow="${o.ang}">${dialSVG(o.ang)}</svg>
  <label class="fl" style="grid-template-columns:auto 96px;justify-content:center">X dir<input id="oang" data-oang="1" inputmode="decimal" value="${o.ang.toFixed(1)}"></label></div></div>`;
}
function oClick(d) {
  const G = g();
  if (d.oc !== undefined) { G.oc = +d.oc; G.res = null; G.chk = null; return render(); }
  if (d.om) { G.omode = G.omode === d.om ? null : d.om; G.opick = false; if (d.om === 'new') G.onew = OFFN.find(n => !G.offs.some(o => o.n === n)) || 'G59'; return render(); }
  if (d.oact === 'tap') { G.opick = !G.opick; return render(); }
  if (d.oact === 'set') { const x = parseFloat($('#ox').value), y = parseFloat($('#oy').value); if (isNaN(x) || isNaN(y)) return toast('X Y?'); return setZero(typedZero(G.offs[G.oc], x, y), 'Typed point'); }
}

// ---------- setup sheet ----------
export function partPic(o, extra) {
  const G = g(), A = (o.ang + extra) * Math.PI / 180, c = o.p, P = p => rotP(p, c, A), es = G.ents.filter(isPart).map(e => mapE(e, P, n => { n.a0 += A; }));
  const pts = [c]; es.forEach(e => { if (e.p) pts.push(e.p); if (e.a) pts.push(e.a, e.b); if (e.c) pts.push([e.c[0] - e.r, e.c[1] - e.r], [e.c[0] + e.r, e.c[1] + e.r]); });
  const xs = pts.map(q => q[0]), ys = pts.map(q => q[1]), mx = Math.min(...xs), Mx = Math.max(...xs), my = Math.min(...ys), My = Math.max(...ys);
  const k = Math.min(240 / ((Mx - mx) || 1), 130 / ((My - my) || 1)), X = x => (30 + (x - mx) * k + (240 - (Mx - mx) * k) / 2).toFixed(1), Y = y => (175 - (y - my) * k - (130 - (My - my) * k) / 2).toFixed(1);
  let s = `<text x="150" y="18" text-anchor="middle" class="dl">Column</text><text x="150" y="214" text-anchor="middle" class="dl">Doors</text>`;
  es.forEach(e => {
    if (e.t === 'line') s += `<line x1="${X(e.a[0])}" y1="${Y(e.a[1])}" x2="${X(e.b[0])}" y2="${Y(e.b[1])}" stroke="var(--ink)" stroke-width="2"/>`;
    else if (e.t === 'circ') s += `<circle cx="${X(e.c[0])}" cy="${Y(e.c[1])}" r="${(e.r * k).toFixed(1)}" fill="none" stroke="var(--ink)" stroke-width="2"/>`;
    else if (e.t === 'arc') { const [p, q] = ends(e); s += `<path d="M${X(p[0])} ${Y(p[1])}A${(e.r * k).toFixed(1)} ${(e.r * k).toFixed(1)} 0 ${Math.abs(e.sw) > Math.PI ? 1 : 0} ${e.sw > 0 ? 0 : 1} ${X(q[0])} ${Y(q[1])}" fill="none" stroke="var(--ink)" stroke-width="2"/>`; }
    else s += `<circle cx="${X(e.p[0])}" cy="${Y(e.p[1])}" r="3" fill="var(--ink)"/>`;
  });
  const zx = +X(c[0]), zy = +Y(c[1]), ax = [Math.cos(A), -Math.sin(A)], ay = [-Math.sin(A), -Math.cos(A)];
  s += `<line x1="${zx}" y1="${zy}" x2="${(zx + ax[0] * 34).toFixed(1)}" y2="${(zy + ax[1] * 34).toFixed(1)}" stroke="var(--bad)" stroke-width="3"/><text x="${(zx + ax[0] * 44).toFixed(1)}" y="${(zy + ax[1] * 44 + 4).toFixed(1)}" text-anchor="middle" class="dl">X</text>`;
  s += `<line x1="${zx}" y1="${zy}" x2="${(zx + ay[0] * 34).toFixed(1)}" y2="${(zy + ay[1] * 34).toFixed(1)}" stroke="var(--ok)" stroke-width="3"/><text x="${(zx + ay[0] * 44).toFixed(1)}" y="${(zy + ay[1] * 44 + 4).toFixed(1)}" text-anchor="middle" class="dl">Y</text>`;
  s += `<circle cx="${zx}" cy="${zy}" r="7" fill="var(--hi)" stroke="#000" stroke-width="1"/>`;
  return `<svg class="draw" viewBox="0 0 300 222" role="img" aria-label="${o.n} zero">${s}</svg>`;
}
export function setupHTML() {
  const G = g(), job = S.job;
  const progs = job?.programs || [], toolsUsed = [...new Map(progs.map(p => [p.tool, p])).values()];
  return `<div class="chips"><button class="chip" data-go="manual">Draw</button><button class="chip${G.showAng ? ' on' : ''}" data-sact="ang">Angle</button><button class="chip" data-sact="addop">Add op</button></div>
  ${job ? `<div class="grp"><div class="ghd"><b>${esc(job.part)}</b><i class="sm">${esc(job.company || '')} · Rev ${esc(job.rev || '-')}</i></div></div>` : ''}
  ${G.offs.map(o => `<div class="grp"><div class="ghd"><b>${o.n}</b><i class="sm">${esc(o.feat)}${G.showAng ? ` · ${o.ang.toFixed(1)}&deg;` : ''}</i></div>${partPic(o, 0)}</div>`).join('')}
  ${G.ops.map((op, i) => { const o = G.offs.find(x => x.n === op.n) || G.offs[0]; return `<div class="grp"><div class="ghd"><b>Op ${i + 2}</b><button class="chip" data-sdel="${i}" aria-label="Remove op">&times;</button></div><div class="seg">${[90, 180, 270].map(a => `<button data-sop="${i}" data-a="${a}" class="${op.a === a ? 'on' : ''}">${a}&deg;</button>`).join('')}</div>${partPic(o, op.a)}</div>`; }).join('')}
  ${toolsUsed.length ? `<div class="grp"><div class="ghd"><b>Tools</b></div>${toolsUsed.map(p => `<div class="ghd"><span>${esc(p.tool)} · ${esc(p.dia)}</span><i class="sm">${esc(p.name)}</i></div>`).join('')}</div>` : ''}
  ${(job?.files || []).filter(f => f.type.startsWith('image/')).map(f => `<img class="photo" src="${f.data}" alt="${esc(f.name)}">`).join('')}
  <div class="msg bad">Prove it in graphics first</div>`;
}
function sClick(d) {
  const G = g();
  if (d.sact === 'ang') { G.showAng = !G.showAng; return render(); }
  if (d.sact === 'addop') { G.ops.push({ n: G.offs[G.oc].n, a: 180 }); return render(); }
  if (d.sdel !== undefined) { G.ops.splice(+d.sdel, 1); return render(); }
  if (d.sop !== undefined) { G.ops[+d.sop].a = +d.a; return render(); }
}
export const pickList = () => fitsFor(S.geo?.type);
