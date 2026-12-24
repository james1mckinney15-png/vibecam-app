// Toolpath catalog for the UI: which toolpaths fit which geometry, their fields, and the
// mapping from page values + selected geometry to the build() inputs in haas.js. Pure.
import { COMMON, drillForReam } from './haas.js';
import { mapE, r4, sample, bbox, chainOf, isPart } from './geom.js';
import { toLocal } from './offsets.js';

export const TP = [
  { id: 'peel', n: 'Peel', kids: ['Trochoidal', 'Straight'] },
  { id: 'profile', n: 'Profile', kids: ['Standard'] },
  { id: 'face', n: 'Face', kids: ['Zig-zag', 'One way'] },
  { id: 'block', n: 'Reduce', kids: ['Standard'] },
  { id: 'drill', n: 'Drill', kids: ['Spot drill', 'Peck'] },
  { id: 'ream', n: 'Ream', kids: ['Standard'] },
  { id: 'pocket', n: 'Pocket', kids: ['Helix', 'Pre-drilled', 'Outside'] },
];
// Geometry type -> toolpaths (spec 5). 'hole' = a circle: its center for drill/ream, its wall for pocket/profile.
export const FITS = {
  point: ['drill', 'ream'], hole: ['drill', 'ream', 'pocket', 'profile'], line: ['peel', 'profile'],
  chain: ['profile'], loop: ['profile', 'face', 'pocket'], outer: ['face', 'block', 'profile'],
};
export const TN = { point: 'Point', hole: 'Hole', line: 'Line', chain: 'Chain', loop: 'Loop', outer: 'Outline' };
export const fitsFor = type => (FITS[type] || []).map(id => TP.find(t => t.id === id));

const tools = Array.from({ length: 30 }, (_, i) => 'T' + (i + 1));
const T = (l, d) => ({ l, t: 'sel', o: tools, d });
export const F = {
  tool: T('Tool', 'T1'), dia: { l: 'Dia', d: 0.5 }, rpm: { l: 'RPM', d: 6000 }, feed: { l: 'Feed', d: 60 }, plunge: { l: 'Plunge', d: 10 },
  wo: { l: 'Offset', t: 'sel', o: ['G54', 'G55', 'G56', 'G57', 'G58', 'G59'], d: 'G54' },
  clear: { l: 'Clear Z', d: 0.1 }, retract: { l: 'Retract Z', d: 0.1 }, tlen: { l: 'Tool len', d: 0 }, vps: { l: 'VPS spot', t: 'seg', o: ['Off', 'Before', 'After'], d: 'Off' },
  ax: { l: 'A X', d: 0 }, ay: { l: 'A Y', d: 0 }, bx: { l: 'B X', d: 3 }, by: { l: 'B Y', d: 0 },
  side: { l: 'Side', t: 'seg', o: ['Center', 'Left', 'Right'], d: 'Center' },
  width: { l: 'Width', d: 0.75 }, depth: { l: 'Depth', d: 0.25 }, step: { l: 'Stepover', d: 0.05 },
  pside: { l: 'Side', t: 'seg', o: ['Out', 'In', 'On', 'Left', 'Right'], d: 'Out' }, cut: { l: 'Cut', t: 'seg', o: ['Climb', 'Conv'], d: 'Climb' },
  stock: { l: 'Stock', d: 0 }, stkb: { l: 'Stock from', t: 'seg', o: ['Amount', 'Drawn'], d: 'Amount' }, finish: { l: 'Finish', d: 0.01 },
  x0: { l: 'X min', d: 0 }, x1: { l: 'X max', d: 4 }, y0: { l: 'Y min', d: 0 }, y1: { l: 'Y max', d: 2.5 }, dz: { l: 'Per pass', d: 0.05 }, over: { l: 'Run past', d: 0.1 },
  origin: { l: 'Origin', t: 'seg', o: ['Corner', 'Center'], d: 'Corner' },
  rawx: { l: 'Raw X', d: 4.1 }, rawy: { l: 'Raw Y', d: 2.6 }, finx: { l: 'Final X', d: 4 }, finy: { l: 'Final Y', d: 2.5 },
  wall: { l: 'Per pass', d: 0.02 }, hdepth: { l: 'Depth', d: 0.75 }, peck: { l: 'Peck', d: 0.1 },
  rdia: { l: 'Ream dia', d: 0.25 }, sdepth: { l: 'Spot dp', d: 0.05 },
  sT: T('Tool', 'T2'), sR: { l: 'RPM', d: 3000 }, sF: { l: 'Feed', d: 8 },
  dT: T('Tool', 'T3'), dR: { l: 'RPM', d: 2500 }, dF: { l: 'Feed', d: 10 },
  rT: T('Tool', 'T4'), rR: { l: 'RPM', d: 800 }, rF: { l: 'Feed', d: 6 },
  sx: { l: 'Start X', d: 0, pick: 1 }, sy: { l: 'Start Y', d: 0 },
  troch: { l: 'Troch dia', d: 0.4 }, tstep: { l: 'Troch step', d: 0.05 }, icDia: { l: 'Circle dia', d: 0.6 },
  helixDia: { l: 'Helix dia', d: 0.3 }, pitch: { l: 'Pitch', d: 0.1 },
  hx: { l: 'Hole X', d: 0, pick: 1 }, hy: { l: 'Hole Y', d: 0 }, hole: { l: 'Hole dia', d: 0.75 },
  addDrill: { l: 'Drill it', t: 'seg', o: ['No', 'Yes'], d: 'Yes' },
  ox: { l: 'Entry X', d: 0, pick: 1 }, oy: { l: 'Entry Y', d: 0 },
};
const toolG = ['Tool', ['tool', 'dia', 'rpm', 'feed', 'plunge', 'wo']];
const zG = ['Z', ['clear', 'retract', 'tlen', 'vps']];
export function groups(id, variant) {
  const G = {
    peel: [['Line', ['ax', 'ay', 'bx', 'by']], ['Cut', ['side', 'width', 'depth', 'step']], toolG, zG],
    profile: [['Cut', ['pside', 'cut', 'depth', 'stkb', 'stock', 'step', 'finish']], toolG, zG],
    face: [['Area', ['x0', 'x1', 'y0', 'y1', 'over']], ['Cut', ['depth', 'dz', 'step']], toolG, zG],
    block: [['Block', ['origin', 'rawx', 'rawy', 'finx', 'finy', 'wall', 'finish', 'depth']], toolG, zG],
    drill: [['Hole', variant === 'Peck' ? ['hdepth', 'peck'] : ['hdepth']], toolG, zG],
    ream: [['Hole', ['rdia', 'hdepth', 'sdepth', 'peck', 'wo']], ['Spot', ['sT', 'sR', 'sF']], ['Drill', ['dT', 'dR', 'dF']], ['Ream', ['rT', 'rR', 'rF']], zG],
    pocket: [['Cut', ['depth', 'step', 'finish']], ['Start', ['sx', 'sy']],
      ...(variant === 'Pre-drilled' ? [['Hole', ['hx', 'hy', 'hole', 'addDrill']], ['Drill', ['dT', 'dR', 'dF', 'peck']]] : []),
      ...(variant === 'Outside' ? [['Entry', ['ox', 'oy']]] : []),
      ...(variant === 'Helix' ? [['Helix', ['helixDia', 'pitch']]] : []),
      ['Clear', ['icDia', 'troch', 'tstep']], toolG, zG],
  };
  return G[id];
}

// Fields the selected geometry fills in (local coords of the offset).
export function geoVals(id, geo, off) {
  const L = p => toLocal(p, off), v = {};
  if (!geo) return v;
  if (id === 'peel' && geo.a) { const a = L(geo.a), b = L(geo.b); Object.assign(v, { ax: a[0], ay: a[1], bx: b[0], by: b[1] }); }
  const pts = geo.segs && geo.segs.length ? sample(geo.segs.map(s => s.t === 'circ' ? s : s), 0.01).map(L) : [];
  if ((id === 'face' || id === 'block') && pts.length) {
    const b = bbox(pts);
    if (id === 'face') Object.assign(v, { x0: r4(b.x0), x1: r4(b.x1), y0: r4(b.y0), y1: r4(b.y1) });
    else Object.assign(v, { finx: r4(b.x1 - b.x0), finy: r4(b.y1 - b.y0), rawx: r4(b.x1 - b.x0 + 0.1), rawy: r4(b.y1 - b.y0 + 0.1) });
  }
  if (id === 'pocket' && pts.length) { const b = bbox(pts), c = [r4((b.x0 + b.x1) / 2), r4((b.y0 + b.y1) / 2)]; Object.assign(v, { sx: c[0], sy: c[1], hx: c[0], hy: c[1], ox: r4(b.x0 - 0.5), oy: c[1] }); }
  if (id === 'ream' && geo.type === 'hole' && geo.segs[0]) v.rdia = r4(geo.segs[0].r * 2);
  return v;
}

// Selected entity indexes -> geometry {type, segs, pts, a, b, idx}. Points and circles can be picked together (holes).
export function geoOf(ents, idxs) {
  const sel = idxs.map(i => ents[i]).filter(Boolean);
  if (!sel.length) return null;
  if (sel.every(e => e.t === 'pt' || e.t === 'circ')) {
    const circs = sel.filter(e => e.t === 'circ');
    const pts = sel.map(e => e.t === 'pt' ? e.p : e.c);
    return { type: circs.length && circs.length === sel.length ? 'hole' : 'point', pts, segs: circs.length ? [circs[0]] : [], idx: idxs.slice() };
  }
  const ch = chainOf(ents, idxs[idxs.length - 1]);
  if (!ch) return null;
  const g = { type: ch.type, segs: ch.segs, idx: ch.idx, pts: [] };
  if (ch.type === 'line') { g.a = ch.segs[0].a; g.b = ch.segs[0].b; }
  if (ch.type === 'loop') {
    const mine = bbox(sample(ch.segs, 0.05)), others = ents.filter((e, i) => isPart(e) && !ch.idx.includes(i));
    const op = others.flatMap(e => e.t === 'pt' ? [e.p] : sample([e], 0.05));
    if (op.length && op.every(q => q[0] >= mine.x0 - 1e-4 && q[0] <= mine.x1 + 1e-4 && q[1] >= mine.y0 - 1e-4 && q[1] <= mine.y1 + 1e-4)) g.type = 'outer';
  }
  return g;
}

const num = v => typeof v === 'number' ? v : v === '' || v === undefined ? NaN : +v;
// Picked stock boundary -> stock amount: the farthest any drawn stock reaches from the part shape,
// rounded up to .001 plus .005 for sampling, so every pass ring covers all of it. null = nothing drawn.
export function stockFromDrawn(partSegs, stockEnts) {
  const sp = sample(stockEnts, 0.01), pp = sample(partSegs, 0.005);
  if (!sp.length || !pp.length) return null;
  let far = 0;
  for (const q of sp) { let m = Infinity; for (const r of pp) { const d = (q[0] - r[0]) ** 2 + (q[1] - r[1]) ** 2; if (d < m) m = d; } if (m > far) far = m; }
  return Math.ceil((Math.sqrt(far) + 0.005) * 1000) / 1000;
}
// Build inputs. vals: page values by field; geo: {type, segs, pts, a, b} in model coords; off: {p}.
export function paramsFor(id, variant, vals, geo, off, cfg = {}) {
  const p = { ...COMMON, var: variant };
  const all = new Set(groups(id, variant).flatMap(g => g[1]));
  ['tool', 'dia', 'rpm', 'feed', 'plunge', 'wo', 'clear', 'retract', 'tlen', 'vps'].forEach(k => all.add(k));
  for (const k of all) {
    const d = F[k], raw = k in vals ? vals[k] : d.d;
    p[k] = d.t === 'sel' || d.t === 'seg' ? raw : num(raw);
  }
  p.woN = parseInt(String(p.wo).replace(/\D/g, '')) || 54;
  p.vps = { Off: 0, Before: 1, After: 2 }[p.vps] ?? 0;
  p.s40 = cfg.s40 ?? 1;
  const L = q => toLocal(q, off), segsL = (geo?.segs || []).map(s => mapE(s, L, () => 0));
  if (id === 'profile') {
    p.climb = p.cut !== 'Conv';
    p.segs = segsL;
    if (p.stkb === 'Drawn') {
      const s = stockFromDrawn(geo?.segs || [], geo?.stock || []);
      if (s === null) p.stockErr = 'no stock drawn (Draw, Stock layer)'; else p.stock = s;
    }
    if (!(p.stock > 0)) p.stock = 0;
    if (!(p.step > 0)) p.step = p.dia / 2;
    if (p.finish > p.stock) p.finish = p.stock;
  }
  if (id === 'pocket') {
    p.segs = segsL; p.entry = variant;
    p.addDrill = p.addDrill === 'Yes';
  }
  if (id === 'drill' || id === 'ream') {
    p.pts = (geo?.pts || []).map(L);
    if (id === 'ream') {
      const dr = drillForReam(p.rdia) || { name: '', dia: NaN };
      Object.assign(p, { ddia: dr.dia, dname: dr.name, ddepth: p.hdepth, tool: p.rT });
    }
    if (id === 'drill' && variant !== 'Peck') p.peck = 0;
    p.depth = p.hdepth;
  }
  if (id === 'block') p.origin = p.origin === 'Center' ? 'Center' : 'Lower left';
  return p;
}
