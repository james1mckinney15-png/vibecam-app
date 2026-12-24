// DXF (parsed by vendor/dxf-parser.js) -> editable grid entities. Pure.
// LINE, ARC, CIRCLE, POINT, LWPOLYLINE/POLYLINE (bulges become arcs). Other types are counted as skipped.
// Units: $INSUNITS 4 (mm) is scaled to inches; 1 or unset stays as is. Z is kept on each entity as z.
import { r4, dist } from './geom.js';

const nrm2 = t => { const T = 2 * Math.PI; return ((t % T) + T) % T; };

export function bulgeArc(p, q, b) {
  const th = 4 * Math.atan(b), d = dist(p, q);
  if (d < 1e-9) return null;
  const h = (d / 2) / Math.tan(th / 2), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], n = [-(q[1] - p[1]) / d, (q[0] - p[0]) / d];
  const c = [m[0] + n[0] * h, m[1] + n[1] * h], r = dist(c, p);
  return { t: 'arc', c: [r4(c[0]), r4(c[1])], r: r4(r), a0: Math.atan2(p[1] - c[1], p[0] - c[0]), sw: th };
}

export function dxfToEnts(dxf) {
  const units = dxf?.header?.$INSUNITS;
  const k = units === 4 ? 1 / 25.4 : units === 5 ? 1 / 2.54 : 1;
  const P = v => [r4(v.x * k), r4(v.y * k)];
  const ents = [], skipped = {};
  const add = (e, src) => { e.layer = 'part'; if (src.layer) e.src = src.layer; const z = src.vertices?.[0]?.z ?? src.center?.z ?? src.position?.z ?? src.elevation; if (z) e.z = r4(z * k); ents.push(e); };
  for (const s of dxf?.entities || []) {
    const flip = s.extrusionDirectionZ === -1 || s.extrusionDirection?.z === -1;
    if (s.type === 'LINE') { const a = P(s.vertices[0]), b = P(s.vertices[1]); if (dist(a, b) > 1e-6) add({ t: 'line', a, b }, s); }
    else if (s.type === 'CIRCLE') { const c = P(s.center); if (flip) c[0] = -c[0]; add({ t: 'circ', c, r: r4(s.radius * k) }, s); }
    else if (s.type === 'ARC') {
      const c = P(s.center); let a0 = s.startAngle, a1 = s.endAngle;
      let sw = nrm2(a1 - a0); if (sw < 1e-9) sw = 2 * Math.PI;
      if (flip) { c[0] = -c[0]; a0 = Math.PI - a0; sw = -sw; }
      if (Math.abs(sw) >= 2 * Math.PI - 1e-9) add({ t: 'circ', c, r: r4(s.radius * k) }, s);
      else add({ t: 'arc', c, r: r4(s.radius * k), a0, sw }, s);
    }
    else if (s.type === 'POINT') add({ t: 'pt', p: P(s.position) }, s);
    else if (s.type === 'LWPOLYLINE' || s.type === 'POLYLINE') {
      const v = s.vertices || [], n = v.length, closed = !!s.shape;
      for (let i = 0; i < (closed ? n : n - 1); i++) {
        const a = v[i], b = v[(i + 1) % n], pa = P(a), pb = P(b);
        if (dist(pa, pb) < 1e-6) continue;
        if (a.bulge) { const arc = bulgeArc(pa, pb, a.bulge); if (arc) add(arc, s); }
        else add({ t: 'line', a: pa, b: pb }, s);
      }
    }
    else skipped[s.type] = (skipped[s.type] || 0) + 1;
  }
  return { ents, skipped, units: k === 1 ? 'in' : 'mm' };
}

// Grid entities -> DXF text (R12 ASCII, inches, $INSUNITS 1). Lines, circles, arcs, points.
// Layers: part -> PART, tp -> PATH, stock -> STOCK. Arcs are written counterclockwise in degrees.
const LAYER = { part: 'PART', tp: 'PATH', stock: 'STOCK' };
const n6 = v => String(+(+v).toFixed(6));
const deg = r => { let d = r * 180 / Math.PI % 360; if (d < 0) d += 360; return n6(d); };
export function entsToDxf(ents) {
  const o = ['0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '9', '$INSUNITS', '70', '1', '0', 'ENDSEC', '0', 'SECTION', '2', 'ENTITIES'];
  const xy = (p, z, b = 10) => [String(b), n6(p[0]), String(b + 10), n6(p[1]), String(b + 20), n6(z || 0)];
  for (const e of ents) {
    const L = ['8', LAYER[e.layer] || 'PART'];
    if (e.t === 'line') o.push('0', 'LINE', ...L, ...xy(e.a, e.z), ...xy(e.b, e.z, 11));
    else if (e.t === 'circ') o.push('0', 'CIRCLE', ...L, ...xy(e.c, e.z), '40', n6(e.r));
    else if (e.t === 'arc') { const s = e.sw < 0 ? e.a0 + e.sw : e.a0, f = e.sw < 0 ? e.a0 : e.a0 + e.sw; o.push('0', 'ARC', ...L, ...xy(e.c, e.z), '40', n6(e.r), '50', deg(s), '51', deg(f)); }
    else if (e.t === 'pt') o.push('0', 'POINT', ...L, ...xy(e.p, e.z));
  }
  o.push('0', 'ENDSEC', '0', 'EOF');
  return o.join('\r\n') + '\r\n';
}
