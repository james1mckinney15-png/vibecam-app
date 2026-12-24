// Haas mill macro programs. Settings at the top in #100-#146 (see docs/HAAS-VERIFIED.md).
// Jump labels N8900-N8999. Alarms #3000 before any cutting. Same text for NGC and Classic.
import { fmtO } from './offsets.js';
import { pocketPath } from './pocket.js';
import { ends, chainArea, reverseChain, dist, r4 } from './geom.js';

const n4 = v => { const s = (+v).toFixed(4).replace(/0+$/, ''); return s.endsWith('.') ? s : s; };
const up = s => String(s).toUpperCase().replace(/[()]/g, '');
const tnum = t => Math.max(1, Math.min(30, parseInt(String(t).replace(/\D/g, '')) || 1));

// Common input defaults.
export const COMMON = { tool: 'T1', dia: 0.5, rpm: 6000, feed: 60, plunge: 10, depth: 0.25, clear: 0.1, retract: 0.1, tlen: 0, s40: 1, vps: 0 };

// JS-side validation, same rules as the macro alarms. Returns null or message.
export function validate(tp, p) {
  const bad = m => "Can't make this: " + m;
  const nums = Object.entries(p).filter(([k, v]) => typeof v === 'number' || (typeof v === 'string' && v !== '' && !isNaN(+v) && k !== 'tool'));
  if (Object.values(p).some(v => typeof v === 'number' && isNaN(v))) return bad('empty box');
  void nums;
  if (tp !== 'drill' && tp !== 'ream' && !(p.dia > 0)) return bad('no tool size');
  if (!(p.rpm > 0) || !(p.feed > 0)) return bad('no RPM or feed');
  if (p.clear <= 0) return bad('clearance must be above zero');
  if (tp === 'peel') {
    if (p.ax === p.bx && p.ay === p.by) return bad('A and B are the same');
    if (p.width < p.dia) return bad('width smaller than tool');
    if (!(p.step > 0) || !(p.depth > 0)) return bad('zero stepover or depth');
    if (p.step >= p.dia) return bad('stepover too big for tool');
  }
  if (tp === 'face') {
    if (!(p.depth > 0) || !(p.dz > 0)) return bad('zero depth');
    if (!(p.step > 0)) return bad('zero stepover');
    if (p.step >= p.dia) return bad('stepover too big for tool');
    if (p.x1 <= p.x0 || p.y1 <= p.y0) return bad('no face area');
  }
  if (tp === 'block') {
    if (p.finx > p.rawx || p.finy > p.rawy) return bad('final bigger than raw');
    if (p.finx <= 0 || p.finy <= 0) return bad('no final size');
    if (!(p.wall > 0)) return bad('zero per pass');
    if (p.wall >= p.dia) return bad('per pass too big for tool');
    if (!(p.depth > 0)) return bad('zero depth');
    if (p.finish < 0 || p.finish >= Math.max(p.rawx - p.finx, p.rawy - p.finy) / 2 && Math.max(p.rawx - p.finx, p.rawy - p.finy) > 0) return bad('finish stock too big');
  }
  if (tp === 'profile') {
    if (!p.segs || !p.segs.length) return bad('no shape');
    if (p.stockErr) return bad(p.stockErr);
    if (!(p.depth > 0)) return bad('zero depth');
    if (p.stock < 0 || p.finish < 0) return bad('negative stock');
    if (p.stock > 0 && !(p.step > 0)) return bad('zero stepover');
    if (p.step >= p.dia) return bad('stepover too big for tool');
    if (p.finish > p.stock) return bad('finish more than stock');
    if (p.pside === 'On' && p.stock > 0) return bad('stock needs a side');
    const closed = dist(ends(p.segs[0])[0] || p.segs[0].c, ends(p.segs[p.segs.length - 1])[1] || p.segs[0].c) < 1e-4 || p.segs[0].t === 'circ';
    if (!closed && (p.pside === 'Out' || p.pside === 'In')) return bad('open chain: pick Left or Right');
    const cr = profilePlan(p);
    if (cr.err) return bad(cr.err);
  }
  if (tp === 'drill' || tp === 'ream') {
    if (!p.pts || !p.pts.length) return bad('no holes');
    if (!(p.hdepth > 0)) return bad('zero depth');
    if (tp === 'drill' && p.var === 'Peck' && !(p.peck > 0)) return bad('zero peck');
    if (tp === 'ream') { if (!(p.rdia > 0)) return bad('no ream size'); if (!(p.ddia > 0) || p.ddia >= p.rdia) return bad('drill not under ream size'); }
  }
  if (tp === 'pocket') {
    const r = pocketPath(p); if (r.err) return bad(r.err);
  }
  return null;
}

// ---------- shared program pieces ----------
function header(L, tp, p, ctx) {
  const o = ctx.onum ? fmtO(ctx.onum) : 'O05000';
  L.push('%', `${o} (${up(ctx.title || tp)})`);
  L.push(`(${up(ctx.tpName || tp)} - ${up(p.var || 'STANDARD')})`);
  L.push(`(WORK OFFSET ${ctx.wo || 'G54'})`);
  if (ctx.woFeat) L.push(`(${ctx.wo} ZERO = ${up(ctx.woFeat)})`);
  if (ctx.woFrom) L.push(`(${ctx.wo} ZERO AT X${n4(ctx.woFrom.dx)} Y${n4(ctx.woFrom.dy)} FROM ${ctx.woFrom.n})`);
  if (ctx.showAng && ctx.ang !== undefined) L.push(`(X DIR ${(+ctx.ang).toFixed(1)} DEG)`);
  (ctx.ops || []).forEach((a, i) => L.push(`(OP ${i + 2}: ROTATE ${a} DEG)`));
  if (ctx.job) L.push(`(JOB ${up(ctx.job)})`);
  if (ctx.rev) L.push(`(PRINT REV ${up(ctx.rev)})`);
  L.push(`(ATTEMPT ${ctx.attempt || 1})`, `(${o} ${ctx.date || ''})`.replace(' )', ')'), `(CONTROL ${ctx.control || 'NGC'})`, '(PROVE IT IN GRAPHICS FIRST)');
}
function settings(L, p, extra) {
  const T = tnum(p.tool);
  L.push('(----- SETTINGS -----)');
  L.push(`(WORK OFFSET IS THE G${(p.woN || 54)} WORD BELOW. TOOL T${T} H${T} D${T})`);
  const S = [[100, p.dia, 'ACTUAL TOOL DIA'], [101, p.rpm, 'RPM'], [102, p.feed, 'FEED IPM'], [103, p.plunge, 'PLUNGE FEED IPM'], [104, p.depth ?? p.hdepth ?? 0, 'DEPTH, POSITIVE'], [105, p.clear, 'CLEARANCE Z'], [106, p.retract, 'RETRACT Z'], [107, p.tlen || 0, 'TOOL LENGTH, 0 = USE OFFSET PAGE'], [108, p.s40 ?? 1, 'SETTING 40: 1 = DIAMETER, 0 = RADIUS'], [145, p.vps || 0, 'VPS SPOT: 0 OFF, 1 BEFORE, 2 AFTER']];
  for (const [n, v, c] of [...S, ...extra]) L.push(`#${n}=${n4(v)} (${c})`);
  return T;
}
// Sum of settings for the changed check.
const sumExpr = nums => nums.map(n => '#' + n).join('+');
function checks(L, rules, nums) {
  // rules: [cond, msg]; cond true = bad
  rules.forEach(([c], i) => L.push(`IF [${c}] GOTO${8981 + i}`));
  L.push(`#130=${sumExpr(nums)}`);
  L.push('IF [[#146 NE 0] AND [ABS[#146-#130] GT 0.00001]] THEN #3006=1 (SETTINGS CHANGED SINCE LAST RUN - CHECK)');
}
function alarms(L, rules) { rules.forEach(([, m], i) => L.push(`N${8981 + i} #3000=${i + 1} (${up(m)})`)); }
function start(L, T, p) {
  L.push('(----- START -----)', 'G00 G17 G20 G40 G49 G80 G90');
  L.push(`T${T} M06`);
  L.push(`IF [#107 NE 0] THEN #${2000 + T}=#107`);
  L.push(`G00 G90 G${p.woN || 54}`, 'S#101 M03');
  L.push('IF [#145 NE 1] GOTO8911', 'M97 P8950', 'N8911');
}
function finish(L, nums, sub) {
  L.push('IF [#145 NE 2] GOTO8912', 'M97 P8950', 'N8912');
  L.push(`#146=${sumExpr(nums)}`);
  L.push('G00 G40 G80 Z#105 M09', 'G53 G49 Z0 M05', 'G53 Y0', 'M30');
  return sub;
}
function vpsSpot(L) { L.push('N8950 (VVV ENTER VPS OR OTHER TOOLPATH DATA HERE VVV)', '(^^^ ENTER VPS OR OTHER TOOLPATH DATA HERE ^^^)', 'M99'); }
const SETNUMS = [100, 101, 102, 103, 104, 105, 106, 107, 108, 145];
const baseRules = [['#100 LE 0', 'TOOL DIA MUST BE ABOVE 0'], ['[#101 LE 0] OR [#102 LE 0] OR [#103 LE 0]', 'RPM AND FEEDS MUST BE ABOVE 0'], ['#105 LE 0', 'CLEARANCE MUST BE ABOVE 0'], ['[#108 NE 0] AND [#108 NE 1]', 'SETTING 40 FLAG MUST BE 0 OR 1'], ['[#145 LT 0] OR [#145 GT 2]', 'VPS SPOT MUST BE 0 1 OR 2']];

// ---------- templates ----------
function peel(p, ctx) {
  const L = []; header(L, 'peel', p, ctx);
  const ex = [[110, p.ax, 'A X'], [111, p.ay, 'A Y'], [112, p.bx, 'B X'], [113, p.by, 'B Y'], [114, { Center: 0, Left: 1, Right: 2 }[p.side] ?? 0, 'SIDE: 0 CENTER 1 LEFT 2 RIGHT OF A TO B'], [115, p.width, 'CUT WIDTH'], [109, p.step, 'STEPOVER'], [116, p.var === 'Straight' ? 2 : 1, 'PASSES: 1 TROCHOIDAL 2 STRAIGHT']];
  const T = settings(L, p, ex); const nums = [...SETNUMS, ...ex.map(e => e[0])];
  const rules = [...baseRules, ['[#110 EQ #112] AND [#111 EQ #113]', 'A AND B ARE THE SAME'], ['#115 LT #100', 'WIDTH SMALLER THAN TOOL'], ['[#109 LE 0] OR [#104 LE 0]', 'ZERO STEPOVER OR DEPTH'], ['#109 GE #100', 'STEPOVER TOO BIG FOR TOOL'], ['[#114 LT 0] OR [#114 GT 2]', 'SIDE MUST BE 0 1 OR 2'], ['[#116 NE 1] AND [#116 NE 2]', 'PASSES MUST BE 1 OR 2']];
  checks(L, rules, nums);
  L.push('#120=#112-#110', '#121=#113-#111', '#122=SQRT[#120*#120+#121*#121]', '#123=#120/#122 (UX)', '#124=#121/#122 (UY)', '#125=-#124 (NX LEFT)', '#126=#123 (NY LEFT)', '#127=#100/2 (TOOL R)');
  L.push('#128=0', 'IF [#114 EQ 1] THEN #128=#115/2', 'IF [#114 EQ 2] THEN #128=-#115/2', '(#128 = SLOT CENTER OFFSET, LEFT +)');
  start(L, T, p);
  L.push(`G43 H${T} Z#105 M08`);
  L.push('IF [#116 EQ 1] GOTO8920');
  // straight passes: offsets from outer edge in toward the line
  L.push('(STRAIGHT PASSES)', '#131=#115-#100', '#132=1', 'IF [#131 GT 0] THEN #132=FUP[#131/#109]+1', '#133=0', 'IF [#132 GT 1] THEN #133=#131/[#132-1]');
  L.push('#134=#115/2-#127 (FIRST OFFSET FROM SLOT CENTER)', '#135=1', 'IF [#114 EQ 2] THEN #135=-1', '#136=1');
  L.push('WHILE [#136 LE #132] DO1', '#137=#128+#135*[#134-[#136-1]*#133]', 'G00 X[#110+#137*#125] Y[#111+#137*#126]', 'G00 Z#105', 'G01 Z-#104 F#103', 'G01 X[#112+#137*#125] Y[#113+#137*#126] F#102', 'G00 Z#105', '#136=#136+1', 'END1', 'GOTO8930');
  // trochoidal
  L.push('N8920 (TROCHOIDAL)', '#131=[#115-#100]/2 (LOOP R)', 'IF [#131 LT 0.0001] GOTO8925', '#132=FUP[#122/#109] (LOOPS)', '#133=#122/#132 (ADVANCE)', '#136=0');
  L.push('#140=#110+#128*#125', '#141=#111+#128*#126', 'G00 X[#140-#131*#125] Y[#141-#131*#126]', 'G00 Z#105', 'G01 Z-#104 F#103');
  // each loop: feed along the right wall to the next center, then one full CCW circle of radius #131 (stays inside the width)
  L.push('WHILE [#136 LE #132] DO1', '#137=#140+#136*#133*#123', '#138=#141+#136*#133*#124');
  L.push('G01 X[#137-#131*#125] Y[#138-#131*#126] F#102');
  L.push('G03 X[#137+#131*#125] Y[#138+#131*#126] I[#131*#125] J[#131*#126]');
  L.push('G03 X[#137-#131*#125] Y[#138-#131*#126] I[-#131*#125] J[-#131*#126]');
  L.push('#136=#136+1', 'END1', 'G00 Z#105', 'GOTO8930');
  L.push('N8925 (WIDTH = TOOL: ONE STRAIGHT PASS)', 'G00 X[#110+#128*#125] Y[#111+#128*#126]', 'G00 Z#105', 'G01 Z-#104 F#103', 'G01 X[#112+#128*#125] Y[#113+#128*#126] F#102', 'G00 Z#105');
  L.push('N8930');
  finish(L, nums); alarms(L, rules); vpsSpot(L); L.push('%');
  return L.join('\n');
}

function face(p, ctx) {
  const L = []; header(L, 'face', p, ctx);
  const ex = [[110, p.x0, 'X MIN'], [111, p.x1, 'X MAX'], [112, p.y0, 'Y MIN'], [113, p.y1, 'Y MAX'], [114, p.dz, 'DEPTH PER PASS'], [109, p.step, 'STEPOVER'], [115, p.over ?? 0.1, 'RUN PAST EDGE'], [116, p.var === 'One way' ? 2 : 1, 'PASSES: 1 ZIG-ZAG 2 ONE WAY']];
  const T = settings(L, p, ex); const nums = [...SETNUMS, ...ex.map(e => e[0])];
  const rules = [...baseRules, ['[#104 LE 0] OR [#114 LE 0]', 'ZERO DEPTH'], ['#109 LE 0', 'ZERO STEPOVER'], ['#109 GE #100', 'STEPOVER TOO BIG FOR TOOL'], ['[#111 LE #110] OR [#113 LE #112]', 'NO FACE AREA'], ['[#116 NE 1] AND [#116 NE 2]', 'PASSES MUST BE 1 OR 2']];
  checks(L, rules, nums);
  L.push('#127=#100/2', '#120=FUP[[#113-#112]/#109] (Y PASSES)', '#121=[#113-#112]/#120 (REAL STEP)', '#122=FUP[#104/#114] (Z PASSES)', '#123=#110-#127-#115 (X START)', '#124=#111+#127+#115 (X END)');
  start(L, T, p);
  L.push(`G43 H${T} Z#105 M08`, '#131=1');
  L.push('WHILE [#131 LE #122] DO1', '#132=-#104*#131/#122', '#133=1', '#134=#123', '#135=#124', `G00 X#123 Y[#113+#127-#121]`, 'G00 Z#105', 'G01 Z#132 F#103');
  L.push('WHILE [#133 LE #120] DO2', '#136=#113+#127-#133*#121');
  L.push('IF [#116 EQ 2] GOTO8921', 'G01 Y#136 F#102', 'G01 X#135', '#137=#134', '#134=#135', '#135=#137', 'GOTO8922');
  L.push('N8921 G00 Z#105', 'G00 X#123 Y#136', 'G01 Z#132 F#103', 'G01 X#124 F#102');
  L.push('N8922 #133=#133+1', 'END2', 'G00 Z#105', '#131=#131+1', 'END1');
  finish(L, nums); alarms(L, rules); vpsSpot(L); L.push('%');
  return L.join('\n');
}

function block(p, ctx) {
  const L = []; header(L, 'block', p, ctx);
  const ex = [[110, p.origin === 'Center' ? 2 : 1, 'ORIGIN: 1 LOWER LEFT OF FINAL 2 CENTER'], [111, p.rawx, 'RAW X'], [112, p.rawy, 'RAW Y'], [113, p.finx, 'FINAL X'], [114, p.finy, 'FINAL Y'], [115, p.wall, 'PER WALL PER PASS'], [116, p.finish, 'FINISH STOCK PER WALL']];
  const T = settings(L, p, ex); const nums = [...SETNUMS, ...ex.map(e => e[0])];
  const rules = [...baseRules, ['[#113 GT #111] OR [#114 GT #112]', 'FINAL BIGGER THAN RAW'], ['[#113 LE 0] OR [#114 LE 0]', 'NO FINAL SIZE'], ['#115 LE 0', 'ZERO PER PASS'], ['#115 GE #100', 'PER PASS TOO BIG FOR TOOL'], ['#104 LE 0', 'ZERO DEPTH'], ['[#110 NE 1] AND [#110 NE 2]', 'ORIGIN MUST BE 1 OR 2'], ['#116 LT 0', 'NEGATIVE FINISH']];
  checks(L, rules, nums);
  L.push('#120=0', '#121=0', 'IF [#110 EQ 2] THEN #120=-#113/2', 'IF [#110 EQ 2] THEN #121=-#114/2', '#122=#120+#113', '#123=#121+#114', '(FINAL PART X #120 TO #122, Y #121 TO #123)');
  L.push('#124=[#111-#113]/2 (X STOCK)', '#125=[#112-#114]/2 (Y STOCK)', '#126=#124', 'IF [#125 GT #126] THEN #126=#125', 'IF [[#116 GT 0] AND [#116 GE #126]] GOTO' + (8981 + rules.length), '#127=#100/2', '#128=#121-#125-#127-0.1 (ENTRY Y, BELOW RAW)');
  rules.push(['0', 'FINISH STOCK TOO BIG']);
  start(L, T, p);
  L.push(`G43 H${T} Z#105 M08`, '#131=#126');
  L.push('(CLIMB ROUGH, CLOCKWISE)', 'WHILE [#131 GT #116] DO1', '#131=#131-#115', 'IF [#131 LT #116] THEN #131=#116', 'M97 P8960', 'G00 Z#105', 'G00 X#132 Y#128', 'G01 Z-#104 F#103', 'G01 Y#134 F#102', 'G01 Y#135', 'G01 X#133', 'G01 Y#134', 'G01 X#132', 'G01 Y#128', 'G00 Z#105', 'END1');
  L.push('(CONVENTIONAL FINISH, COUNTERCLOCKWISE)', '#131=0', 'M97 P8960', 'G00 X#133 Y#128', 'G01 Z-#104 F#103', 'G01 Y#134 F#102', 'G01 X#132', 'G01 Y#135', 'G01 X#133', 'G01 Y#134', 'G01 Y#128', 'G00 Z#105');
  finish(L, nums); alarms(L, rules);
  L.push('N8960 (TOOL CENTER BOX FOR LEAVE #131)', '#132=#120-#131-#127', '#133=#122+#131+#127', '#134=#121-#131-#127', '#135=#123+#131+#127', 'M99');
  vpsSpot(L); L.push('%');
  return L.join('\n');
}

// Profile plan: contour order and comp side. Exported for tests.
export function profilePlan(p) {
  let segs = p.segs.map(s => ({ ...s }));
  const closed = segs[0].t === 'circ' || dist(ends(segs[0])[0], ends(segs[segs.length - 1])[1]) < 1e-4;
  if (segs[0].t === 'circ') { const c = segs[0]; segs = [{ t: 'arc', c: c.c, r: c.r, a0: 0, sw: Math.PI }, { t: 'arc', c: c.c, r: c.r, a0: Math.PI, sw: Math.PI }]; }
  const climb = p.climb !== false;
  let comp = 40;
  if (closed && p.pside !== 'On') {
    const ccw = chainArea(segs) > 0;
    // Out + climb: CW + G41. Out + conv: CCW + G42. In + climb: CCW + G41. In + conv: CW + G42.
    const wantCCW = (p.pside === 'In') === climb;
    if (ccw !== wantCCW) segs = reverseChain(segs);
    comp = climb ? 41 : 42;
  } else if (!closed) comp = p.pside === 'Left' ? 41 : p.pside === 'Right' ? 42 : 40;
  const maxR = p.dia / 2 + (p.stock || 0);
  for (const s of segs) if (s.t === 'arc' && comp !== 40) { const concave = (comp === 41) === (s.sw > 0); if (concave && s.r < maxR - 1e-6) return { err: `inside radius ${n4(s.r)} smaller than tool plus stock ${n4(maxR)}` }; }
  // start in the middle of the longest line if closed
  if (closed) { let bi = -1, bl = 0; segs.forEach((s, i) => { if (s.t === 'line' && dist(s.a, s.b) > bl) { bl = dist(s.a, s.b); bi = i; } }); if (bi >= 0) { const s = segs[bi], m = [r4((s.a[0] + s.b[0]) / 2), r4((s.a[1] + s.b[1]) / 2)]; segs = [{ t: 'line', a: m, b: s.b }, ...segs.slice(bi + 1), ...segs.slice(0, bi), { t: 'line', a: s.a, b: m }]; } }
  const [p0] = ends(segs[0]), first = segs[0];
  const tan = first.t === 'line' ? (() => { const L = dist(first.a, first.b); return [(first.b[0] - first.a[0]) / L, (first.b[1] - first.a[1]) / L]; })() : (() => { const a = first.a0, s = Math.sign(first.sw); return [-Math.sin(a) * s, Math.cos(a) * s]; })();
  const lead = maxR + 0.1, side = comp === 42 ? -1 : 1, nrmL = [-tan[1], tan[0]];
  const lin = closed && comp !== 40 ? [r4(p0[0] + side * nrmL[0] * lead), r4(p0[1] + side * nrmL[1] * lead)] : [r4(p0[0] - tan[0] * lead), r4(p0[1] - tan[1] * lead)];
  const pe = ends(segs[segs.length - 1])[1], last = segs[segs.length - 1];
  const tanE = last.t === 'line' ? (() => { const L = dist(last.a, last.b); return [(last.b[0] - last.a[0]) / L, (last.b[1] - last.a[1]) / L]; })() : (() => { const a = last.a0 + last.sw, s = Math.sign(last.sw); return [-Math.sin(a) * s, Math.cos(a) * s]; })();
  const lout = closed ? lin : [r4(pe[0] + tanE[0] * lead), r4(pe[1] + tanE[1] * lead)];
  return { segs, comp, closed, lin, lout };
}
function profile(p, ctx) {
  const L = []; header(L, 'profile', p, ctx);
  const pl = profilePlan(p);
  const ex = [[110, p.stock || 0, 'STOCK TO REMOVE PER SIDE'], [111, p.finish || 0, 'FINISH STOCK'], [109, p.step || p.dia / 2, 'STEPOVER'], [112, p.climb === false ? 2 : 1, 'FINISH: 1 SAME AS ROUGH 2 SPRING PASS'] ];
  const T = settings(L, p, ex); const nums = [...SETNUMS, ...ex.map(e => e[0])];
  const D = 2400 + T;
  const rules = [...baseRules, ['#104 LE 0', 'ZERO DEPTH'], ['[#110 LT 0] OR [#111 LT 0]', 'NEGATIVE STOCK'], ['#111 GT #110', 'FINISH MORE THAN STOCK'], ['[#110 GT 0] AND [#109 LE 0]', 'ZERO STEPOVER'], ['#109 GE #100', 'STEPOVER TOO BIG FOR TOOL']];
  checks(L, rules, nums);
  L.push(`#140=#${D} (SAVE D${T})`, `(COMP ${pl.comp === 40 ? 'OFF, ON THE LINE' : 'G' + pl.comp})`);
  start(L, T, p);
  L.push(`G43 H${T} Z#105 M08`, '#131=#110');
  L.push('(ROUGH PASSES, LEAVE #131)', 'WHILE [#131 GT #111] DO1', '#131=#131-#109', 'IF [#131 LT #111] THEN #131=#111', 'M97 P8960', 'END1');
  L.push('(FINISH PASS)', '#131=0', 'M97 P8960');
  L.push('IF [#112 NE 2] GOTO8931', 'M97 P8960', 'N8931');
  L.push(`#${D}=#140 (PUT D${T} BACK)`);
  finish(L, nums); alarms(L, rules);
  L.push('N8960 (ONE CONTOUR PASS)', `#${D}=#100+2*#131`, `IF [#108 EQ 0] THEN #${D}=#100/2+#131`);
  L.push(`G00 X${n4(pl.lin[0])} Y${n4(pl.lin[1])}`, 'G00 Z#105', 'G01 Z-#104 F#103');
  let cur = pl.lin, firstMove = true;
  for (const s of pl.segs) {
    const [a, b] = ends(s);
    const cw = pl.comp === 40 ? '' : (firstMove ? `G${pl.comp} D${T} ` : '');
    if (firstMove && dist(cur, a) > 1e-6) { L.push(`${cw}G01 X${n4(a[0])} Y${n4(a[1])} F#102`); firstMove = false; cur = a; }
    if (s.t === 'line') L.push(`${firstMove ? cw : ''}G01 X${n4(b[0])} Y${n4(b[1])} F#102`);
    else L.push(`${firstMove ? cw : ''}G0${s.sw > 0 ? 3 : 2} X${n4(b[0])} Y${n4(b[1])} I${n4(s.c[0] - a[0])} J${n4(s.c[1] - a[1])} F#102`);
    firstMove = false; cur = b;
  }
  L.push(`G40 G01 X${n4(pl.lout[0])} Y${n4(pl.lout[1])}`, 'G00 Z#105', 'M99');
  vpsSpot(L); L.push('%');
  return L.join('\n');
}

// Drill size for a ream: largest drill in the chart at or under ream - allowance (PROPOSED rule, editable).
export const DRILLS = (() => {
  const frac = []; for (let i = 1; i <= 64; i++) frac.push([`${i}/64`, i / 64]);
  const num = { 1: .228, 2: .221, 3: .213, 4: .209, 5: .2055, 6: .204, 7: .201, 8: .199, 9: .196, 10: .1935, 11: .191, 12: .189, 13: .185, 14: .182, 15: .18, 16: .177, 17: .173, 18: .1695, 19: .166, 20: .161, 21: .159, 22: .157, 23: .154, 24: .152, 25: .1495, 26: .147, 27: .144, 28: .1405, 29: .136, 30: .1285 };
  const let_ = { A: .234, B: .238, C: .242, D: .246, E: .25, F: .257, G: .261, H: .266, I: .272, J: .277, K: .281, L: .29, M: .295, N: .302, O: .316, P: .323, Q: .332, R: .339, S: .348, T: .358, U: .368, V: .377, W: .386, X: .397, Y: .404, Z: .413 };
  const all = [...frac.map(([n, v]) => [n, +v.toFixed(4)]), ...Object.entries(num).map(([k, v]) => ['#' + k, v]), ...Object.entries(let_).map(([k, v]) => [k, v])];
  return all.sort((a, b) => a[1] - b[1]);
})();
export const reamAllowance = d => d <= 0.5 ? 0.015 : d <= 1 ? 0.02 : 0.031;
export function drillForReam(d) { const max = d - reamAllowance(d) + 1e-6; let best = null; for (const x of DRILLS) if (x[1] <= max) best = x; return best ? { name: best[0], dia: best[1] } : null; }

function holes(p, ctx, tp) {
  const L = []; header(L, tp, p, ctx);
  const ex = tp === 'drill' ? [[110, p.peck || 0, 'PECK, 0 = NO PECK']] : [[110, p.peck || 0.1, 'DRILL PECK'], [111, p.rdia, 'REAM DIA'], [112, p.ddia, 'DRILL DIA'], [113, p.sdepth ?? 0.05, 'SPOT DEPTH'], [114, p.ddepth ?? p.hdepth, 'DRILL DEPTH'], [115, p.sR, 'SPOT RPM'], [116, p.sF, 'SPOT FEED'], [117, p.dR, 'DRILL RPM'], [118, p.dF, 'DRILL FEED']];
  const pp = { ...p, depth: p.hdepth, dia: tp === 'ream' ? p.rdia : (p.dia || 0.5) };
  if (tp === 'ream') { pp.rpm = p.rR; pp.feed = p.rF; pp.plunge = p.rF; pp.tool = p.rT; }
  const T = settings(L, pp, ex); const nums = [...SETNUMS, ...ex.map(e => e[0])];
  const rules = [...baseRules, ['#104 LE 0', 'ZERO DEPTH'], ...(tp === 'ream' ? [['[#112 LE 0] OR [#112 GE #111]', 'DRILL NOT UNDER REAM SIZE'], ['[#115 LE 0] OR [#116 LE 0] OR [#117 LE 0] OR [#118 LE 0]', 'SPOT AND DRILL RPM FEED MUST BE ABOVE 0'], ['[#110 LE 0] OR [#114 LE 0] OR [#113 LE 0]', 'ZERO DRILL PECK OR DEPTH']] : [['#110 LT 0', 'NEGATIVE PECK']])];
  checks(L, rules, nums);
  const xy = p.pts.map(q => `X${n4(q[0])} Y${n4(q[1])}`);
  const cyc = (g, z, extra) => { L.push(`G${g} G99 ${xy[0]} Z${z} R#105${extra} F#${g === 83 && tp === 'ream' ? 118 : g === 81 && tp === 'ream' ? 116 : 103}`); xy.slice(1).forEach(s => L.push(s)); L.push('G80'); };
  L.push('(----- START -----)', 'G00 G17 G20 G40 G49 G80 G90', 'IF [#145 NE 1] GOTO8911', 'M97 P8950', 'N8911');
  const wo = `G${p.woN || 54}`;
  if (tp === 'ream') {
    const sT = tnum(p.sT), dT = tnum(p.dT);
    L.push(`(SPOT DRILL T${sT})`, `T${sT} M06`, `G00 G90 ${wo} ${xy[0]} S#115 M03`, `G43 H${sT} Z#105 M08`); cyc(81, '-#113', '');
    L.push(`G00 Z#105 M09`, `G53 G49 Z0 M05`, `(DRILL ${up(p.dname || '')} ${n4(p.ddia)} T${dT})`, `T${dT} M06`, `G00 G90 ${wo} ${xy[0]} S#117 M03`, `G43 H${dT} Z#105 M08`); cyc(83, '-#114', ' Q#110');
    L.push(`G00 Z#105 M09`, `G53 G49 Z0 M05`, `(REAM ${n4(p.rdia)} T${T})`);
  }
  L.push(`T${T} M06`, `IF [#107 NE 0] THEN #${2000 + T}=#107`, `G00 G90 ${wo} ${xy[0]} S#101 M03`, `G43 H${T} Z#105 M08`);
  if (tp === 'ream') cyc(85, '-#104', '');
  else if (p.var === 'Peck') { L.push('IF [#110 EQ 0] GOTO8921'); cyc(83, '-#104', ' Q#110'); L.push('GOTO8922', 'N8921'); cyc(81, '-#104', ''); L.push('N8922'); }
  else cyc(81, '-#104', '');
  finish(L, nums); alarms(L, rules); vpsSpot(L); L.push('%');
  return L.join('\n');
}

function pocket(p, ctx) {
  const L = []; header(L, 'pocket', p, ctx);
  const r = pocketPath(p);
  const ex = [[109, p.step, 'STEPOVER (PATH BUILT IN APP)'], [110, p.finish || 0, 'FINISH (PATH BUILT IN APP)']];
  const T = settings(L, p, ex); const nums = [...SETNUMS, ...ex.map(e => e[0])];
  L.push('(XY PATH IS FIXED. CHANGE SHAPE OR ENTRY IN THE APP, NOT HERE)');
  const rules = [...baseRules, ['#104 LE 0', 'ZERO DEPTH']];
  checks(L, rules, nums);
  if (p.entry === 'Pre-drilled' && p.addDrill) {
    const dT = tnum(p.dT);
    L.push('(----- START -----)', 'G00 G17 G20 G40 G49 G80 G90', `(CLEARANCE HOLE ${n4(p.hole)} DRILL T${dT})`, `T${dT} M06`, `G00 G90 G${p.woN || 54} X${n4(p.hx)} Y${n4(p.hy)} S${Math.round(p.dR || 1000)} M03`, `G43 H${dT} Z#105 M08`, `G83 G99 X${n4(p.hx)} Y${n4(p.hy)} Z-[#104+0.05] R#105 Q${n4(p.peck || 0.1)} F${n4(p.dF || 5)}`, 'G80', 'G00 Z#105 M09', 'G53 G49 Z0 M05');
  }
  start(L, T, p);
  L.push(`G43 H${T} Z#105 M08`);
  for (const m of r.moves) {
    const z = m.z === 'D' ? 'Z-#104' : m.z === 'C' ? 'Z#105' : m.z !== undefined ? `Z-[#104*${n4(m.z)}]` : '';
    const xy = m.x !== undefined ? `X${n4(m.x)} Y${n4(m.y)}` : '';
    if (m.g === 0) L.push(`G00 ${xy} ${z}`.replace(/\s+/g, ' ').trim());
    else if (m.g === 1) L.push(`G01 ${xy} ${z} F#${m.plunge ? 103 : 102}`.replace(/\s+/g, ' ').trim());
    else L.push(`G0${m.g} ${xy} ${z} I${n4(m.i)} J${n4(m.j)} F#${m.plunge ? 103 : 102}`.replace(/\s+/g, ' ').trim());
  }
  finish(L, nums); alarms(L, rules); vpsSpot(L); L.push('%');
  return L.join('\n');
}

const BUILD = { peel, face, block, profile, drill: (p, c) => holes(p, c, 'drill'), ream: (p, c) => holes(p, c, 'ream'), pocket };
export function build(tp, p, ctx = {}) {
  const err = validate(tp, p);
  if (err) return { ok: false, err };
  return { ok: true, text: BUILD[tp](p, ctx) };
}
