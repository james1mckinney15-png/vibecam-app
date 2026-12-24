// Drawing grid (Print and Draw), work offsets, X direction dial, setup sheet, DXF import.
import { S, $, esc, fx, toast, render, go, save, readFile, pickFile, saveFile, msg } from './util.js';
import { ic, ib } from './icons.js';
import { snap as coreSnap, circ3, hit, corner, mirrorX, rotateE, copyE, offsetE, analyze, ends, dist, r4, AP, rotP, mapE, chainOf, isPart, clone, sample } from '../core/geom.js';
import { OFFN, setZero as coreSetZero, typedZero, dialSnap, toLocal } from '../core/offsets.js';
import { trimLine, moveE } from '../core/edit.js';
import { dxfToEnts } from '../core/dxf.js';
import { hasAI } from './ai.js';
import { geoOf, fitsFor, TN } from '../core/toolpaths.js';
import { KINDS, DEF, AN_L, ANGF, INTF, build, anchorAt, preview, groupOf, regroup, newId, entBox } from '../core/shapes.js';

let W = 360, HH = 300; const GSI = [0.0625, 0.125, 0.25, 0.5, 1], GSM = [0.5, 1, 2.5, 5, 10].map(v => v / 25.4);
const g = () => S.g;
const Z = () => { const o = g().offs[g().oc]; return o ? o.p : [0, 0]; };
const axisOf = l => /^C?X/.test(l) ? 0 : /^C?Y/.test(l) ? 1 : -1;
const isAngL = l => l === 'Start' || l === 'Sweep';
// Display units: everything is stored in inches; mm only changes what is shown and typed.
const UK = () => g().u === 'mm' ? 25.4 : 1;
const dv = v => fx(v * UK());
const iv = s => parseFloat(s) / UK();
const GS = () => g().u === 'mm' ? GSM : GSI;
let snapKind = 'Point';

export function push() { const G = g(), j = JSON.stringify(G.ents); if (G.undo[G.undo.length - 1] !== j) G.undo.push(j); if (G.undo.length > 60) G.undo.shift(); G.redo = []; G.chk = null; G.res = null; }
const shd = k => { const G = g(); if (!G.shd) G.shd = DEF(); if (!G.shd[k]) G.shd[k] = DEF()[k]; return G.shd[k]; };
const strip = e => { const n = { ...e }; delete n.sh; return n; };
// Everything a pick stands for: whole shapes, and whole chains in Chain mode.
function unitOf(i) {
  const G = g(), e = G.ents[i]; if (!e) return [];
  const s = new Set(groupOf(G.ents, i));
  if ((G.smode || 'chain') !== 'one' &&(e.t === 'line' || e.t === 'arc') && isPart(e)) (chainOf(G.ents, i)?.idx || []).forEach(j => s.add(j));
  [...s].forEach(j => groupOf(G.ents, j).forEach(k => s.add(k)));
  return [...s];
}
const picked = () => { const G = g(), s = new Set(); G.pick.forEach(i => groupOf(G.ents, i).forEach(j => s.add(j))); return s; };
function snap(w, force) {
  const G = g(), r = coreSnap(w, G.ents, { tol: 14 / G.view.k, z: Z(), gs: G.gs, grid: force || G.snap.grid, endsOn: force || G.snap.ends, cen: force || G.snap.cen, mid: force || G.snap.mid !== false, extra: [...(G.last ? [G.last] : []), ...G.pend] });
  snapKind = r.kind; return r.p;
}
function add(e) { e.layer = g().layer; g().ents.push(e); }
function place(p) {
  const G = g(), t = G.tool;
  if (t === 'shape') return placeShape(p);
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
// Drop the picked shape with its anchor on p, then select it so its sizes can be typed right away.
function placeShape(p) {
  const G = g(), k = G.sk || 'rect', r = build({ ...shd(k), k, id: newId(), x: p[0], y: p[1] });
  if (r.err) return toast(r.err);
  push(); r.ents.forEach(add); G.ref = [r4(p[0]), r4(p[1])];
  const n = G.ents.length; G.pick = r.ents.map((_, j) => n - r.ents.length + j); G.tool = 'sel';
  render();
}
// Keep the last-used sizes for the next shape of that kind (Mastercam remembers them too).
const remember = s => { const d = shd(s.k); Object.keys(d).forEach(f => { if (s[f] !== undefined) d[f] = s[f]; }); };
const unitsOf = f => ANGF.has(f) || INTF.has(f) || f === 'an' || f === 'flat' ? 0 : 1;
// Parse a typed shape value: lengths in display units, angles in degrees, sides whole.
function shapeVal(s, f, raw) {
  if (f === 'an') { const p = anchorAt(s, raw); if (p) { s.x = r4(p[0]); s.y = r4(p[1]); } s.an = raw; return null; }
  if (f === 'flat') { s.flat = raw === '1'; return null; }
  const v = parseFloat(raw); if (isNaN(v)) return 'Number?';
  if (f === 'x' || f === 'y') s[f] = r4(v / UK() + Z()[f === 'x' ? 0 : 1]);
  else s[f] = INTF.has(f) ? Math.round(v) : unitsOf(f) ? v / UK() : v;
  return null;
}
const fv = (s, f) => f === 'x' || f === 'y' ? dv(s[f] - Z()[f === 'x' ? 0 : 1]) : unitsOf(f) ? dv(s[f] || 0) : fx(s[f] || 0);
const flatSel = (s, at) => `<label>Fit<select ${at}="flat"><option value="1"${s.flat ? ' selected' : ''}>Flats</option><option value="0"${s.flat ? '' : ' selected'}>Corners</option></select></label>`;
const shapeFields = (s, at, xy) => [...(xy ? [['x', 'X'], ['y', 'Y']] : []), ...KINDS[s.k].f].map(([f, l]) => `<label>${l}<input ${at}="${f}" inputmode="decimal" value="${fv(s, f)}"></label>`).join('') + (s.k === 'poly' ? flatSel(s, at) : '');
// Shapes popup: pick the kind, set sizes, tap an origin dot to arm placement.
function anpSVG() {
  const G = g(), k = G.sk || 'rect', s = { ...shd(k), k }, r = preview(s);
  if (r.err) return `<text x="150" y="90" text-anchor="middle" class="dl">${esc(r.err)}</text>`;
  const b = r.box, bw = b.x1 - b.x0, bh = b.y1 - b.y0, sc = Math.min(bw ? 230 / bw : 1e9, bh ? 110 / bh : 1e9, 400);
  const X = x => (150 + (x - (b.x0 + b.x1) / 2) * sc).toFixed(1), Y = y => (85 - (y - (b.y0 + b.y1) / 2) * sc).toFixed(1);
  let o = r.ents.map(e => drawE(e, X, Y, sc, 'var(--ink)', 2.5)).join('');
  const seen = [];
  r.pts.forEach(([an, p]) => {
    if (seen.some(q => dist(q, p) < 1e-6)) return; seen.push(p);
    const on = an === s.an;
    o += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="${on ? 8 : 6.5}" fill="${on ? 'var(--hi)' : 'var(--bg)'}" stroke="var(--bt)" stroke-width="2.5"/><circle class="anh" cx="${X(p[0])}" cy="${Y(p[1])}" r="20" fill="transparent" data-gan="${an}" role="button" aria-label="${AN_L[an]}"/>`;
  });
  return o;
}
function sheetHTML() {
  const G = g(), k = G.sk || 'rect', s = { ...shd(k), k };
  return `<div class="shbg" data-gact="shut"></div><div class="sheet" role="dialog" aria-label="Shapes">
  <div class="chips">${Object.entries(KINDS).map(([q, o]) => `<button class="chip${q === k ? ' on' : ''}" data-gsk="${q}">${o.l}</button>`).join('')}</div>
  <div class="gf sz">${shapeFields(s, 'data-gsd', false)}</div>
  <svg id="anp" class="anp" viewBox="0 0 300 170" role="group" aria-label="Origin">${anpSVG()}</svg>
  <div class="anl" id="anl">${AN_L[s.an]}</div></div>`;
}
// Rebuild one shape from an edited record; keeps the pick on it.
function reshape(i, s) {
  const G = g(), r = build(s); if (r.err) return r.err;
  const ly = G.ents[i].layer; if (ly) r.ents.forEach(e => { e.layer = ly; });
  const id = G.ents[i].sh.id, old = G.pick.filter(j => G.ents[j]?.sh?.id !== id), q = regroup(G.ents, id, r.ents);
  G.ents = q.ents; const mine = G.ents.map((e, j) => e.sh?.id === id ? j : -1).filter(j => j >= 0);
  G.pick = [...old.map(j => q.map[j]).filter(j => j >= 0), ...mine]; G.chk = null; G.res = null; return null;
}
const explode = id => { const G = g(); G.ents = G.ents.map(x => x.sh?.id === id ? strip(x) : x); };
const EF = {
  line: [['X1', e => e.a[0], (e, v) => e.a[0] = v], ['Y1', e => e.a[1], (e, v) => e.a[1] = v], ['X2', e => e.b[0], (e, v) => e.b[0] = v], ['Y2', e => e.b[1], (e, v) => e.b[1] = v]],
  arc: [['CX', e => e.c[0], (e, v) => e.c[0] = v], ['CY', e => e.c[1], (e, v) => e.c[1] = v], ['R', e => e.r, (e, v) => v > 0 && (e.r = v)], ['Start', e => e.a0 * 180 / Math.PI, (e, v) => e.a0 = v * Math.PI / 180], ['Sweep', e => e.sw * 180 / Math.PI, (e, v) => v && Math.abs(v) < 360 && (e.sw = v * Math.PI / 180)]],
  circ: [['CX', e => e.c[0], (e, v) => e.c[0] = v], ['CY', e => e.c[1], (e, v) => e.c[1] = v], ['R', e => e.r, (e, v) => v > 0 && (e.r = v)]],
  pt: [['X', e => e.p[0], (e, v) => e.p[0] = v], ['Y', e => e.p[1], (e, v) => e.p[1] = v]],
};
const TL = { line: 'Line', arc: 'Arc', circ: 'Circle', pt: 'Point' };
const sel = () => { const G = g(); return G.pick.length ? G.pick[G.pick.length - 1] : null; };

function helper(h) {
  const G = g(), i = sel(); let e = G.ents[i]; if (!e) return;
  const n = (id) => iv($(id)?.value);
  if (h === 'del') { push(); const idx = picked(); G.ents = G.ents.filter((_, j) => !idx.has(j)); G.pick = []; return draw(), panel(); }
  if (h === 'copy' || h === 'move') {
    const dx = n('#gx'), dy = n('#gy'); if (isNaN(dx) || isNaN(dy) || (!dx && !dy)) return toast('Set X Y'); push();
    if (h === 'move') picked().forEach(j => { const o = G.ents[j], m = moveE(o, dx, dy); if (o.sh) m.sh = { ...o.sh, x: o.sh.x + dx, y: o.sh.y + dy }; G.ents[j] = m; });
    else if (e.sh) { const r = build({ ...e.sh, id: newId(), x: e.sh.x + dx, y: e.sh.y + dy }); if (!r.err) G.ents.push(...r.ents.map(x => ({ ...x, layer: e.layer }))); }
    else G.ents.push(copyE(e, dx, dy));
    return draw(), panel();
  }
  if (h === 'explode') { if (e.sh) { push(); explode(e.sh.id); } return draw(), panel(); }
  // The rest change single entities: a shape they touch turns into plain lines and arcs first.
  const size = iv(G.size), b4 = e.sh && h !== 'offset' ? JSON.stringify(G.ents) : null, n0 = G.undo.length;
  if (b4) { explode(e.sh.id); e = G.ents[i]; }
  const err = op(h, i, e, size);
  if (b4) { if (G.undo.length > n0) G.undo[G.undo.length - 1] = b4; else G.ents = JSON.parse(b4); }
  if (err) return toast(err);
  draw(); panel();
}
function op(h, i, e, size) {
  const G = g();
  if (h === 'fillet' || h === 'chamfer') { const r = corner(G.ents, i, G.selAt, h[0], size); if (r.err) return toast(r.err); push(); G.ents = r.ents; }
  else if (h === 'mirror') { push(); G.ents.push(mirrorX(e, Z())); }
  else if (h === 'rotate') { const a = parseFloat(G.ang); if (isNaN(a)) return toast('Angle?'); push(); G.ents[i] = rotateE(e, Z(), a); }
  else if (h === 'offset') { const d = size; if (!(d > 0)) return toast('Size?'); const o = offsetE(strip(e), d); if (!o) return toast("Can't offset"); push(); G.ents.push(strip(o)); }
  else if (h === 'trim') { const r = trimLine(G.ents, i, G.selAt || ends(e)[1]); if (r.err) return toast(r.err); push(); G.ents = r.ents; G.pick = []; }
  draw(); panel();
}

function drawE(e, X, Y, k, c, w, extra = '') {
  if (e.t === 'line') return `<line x1="${X(e.a[0])}" y1="${Y(e.a[1])}" x2="${X(e.b[0])}" y2="${Y(e.b[1])}" stroke="${c}" stroke-width="${w}" stroke-linecap="round"${extra}/>`;
  if (e.t === 'circ') return `<circle cx="${X(e.c[0])}" cy="${Y(e.c[1])}" r="${(e.r * k).toFixed(1)}" fill="none" stroke="${c}" stroke-width="${w}"${extra}/>`;
  if (e.t === 'arc') { const [p, q] = ends(e); return `<path d="M${X(p[0])} ${Y(p[1])}A${(e.r * k).toFixed(1)} ${(e.r * k).toFixed(1)} 0 ${Math.abs(e.sw) > Math.PI ? 1 : 0} ${e.sw > 0 ? 0 : 1} ${X(q[0])} ${Y(q[1])}" fill="none" stroke="${c}" stroke-width="${w}"${extra}/>`; }
  return `<circle cx="${X(e.p[0])}" cy="${Y(e.p[1])}" r="${w + 2}" fill="${c}"${extra}/>`;
}
function svgInner() {
  const G = g(), v = G.view, k = v.k, X = x => (W / 2 + (x - v.x) * k).toFixed(1), Y = y => (HH / 2 - (y - v.y) * k).toFixed(1);
  const x0 = v.x - W / 2 / k, x1 = v.x + W / 2 / k, y0 = v.y - HH / 2 / k, y1 = v.y + HH / 2 / k; let s = '', st = G.gs; while (st * k < 10) st *= 2;
  const z = Z();
  for (let x = Math.ceil((x0 - z[0]) / st) * st + z[0], i = 0; x <= x1 && i < 200; x += st, i++) { const q = x - z[0], m = Math.abs(q - Math.round(q)) < 1e-6; s += `<line x1="${X(x)}" x2="${X(x)}" y1="0" y2="${HH}" stroke="var(--line)" stroke-width="${m ? 1.2 : .5}"/>`; }
  for (let y = Math.ceil((y0 - z[1]) / st) * st + z[1], i = 0; y <= y1 && i < 200; y += st, i++) { const q = y - z[1], m = Math.abs(q - Math.round(q)) < 1e-6; s += `<line y1="${Y(y)}" y2="${Y(y)}" x1="0" x2="${W}" stroke="var(--line)" stroke-width="${m ? 1.2 : .5}"/>`; }
  s += `<line x1="${X(z[0])}" x2="${X(z[0])}" y1="0" y2="${HH}" stroke="var(--bt)" stroke-width="1.2" opacity=".7"/><line y1="${Y(z[1])}" y2="${Y(z[1])}" x1="0" x2="${W}" stroke="var(--bt)" stroke-width="1" opacity=".6"/>`;
  const hl = picked();
  const shape = (e, c, w, extra) => drawE(e, X, Y, k, c, w, extra);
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
  { const e = G.ents[sel()]; if (e?.sh) { const x = +X(e.sh.x), y = +Y(e.sh.y); s += `<path d="M${x} ${y - 7}L${x + 7} ${y}L${x} ${y + 7}L${x - 7} ${y}Z" fill="var(--hi)" stroke="#000" stroke-width="1.2"/>`; } }
  if (G.win) { const [a, b] = G.win, cr = b[0] < a[0]; s += `<rect x="${Math.min(a[0], b[0]).toFixed(1)}" y="${Math.min(a[1], b[1]).toFixed(1)}" width="${Math.abs(b[0] - a[0]).toFixed(1)}" height="${Math.abs(b[1] - a[1]).toFixed(1)}" fill="${cr ? '#1d7a3e14' : '#3b3f4614'}" stroke="${cr ? 'var(--ok)' : 'var(--bt)'}" stroke-width="1.5"${cr ? ' stroke-dasharray="5 4"' : ''}/>`; }
  if (G.chk) G.chk.open.forEach(p => s += `<circle cx="${X(p[0])}" cy="${Y(p[1])}" r="9" fill="none" stroke="var(--warn)" stroke-width="3" stroke-dasharray="4 3"/><text x="${+X(p[0]) + 11}" y="${+Y(p[1]) - 9}" class="wl">!</text>`);
  return s;
}
export function panel() {
  const G = g(), i = sel(), e = G.ents[i], el = $('#gpanel'); if (!el) return;
  if (!e || S.pickFor) { el.innerHTML = ''; return; }
  const geo = geoOf(G.ents, G.pick), sh = e.sh && KINDS[e.sh.k] ? e.sh : null;
  const efv = (f) => { const v = f[1](e), ax = axisOf(f[0]); return isAngL(f[0]) ? fx(v) : dv(v - (ax < 0 ? 0 : Z()[ax])); };
  const flds = sh ? shapeFields(sh, 'data-gsa', true) + `<label>Origin<select data-gsa="an">${KINDS[sh.k].an.map(a => `<option value="${a}"${a === sh.an ? ' selected' : ''}>${AN_L[a]}</option>`).join('')}</select></label>`
    : EF[e.t].map((f, j) => `<label>${f[0]}<input data-ge="${j}" inputmode="decimal" value="${efv(f)}"></label>`).join('');
  const hs = [['fillet', 'Fillet'], ['chamfer', 'Chamfer'], ['offset', 'Offset'], ['trim', 'Trim'], ['move', 'Move'], ['mirror', 'Mirror'], ['rotate', 'Rotate'], ['copy', 'Copy'], ...(sh ? [['explode', 'Break']] : [])];
  el.innerHTML = `<div class="grp"><div class="ghd"><b>${sh ? KINDS[sh.k].l : TL[e.t]}${isPart(e) ? '' : e.layer === 'stock' ? ' · Stock' : ' · Path'}</b><span>${geo && isPart(e) ? `<span class="tag in">${TN[geo.type]}</span>` : ''}<button class="chip" data-gh="del">Delete</button><button class="ib sm0" data-gact="desel" data-tip="Close" aria-label="Close">${ic('close')}</button></span></div>
  <div class="gf">${flds}</div><div class="gerr" id="gerr" role="status"></div>
  <div class="chips gh">${hs.map(([k, l]) => `<button class="chip" data-gh="${k}">${l}</button>`).join('')}</div>
  <div class="gf"><label>Size<input data-gv="size" inputmode="decimal" value="${esc(G.size)}"></label><label>Angle<input data-gv="ang" inputmode="decimal" value="${esc(G.ang)}"></label></div>
  ${geo && isPart(e) && S.mode === 'mac' ? '<button class="btn" data-gact="paths">Toolpath</button>' : ''}</div>`;
}
export function draw() {
  const G = g(), s = $('#gsvg'); if (!s) return; s.innerHTML = svgInner();
  const rd = $('#gread'); if (rd) rd.textContent = `X ${dv(G.ref[0] - Z()[0])} Y ${dv(G.ref[1] - Z()[1])}`;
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
  const x = iv($('#gx').value), y = iv($('#gy').value), G = g(); if (isNaN(x) || isNaN(y)) return toast('X Y?');
  const p = G.abs ? [r4(x + Z()[0]), r4(y + Z()[1])] : [r4(G.ref[0] + x), r4(G.ref[1] + y)];
  if (S.pickFor) return pickDone(p);
  if (G.tool === 'sel') return toast('Pick a tool');
  place(p);
}
let ro = null;
// The drawing fills its box: one SVG unit = one screen pixel, re-measured when the box changes size.
function sizeTo(s) {
  const r = s.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height);
  if (w < 60 || h < 60 || (w === W && h === HH)) return false;
  W = w; HH = h; s.setAttribute('viewBox', `0 0 ${W} ${HH}`); return true;
}
// Keep an open flyout fully on screen.
function clampFly() {
  const f = document.querySelector('.fly'); if (!f) return;
  const r = f.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = innerHeight;
  if (r.right > vw - 4) f.style.left = (f.offsetLeft - (r.right - vw + 4)) + 'px';
  if (r.left < 4) f.style.left = (f.offsetLeft + 4 - r.left) + 'px';
  const top = t => { f.style.bottom = 'auto'; f.style.top = t + 'px'; };
  if (r.bottom > vh - 4) top(f.offsetTop - (r.bottom - vh + 4));
  if (r.top < 4) top(f.offsetTop + 4 - r.top);
}
const shutFly = () => { if (!fly) return; fly = null; document.querySelectorAll('.fly').forEach(e => e.remove()); document.querySelectorAll('.ib.ibg[data-gfly].on').forEach(e => e.classList.remove('on')); };
if (typeof window !== 'undefined') window.__vcv = () => ({ W, HH, view: { ...g().view } }); // test hook: screen <-> drawing mapping
export function bind() {
  const s = $('#gsvg'); if (!s) return; const P = new Map(); let st = null, moved = false, pin = null;
  if (sizeTo(s)) s.innerHTML = svgInner();
  ro?.disconnect(); ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { if (s.isConnected && sizeTo(s)) s.innerHTML = svgInner(); }) : null; ro?.observe(s);
  clampFly();
  const loc = e => { const r = s.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * HH / r.height]; };
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], G = g();
  // One finger or left mouse: pan (or drag a selection window in Window mode). Two fingers: pinch zoom and pan. Middle mouse always pans.
  s.addEventListener('pointerdown', e => {
    s.setPointerCapture?.(e.pointerId); P.set(e.pointerId, loc(e)); const v = G.view;
    if (P.size === 1) { moved = false; st = { p: loc(e), x: v.x, y: v.y, win: G.tool === 'sel' && G.smode === 'win' && e.button !== 1 && !S.pickFor }; }
    else if (P.size === 2) { const [a, b] = [...P.values()]; pin = { d: dist(a, b) || 1, k: v.k, m: mid(a, b), x: v.x, y: v.y }; moved = true; st = null; G.win = null; }
  });
  s.addEventListener('pointermove', e => {
    if (!P.has(e.pointerId)) return; P.set(e.pointerId, loc(e)); const v = G.view;
    if (P.size === 1 && st) {
      const p = loc(e), dx = p[0] - st.p[0], dy = p[1] - st.p[1]; if (Math.hypot(dx, dy) > 6) moved = true;
      if (moved) { if (st.win) G.win = [st.p, p]; else { v.x = st.x - dx / v.k; v.y = st.y + dy / v.k; } s.innerHTML = svgInner(); }
    } else if (P.size === 2 && pin) {
      const [a, b] = [...P.values()], m = mid(a, b), wx = pin.x + (pin.m[0] - W / 2) / pin.k, wy = pin.y - (pin.m[1] - HH / 2) / pin.k;
      v.k = Math.max(8, Math.min(2000, pin.k * dist(a, b) / pin.d)); v.x = wx - (m[0] - W / 2) / v.k; v.y = wy + (m[1] - HH / 2) / v.k; s.innerHTML = svgInner();
    }
  });
  const toW = p => { const v = G.view; return [v.x + (p[0] - W / 2) / v.k, v.y - (p[1] - HH / 2) / v.k]; };
  const up = e => {
    if (!P.has(e.pointerId)) return;
    if (P.size === 1 && !moved) tap(toW(loc(e)), e.pointerType);
    else if (P.size === 1 && st?.win && G.win) { const [a, b] = G.win; G.win = null; winSel(toW(a), toW(b), b[0] < a[0]); }
    P.delete(e.pointerId); if (!P.size) { st = null; pin = null; save(); }
  };
  s.addEventListener('pointerup', up); s.addEventListener('pointercancel', e => { P.delete(e.pointerId); moved = true; if (G.win) { G.win = null; s.innerHTML = svgInner(); } });
  s.addEventListener('wheel', e => { e.preventDefault(); const p = loc(e); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, p[0], p[1]); s.innerHTML = svgInner(); }, { passive: false });
  const d = $('#dial'); if (d) bindDial(d);
  panel();
}
// Tap select, Mastercam style: each tap adds what it hits (the whole shape; the whole chain in Chain and
// Window modes), a tap on something picked drops it, a tap on nothing clears. Fingers get a wider hit zone.
function tap(w, ptype = 'mouse') {
  const G = g(); eatClick(); // the panel can grow or shrink under the finger; the click that follows must not land on a button
  // A tap off an open flyout closes it. The Select modes flyout also lets the tap select (harmless, saves a tap);
  // any other flyout eats the tap so nothing gets drawn by accident.
  if (fly) { const f = fly; shutFly(); if (f !== 'sel') return; }

  if (S.pickFor) return pickDone(snap(w, true));
  if (G.opick) { const p = snap(w, true); return setZero(p, snapKind); }
  if (G.tool === 'sel') {
    const i = hit(w, G.ents, (ptype === 'mouse' ? 10 : 22) / G.view.k); G.selAt = w;
    if (i === null) G.pick = [];
    else { const u = unitOf(i), rest = G.pick.filter(j => !u.includes(j)); G.pick = G.pick.includes(i) ? rest : [...rest, ...u.filter(j => j !== i), i]; }
    panel(); draw();
  } else place(snap(w));
}
// Window select: left-to-right takes what is fully inside, right-to-left (dashed) also takes what it crosses.
function winSel(a, b, cross) {
  const G = g(), x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
  const inB = p => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1, step = Math.max(1e-3, Math.min(x1 - x0, y1 - y0) / 6);
  const got = [];
  G.ents.forEach((e, i) => { const pts = e.t === 'pt' ? [e.p] : sample([e], step); if (cross ? pts.some(inB) : pts.every(inB)) got.push(i); });
  const s = new Set(G.pick); got.forEach(i => groupOf(G.ents, i).forEach(j => s.add(j)));
  G.pick = [...s]; if (!got.length) toast('None inside');
  panel(); draw();
}
// The page changes on pointerup; drop the click that follows so it can't hit the new page.
function eatClick() {
  const f = e => { e.stopPropagation(); e.preventDefault(); };
  // Chrome sends no click at all when the tapped element was redrawn, so a new press also ends the wait.
  const off = () => { removeEventListener('click', f, { capture: true }); removeEventListener('pointerdown', off, { capture: true }); };
  addEventListener('click', f, { capture: true, once: true }); addEventListener('pointerdown', off, { capture: true }); setTimeout(off, 500);
}
// Pick a point on the drawing for a toolpath field; stored on the toolpath layer.
function pickDone(p) {
  const pf = S.pickFor, o = g().offs.find(x => x.n === (S.vals[pf.tp + '_wo'] || 'G54')) || g().offs[0], L = toLocal(p, o);
  S.vals[pf.tp + '_' + pf.fx] = L[0]; S.vals[pf.tp + '_' + pf.fy] = L[1];
  g().ents.push({ t: 'pt', p, layer: 'tp', for: pf.tp + ':' + pf.fx });
  S.pickFor = null; toast(`${fx(L[0])}, ${fx(L[1])}`); go('tp-' + pf.tp);
}

// ---------- Draw / Print screen: canvas, icon toolbar, flyouts, docked panels ----------
// Every option sits on screen: the toolbar holds every tool and action (grouped ones open a flyout of
// choices), the drawing fills the rest. Phone: toolbar along the bottom (thumb side). Wide screens: toolbar
// down the left, canvas in the middle, job, entry and properties docked on the right.
let fly = null;
const FLY_KEEP = d => d.gs !== undefined || d.gact === 'grid'; // on/off toggles keep their flyout open
const fi = (k, a, l, on = false) => `<button class="fi${on ? ' on' : ''}" ${a}>${ic(k)}<span>${l}</span></button>`;
const fw = (name, btn, items) => `<span class="fw">${btn}${fly === name ? `<div class="fly" role="menu" aria-label="${name}">${items}</div>` : ''}</span>`;
const LAY = [['part', 'Part', 'part'], ['tp', 'Path', 'path'], ['stock', 'Stock', 'stock']];
const HAS_FS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
// File items: DXF in and out, job files, the PC jobs folder.
function fileItems() {
  const j = S.job;
  return fi('dxf', 'data-gact="dxf"', 'DXF in') + fi('dxfout', 'data-gact="dxfout"', 'DXF out')
    + (j ? fi('save', 'data-j="savedraw"', 'Save to job') + fi('dxfout', 'data-j="export"', 'Job file out') : '')
    + fi('open', 'data-j="import"', 'Job file in') + (HAS_FS ? fi('sync', 'data-j="sync"', 'Jobs folder') : '');
}
function railHTML(kind) {
  const G = g(), on = q => G.shp ? q === 'shape' : G.tool === q, sm = G.smode || 'chain';
  const off = ib('off', 'data-gact="off"', 'Offset ' + G.offs[G.oc].n, G.opanel);
  const more = (x = '') => fw('more', ib('more', 'data-gfly="more"', 'More', fly === 'more', true), x + fileItems() + fi('setup', 'data-go="setup"', 'Setup'));
  if (S.pickFor) return ib('fit', 'data-gact="fit"', 'Fit') + ib('close', 'data-gact="unpick"', 'Cancel');
  if (kind === 'print') return ib('dxf', 'data-gact="dxf"', 'DXF in') + (hasAI() ? ib('ai', 'data-ai="read"', 'AI read') : '') + ib('draw', 'data-go="manual"', 'Draw')
    + ib('fit', 'data-gact="fit"', 'Fit') + off + ib('setup', 'data-go="setup"', 'Setup') + ib('', 'data-gact="unit"', 'Units', false, false, G.u === 'mm' ? 'mm' : 'in') + more();
  const lay = LAY.find(l => l[0] === G.layer) || LAY[0];
  return fw('sel', ib('sel', 'data-gt="sel"', 'Select', on('sel'), true), [['one', 'One'], ['chain', 'Chain'], ['win', 'Window']].map(([q, l]) => fi(q, `data-gact="sm-${q}"`, l, sm === q)).join(''))
    + ib('shape', 'data-gt="shape"', 'Shape', on('shape'), true)
    + [['line', 'Line'], ['arc', 'Arc'], ['circ', 'Circle'], ['pt', 'Point'], ['pat', 'Pattern']].map(([q, l]) => ib(q, `data-gt="${q}"`, l, on(q))).join('')
    + fw('layer', ib(lay[2], 'data-gfly="layer"', 'Layer ' + lay[1], fly === 'layer', true), LAY.map(([q, l, i]) => fi(i, `data-glay="${q}"`, l, G.layer === q)).join(''))
    + fw('snap', ib('snap', 'data-gfly="snap"', 'Snaps', fly === 'snap', true), fi('grid', 'data-gact="grid"', 'Grid ' + dv(G.gs)) + [['grid', 'Snap grid', 'grid'], ['ends', 'Ends', 'ends'], ['mid', 'Mids', 'mid'], ['cen', 'Centers', 'cen']].map(([q, l, i]) => fi(i, `data-gs="${q}"`, l, !!G.snap[q])).join(''))
    + ib('', 'data-gact="unit"', 'Units', false, false, G.u === 'mm' ? 'mm' : 'in') + off
    + ib('undo', 'data-gact="undo"', 'Undo') + ib('redo', 'data-gact="redo"', 'Redo') + ib('end', 'data-gact="end"', 'End') + ib('check', 'data-gact="check"', 'Check')
    + more(fi('clear', 'data-gact="clear"', 'Clear'));
}
// Job panel (docked on wide screens; on a phone the same actions sit under More).
function jobPanel() {
  const j = S.job;
  return `<div class="jobp">${j ? `<div class="ghd"><b>${esc(j.part)}</b><i class="sm">Rev ${esc(j.rev || '-')}</i></div><div class="chips"><button class="chip" data-j="savedraw">Save to job</button><button class="chip" data-go="job">Job</button><button class="chip" data-j="export">Job file out</button></div>`
    : `<div class="ghd"><b>No job open</b></div><div class="chips"><button class="chip" data-go="jobs">Jobs</button><button class="chip" data-j="import">Job file in</button></div>`}</div>`;
}
function tagText(kind) {
  const G = g(), k = G.sk || 'rect';
  if (S.pickFor) return 'Pick ' + esc(S.pickFor.label);
  if (kind === 'print') return '';
  const ly = G.layer !== 'part' ? ' · ' + (LAY.find(l => l[0] === G.layer) || LAY[0])[1] : '';
  return (G.tool === 'shape' ? `${KINDS[k].l} · ${AN_L[shd(k).an]}` : G.tool === 'sel' ? { one: 'One', chain: 'Chain', win: 'Window' }[G.smode || 'chain'] : TL[G.tool] || (G.tool === 'pat' ? 'Pattern' : '')) + ly;
}
export function gridHTML(kind) {
  const G = g(); if (G.snap.mid === undefined) G.snap.mid = true;
  return `<div class="cad${kind === 'print' ? ' prt' : ''}">
  <div class="cv"><svg id="gsvg" class="grid" viewBox="0 0 ${W} ${HH}" role="img" aria-label="Drawing">${svgInner()}</svg>
  <span class="gtag" id="gtag">${tagText(kind)}</span>
  <div class="gzoom"><button data-gz="in" data-tip="Zoom in" aria-label="Zoom in">${ic('zin')}</button><button data-gz="out" data-tip="Zoom out" aria-label="Zoom out">${ic('zout')}</button><button data-gz="fit" data-tip="Fit" aria-label="Fit">${ic('fit')}</button></div>
  <span class="gread" id="gread">X ${dv(G.ref[0] - Z()[0])} Y ${dv(G.ref[1] - Z()[1])}</span><div id="gmsg" class="gmsg">${G.res || ''}</div></div>
  <div class="rail" id="grail" role="toolbar" aria-label="Tools">${railHTML(kind)}</div>
  <div class="gentry"><div class="seg"><button data-gabs="1" class="${G.abs ? 'on' : ''}">Abs</button><button data-gabs="0" class="${G.abs ? '' : 'on'}">Inc</button></div>
  <input id="gx" placeholder="X" inputmode="decimal" aria-label="X"><input id="gy" placeholder="Y" inputmode="decimal" aria-label="Y">${G.tool === 'pat' && kind !== 'print' ? `<input id="gcnt" data-gv="cnt" inputmode="numeric" aria-label="Count" value="${esc(G.cnt)}">` : '<span></span>'}<button class="chip on" data-gact="add">Add</button></div>
  ${jobPanel()}<div class="dock" id="gdock">${offHTML()}<div id="gpanel"></div></div></div>
  ${G.shp && kind !== 'print' && !S.pickFor ? sheetHTML() : ''}`;
}
// DXF out: every drawn line, arc, circle and point (not toolpath pick marks), in inches.
async function exportDxf() {
  const { entsToDxf } = await import('../core/dxf.js'), es = g().ents.filter(e => !e.for);
  if (!es.length) return toast('Nothing drawn');
  const name = ((S.job?.part || 'drawing').replace(/[^\w.-]+/g, '_')) + '.dxf';
  if (await saveFile(name, entsToDxf(es), 'application/dxf')) toast('DXF saved');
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

// Any app click closes an open flyout; grid clicks get the old value so a toggle can keep it open.
export const closeFly = () => { const w = fly; fly = null; return w; };
export function click(d, was = closeFly()) {
  const G = g();
  fly = FLY_KEEP(d) ? was : null;
  if (d.gfly) { fly = was === d.gfly ? null : d.gfly; return render(); }
  if (d.gt === 'sel') { G.tool = 'sel'; G.shp = null; G.pend = []; G.last = null; G.start = null; fly = was === 'sel' ? null : 'sel'; return render(); }
  if (d.gact === 'desel') { G.pick = []; panel(); return draw(); }
  if (d.gact === 'dxfout') { render(); return exportDxf(); }
  if (was && !fly) { document.querySelectorAll('.fly').forEach(e => e.remove()); document.querySelectorAll('[data-gfly].on').forEach(e => e.classList.remove('on')); }
  if (d.oc !== undefined || d.om || d.oact) return oClick(d);
  if (d.sact || d.sdel !== undefined || d.sop !== undefined) return sClick(d);
  if (d.glay) { G.layer = d.glay; if (G.tool === 'sel') G.tool = 'pt'; return render(); }
  if (d.gt === 'shape') { G.shp = 1; G.pend = []; G.last = null; G.start = null; return render(); }
  if (d.gsk) { G.sk = d.gsk; return render(); }
  if (d.gan) { shd(G.sk || 'rect').an = d.gan; G.sk = G.sk || 'rect'; G.shp = null; G.tool = 'shape'; G.pick = []; return render(); }
  if (d.gact === 'shut') { G.shp = null; return render(); }
  if (d.gact?.startsWith('sm-')) { G.smode = d.gact.slice(3); return render(); }
  if (d.gact === 'unit') { const j = Math.max(0, GS().indexOf(G.gs)); G.u = G.u === 'mm' ? 'in' : 'mm'; G.gs = GS()[j]; save(); return render(); }
  if (d.gact === 'redo') { if (!G.redo?.length) return toast('Nothing to redo'); G.undo.push(JSON.stringify(G.ents)); G.ents = JSON.parse(G.redo.pop()); G.pick = []; G.chk = null; G.res = null; panel(); return draw(); }
  if (d.gt) { G.tool = d.gt; G.shp = null; G.pend = []; if (['sel', 'pt', 'circ', 'pat'].includes(d.gt)) { G.last = null; G.start = null; } if (d.gt !== 'sel') G.pick = []; return render(); }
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
  if (a === 'grid') { const L = GS(); G.gs = L[(L.indexOf(G.gs) + 1) % L.length]; return render(); }
  if (a === 'end') { G.last = null; G.start = null; G.pend = []; return draw(); }
  if (a === 'undo') { const cur = JSON.stringify(G.ents); while (G.undo.length && G.undo[G.undo.length - 1] === cur) G.undo.pop(); if (!G.undo.length) return toast('Nothing to undo'); (G.redo = G.redo || []).push(JSON.stringify(G.ents)); G.ents = JSON.parse(G.undo.pop()); G.pick = []; G.chk = null; G.res = null; G.last = null; G.start = null; G.pend = []; panel(); return draw(); }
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
  if (t.dataset.gsa !== undefined) {
    const i = sel(), e = G.ents[i]; if (!e?.sh) return true;
    const f = t.dataset.gsa, s = { ...e.sh }, err = shapeVal(s, f, t.value) || reshape(i, s), m = $('#gerr');
    if (m) m.textContent = err || '';
    if (!err) { remember(s); draw(); if (f === 'an' || f === 'flat') panel(); }
    return true;
  }
  if (t.dataset.gsd !== undefined) {
    const f = t.dataset.gsd, d = shd(G.sk || 'rect'), s = { ...d, k: G.sk || 'rect' };
    if (!shapeVal(s, f, t.value)) { Object.assign(d, s); delete d.k; save(); const a = $('#anp'); if (a) a.innerHTML = anpSVG(); }
    return true;
  }
  if (t.dataset.ge !== undefined) { const e = G.ents[sel()], f0 = e && EF[e.t][+t.dataset.ge], v = f0 && isAngL(f0[0]) ? parseFloat(t.value) : iv(t.value); if (e && !isNaN(v)) { const f = f0, ax = axisOf(f[0]); f[2](e, ax < 0 ? (isAngL(f[0]) ? v : r4(v)) : r4(v + Z()[ax])); G.chk = null; G.res = null; draw(); } return true; }
  if (t.dataset.oang) { const v = parseFloat(t.value); if (!isNaN(v) && v >= 0 && v <= 360) setAng(v); return true; }
  if (t.dataset.gv) { G[t.dataset.gv] = t.value; save(); return true; }
}
export const enterKey = t => (t.id === 'gx' || t.id === 'gy') && (typed(), true);
export const focusEdit = t => (t.dataset?.ge !== undefined || t.dataset?.gsa !== undefined) && push();
// Laptop keys on the drawing: Esc closes the shapes sheet, Delete removes the pick, Ctrl+Z undo, Ctrl+Y / Ctrl+Shift+Z redo.
export function key(e) {
  if (!$('#gsvg') || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return false;
  const G = g(), c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (e.key === 'Escape') {
    if (fly) { shutFly(); return true; }
    if (G.shp) { G.shp = null; render(); return true; }
    if (G.pick.length) { click({ gact: 'desel' }); return true; }
    return false;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && G.pick.length && !c) { helper('del'); return true; }
  if (c && k === 'z' && !e.shiftKey) { click({ gact: 'undo' }); return true; }
  if (c && (k === 'y' || (k === 'z' && e.shiftKey))) { click({ gact: 'redo' }); return true; }
  if (c && k === 'o' && !e.shiftKey) { click({ gact: 'dxf' }); return true; }
  if (c && k === 's' && !e.shiftKey) { if (S.job) import('./jobs.js').then(m => m.click({ j: 'savedraw' })); else click({ gact: 'dxfout' }); return true; }
  if (c || e.altKey || e.repeat) return false;
  const print = !!$('.cad.prt');
  if (k === 'f') { click({ gact: 'fit' }); return true; }
  if (e.key === '+' || e.key === '=') { click({ gz: 'in' }); return true; }
  if (e.key === '-' || e.key === '_') { click({ gz: 'out' }); return true; }
  if (print || S.pickFor) return false;
  const T = { s: 'sel', l: 'line', a: 'arc', c: 'circ', p: 'pt', t: 'pat' };
  if (k === 's') { closeFly(); Object.assign(G, { tool: 'sel', shp: null, pend: [], last: null, start: null }); render(); return true; }
  if (T[k]) { click({ gt: T[k] }); return true; }
  if (k === 'r') { click({ gt: 'shape' }); return true; }
  if (k === 'e') { click({ gact: 'end' }); return true; }
  return false;
}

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
  return `<div class="grp"><div class="ghd"><b>Work offset</b><button class="ib sm0" data-gact="off" data-tip="Close" aria-label="Close">${ic('close')}</button></div><div class="chips op">${G.offs.map((x, i) => `<button class="chip${i === G.oc ? ' on' : ''}" data-oc="${i}">${x.n}</button>`).join('')}</div>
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
  if (d.oact === 'set') { const x = iv($('#ox').value), y = iv($('#oy').value); if (isNaN(x) || isNaN(y)) return toast('X Y?'); return setZero(typedZero(G.offs[G.oc], x, y), 'Typed point'); }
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
