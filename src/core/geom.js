// 2D wireframe geometry. Pure functions, model coordinates (inches).
// Entities: {t:'line',a,b} {t:'arc',c,r,a0,sw} (radians, sw>0 = CCW) {t:'circ',c,r} {t:'pt',p}
// Optional e.layer: 'part' (default) or 'path' (toolpath-only geometry, never a part shape).
export const r4 = v => Math.round(v * 1e4) / 1e4;
export const fx = v => String(+(+v).toFixed(4));
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const AP = (c, r, t) => [r4(c[0] + r * Math.cos(t)), r4(c[1] + r * Math.sin(t))];
export const nrm = t => ((t % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
export const ends = e => e.t === 'line' ? [e.a, e.b] : e.t === 'arc' ? [AP(e.c, e.r, e.a0), AP(e.c, e.r, e.a0 + e.sw)] : [];
export const clone = o => JSON.parse(JSON.stringify(o));
export const isPart = e => (e.layer || 'part') === 'part';
export const rotP = (p, c, A) => { const dx = p[0] - c[0], dy = p[1] - c[1]; return [r4(c[0] + dx * Math.cos(A) - dy * Math.sin(A)), r4(c[1] + dx * Math.sin(A) + dy * Math.cos(A))]; };

// Snap a world point. cands from entities (ends, centers), then grid relative to origin z.
export function snap(w, ents, opt) {
  const { tol, z = [0, 0], gs = 0.25, grid = true, endsOn = true, cen = true, mid = false, extra = [] } = opt;
  const c = [];
  if (endsOn) { ents.forEach(e => { ends(e).forEach(p => c.push([p, 'end'])); if (e.t === 'pt') c.push([e.p, 'Point']); }); extra.forEach(p => c.push([p, 'Point'])); }
  if (mid) ents.forEach(e => { if (e.t === 'line') c.push([[r4((e.a[0] + e.b[0]) / 2), r4((e.a[1] + e.b[1]) / 2)], 'Midpoint']); else if (e.t === 'arc') c.push([AP(e.c, e.r, e.a0 + e.sw / 2), 'Midpoint']); });
  if (cen) ents.forEach(e => { if (e.c) c.push([e.c, e.t === 'circ' ? 'Hole center' : 'Arc center']); });
  let best = null, bd = tol, kind = '';
  c.forEach(([p, k]) => { const d = dist(p, w); if (d < bd) { bd = d; best = p; kind = k; } });
  if (best) {
    if (kind === 'end') { const n = ents.reduce((t, e) => t + ends(e).filter(q => dist(q, best) < 1e-6).length, 0); kind = n > 1 ? 'Corner' : 'Line end'; }
    return { p: [best[0], best[1]], kind };
  }
  if (grid) return { p: w.map((v, i) => r4(Math.round((v - z[i]) / gs) * gs + z[i])), kind: 'Grid point' };
  return { p: w.map(r4), kind: 'Point' };
}

// Arc through a (start), m (on arc), b (end). null if collinear.
export function circ3(a, b, m) {
  const d = 2 * (a[0] * (b[1] - m[1]) + b[0] * (m[1] - a[1]) + m[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const A = a[0] ** 2 + a[1] ** 2, B = b[0] ** 2 + b[1] ** 2, M = m[0] ** 2 + m[1] ** 2;
  const c = [(A * (b[1] - m[1]) + B * (m[1] - a[1]) + M * (a[1] - b[1])) / d, (A * (m[0] - b[0]) + B * (a[0] - m[0]) + M * (b[0] - a[0])) / d];
  const r = dist(c, a), a0 = Math.atan2(a[1] - c[1], a[0] - c[0]), a1 = Math.atan2(b[1] - c[1], b[0] - c[0]), am = Math.atan2(m[1] - c[1], m[0] - c[0]);
  const ccw = nrm(a1 - a0);
  return { t: 'arc', c, r, a0, sw: nrm(am - a0) < ccw ? ccw : ccw - 2 * Math.PI };
}

// Distance from w to entity.
export function entDist(e, w) {
  if (e.t === 'pt') return dist(e.p, w);
  if (e.t === 'line') {
    const ab = [e.b[0] - e.a[0], e.b[1] - e.a[1]], L = ab[0] ** 2 + ab[1] ** 2 || 1e-12;
    const u = Math.max(0, Math.min(1, ((w[0] - e.a[0]) * ab[0] + (w[1] - e.a[1]) * ab[1]) / L));
    return dist(w, [e.a[0] + u * ab[0], e.a[1] + u * ab[1]]);
  }
  let d = Math.abs(dist(w, e.c) - e.r);
  if (e.t === 'arc') { const t = nrm(Math.atan2(w[1] - e.c[1], w[0] - e.c[0]) - e.a0); if (e.sw > 0 ? t > e.sw + 1e-9 : t < 2 * Math.PI + e.sw - 1e-9) d = Math.min(...ends(e).map(p => dist(p, w))); }
  return d;
}
export function hit(w, ents, tol) { let best = null, bd = tol; ents.forEach((e, i) => { const d = entDist(e, w); if (d < bd) { bd = d; best = i; } }); return best; }

// Fillet (kind 'f', R = radius) or chamfer (kind 'c', R = leg length) the corner where line e meets another line.
// Returns new entity list or {err}.
export function corner(ents, sel, selAt, kind, R) {
  const e = ents[sel]; if (!e || e.t !== 'line') return { err: 'Pick a line at a corner' };
  if (!(R > 0)) return { err: 'Size?' };
  const cand = [['a', e.a], ['b', e.b]].sort((x, y) => dist(x[1], selAt || x[1]) - dist(y[1], selAt || y[1]));
  let c = null;
  for (const [k, P] of cand) { const j = ents.findIndex((o, i) => i !== sel && o.t === 'line' && (dist(o.a, P) < 1e-6 || dist(o.b, P) < 1e-6)); if (j >= 0) { const o = ents[j]; c = { k, P, j, ok: dist(o.a, P) < 1e-6 ? 'a' : 'b' }; break; } }
  if (!c) return { err: 'Pick a line at a corner' };
  const out = clone(ents), L1 = out[sel], L2 = out[c.j];
  const oth = (l, k) => k === 'a' ? l.b : l.a, u = q => { const L = dist(q, c.P); return [(q[0] - c.P[0]) / L, (q[1] - c.P[1]) / L]; };
  const u1 = u(oth(L1, c.k)), u2 = u(oth(L2, c.ok)), phi = Math.acos(Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1])));
  if (phi < 1e-3 || Math.PI - phi < 1e-3) return { err: "Can't, lines are straight" };
  const t = kind === 'f' ? R / Math.tan(phi / 2) : R;
  if (t > dist(c.P, oth(L1, c.k)) - 1e-9 || t > dist(c.P, oth(L2, c.ok)) - 1e-9) return { err: 'Too big' };
  const T1 = [r4(c.P[0] + u1[0] * t), r4(c.P[1] + u1[1] * t)], T2 = [r4(c.P[0] + u2[0] * t), r4(c.P[1] + u2[1] * t)];
  L1[c.k] = T1; L2[c.ok] = T2;
  if (kind === 'c') out.push({ t: 'line', a: T1, b: T2 });
  else {
    const bs = [u1[0] + u2[0], u1[1] + u2[1]], bl = Math.hypot(...bs), h = R / Math.sin(phi / 2), C = [r4(c.P[0] + bs[0] / bl * h), r4(c.P[1] + bs[1] / bl * h)];
    const a0 = Math.atan2(T1[1] - C[1], T1[0] - C[0]); let d = Math.atan2(T2[1] - C[1], T2[0] - C[0]) - a0;
    while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    out.push({ t: 'arc', c: C, r: R, a0, sw: d });
  }
  return { ents: out };
}

export const mapE = (e, f, fa) => { const n = clone(e); if (n.a) n.a = f(n.a); if (n.b) n.b = f(n.b); if (n.c) n.c = f(n.c); if (n.p) n.p = f(n.p); if (n.t === 'arc') fa(n); return n; };
export const mirrorX = (e, z) => mapE(e, p => [r4(2 * z[0] - p[0]), p[1]], n => { n.a0 = Math.PI - n.a0; n.sw = -n.sw; });
export const rotateE = (e, z, deg) => { const A = deg * Math.PI / 180; return mapE(e, p => rotP(p, z, A), n => { n.a0 += A; }); };
export const copyE = (e, dx, dy) => mapE(e, p => [r4(p[0] + dx), r4(p[1] + dy)], () => 0);
// Offset: line moves d to its left (of a->b); arc/circle radius grows by d.
export function offsetE(e, d) {
  if (e.t === 'pt') return null;
  if (e.t === 'line') { const L = dist(e.a, e.b), n = [-(e.b[1] - e.a[1]) / L * d, (e.b[0] - e.a[0]) / L * d]; return mapE(e, p => [r4(p[0] + n[0]), r4(p[1] + n[1])], () => 0); }
  const n = clone(e); n.r = r4(n.r + d); return n.r > 0 ? n : null;
}

// Gap check over part-layer curves.
export function analyze(allEnts) {
  const ents = allEnts.filter(isPart), cnt = {};
  const cur = ents.filter(e => e.t === 'line' || e.t === 'arc'), ci = ents.filter(e => e.t === 'circ').length, pt = ents.filter(e => e.t === 'pt').length;
  cur.forEach(e => ends(e).forEach(p => { const k = p.map(v => v.toFixed(3)).join(','); cnt[k] = (cnt[k] || 0) + 1; }));
  const open = Object.keys(cnt).filter(k => cnt[k] % 2).map(k => k.split(',').map(Number));
  let type = null;
  if (!cur.length && !ci && pt) type = 'point';
  else if (!cur.length && ci === 1 && !pt) type = 'loop';
  else if (cur.length && !ci && !pt) { if (!open.length) type = 'loop'; else if (open.length === 2) type = cur.length === 1 && cur[0].t === 'line' ? 'line' : 'chain'; }
  return { open, type, n: ents.length };
}

// Connected chain containing entity i (part layer). Returns {idx:[...], ordered segs, closed, type}.
export function chainOf(ents, i) {
  const e = ents[i]; if (!e) return null;
  if (e.t === 'pt') return { idx: [i], type: 'point', segs: [] };
  if (e.t === 'circ') return { idx: [i], type: 'loop', closed: true, segs: [e] };
  const key = p => p.map(v => v.toFixed(3)).join(',');
  const curves = ents.map((x, j) => [x, j]).filter(([x]) => (x.t === 'line' || x.t === 'arc') && isPart(x));
  const used = new Set([i]); const segs = [orient(e, false)];
  const grow = (atEnd) => {
    for (;;) {
      const tip = atEnd ? ends(segs[segs.length - 1])[1] : ends(segs[0])[0];
      const hits = curves.filter(([x, j]) => !used.has(j) && ends(x).some(p => key(p) === key(tip)));
      if (hits.length !== 1) return;
      const [x, j] = hits[0]; used.add(j);
      const [p0] = ends(x), fwd = key(p0) === key(tip);
      if (atEnd) segs.push(orient(x, !fwd)); else segs.unshift(orient(x, fwd));
    }
  };
  grow(true); grow(false);
  const closed = key(ends(segs[0])[0]) === key(ends(segs[segs.length - 1])[1]) && segs.length > 1;
  return { idx: [...used], segs, closed, type: closed ? 'loop' : segs.length === 1 && segs[0].t === 'line' ? 'line' : 'chain' };
}
// Return entity copy, reversed if rev.
export function orient(e, rev) {
  const n = clone(e); if (!rev) return n;
  if (n.t === 'line') { const t = n.a; n.a = n.b; n.b = t; }
  else if (n.t === 'arc') { n.a0 = n.a0 + n.sw; n.sw = -n.sw; }
  return n;
}
export const reverseChain = segs => segs.slice().reverse().map(s => orient(s, true));
// Signed area of a closed chain (CCW > 0), arcs included via chord + segment area.
export function chainArea(segs) {
  let A = 0;
  for (const s of segs) {
    if (s.t === 'circ') return Math.PI * s.r * s.r;
    const [p, q] = ends(s); A += (p[0] * q[1] - q[0] * p[1]) / 2;
    if (s.t === 'arc') A += s.r * s.r * (s.sw - Math.sin(s.sw)) / 2;
  }
  return A;
}
// Point samples along a chain (for checks and drawing).
export function sample(segs, step = 0.02) {
  const out = [];
  for (const s of segs) {
    if (s.t === 'line') { const n = Math.max(1, Math.ceil(dist(s.a, s.b) / step)); for (let k = 0; k <= n; k++) out.push([s.a[0] + (s.b[0] - s.a[0]) * k / n, s.a[1] + (s.b[1] - s.a[1]) * k / n]); }
    else { const sw = s.t === 'circ' ? 2 * Math.PI : s.sw, a0 = s.t === 'circ' ? 0 : s.a0, n = Math.max(2, Math.ceil(Math.abs(sw) * s.r / step)); for (let k = 0; k <= n; k++) { const t = a0 + sw * k / n; out.push([s.c[0] + s.r * Math.cos(t), s.c[1] + s.r * Math.sin(t)]); } }
  }
  return out;
}
export function bbox(pts) { const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]); return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }; }
// Point in closed polygon (samples).
export function inside(p, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
// Min distance from p to a chain.
export const chainDist = (segs, p) => Math.min(...segs.map(s => s.t === 'circ' ? Math.abs(dist(p, s.c) - s.r) : entDist(s, p)));

// Recognize a pocket shape: circle, or axis-aligned rectangle with optional equal corner radius.
export function pocketShape(segs) {
  if (segs.length === 1 && segs[0].t === 'circ') return { kind: 'circle', c: segs[0].c, r: segs[0].r };
  const lines = segs.filter(s => s.t === 'line'), arcs = segs.filter(s => s.t === 'arc');
  if (lines.length !== 4 || !(arcs.length === 0 || arcs.length === 4)) return null;
  if (!lines.every(l => Math.abs(l.a[0] - l.b[0]) < 1e-4 || Math.abs(l.a[1] - l.b[1]) < 1e-4)) return null;
  const rc = arcs.length ? arcs[0].r : 0;
  if (arcs.some(a => Math.abs(a.r - rc) > 1e-4 || Math.abs(Math.abs(a.sw) - Math.PI / 2) > 1e-3)) return null;
  const b = bbox(sample(segs, 0.01));
  return { kind: 'rect', x0: r4(b.x0), x1: r4(b.x1), y0: r4(b.y0), y1: r4(b.y1), rc };
}
