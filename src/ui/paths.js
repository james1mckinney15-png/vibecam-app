// Toolpath list, templates, parameter pages, Generate, preview, Save and Export.
import { S, cfg, saveCfg, esc, fx, toast, render, go, save, rows, row, msg, saveFile } from './util.js';
import { TP, F, groups, geoVals, paramsFor, FITS } from '../core/toolpaths.js';
import { build } from '../core/haas.js';
import { run } from '../core/macrosim.js';
import { nextONum, fmtO } from '../core/offsets.js';
import { putJob, saveDrawing } from './jobs.js';

const PAIR = { sx: 'sy', hx: 'hy', ox: 'oy', ax: 'ay', bx: 'by' };
const key = (id, k) => id + '_' + k;
export const variantOf = id => S.var[id] || TP.find(t => t.id === id).kids[0];
const valsOf = id => { const v = {}; for (const k in S.vals) if (k.startsWith(id + '_')) v[k.slice(id.length + 1)] = S.vals[k]; return v; };
const offOf = id => { const n = S.vals[key(id, 'wo')] || F.wo.d; return S.g.offs.find(o => o.n === n) || S.g.offs[0]; };
const geoFits = id => S.geo && (FITS[S.geo.type] || []).includes(id);

export function listHTML() {
  const a = [];
  TP.forEach(t => { a.push(row(`data-tp="${t.id}"`, t.n, t.kids.length > 1 ? t.kids.length + ' kinds' : '')); if (t.kids.length > 1) t.kids.forEach(k => a.push(row(`class="row kid" data-tp="${t.id}" data-var="${esc(k)}"`, k))); });
  return `${S.geo ? `<div class="chips"><span class="tag in">Shape picked: ${esc(S.geo.type)}</span><button class="chip" data-tact="unsel">Clear</button></div>` : ''}${rows(a).replace(/class="row" class="row kid"/g, 'class="row kid"')}`;
}
export function pickHTML(list) {
  if (!S.geo) return msg('bad', 'Pick a shape on Print first');
  if (!list.length) return msg('bad', 'No toolpath fits this shape');
  return rows(list.flatMap(t => t.kids.length > 1 ? t.kids.map(k => row(`data-tp="${t.id}" data-var="${esc(k)}" data-geo="1"`, `${t.n} · ${k}`)) : [row(`data-tp="${t.id}" data-geo="1"`, t.n)])) + `<button class="btn" data-tact="newtp">New toolpath</button>`;
}
export function tplHTML() {
  const t = cfg.tpl || [];
  if (!t.length) return `<p class="empty">No templates yet. On a toolpath page, set the values and tap Save as template.</p>`;
  return rows(t.map((x, i) => row(`data-tpl="${i}"`, x.name, esc(TP.find(p => p.id === x.tp)?.n || x.tp)))) + `<div class="chips">${t.map((x, i) => `<button class="chip" data-tpldel="${i}">Delete ${esc(x.name)}</button>`).join('')}</div>`;
}

function field(id, k) {
  const d = F[k], v = S.vals[key(id, k)] ?? d.d, f = key(id, k);
  let inp;
  if (d.t === 'sel') inp = `<select id="${f}" data-f="${f}">${d.o.map(o => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`;
  else if (d.t === 'seg') return `<div class="fl wide"><label>${d.l}</label><div class="seg">${d.o.map(o => `<button data-seg="${f}" data-v="${o}" class="${o === v ? 'on' : ''}">${o}</button>`).join('')}</div></div>`;
  else inp = `<input id="${f}" data-f="${f}" inputmode="decimal" value="${esc(v)}">`;
  if (d.pick) inp = `<span class="pk">${inp}<button class="chip" data-pickf="${k}" aria-label="Pick ${d.l} on the drawing">Pick</button></span>`;
  return `<div class="fl"><label for="${f}">${d.l}</label>${inp}</div>`;
}
export function tpHTML(id) {
  const t = TP.find(x => x.id === id), vr = variantOf(id), r = S.res[id];
  const kinds = t.kids.length > 1 ? `<div class="chips"><div class="seg" style="flex:1">${t.kids.map(k => `<button data-tv="${id}" data-v="${esc(k)}" class="${k === vr ? 'on' : ''}">${k}</button>`).join('')}</div></div>` : '';
  const shape = geoFits(id) ? `<div class="chips"><span class="tag in">Uses picked ${esc(S.geo.type)}</span></div>` : '';
  const body = groups(id, vr).map(([n, ks]) => `<div class="grp"><div class="ghd"><b>${n}</b></div>${ks.map(k => field(id, k)).join('')}</div>`).join('');
  return `${kinds}${shape}${body}<button class="btn" data-gen="${id}">Generate</button>${r ? resHTML(id, r) : ''}
  <div class="chips" style="padding-bottom:16px"><button class="chip" data-tact="tplsave" data-id="${id}">Save as template</button></div>`;
}
function resHTML(id, r) {
  if (!r.ok) return msg('bad', r.err);
  return `${r.alarm ? msg('bad', 'Sim alarm: ' + r.alarm) : msg('ok', `${fmtO(r.o)} · ${r.lines} lines · ${r.nm} moves`)}${preview(r.text)}
  <div class="two"><button class="btn" data-tact="save" data-id="${id}">Save</button><button class="btn" data-tact="export" data-id="${id}">Export</button></div>
  <pre class="prog">${esc(r.text)}</pre>`;
}
export function preview(text) {
  let s; try { s = run(text); } catch { return ''; }
  const mv = s.moves.filter(m => m.from && m.to), pts = mv.flatMap(m => [m.from, m.to]).concat(s.drills.map(d => [d.x, d.y]));
  if (!pts.length) return '';
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), mx = Math.min(...xs), Mx = Math.max(...xs), my = Math.min(...ys), My = Math.max(...ys);
  const W = 360, H = 240, k = Math.min((W - 30) / ((Mx - mx) || 1), (H - 30) / ((My - my) || 1)), X = x => (15 + (x - mx) * k + (W - 30 - (Mx - mx) * k) / 2).toFixed(1), Y = y => (H - 15 - (y - my) * k - (H - 30 - (My - my) * k) / 2).toFixed(1);
  let g = '';
  mv.forEach(m => { const rap = m.g === 0; if (Math.abs(m.from[0] - m.to[0]) < 1e-6 && Math.abs(m.from[1] - m.to[1]) < 1e-6) return; g += `<line x1="${X(m.from[0])}" y1="${Y(m.from[1])}" x2="${X(m.to[0])}" y2="${Y(m.to[1])}" stroke="${rap ? '#777' : '#f2b705'}" stroke-width="${rap ? 1 : 1.6}"${rap ? ' stroke-dasharray="4 4"' : ''}/>`; });
  s.drills.forEach(d => g += `<circle cx="${X(d.x)}" cy="${Y(d.y)}" r="4" fill="none" stroke="#f2b705" stroke-width="2"/>`);
  return `<svg class="prev" viewBox="0 0 ${W} ${H}" role="img" aria-label="Toolpath preview">${g}</svg>`;
}

function generate(id) {
  const vr = variantOf(id), off = offOf(id), vals = valsOf(id);
  const needGeo = ['profile', 'pocket', 'drill', 'ream'].includes(id);
  if (needGeo && !geoFits(id)) { S.res[id] = { ok: false, err: 'Pick a shape for this toolpath on Print, then tap Toolpath' }; return; }
  const geo = geoFits(id) ? (id === 'profile' ? { ...S.geo, stock: S.g.ents.filter(e => e.layer === 'stock') } : S.geo) : null;
  const p = paramsFor(id, vr, vals, geo, off, cfg);
  if (id === 'profile' && p.stkb === 'Drawn' && !p.stockErr) toast(`Stock from drawing: ${p.stock}`);
  const t = TP.find(x => x.id === id), G = S.g, base = G.offs[0];
  const progs = S.job?.programs || [], name = `${t.n} ${vr}`;
  const o = nextONum(cfg.used, cfg.ostart);
  const ctx = {
    onum: o, control: cfg.control, wo: off.n, woFeat: off.feat, tpName: t.n,
    woFrom: off !== base ? { dx: off.p[0] - base.p[0], dy: off.p[1] - base.p[1], n: base.n } : null,
    showAng: G.showAng, ang: off.ang, ops: G.ops.map(x => x.a), job: S.job?.part, rev: S.job?.rev,
    attempt: progs.filter(x => x.name === name).length + 1, date: new Date().toISOString().slice(0, 10), title: S.job?.part || t.n,
  };
  const r = build(id, p, ctx);
  if (!r.ok) { S.res[id] = r; return; }
  let alarm = null, nm = 0; try { const s = run(r.text); alarm = s.alarm; nm = s.moves.length; } catch (e) { alarm = e.message; }
  S.res[id] = { ok: true, text: r.text, o, name, attempt: ctx.attempt, tool: p.tool, dia: p.dia, lines: r.text.split('\n').length, nm, alarm };
}

export async function click(d, el) {
  if (d.tp) {
    if (d.var) S.var[d.tp] = d.var;
    if (d.geo && S.geo) { const off = S.g.offs.find(o => o.n === S.geo.wo) || S.g.offs[0]; S.vals[key(d.tp, 'wo')] = off.n; Object.entries(geoVals(d.tp, S.geo, off)).forEach(([k, v]) => S.vals[key(d.tp, k)] = v); }
    delete S.res[d.tp]; return go('tp-' + d.tp);
  }
  if (d.tv) { S.var[d.tv] = d.v; delete S.res[d.tv]; return render(); }
  if (d.seg) { S.vals[d.seg] = d.v; return render(); }
  if (d.gen) { generate(d.gen); render(); document.querySelector('.msg')?.scrollIntoView({ block: 'center' }); return; }
  if (d.pickf) { const id = location.hash.slice(4), k = d.pickf; S.pickFor = { tp: id, fx: k, fy: PAIR[k], label: F[k].l.replace(/ X$/, '') }; return go('manual'); }
  if (d.tpl !== undefined) { const t = cfg.tpl[+d.tpl]; S.var[t.tp] = t.var; Object.entries(t.vals).forEach(([k, v]) => S.vals[key(t.tp, k)] = v); delete S.res[t.tp]; toast('Loaded ' + t.name); return go('tp-' + t.tp); }
  if (d.tpldel !== undefined) { cfg.tpl.splice(+d.tpldel, 1); saveCfg(); return render(); }
  const a = d.tact, id = d.id, r = id && S.res[id];
  if (a === 'unsel') { S.geo = null; return render(); }
  if (a === 'newtp') return toast('New toolpath types are added in a later update');
  if (a === 'tplsave') {
    const name = prompt('Template name'); if (!name) return;
    const v = valsOf(id); ['ax', 'ay', 'bx', 'by', 'sx', 'sy', 'hx', 'hy', 'ox', 'oy', 'x0', 'x1', 'y0', 'y1'].forEach(k => delete v[k]);
    (cfg.tpl = cfg.tpl || []).push({ name, tp: id, var: variantOf(id), vals: v }); saveCfg(); return toast('Template saved');
  }
  if (a === 'export' && r?.ok) { await saveFile(`${fmtO(r.o)}.nc`, r.text); return; }
  if (a === 'save' && r?.ok) {
    if (!S.job) return toast('Open a job in Jobs first');
    if (r.saved) return toast('Already saved');
    if (cfg.used.includes(r.o)) { generate(id); return render(); }
    S.job.programs.push({ name: r.name, o: r.o, text: r.text, attempt: r.attempt, tool: r.tool, dia: r.dia, date: new Date().toISOString().slice(0, 10), rev: S.job.rev });
    cfg.used.push(r.o); saveCfg(); saveDrawing(S.job); await putJob(S.job); r.saved = true; save();
    return toast(`Saved ${fmtO(r.o)} to ${S.job.part}`);
  }
}
export function input(t) {
  if (!t.dataset.f) return false;
  const f = t.dataset.f; S.vals[f] = t.value;
  const m = /^(\w+)_tool$/.exec(f), tl = m && (cfg.tools || []).find(x => x.t === t.value);
  if (tl) { S.vals[m[1] + '_dia'] = tl.dia; const el = document.getElementById(m[1] + '_dia'); if (el) el.value = tl.dia; }
  save(); return true;
}
