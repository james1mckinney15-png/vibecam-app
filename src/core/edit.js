// Grid edit helpers that work on any geometry, drawn or imported: Move and Trim. Pure.
import { r4, dist, nrm, copyE, clone } from './geom.js';

// Move entity by dx dy (returns new entity).
export const moveE = (e, dx, dy) => copyE(e, dx, dy);

// Intersections of line segment a-b with entity o, as parameters u in (0,1) along a-b.
function lineHits(a, b, o) {
  const d = [b[0] - a[0], b[1] - a[1]], out = [];
  if (o.t === 'line') {
    const e = [o.b[0] - o.a[0], o.b[1] - o.a[1]], den = d[0] * e[1] - d[1] * e[0];
    if (Math.abs(den) < 1e-12) return out;
    const w = [o.a[0] - a[0], o.a[1] - a[1]], u = (w[0] * e[1] - w[1] * e[0]) / den, v = (w[0] * d[1] - w[1] * d[0]) / den;
    if (v >= -1e-9 && v <= 1 + 1e-9) out.push(u);
  } else if (o.t === 'circ' || o.t === 'arc') {
    const f = [a[0] - o.c[0], a[1] - o.c[1]], A = d[0] ** 2 + d[1] ** 2, B = 2 * (f[0] * d[0] + f[1] * d[1]), C = f[0] ** 2 + f[1] ** 2 - o.r ** 2, disc = B * B - 4 * A * C;
    if (disc < 0) return out;
    for (const s of [-1, 1]) {
      const u = (-B + s * Math.sqrt(disc)) / (2 * A), p = [a[0] + d[0] * u, a[1] + d[1] * u];
      if (o.t === 'arc') { const t = nrm(Math.atan2(p[1] - o.c[1], p[0] - o.c[0]) - o.a0); if (o.sw > 0 ? t > o.sw + 1e-9 : t < 2 * Math.PI + o.sw - 1e-9) continue; }
      out.push(u);
    }
  }
  return out;
}

// Trim line i: cut away the piece under the tap point 'at', out to the nearest crossings
// (or to the line's end if nothing crosses on that side). Returns {ents} or {err}.
export function trimLine(ents, i, at) {
  const e = ents[i];
  if (!e || e.t !== 'line') return { err: 'Lines only' };
  const a = e.a, b = e.b, d = [b[0] - a[0], b[1] - a[1]], L2 = d[0] ** 2 + d[1] ** 2;
  const ut = ((at[0] - a[0]) * d[0] + (at[1] - a[1]) * d[1]) / L2;
  const us = ents.flatMap((o, j) => j === i || o.t === 'pt' ? [] : lineHits(a, b, o)).filter(u => u > 1e-6 && u < 1 - 1e-6).sort((x, y) => x - y);
  if (!us.length) return { err: 'Nothing crosses it' };
  const lo = us.filter(u => u < ut).pop(), hi = us.find(u => u > ut);
  const P = u => [r4(a[0] + d[0] * u), r4(a[1] + d[1] * u)];
  const out = clone(ents), keep = [];
  if (lo !== undefined) keep.push({ ...e, a, b: P(lo) });
  if (hi !== undefined) keep.push({ ...e, a: P(hi), b });
  out.splice(i, 1, ...keep.filter(k => dist(k.a, k.b) > 1e-6));
  return { ents: out };
}
