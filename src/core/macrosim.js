// Small Haas macro interpreter for testing the programs this app writes.
// Covers the subset the app emits: #n= / #[expr]=, IF [..] GOTOn, IF [..] THEN #n=, WHILE [..] DOn / ENDn,
// GOTOn, N labels, #3000 alarms, G0 G1 G2 G3 (I J, helical Z), G17 G20 G40 G41 G42 G43 G49 G80 G81 G83 G85 G90 G91 G98 G99, M codes.
// Not a full control. Used by tests only.

const FN = {
  SIN: v => Math.sin(v * Math.PI / 180), COS: v => Math.cos(v * Math.PI / 180), TAN: v => Math.tan(v * Math.PI / 180),
  SQRT: Math.sqrt, ABS: Math.abs, ROUND: Math.round, FIX: Math.trunc, FUP: v => (v < 0 ? Math.floor(v) : Math.ceil(v)),
};

function tokenize(s) {
  const t = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
    if (m) { t.push({ k: 'n', v: parseFloat(m[1]) }); i += m[1].length; continue; }
    const w = /^[A-Z]+/.exec(s.slice(i));
    if (w) { t.push({ k: 'w', v: w[0] }); i += w[0].length; continue; }
    t.push({ k: 'o', v: c }); i++;
  }
  return t;
}

export function run(text, opt = {}) {
  const vars = Object.assign({}, opt.vars || {});
  const lines = text.split(/\r?\n/).map(l => l.trim());
  const labels = {};
  const prog = lines.map((raw, ln) => {
    const msg = (/\(([^)]*)\)/.exec(raw) || [])[1] || '';
    let s = raw.replace(/\([^)]*\)/g, '').replace(/;/g, '').trim().toUpperCase();
    const nm = /^N(\d+)\s*/.exec(s);
    if (nm) { labels[+nm[1]] = ln; s = s.slice(nm[0].length); }
    return { s, msg, raw };
  });
  const st = { x: 0, y: 0, z: opt.z0 ?? 5, g: 0, abs: true, comp: 40, d: 0, h: 0, f: 0, cyc: 80, rplane: 98, wo: 'G54', tool: 0, spindle: 0, cool: false, g68: false };
  const out = { moves: [], alarm: null, m: [], tools: [], drills: [], events: [], stops: [], calls: [], vars, st };
  const loops = [], calls = [];
  let pc = 0, steps = 0;
  const maxSteps = opt.maxSteps || 2e6;

  const V = n => { n = Math.round(n); if (n === 0) return undefined; return vars[n]; };
  function expr(tk, p) {
    // precedence: OR/AND < compare < + - < * / < unary < atom
    const peek = () => tk[p.i], eat = () => tk[p.i++];
    const atom = () => {
      const t = eat(); if (!t) throw new Error('expr end');
      if (t.k === 'n') return t.v;
      if (t.k === 'o' && t.v === '-') return -atom();
      if (t.k === 'o' && t.v === '+') return atom();
      if (t.k === 'o' && t.v === '#') { const n = peek(); if (n.k === 'o' && n.v === '[') { eat(); const v = or(); eat(); return V(v) ?? 0; } eat(); return V(n.v) ?? 0; }
      if (t.k === 'o' && t.v === '[') { const v = or(); const c = eat(); if (!c || c.v !== ']') throw new Error('] missing'); return v; }
      if (t.k === 'w' && t.v === 'ATAN') { eat(); const a = or(); eat(); eat(); eat(); const b = or(); eat(); return Math.atan2(a, b) * 180 / Math.PI; }
      if (t.k === 'w' && FN[t.v]) { eat(); const v = or(); eat(); return FN[t.v](v); }
      throw new Error('bad token ' + t.v);
    };
    const mul = () => { let v = atom(); for (;;) { const t = peek(); if (t && t.k === 'o' && (t.v === '*' || t.v === '/')) { eat(); const r = atom(); if (t.v === '/' && r === 0) throw new Error('divide by zero'); v = t.v === '*' ? v * r : v / r; } else return v; } };
    const add = () => { let v = mul(); for (;;) { const t = peek(); if (t && t.k === 'o' && (t.v === '+' || t.v === '-')) { eat(); const r = mul(); v = t.v === '+' ? v + r : v - r; } else return v; } };
    const cmp = () => { let v = add(); const t = peek(); if (t && t.k === 'w' && /^(EQ|NE|GT|LT|GE|LE)$/.test(t.v)) { eat(); const r = add(), e = 1e-9; v = { EQ: Math.abs(v - r) < e, NE: Math.abs(v - r) >= e, GT: v > r + e, LT: v < r - e, GE: v >= r - e, LE: v <= r + e }[t.v] ? 1 : 0; } return v; };
    const and = () => { let v = cmp(); for (;;) { const t = peek(); if (t && t.k === 'w' && t.v === 'AND') { eat(); const r = cmp(); v = v && r ? 1 : 0; } else return v; } };
    const or = () => { let v = and(); for (;;) { const t = peek(); if (t && t.k === 'w' && t.v === 'OR') { eat(); const r = and(); v = v || r ? 1 : 0; } else return v; } };
    return or();
  }
  const evalStr = s => { const tk = tokenize(s), p = { i: 0 }; const v = expr(tk, p); return v; };
  function assign(s) {
    const m = /^#(\d+|\[.*?\])\s*=(.*)$/.exec(s); if (!m) return false;
    const n = m[1][0] === '[' ? Math.round(evalStr(m[1])) : +m[1];
    const v = evalStr(m[2]);
    if (n === 3000) { out.alarm = { n: v, msg: prog[pc].msg }; return 'stop'; }
    if (n === 3006) { out.stops.push({ n: v, msg: prog[pc].msg }); if (opt.haltOn3006) return 'stop'; return true; }
    vars[n] = v; return true;
  }
  function words(s) {
    const tk = tokenize(s), p = { i: 0 }, w = [];
    while (p.i < tk.length) {
      const t = tk[p.i++]; if (t.k !== 'w' || t.v.length !== 1) throw new Error('bad word at ' + s);
      const nx = tk[p.i];
      let v;
      if (nx && nx.k === 'o' && (nx.v === '#' || nx.v === '[' || nx.v === '-' || nx.v === '+')) {
        // one atom (with optional sign)
        const sub = { i: p.i }; let sign = 1;
        if (tk[sub.i].v === '-' || tk[sub.i].v === '+') { if (tk[sub.i].v === '-') sign = -1; sub.i++; }
        const a = tk[sub.i];
        if (a.k === 'n') { v = sign * a.v; sub.i++; }
        else if (a.v === '#') { sub.i++; const n = tk[sub.i]; if (n.v === '[') { let dep = 0, j = sub.i; for (; j < tk.length; j++) { if (tk[j].v === '[') dep++; if (tk[j].v === ']' && --dep === 0) break; } const e = expr(tk.slice(sub.i + 1, j), { i: 0 }); v = sign * (V(e) ?? 0); sub.i = j + 1; } else { v = sign * (V(n.v) ?? 0); sub.i++; } }
        else if (a.v === '[') { let dep = 0, j = sub.i; for (; j < tk.length; j++) { if (tk[j].v === '[') dep++; if (tk[j].v === ']' && --dep === 0) break; } v = sign * expr(tk.slice(sub.i + 1, j), { i: 0 }); sub.i = j + 1; }
        p.i = sub.i;
      } else if (nx && nx.k === 'n') { v = nx.v; p.i++; } else throw new Error('no value ' + s);
      w.push([t.v, v]);
    }
    return w;
  }
  function motion(w) {
    const get = k => { const f = w.find(x => x[0] === k); return f ? f[1] : undefined; };
    const gs = w.filter(x => x[0] === 'G').map(x => x[1]);
    let xyz = false;
    if (gs.includes(53)) {
      // G53: non-modal machine-coordinate move (home). Not a cutting move; record it, put tool at machine home.
      const nz = get('Z'), ny = get('Y'), nx = get('X');
      out.events.push({ g53: { x: nx, y: ny, z: nz }, at: out.moves.length });
      if (nz !== undefined) st.z = opt.homeZ ?? 10;
      if (gs.includes(49)) st.h = 0;
      for (const m of w.filter(x => x[0] === 'M').map(x => x[1])) { out.m.push(m); if (m === 5) st.spindle = 0; out.events.push({ m, at: out.moves.length }); }
      return;
    }
    for (const g of gs) {
      if ([0, 1, 2, 3].includes(g)) st.g = g;
      else if (g === 90) st.abs = true; else if (g === 91) st.abs = false;
      else if (g === 40 || g === 41 || g === 42) st.comp = g;
      else if (g === 43) st.h = get('H') ?? st.h; else if (g === 49) st.h = 0;
      else if (g === 80) st.cyc = 80;
      else if ([81, 83, 85].includes(g)) st.cyc = g;
      else if (g === 98 || g === 99) st.rplane = g;
      else if (g >= 54 && g <= 59) st.wo = 'G' + g;
      else if (g === 68) st.g68 = true; else if (g === 69) st.g68 = false;
      else if ([17, 20, 28, 53, 103, 187, 64, 4].includes(g)) { /* accepted */ }
      else throw new Error('G' + g + ' not in sim');
    }
    if (get('D') !== undefined) st.d = get('D');
    if (get('F') !== undefined) st.f = get('F');
    if (get('S') !== undefined) st.spindle = get('S');
    const ms = w.filter(x => x[0] === 'M').map(x => x[1]);
    if (get('T') !== undefined && ms.includes(6)) { st.tool = get('T'); out.tools.push(st.tool); }
    for (const m of ms) { out.m.push(m); if (m === 8) st.cool = true; if (m === 9) st.cool = false; if (m === 5) st.spindle = 0; out.events.push({ m, at: out.moves.length }); }
    const nx = get('X'), ny = get('Y'), nz = get('Z');
    if (nx === undefined && ny === undefined && nz === undefined) return;
    xyz = true;
    const from = [st.x, st.y, st.z];
    const to = st.abs ? [nx ?? st.x, ny ?? st.y, nz ?? st.z] : [st.x + (nx || 0), st.y + (ny || 0), st.z + (nz || 0)];
    if (st.cyc !== 80) {
      // canned cycle Z, R, Q are modal: later lines with only X Y reuse them
      if (nz !== undefined) st.cz = nz; if (get('R') !== undefined) st.cr = get('R'); if (get('Q') !== undefined) st.cq = get('Q');
      if (gs.some(g => [81, 83, 85].includes(g)) && get('Q') === undefined) st.cq = undefined;
      out.drills.push({ cyc: st.cyc, x: to[0], y: to[1], z: st.cz, r: st.cr, q: st.cq, f: st.f, tool: st.tool, wo: st.wo });
      st.x = to[0]; st.y = to[1]; return;
    }
    const mv = { g: st.g, from, to, f: st.f, comp: st.comp, d: st.d, wo: st.wo, tool: st.tool };
    if (st.g === 2 || st.g === 3) {
      const I = get('I'), J = get('J'), R = get('R');
      if (I === undefined && J === undefined) throw new Error('arc needs I J (line ' + (pc + 1) + ')');
      mv.c = [from[0] + (I || 0), from[1] + (J || 0)];
      const r0 = Math.hypot(from[0] - mv.c[0], from[1] - mv.c[1]), r1 = Math.hypot(to[0] - mv.c[0], to[1] - mv.c[1]);
      if (Math.abs(r0 - r1) > 0.0005) throw new Error(`arc radius mismatch ${r0.toFixed(4)} vs ${r1.toFixed(4)} (line ${pc + 1}: ${prog[pc].raw})`);
      mv.r = r0;
    }
    if (st.g !== 0 && !(st.f > 0)) throw new Error('feed move with no F (line ' + (pc + 1) + ')');
    out.moves.push(mv);
    [st.x, st.y, st.z] = to;
    return xyz;
  }

  while (pc < prog.length) {
    if (++steps > maxSteps) throw new Error('too many steps (loop?)');
    const { s } = prog[pc];
    if (!s || s === '%' || /^O\d+$/.test(s)) { pc++; continue; }
    let m;
    if ((m = /^IF\s*(\[.*\])\s*GOTO\s*(\d+)$/.exec(s))) { if (evalStr(m[1])) { if (!(+m[2] in labels)) throw new Error('no N' + m[2]); pc = labels[+m[2]]; } else pc++; continue; }
    if ((m = /^IF\s*(\[.*\])\s*THEN\s*(.*)$/.exec(s))) { if (evalStr(m[1])) { if (assign(m[2]) === 'stop') return out; } pc++; continue; }
    if ((m = /^GOTO\s*(\d+)$/.exec(s))) { if (!(+m[1] in labels)) throw new Error('no N' + m[1]); pc = labels[+m[1]]; continue; }
    if ((m = /^(?:WHILE|WH)\s*(\[.*\])\s*DO\s*(\d)$/.exec(s))) {
      if (evalStr(m[1])) { loops.push({ n: +m[2], at: pc }); pc++; }
      else { let dep = 0, j = pc + 1; for (; j < prog.length; j++) { const q = prog[j].s; if (new RegExp('DO\\s*' + m[2] + '$').test(q) && /^(WHILE|WH)/.test(q)) dep++; if (new RegExp('^END\\s*' + m[2] + '$').test(q)) { if (dep === 0) break; dep--; } } pc = j + 1; }
      continue;
    }
    if ((m = /^END\s*(\d)$/.exec(s))) { const L = loops.pop(); if (!L || L.n !== +m[1]) throw new Error('END without DO'); pc = L.at; continue; }
    if (s[0] === '#') { if (assign(s) === 'stop') return out; pc++; continue; }
    if (s === 'M30' || s === 'M02') { out.m.push(30); out.end = true; return out; }
    const w = words(s);
    const mm = w.filter(x => x[0] === 'M').map(x => x[1]);
    if (mm.includes(97)) {
      const P = (w.find(x => x[0] === 'P') || [])[1];
      if (!(P in labels)) throw new Error('M97 to missing N' + P);
      if (calls.length > 8) throw new Error('M97 nested too deep');
      calls.push(pc + 1); out.calls.push(P); pc = labels[P]; continue;
    }
    if (mm.includes(99)) {
      if (!calls.length) { out.end = true; return out; }
      pc = calls.pop(); continue;
    }
    motion(w);
    pc++;
  }
  return out;
}
