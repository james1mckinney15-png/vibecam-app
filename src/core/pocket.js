// Pocket toolpath, built in the app (XY fixed in the program; Z and feeds stay macro variables).
// Shape: circle, or axis-aligned rectangle with sharp or equal-radius corners.
// Order: entry (Outside / Pre-drilled / Helix) at the start point S, interpolation rings out to the
// set circle, trochoidal loops over the rest (each loop advances at most the trochoid stepover),
// then a rough wall pass at finish stock and a finish wall pass. All climb (G03, M03).
// moves: {g, x, y, z, i, j, plunge}; z 'D' = full depth, 'C' = clearance, number = fraction of depth.
import { pocketShape, r4, dist } from './geom.js';

const EPS = 1e-6;

// Tool-center region for wall offset w (= tool radius + leave).
function region(sh, w) {
  if (sh.kind === 'circle') return { kind: 'circle', c: sh.c, r: sh.r - w };
  return { kind: 'rect', x0: sh.x0 + w, x1: sh.x1 - w, y0: sh.y0 + w, y1: sh.y1 - w, rc: Math.max(0, sh.rc - w) };
}
// Distance from p to the region edge (positive inside).
export function edgeRoom(rg, p) {
  if (rg.kind === 'circle') return rg.r - dist(p, rg.c);
  const ix = Math.min(p[0] - rg.x0, rg.x1 - p[0]), iy = Math.min(p[1] - rg.y0, rg.y1 - p[1]);
  if (rg.rc > 0) {
    const cx = Math.max(rg.x0 + rg.rc, Math.min(rg.x1 - rg.rc, p[0])), cy = Math.max(rg.y0 + rg.rc, Math.min(rg.y1 - rg.rc, p[1]));
    if (Math.abs(cx - p[0]) > EPS && Math.abs(cy - p[1]) > EPS) return rg.rc - dist(p, [cx, cy]);
  }
  return Math.min(ix, iy);
}

// Full circle around c starting/ending at tool point s, as two G03 halves.
function circle(M, c, s, plunge) {
  const opp = [r4(2 * c[0] - s[0]), r4(2 * c[1] - s[1])];
  M.push({ g: 3, x: opp[0], y: opp[1], i: r4(c[0] - s[0]), j: r4(c[1] - s[1]), plunge });
  M.push({ g: 3, x: s[0], y: s[1], i: r4(c[0] - opp[0]), j: r4(c[1] - opp[1]), plunge });
}
// Points from a to b, spacing <= st, both ends included.
function stepLine(a, b, st) {
  const L = dist(a, b), n = Math.max(1, Math.ceil(L / st - 1e-9)), out = [];
  for (let k = 0; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  return out;
}
function stepArc(c, r, st) {
  const n = Math.max(3, Math.ceil(2 * Math.PI * r / st - 1e-9)), out = [];
  for (let k = 0; k <= n; k++) { const t = 2 * Math.PI * k / n; out.push([c[0] + r * Math.cos(t), c[1] + r * Math.sin(t)]); }
  return out;
}
// Wall pass on region rg (climb, CCW). Starts at a point on the bottom edge (rect) or +X (circle).
function wall(M, rg) {
  if (rg.kind === 'circle') { const s = [r4(rg.c[0] + rg.r), r4(rg.c[1])]; M.push({ g: 1, x: s[0], y: s[1] }); circle(M, rg.c, s); return; }
  const { x0, x1, y0, y1, rc } = rg, xm = r4((x0 + x1) / 2);
  M.push({ g: 1, x: xm, y: r4(y0) });
  const P = (x, y) => [r4(x), r4(y)];
  const seq = [];
  if (rc > EPS) {
    seq.push(['L', P(x1 - rc, y0)], ['A', P(x1, y0 + rc), P(x1 - rc, y0 + rc)], ['L', P(x1, y1 - rc)], ['A', P(x1 - rc, y1), P(x1 - rc, y1 - rc)],
      ['L', P(x0 + rc, y1)], ['A', P(x0, y1 - rc), P(x0 + rc, y1 - rc)], ['L', P(x0, y0 + rc)], ['A', P(x0 + rc, y0), P(x0 + rc, y0 + rc)]);
  } else seq.push(['L', P(x1, y0)], ['L', P(x1, y1)], ['L', P(x0, y1)], ['L', P(x0, y0)]);
  seq.push(['L', P(xm, y0)]);
  let cur = [xm, r4(y0)];
  for (const [k, p, c] of seq) {
    if (k === 'L') M.push({ g: 1, x: p[0], y: p[1] });
    else M.push({ g: 3, x: p[0], y: p[1], i: r4(c[0] - cur[0]), j: r4(c[1] - cur[1]) });
    cur = p;
  }
}

export function pocketPath(p) {
  const segs = p.segs || [];
  const sh = pocketShape(segs);
  if (!sh) return { err: 'pocket must be a circle or a rectangle (square or equal-radius corners)' };
  const D = +p.dia, R = D / 2, step = +p.step, fin = +(p.finish || 0);
  if (!(D > 0)) return { err: 'no tool size' };
  if (!(p.depth > 0)) return { err: 'zero depth' };
  if (!(step > 0)) return { err: 'zero stepover' };
  if (step >= D) return { err: 'stepover too big for tool' };
  if (fin < 0) return { err: 'negative finish' };
  if (fin >= step) return { err: 'finish stock as big as stepover' };
  if (sh.kind === 'rect' && sh.rc > EPS && sh.rc < R - EPS) return { err: 'corner radius smaller than tool' };
  const rg = region(sh, R + fin), fg = region(sh, R);
  if ((rg.kind === 'circle' && rg.r <= EPS) || (rg.kind === 'rect' && (rg.x1 - rg.x0 <= EPS || rg.y1 - rg.y0 <= EPS))) return { err: 'tool too big for pocket' };
  const tr = +(p.troch || 0) / 2, ts = +(p.tstep || 0), icR = +(p.icDia || 0) / 2;
  if (!(tr > 0)) return { err: 'no trochoid size' };
  if (!(ts > 0)) return { err: 'zero trochoid stepover' };
  if (ts >= D) return { err: 'trochoid stepover too big for tool' };
  const entry = p.entry || 'Helix';
  let S = [+p.sx, +p.sy];
  if (entry === 'Pre-drilled') {
    if (!(p.hole > D)) return { err: 'clearance hole not bigger than tool' };
    S = [+p.hx, +p.hy];
  }
  if (S.some(isNaN)) return { err: 'no start point' };
  if (edgeRoom(rg, S) < -EPS) return { err: 'start point outside the pocket' };
  if (!(icR >= 0)) return { err: 'bad interpolation circle' };
  if (icR > edgeRoom(rg, S) + EPS) return { err: 'interpolation circle does not fit at start point' };
  if (tr - icR > step + EPS) return { err: 'interpolation circle too small for trochoid' };
  const M = [], meta = { S, icR, rings: [], loops: [], links: [], region: rg, final: fg };
  // ---- entry ----
  let r0 = 0;
  if (entry === 'Helix') {
    const hr = +(p.helixDia || 0) / 2, pitch = +p.pitch;
    if (!(hr > 0)) return { err: 'no helix size' };
    if (!(pitch > 0)) return { err: 'zero helix pitch' };
    if (hr > edgeRoom(rg, S) + EPS) return { err: 'helix does not fit at start point' };
    if (hr > icR + EPS && icR > 0) return { err: 'helix bigger than interpolation circle' };
    const s = [r4(S[0] + hr), r4(S[1])], turns = Math.max(1, Math.ceil(p.depth / pitch - 1e-9));
    M.push({ g: 0, x: s[0], y: s[1], z: 'C' }, { g: 1, z: 0, plunge: true });
    const opp = [r4(S[0] - hr), r4(S[1])];
    for (let k = 0; k < turns; k++) {
      M.push({ g: 3, x: opp[0], y: opp[1], z: r4((k + 0.5) / turns), i: r4(-hr), j: 0, plunge: true });
      M.push({ g: 3, x: s[0], y: s[1], z: k + 1 === turns ? 'D' : r4((k + 1) / turns), i: r4(hr), j: 0, plunge: true });
    }
    circle(M, S, s); // flat bottom turn
    meta.entry = { kind: 'Helix', c: S, r: hr, turns };
    r0 = hr;
  } else if (entry === 'Pre-drilled') {
    M.push({ g: 0, x: r4(S[0]), y: r4(S[1]), z: 'C' }, { g: 1, z: 'D', plunge: true });
    meta.entry = { kind: 'Pre-drilled', c: S, hole: +p.hole };
    r0 = (p.hole - D) / 2;
  } else if (entry === 'Outside') {
    const O = [+p.ox, +p.oy];
    if (O.some(isNaN)) return { err: 'no outside entry point' };
    if (edgeRoom(region(sh, -R), O) > -EPS) return { err: 'outside entry point is not outside the pocket' };
    M.push({ g: 0, x: r4(O[0]), y: r4(O[1]), z: 'C' }, { g: 1, z: 'D', plunge: true }, { g: 1, x: r4(S[0]), y: r4(S[1]) });
    meta.entry = { kind: 'Outside', from: O, c: S };
    r0 = 0;
  } else return { err: 'unknown entry' };
  // ---- interpolation rings out to icR ----
  let rr = r0;
  while (rr < icR - EPS) {
    rr = Math.min(icR, rr + step);
    const s = [r4(S[0] + rr), r4(S[1])];
    M.push({ g: 1, x: s[0], y: s[1] }); circle(M, S, s); meta.rings.push(rr);
  }
  const cleared = Math.max(icR, r0);
  // ---- trochoid loops ----
  const loopAt = (c, dir) => {
    // tool goes to the leading point of the loop, then one full circle
    const s = [r4(c[0] + tr * dir[0]), r4(c[1] + tr * dir[1])];
    M.push({ g: 1, x: s[0], y: s[1] }); circle(M, [r4(c[0]), r4(c[1])], s); meta.loops.push([c[0], c[1]]);
  };
  const cutPath = pts => { for (let k = 0; k < pts.length; k++) { const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)]; const L = dist(a, b) || 1; loopAt(pts[k], [(b[0] - a[0]) / L, (b[1] - a[1]) / L]); } };
  // A link is a straight feed back over cleared floor; meta.loops gets a null so spacing checks restart.
  const link = (a, b) => { M.push({ g: 1, x: r4(b[0]), y: r4(b[1]) }); meta.links.push([a, b]); meta.loops.push(null); };
  const spacing = 2 * tr + D - step; // lane overlap = stepover
  meta.spacing = spacing;
  if (rg.kind === 'circle') {
    const Rl = rg.r - tr;
    if (Rl < -EPS) return { err: 'trochoid bigger than pocket' };
    const C = rg.c, dS = dist(S, C);
    if (Rl > EPS && !(Rl <= cleared - tr + EPS && dS < EPS)) {
      let cur = S;
      if (dS > EPS) { const pts = stepLine(S, C, ts); cutPath(pts); cur = C; }
      const radii = []; const n = Math.max(1, Math.ceil(Rl / spacing - 1e-9)); for (let k = 1; k <= n; k++) radii.push(Rl * k / n);
      for (const rl of radii) {
        const st = [C[0] + rl, C[1]];
        cutPath(stepLine(cur, st, ts));
        const arc = stepArc(C, rl, ts), pts = [];
        for (let k = 0; k < arc.length; k++) pts.push(arc[k]);
        for (let k = 1; k < pts.length; k++) { const a = pts[k - 1], b = pts[k], L = dist(a, b); loopAt(b, [(b[0] - a[0]) / L, (b[1] - a[1]) / L]); }
        cur = st;
      }
      link(cur, C);
    }
  } else {
    const Xlo = rg.x0 + tr, Xhi = rg.x1 - tr, Ylo = rg.y0 + tr, Yhi = rg.y1 - tr;
    if (Xhi < Xlo - EPS || Yhi < Ylo - EPS) return { err: 'trochoid bigger than pocket' };
    const cx = v => Math.max(Xlo, Math.min(Xhi, v)), cy = v => Math.max(Ylo, Math.min(Yhi, v));
    const n = Math.max(0, Math.ceil((Yhi - Ylo) / spacing - 1e-9)), ys = [];
    for (let k = 0; k <= n; k++) ys.push(n ? Ylo + (Yhi - Ylo) * k / n : Ylo);
    const S1 = [cx(S[0]), cy(S[1])];
    if (dist(S, S1) > EPS) cutPath(stepLine(S, S1, ts));
    const A = [S1[0], ys[0]];
    cutPath(stepLine(S1, A, ts));
    cutPath(stepLine(A, [Xlo, ys[0]], ts));
    link([Xlo, ys[0]], A);
    cutPath(stepLine(A, [Xhi, ys[0]], ts));
    let x = Xhi;
    for (let k = 1; k < ys.length; k++) {
      cutPath(stepLine([x, ys[k - 1]], [x, ys[k]], ts));
      const nx = x === Xhi ? Xlo : Xhi;
      cutPath(stepLine([x, ys[k]], [nx, ys[k]], ts));
      x = nx;
    }
    link([x, ys[ys.length - 1]], [r4((Xlo + Xhi) / 2), r4(rg.y0 + tr)]);
    // back to the bottom edge middle for the wall pass
    link([r4((Xlo + Xhi) / 2), r4(rg.y0 + tr)], [r4((rg.x0 + rg.x1) / 2), r4(rg.y0 + tr)]);
  }
  // ---- walls ----
  wall(M, rg);
  if (fin > EPS) wall(M, fg);
  M.push({ g: 0, z: 'C' });
  return { moves: M, meta };
}
