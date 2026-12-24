// Parametric wireframe shapes, Mastercam style: pick a shape, pick its anchor (base point), place it.
// A shape is plain lines/arcs/circles; every entity of one shape carries the same sh record
// {id, k, an, x, y, ...params} (inches, degrees) so it can be selected and edited as one.
// Anchor: a point on the shape's bounding box (bl b br l c r tl t tr), or o (circle/polygon centre),
// s/m/e (start, mid, end of a line or arc). The anchor sits at x,y; rotation A turns the shape about it.
import { r4, AP, ends, dist } from './geom.js';

const BOX = ['tl', 't', 'tr', 'l', 'c', 'r', 'bl', 'b', 'br'];
export const KINDS = {
  rect: { l: 'Rect', an: BOX, f: [['w', 'W'], ['h', 'H'], ['r', 'Corner R'], ['a', 'Angle']] },
  slot: { l: 'Slot', an: BOX, f: [['w', 'W'], ['h', 'H'], ['a', 'Angle']] },
  circ: { l: 'Circle', an: ['t', 'l', 'c', 'r', 'b'], f: [['d', 'Dia']] },
  arc: { l: 'Arc', an: ['o', 's', 'm', 'e'], f: [['r', 'R'], ['a', 'Start'], ['sw', 'Sweep']] },
  line: { l: 'Line', an: ['s', 'm', 'e'], f: [['len', 'Length'], ['a', 'Angle']] },
  poly: { l: 'Polygon', an: [...BOX, 'o'], f: [['n', 'Sides'], ['r', 'R'], ['a', 'Angle']] },
  sd: { l: 'D', an: [...BOX, 'o'], f: [['w', 'W'], ['h', 'Dia'], ['a', 'Angle']] },
  dd: { l: 'Double D', an: [...BOX, 'o'], f: [['w', 'Flats'], ['h', 'Dia'], ['a', 'Angle']] },
};
export const ANGF = new Set(['a', 'sw']);
export const INTF = new Set(['n']);
export const AN_L = { tl: 'Top left', t: 'Top', tr: 'Top right', l: 'Left', c: 'Center', r: 'Right', bl: 'Bottom left', b: 'Bottom', br: 'Bottom right', o: 'Center', s: 'Start', m: 'Mid', e: 'End' };
export const DEF = () => ({
  rect: { an: 'bl', w: 2, h: 1, r: 0, a: 0 },
  slot: { an: 'c', w: 1.5, h: 0.5, a: 0 },
  circ: { an: 'c', d: 1 },
  arc: { an: 'o', r: 0.5, a: 0, sw: 90 },
  line: { an: 's', len: 1, a: 0 },
  poly: { an: 'o', n: 6, r: 0.5, flat: true, a: 0 },
  sd: { an: 'o', w: 0.875, h: 1, a: 0 },
  dd: { an: 'o', w: 0.75, h: 1, a: 0 },
});
const D2R = Math.PI / 180, ok = v => typeof v === 'number' && isFinite(v);

const L = (a, b) => ({ t: 'line', a, b });
const A = (c, r, a0, sw) => ({ t: 'arc', c, r, a0, sw });
// Rectangle w x h centred on 0,0 with corner radii [bl, br, tr, tl]; zero-length sides dropped.
function rr(w, h, R) {
  const x = w / 2, y = h / 2, [bl, br, tr, tl] = R, o = [], P = Math.PI / 2;
  const side = (a, b) => { if (dist(a, b) > 1e-9) o.push(L(a, b)); };
  side([-x + bl, -y], [x - br, -y]); if (br) o.push(A([x - br, -y + br], br, -P, P));
  side([x, -y + br], [x, y - tr]); if (tr) o.push(A([x - tr, y - tr], tr, 0, P));
  side([x - tr, y], [-x + tl, y]); if (tl) o.push(A([-x + tl, y - tl], tl, P, P));
  side([-x, y - tl], [-x, -y + bl]); if (bl) o.push(A([-x + bl, -y + bl], bl, Math.PI, P));
  return o;
}
// Local geometry (unrotated, any origin) or {err}.
function local(s) {
  const k = s.k;
  if (k === 'rect' || k === 'slot') {
    if (!(s.w > 0 && s.h > 0)) return { err: 'W and H over 0' };
    const m = Math.min(s.w, s.h) / 2, r = k === 'slot' ? m : (s.r || 0);
    if (!(r >= 0) || r > m + 1e-9) return { err: `Corner R 0 to ${+m.toFixed(4)}` };
    return { ents: rr(s.w, s.h, [r, r, r, r].map(v => Math.min(v, m))) };
  }
  if (k === 'circ') { if (!(s.d > 0)) return { err: 'Dia over 0' }; return { ents: [{ t: 'circ', c: [0, 0], r: s.d / 2 }] }; }
  if (k === 'arc') {
    if (!(s.r > 0)) return { err: 'R over 0' };
    if (!ok(s.sw) || !s.sw || Math.abs(s.sw) >= 360) return { err: 'Sweep not 0, under 360' };
    return { ents: [A([0, 0], s.r, 0, s.sw * D2R)] };
  }
  if (k === 'line') { if (!(s.len > 0)) return { err: 'Length over 0' }; return { ents: [L([0, 0], [s.len, 0])] }; }
  if (k === 'poly') {
    const n = s.n;
    if (!(Number.isInteger(n) && n >= 3 && n <= 64)) return { err: 'Sides 3 to 64' };
    if (!(s.r > 0)) return { err: 'R over 0' };
    const rc = s.flat ? s.r / Math.cos(Math.PI / n) : s.r, b = -Math.PI / 2 + Math.PI / n;
    const v = Array.from({ length: n }, (_, i) => [rc * Math.cos(b + 2 * Math.PI * i / n), rc * Math.sin(b + 2 * Math.PI * i / n)]);
    return { ents: v.map((p, i) => L(p, v[(i + 1) % n])) };
  }
  if (k === 'sd' || k === 'dd') {
    const R = s.h / 2;
    if (!(R > 0 && s.w > 0)) return { err: 'W and Dia over 0' };
    if (s.w >= s.h - 1e-9) return { err: k === 'sd' ? 'W under Dia' : 'Flats under Dia' };
    if (k === 'sd') {
      const dx = s.w - R, yf = Math.sqrt(R * R - dx * dx), t = Math.atan2(yf, dx);
      return { ents: [A([0, 0], R, t, 2 * Math.PI - 2 * t), L([dx, -yf], [dx, yf])] };
    }
    const dx = s.w / 2, yf = Math.sqrt(R * R - dx * dx), t = Math.acos(dx / R), sw = Math.PI - 2 * t;
    return { ents: [A([0, 0], R, t, sw), L([-dx, yf], [-dx, -yf]), A([0, 0], R, Math.PI + t, sw), L([dx, -yf], [dx, yf])] };
  }
  return { err: 'Unknown shape' };
}
const rawEnds = e => e.t === 'line' ? [e.a, e.b] : e.t === 'arc' ? [0, e.sw].map(t => [e.c[0] + e.r * Math.cos(e.a0 + t), e.c[1] + e.r * Math.sin(e.a0 + t)]) : [];
// Bounding box of entities (arcs include their quadrant points inside the sweep).
export function entBox(es) {
  const p = [];
  es.forEach(e => {
    if (e.t === 'pt') p.push(e.p);
    else if (e.t === 'circ') p.push([e.c[0] - e.r, e.c[1] - e.r], [e.c[0] + e.r, e.c[1] + e.r]);
    else {
      p.push(...rawEnds(e));
      if (e.t === 'arc') for (let q = -8; q <= 8; q++) { const t = q * Math.PI / 2, u = e.sw > 0 ? t - e.a0 : e.a0 - t, s = Math.abs(e.sw), m = ((u % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI); if (m <= s + 1e-12) p.push([e.c[0] + e.r * Math.cos(t), e.c[1] + e.r * Math.sin(t)]); }
    }
  });
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}
// Anchor point in local coordinates.
function anchorLocal(s, es) {
  const an = s.an;
  if (an === 'o') return [0, 0];
  if (s.k === 'line') return an === 'e' ? [s.len, 0] : an === 'm' ? [s.len / 2, 0] : [0, 0];
  if (s.k === 'arc') { const sw = s.sw * D2R, t = an === 'e' ? sw : an === 'm' ? sw / 2 : 0; return an === 's' || an === 'm' || an === 'e' ? [s.r * Math.cos(t), s.r * Math.sin(t)] : [0, 0]; }
  const b = entBox(es), X = /l/.test(an) ? b.x0 : /r/.test(an) ? b.x1 : (b.x0 + b.x1) / 2, Y = /^b/.test(an) ? b.y0 : /^t/.test(an) ? b.y1 : (b.y0 + b.y1) / 2;
  return [X, Y];
}
// Turn and move local geometry so the anchor lands on x,y. Endpoints are rounded the way the rest of
// VibeCam stores them (0.0001), and line ends are tied to the arc ends they meet so chains stay closed.
function place(s, es, an) {
  const th = (s.k === 'circ' ? 0 : s.a || 0) * D2R, c = Math.cos(th), sn = Math.sin(th);
  const W = p => { const dx = p[0] - an[0], dy = p[1] - an[1]; return [s.x + dx * c - dy * sn, s.y + dx * sn + dy * c]; };
  const out = es.map(e => e.t === 'line' ? L(W(e.a), W(e.b)) : e.t === 'circ' ? { t: 'circ', c: W(e.c).map(r4), r: r4(e.r) } : A(W(e.c).map(r4), r4(e.r), e.a0 + th, e.sw));
  const tips = out.flatMap(e => e.t === 'arc' ? ends(e) : []);
  const fix = p => { const q = tips.find(t => dist(t, p) < 1e-3); return q ? [q[0], q[1]] : p.map(r4); };
  out.forEach(e => { if (e.t === 'line') { e.a = fix(e.a); e.b = fix(e.b); } });
  return out;
}
// Build world entities for shape record s. Returns {ents} (each tagged with sh) or {err}.
export function build(s) {
  if (!KINDS[s.k]) return { err: 'Unknown shape' };
  if (!ok(s.x) || !ok(s.y)) return { err: 'X Y?' };
  if (s.k !== 'circ' && !ok(s.a || 0)) return { err: 'Angle?' };
  const r = local(s); if (r.err) return r;
  const es = place(s, r.ents, anchorLocal(s, r.ents));
  const sh = { ...s }; es.forEach(e => { e.sh = { ...sh }; });
  return { ents: es };
}
// World position of anchor an for shape s (to switch anchors without moving the shape).
export function anchorAt(s, an) {
  const r = local(s); if (r.err) return null;
  const th = (s.k === 'circ' ? 0 : s.a || 0) * D2R, p0 = anchorLocal(s, r.ents), p1 = anchorLocal({ ...s, an }, r.ents);
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1];
  return [s.x + dx * Math.cos(th) - dy * Math.sin(th), s.y + dx * Math.sin(th) + dy * Math.cos(th)];
}
// Local preview for the popup: entities with anchor dots, no rotation, fitted later by the caller.
export function preview(s) {
  const r = local({ ...s, a: 0 }); if (r.err) return r;
  const k = KINDS[s.k], pts = k.an.map(an => [an, anchorLocal({ ...s, an }, r.ents)]);
  return { ents: r.ents, pts, box: entBox(r.ents) };
}
// Indexes of all entities in the same shape as entity i (just [i] for plain geometry).
export const groupOf = (ents, i) => { const id = ents[i]?.sh?.id; return id ? ents.map((e, j) => e.sh?.id === id ? j : -1).filter(j => j >= 0) : [i]; };
// Replace shape id's entities with es at the first one's place. Returns {ents, map} (old index -> new, -1 removed).
export function regroup(ents, id, es) {
  const out = [], map = []; let done = false;
  ents.forEach((e, j) => {
    if (e.sh?.id === id) { map[j] = -1; if (!done) { done = true; out.push(...es); } }
    else { map[j] = out.length; out.push(e); }
  });
  if (!done) out.push(...es);
  return { ents: out, map };
}
export const newId = () => 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
