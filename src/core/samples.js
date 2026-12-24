// Built-in test jobs. Mill Stop: Drew's tech-school print, read by Claude 2026-12-24 (rev 2) from 4 photos.
// Only dimensions on that read are used; chk: true = marked (?) on the read, Drew confirms or fixes it in the app.
// Drawings use the wireframe shapes where a shape fits; the open slot, saw slits and wrench flats are plain lines/arcs.
import { build } from './shapes.js';
import { r4 } from './geom.js';

export const MILL_STOP = 'mill-stop';
const SW = 360, SH = 300;  // grid canvas size (grid.js W, HH)
let n = 0;
const sid = () => 'sms' + (++n);
const shp = s => build({ id: sid(), ...s }).ents.map(e => ({ ...e, layer: 'part' }));
const ln = (a, b) => ({ t: 'line', a: a.map(r4), b: b.map(r4), layer: 'part' });
const view = es => {
  const p = es.flatMap(e => e.t === 'line' ? [e.a, e.b] : [[e.c[0] - e.r, e.c[1] - e.r], [e.c[0] + e.r, e.c[1] + e.r]]);
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]), mx = Math.min(...xs), Mx = Math.max(...xs), my = Math.min(...ys), My = Math.max(...ys);
  return { x: r4((mx + Mx) / 2), y: r4((my + My) / 2), k: r4(Math.min(2000, 0.8 * Math.min(SW / (Mx - mx || 1), SH / (My - my || 1)))) };
};
const drawing = (ents, offs) => ({ ents, offs, oc: 0, ops: [], view: view(ents) });
const G54 = feat => ({ n: 'G54', p: [0, 0], ang: 0, feat });
const D = (l, v, chk = false) => ({ l, v, chk });

// Item 3 Base block, top view. G54 = lower left corner.
function baseBlock() {
  const y = 0.75, r = 0.265, cx = 3.00 - 1.40 + r;  // slot 1.40 long from the right edge, full-radius closed end
  const ents = [
    ...shp({ k: 'rect', an: 'bl', x: 0, y: 0, w: 3.00, h: 1.50, r: 0, a: 0 }),
    ...shp({ k: 'circ', an: 'c', x: 0.69, y, d: 0.5 }),
    ln([3.00, y + r], [cx, y + r]),
    { t: 'arc', c: [r4(cx), y], r, a0: Math.PI / 2, sw: Math.PI, layer: 'part' },
    ln([cx, y - r], [3.00, y - r]),
  ];
  return {
    item: 3, name: 'Base block', qty: 1, mat: 'Tool steel', sheet: 3, view: 'Top view (1:1)',
    dims: [
      D('Stock', '3.00 L x 1.50 W x .75 thick'),
      D('Finish', 'Ground all over'),
      D('Edges', '.02 x 45° chamfer, all edges'),
      D('Tapped hole', '1/2-13 UNC-2B, tap drill thru, chamfer to thread depth (drawn at Ø.500 major)'),
      D('Hole location', '.69 from left end, .75 from edge (centered on width)'),
      D('Hole position', '⌖ .005 to datum A / centerline'),
      D('Slot', 'Open from right end, 1.40 long, .53 wide, full R .265 closed end'),
      D('Slot location', 'On the width centerline (.26 / .53 dims)'),
      D('Slot position', '⌖ .005 to A', true),
    ],
    drawing: drawing(ents, [G54('Lower left corner')]),
  };
}

// Item 7 Adjustable block: top view at G54 (0,0), side view below it at G55 (0,-2).
function adjBlock() {
  const ty = 0.375, sy = -2 + 0.47, h3 = 0.375 / 2, h6 = 0.625 / 2, s = 0.03;
  const xr = 1.60 + Math.sqrt(h3 * h3 - s * s), xl = 0.75 - Math.sqrt(h6 * h6 - s * s);
  const ents = [
    ...shp({ k: 'rect', an: 'bl', x: 0, y: 0, w: 2.25, h: 0.75, r: 0, a: 0 }),
    ...shp({ k: 'circ', an: 'c', x: 1.60, y: ty, d: 0.375 }),
    ln([2.25, ty + s], [xr, ty + s]), ln([2.25, ty - s], [xr, ty - s]),
    ...shp({ k: 'rect', an: 'bl', x: 0, y: -2, w: 2.25, h: 0.94, r: 0, a: 0 }),
    ...shp({ k: 'circ', an: 'c', x: 0.75, y: sy, d: 0.625 }),
    ln([0, sy + s], [xl, sy + s]), ln([0, sy - s], [xl, sy - s]),
  ];
  return {
    item: 7, name: 'Adjustable block', qty: 1, mat: 'Tool steel', sheet: 2, view: 'Top view (G54) and side view (G55)',
    dims: [
      D('Size', '2.25 L x .75 W (top) x .94 H (side)'),
      D('Edges', '.02 x 45° chamfer, all edges'),
      D('Side: Ø.6250 REAM', 'Thru, .75 from left end, on .47 (mid-height)'),
      D('Side: saw slit', '.06 wide, left end into the Ø.625 hole, on .47'),
      D('Side: 10-24 tapped hole', 'Tap drill thru, body drill .205 on clamp side, 1.25 from the Ø.625 center (2.00 from left / .25 from right); not drawn'),
      D('Top: Ø.3750 REAM', '1.60 from left end, on .38 (mid-width, drawn at .375)'),
      D('Top: saw slit', '.06 wide, right end into the Ø.375 hole, on .38'),
      D('Top: counterbore', 'Hole .25 from left end, ⌴ .375 ↧ .200, x2 places, for the 10-24 SHCS; not drawn', true),
    ],
    drawing: drawing(ents, [G54('Top view, lower left'), { n: 'G55', p: [0, -2], ang: 0, feat: 'Side view, lower left' }]),
  };
}

// Item 9 Guide bar, side profile on its centerline. G54 = left end (thread end), Y0 = centerline.
function guideBar() {
  const L = 0.60 + 5.25, f0 = L - 4.63, f1 = f0 + 0.50;  // flats .50 long, ending 4.63 from the right end
  const ents = [
    ...shp({ k: 'rect', an: 'l', x: 0, y: 0, w: 0.60, h: 0.50, r: 0, a: 0 }),
    ...shp({ k: 'rect', an: 'l', x: 0.60, y: 0, w: 5.25, h: 0.625, r: 0, a: 0 }),
    ln([f0, 0.25], [f1, 0.25]), ln([f0, -0.25], [f1, -0.25]),
  ];
  return {
    item: 9, name: 'Guide bar', qty: 1, mat: 'Tool steel', sheet: 4, view: 'Side profile (Y0 = centerline)',
    dims: [
      D('Main body', 'Ø.625, 5.25 from right end to the shoulder', true),
      D('Thread', '1/2-13 UNC-2A, .60 long, left end'),
      D('Relief groove', '.13 wide next to the shoulder; not drawn', true),
      D('Wrench flats', '.50 across flats (1/2" wrench), .50 long, ending 4.63 from right end (Drew confirmed)'),
    ],
    drawing: drawing(ents, [G54('Left end, centerline')]),
  };
}

// Item 5 Handle, side profile. G54 = left end, Y0 = centerline.
function handle() {
  return {
    item: 5, name: 'Handle', qty: 1, mat: 'Tool steel', sheet: 4, view: 'Side profile (Y0 = centerline)',
    dims: [
      D('Size', 'Ø.375 ±.0005 x 4.00 long (broken view on print)'),
      D('Chamfer', '.06 x 45° both ends (typ); not drawn'),
    ],
    drawing: drawing(shp({ k: 'rect', an: 'l', x: 0, y: 0, w: 4.00, h: 0.375, r: 0, a: 0 }), [G54('Left end, centerline')]),
  };
}

export const MZ_NOTE = 'Not made: VibeCam has no Mazatrol program output yet (Units and Programs wait on the saved program format from the control).';

// The whole test job, shaped like a job from New project plus parts[]. id and times come from the caller.
export function millStopJob(id, now = Date.now()) {
  n = 0;
  const parts = [baseBlock(), adjBlock(), guideBar(), handle()];
  return {
    id, schema: 1, sample: MILL_STOP, part: 'Mill Stop (tech school)', company: 'Test job',
    notes: 'Assembly: item 7 Adjustable block, item 3 Base block, item 9 Guide bar, item 5 Handle, items 13 & 11: 2x 10-24 UNC SHCS x .5 lg. Tool steel, inches. Read from the print photos by Claude 2026-12-24 (rev 2).',
    done: false, created: now, updated: now, rev: 'A', revs: [], files: [], programs: [],
    parts, cur: 0, drawing: parts[0].drawing,
    mz: { 'Base block': MZ_NOTE, Handle: MZ_NOTE },
  };
}
export const toCheck = j => (j.parts || []).reduce((t, p) => t + p.dims.filter(d => d.chk).length, 0);
