// Work offsets, X direction dial, O numbers. Pure.
import { r4 } from './geom.js';

export const OFFN = ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'];
export const FEATS = ['Corner', 'Hole center', 'Line end', 'Typed point', 'Grid point', 'Grid origin', 'Arc center', 'Point'];

// Model point -> coordinates in offset o (translation only; angle is a setup fact, see spec 4).
export const toLocal = (p, o) => [r4(p[0] - o.p[0]), r4(p[1] - o.p[1])];
export const toModel = (p, o) => [r4(p[0] + o.p[0]), r4(p[1] + o.p[1])];

// Set or create an offset zero. mode 'new' uses name; 'chg' moves the active one. Returns {offs, oc}.
export function setZero(offs, oc, mode, name, p, feat) {
  const out = offs.map(o => ({ ...o, p: [...o.p] }));
  let i = oc;
  if (mode === 'new') {
    i = out.findIndex(o => o.n === name);
    const ang = out[oc] ? out[oc].ang : 0;
    if (i < 0) { out.push({ n: name, p, ang, feat }); i = out.length - 1; } else out[i] = { ...out[i], p, feat };
  } else out[i] = { ...out[i], p, feat };
  return { offs: out, oc: i };
}
// Typed X Y are in the current offset.
export const typedZero = (cur, x, y) => [r4(cur.p[0] + x), r4(cur.p[1] + y)];

// Dial: 0-360, 0.5 deg snap, sticks to 45 marks within 2.5 deg, 360 wraps to 0.
export function dialSnap(a) {
  a = ((a % 360) + 360) % 360;
  const n = Math.round(a / 45) * 45;
  let v = Math.abs(a - n) <= 2.5 ? n : Math.round(a * 2) / 2;
  if (v >= 360) v -= 360;
  return v;
}
// Screen angle of the column marker for X direction ang (G68 sense: column = +Y of machine).
// The part is drawn in its own frame; machine +Y (column) in part frame points at (90 - ang).
export const columnDirDeg = ang => ((90 - ang) % 360 + 360) % 360;

// O numbers: start O5000, count up, skip O9000-O9999 (Setting 23 protects 9xxx). 5 digits allowed on NGC and Classic (O00000-O99999).
export function nextONum(used, start = 5000) {
  const set = new Set(used.map(Number));
  let n = Math.max(start, 1);
  for (;;) {
    if (n >= 9000 && n <= 9999) { n = 10000; continue; }
    if (n > 99999) return null;
    if (!set.has(n)) return n;
    n++;
  }
}
export const fmtO = n => 'O' + String(n).padStart(5, '0');
