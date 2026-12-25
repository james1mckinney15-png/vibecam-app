// Jobs (projects) kept on the device in IndexedDB: files, programs with attempts, revs, drawing.
import { S, G0, esc, toast, render, go, save, rows, row, msg, saveFile, readFile, pickFile } from './util.js';
import { clone } from '../core/geom.js';
import { fmtO } from '../core/offsets.js';
import { newJobId, JOB_SCHEMA } from '../core/jobtree.js';
import { millStopJob, MILL_STOP, toCheck } from '../core/samples.js';

let dbp = null;
const db = () => dbp || (dbp = new Promise((ok, bad) => {
  const r = indexedDB.open('vibecad', 2);
  r.onupgradeneeded = () => { const d = r.result; if (!d.objectStoreNames.contains('jobs')) d.createObjectStore('jobs', { keyPath: 'id' }); if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv'); };
  r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error);
}));
const tx = async (mode, f, store = 'jobs') => { const d = await db(); return new Promise((ok, bad) => { const t = d.transaction(store, mode), s = t.objectStore(store), q = f(s); t.oncomplete = () => ok(q?.result); t.onerror = () => bad(t.error); }); };
const kvGet = k => tx('readonly', s => s.get(k), 'kv'), kvSet = (k, v) => tx('readwrite', s => s.put(v, k), 'kv');

// PC jobs folder (Chrome/Edge on a PC): real folders, two-way by newest edit. Phones keep IndexedDB + export.
const HAS_FS = typeof window !== 'undefined' && 'showDirectoryPicker' in window;
let dirName = '';
async function dirHandle(ask) {
  let h = await kvGet('dir');
  if (!h || ask === 'pick') { h = await window.showDirectoryPicker({ id: 'vibecad-jobs', mode: 'readwrite' }); await kvSet('dir', h); }
  if ((await h.queryPermission({ mode: 'readwrite' })) !== 'granted' && (await h.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('folder not allowed');
  dirName = h.name; return h;
}
async function writePath(root, path, data) {
  let d = root; for (const p of path.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
  const w = await (await d.getFileHandle(path.at(-1), { create: true })).createWritable(); await w.write(data); await w.close();
}
async function syncFolder(ask) {
  const { jobTree, jobDir, mergeJobs, dataUrlBytes, JOB_FILE, OLD_JOB_FILE } = await import('../core/jobtree.js');
  const root = await dirHandle(ask), disk = [], old = [];
  for await (const [, h] of root.entries()) {
    if (h.kind !== 'directory') continue;
    try { let fh = await h.getFileHandle(JOB_FILE).catch(() => null); if (!fh) { fh = await h.getFileHandle(OLD_JOB_FILE); old.push(h); } const t = await (await fh.getFile()).text(), j = JSON.parse(t); if (j.id && j.part) disk.push(j); if (!fh.name.includes('vibecam')) h.oldText = t; } catch { /* not a job folder */ }
  }
  const gone = new Set((await kvGet('removed')) || []);
  const { toDisk, toLocal: inc } = mergeJobs(await allJobs(), disk), toLocal = inc.filter(j => !gone.has(j.id));
  for (const j of toLocal) await tx('readwrite', s => s.put(j));
  for (const j of toDisk) { const d = await root.getDirectoryHandle(jobDir(j), { create: true }); for (const f of jobTree(j)) await writePath(d, f.path, f.dataUrl ? dataUrlBytes(f.dataUrl) : f.text); await d.removeEntry(OLD_JOB_FILE).catch(() => {}); }
  for (const h of old) { if (!(await h.getFileHandle(JOB_FILE).catch(() => null))) await writePath(h, [JOB_FILE], h.oldText); await h.removeEntry(OLD_JOB_FILE).catch(() => {}); }
  await refresh(); if (S.job) { const n = await getJob(S.job.id); if (n) S.job = n; }
  return `${toDisk.length} to folder · ${toLocal.length} from folder`;
}
export const allJobs = () => tx('readonly', s => s.getAll());
export const getJob = id => tx('readonly', s => s.get(id));
export const putJob = j => { j.updated = Date.now(); return tx('readwrite', s => s.put(j)); };
// Removing a job also remembers its id, so a jobs-folder sync doesn't bring it back.
export async function removeJob(id) { await tx('readwrite', s => s.delete(id)); const r = (await kvGet('removed')) || []; if (!r.includes(id)) await kvSet('removed', [...r, id]); }

let list = [], q = '', draft = null, dimT = 0;
export const jobList = () => list;
export async function refresh() { list = (await allJobs()).sort((a, b) => (b.updated || 0) - (a.updated || 0)); }
export async function openJob(id) { S.job = id ? (await getJob(id)) || null : null; S.jobId = S.job?.id || null; save(); }
export const saveDrawing = j => { j.drawing = { ents: clone(S.g.ents), offs: clone(S.g.offs), oc: S.g.oc, ops: clone(S.g.ops) }; if (j.parts) j.parts[j.cur || 0].drawing = j.drawing; };
const openDrawing = j => { const p = j.parts?.[j.cur || 0], dr = p ? p.drawing : j.drawing; if (dr) Object.assign(S.g, G0(), clone(dr)); S.geo = null; go('print'); };
const newJob = d => ({ id: newJobId(), schema: JOB_SCHEMA, part: d.part, company: d.company || '', notes: d.notes || '', done: false, created: Date.now(), rev: 'A', revs: [], files: [], programs: [], drawing: null });

export function listHTML() {
  const f = list.filter(j => !q || `${j.part} ${j.company} ${j.notes}`.toLowerCase().includes(q.toLowerCase()));
  const sec = (t, a) => a.length ? `<div class="grp"><div class="ghd"><b>${t}</b><i class="sm">${a.length}</i></div></div>${rows(a.map(j => row(`data-jid="${j.id}"`, j.part, esc(j.company))))}` : '';
  return `<div class="chips"><button class="chip on" data-j="new">New project +</button><button class="chip" data-j="import">Import job</button>${list.some(j => j.sample === MILL_STOP) ? '' : '<button class="chip" data-j="sample">Load test job: Mill Stop</button>'}${HAS_FS ? `<button class="chip" data-j="sync">${dirName ? 'Sync ' + esc(dirName) : 'Jobs folder'}</button>${dirName ? '<button class="chip" data-j="repick">Change folder</button>' : ''}` : ''}${S.job ? `<button class="chip" data-jid="${S.job.id}">Open: ${esc(S.job.part)}</button>` : ''}</div>
  <input class="srch" data-jsearch="1" placeholder="Search part, company, notes" aria-label="Search jobs" value="${esc(q)}">
  ${sec('Incomplete', f.filter(j => !j.done))}${sec('Completed', f.filter(j => j.done))}${!f.length ? `<p class="empty">${list.length ? 'No match' : 'No jobs yet'}</p>` : ''}`;
}
export function newHTML() {
  draft = draft || { part: '', company: '', notes: '' };
  return `<div class="grp"><div class="fl wide"><label for="jpart">Part</label><input id="jpart" data-jd="part" value="${esc(draft.part)}"></div>
  <div class="fl wide"><label for="jco">Company</label><input id="jco" data-jd="company" value="${esc(draft.company)}"></div>
  <div class="fl wide"><label for="jno">Notes</label><textarea id="jno" data-jd="notes">${esc(draft.notes)}</textarea></div></div>
  <button class="btn" data-j="create">Create</button>`;
}
export function jobHTML() {
  const j = S.job; if (!j) return msg('bad', 'No job open');
  const files = j.files.map((f, i) => f.type.startsWith('image/') ? `<img class="photo" src="${f.data}" alt="${esc(f.name)}">` : row(`data-fdxf="${i}"`, f.name, /\.dxf$/i.test(f.name) ? 'Load' : ''));
  return `<div class="grp"><div class="ghd"><b>${esc(j.part)}</b><i class="sm">${esc(j.company)} · Rev ${esc(j.rev)}</i></div>${j.notes ? `<div class="sm">${esc(j.notes)}</div>` : ''}</div>
  <div class="chips"><button class="chip on" data-j="draw">Open drawing</button><button class="chip" data-j="savedraw">Save drawing</button><button class="chip" data-j="file">Add file</button><button class="chip" data-j="rev">New rev</button><button class="chip${j.done ? ' on' : ''}" data-j="done">${j.done ? 'Completed' : 'Mark complete'}</button></div>
  ${partsHTML(j)}
  <div class="grp"><div class="ghd"><b>Files</b><i class="sm">${j.files.length}</i></div></div>${j.files.length ? '' : `<p class="empty">${j.sample ? 'No photos yet. Tap Add file and pick the 4 print photos (Drive folder vibecam-test-print-mill-stop) to compare.' : 'No files'}</p>`}<div class="list">${files.join('')}</div>
  <div class="grp"><div class="ghd"><b>Programs</b><i class="sm">${j.programs.length}</i></div></div>
  ${j.programs.length ? rows(j.programs.map((p, i) => row(`data-pexp="${i}"`, `${fmtO(p.o)} ${p.name}`, `Rev ${esc(p.rev || '-')} · Try ${p.attempt} · Export`))) : '<p class="empty">No programs. Generate one on a toolpath page and tap Save.</p>'}
  ${j.revs.length ? `<div class="grp"><div class="ghd"><b>Old revs</b></div>${j.revs.map(r => `<div class="ghd"><span>Rev ${esc(r.rev)}</span><i class="sm">${r.programs.length} programs · ${esc(r.date)}</i></div>`).join('')}</div>` : ''}
  <div class="chips" style="padding-bottom:16px"><button class="chip" data-j="export">Export job</button><button class="chip" data-j="close">Close job</button>${j.sample ? '<button class="chip warn" data-j="remove">Remove test job</button>' : ''}</div>`;
}
// Parts of a multi-part job (the test job): pick one to draw, each dimension editable, (?) ones flagged Check.
function partsHTML(j) {
  if (!j.parts) return '';
  const c = toCheck(j), cur = j.cur || 0;
  return `<div class="grp"><div class="ghd"><b>Parts</b><i class="sm">${j.parts.length}${c ? ` · <span class="ck">${c} to check</span>` : ' · all checked'}</i></div></div>
  <div class="chips">${j.parts.map((p, i) => `<button class="chip${i === cur ? ' on' : ''}" data-jpart="${i}">${esc(p.name)}</button>`).join('')}</div>
  ${j.parts.map((p, i) => i !== cur ? '' : `<div class="grp"><div class="ghd"><b>Item ${esc(p.item)} · ${esc(p.name)}</b><i class="sm">Qty ${esc(p.qty)} · ${esc(p.mat)} · Sheet ${esc(p.sheet)}</i></div><div class="sm">${esc(p.view)}</div>
    ${p.dims.map((d, k) => `<div class="dim${d.chk ? ' chk' : ''}"><label for="jdim${k}">${esc(d.l)}</label><div class="drow"><textarea id="jdim${k}" data-jdim="${i}:${k}" rows="${Math.max(1, Math.ceil(d.v.length / 30))}">${esc(d.v)}</textarea>${d.chk ? `<button class="chip ckb" data-jok="${i}:${k}" aria-label="Confirm ${esc(d.l)}">Check</button>` : d.ok ? '<i class="sm">OK</i>' : ''}</div></div>`).join('')}
    ${j.mz?.[p.name] ? `<div class="sm mz"><b>Mazatrol:</b> ${esc(j.mz[p.name])}</div>` : ''}
    <div class="chips" style="padding:8px 0 4px"><button class="chip on" data-j="draw">Open ${esc(p.name)} drawing</button></div></div>`).join('')}`;
}

export async function click(d) {
  if (d.jid) { await openJob(d.jid); return go('job'); }
  if (d.pexp !== undefined) { const p = S.job.programs[+d.pexp]; return saveFile(`${fmtO(p.o)}.nc`, p.text); }
  if (d.fdxf !== undefined) {
    const f = S.job.files[+d.fdxf]; if (!/\.dxf$/i.test(f.name)) return toast('Not a DXF');
    const { loadDxfText } = await import('./grid.js'); loadDxfText(f.data, f.name); return go('print');
  }
  const a = d.j, j = S.job;
  if (a === 'new') { draft = null; return go('jobnew'); }
  if (a === 'sample') { const n = millStopJob(newJobId()); await putJob(n); await openJob(n.id); await refresh(); return go('job'); }
  if (d.jpart !== undefined && j) { j.cur = +d.jpart; await putJob(j); return render(); }
  if (d.jok !== undefined && j) { const [i, k] = d.jok.split(':').map(Number), m = j.parts[i].dims[k]; m.chk = false; m.ok = true; await putJob(j); return render(); }
  if (a === 'remove' && j) { await removeJob(j.id); await openJob(null); await refresh(); toast('Test job removed'); return go('jobs'); }
  if (a === 'create') {
    if (!draft.part.trim()) return toast('Part name?');
    const n = newJob(draft); await putJob(n); draft = null; await openJob(n.id); S.g = G0(); await refresh(); return go('job');
  }
  if (a === 'import') {
    const [f] = await pickFile('.json,application/json'); if (!f) return;
    try { const n = JSON.parse(await readFile(f)); if (!n.id || !n.part || !Array.isArray(n.programs)) throw new Error('not a VibeCam job'); await putJob(n); await refresh(); await openJob(n.id); return go('job'); }
    catch (e) { return toast("Can't import: " + e.message); }
  }
  if (a === 'sync' || a === 'repick') {
    try { const r = await syncFolder(a === 'repick' ? 'pick' : 0); render(); return toast(r); }
    catch (e) { return toast(e.name === 'AbortError' ? 'No folder picked' : "Can't sync: " + e.message); }
  }
  if (!j) return;
  if (a === 'draw') return openDrawing(j);
  if (a === 'savedraw') { saveDrawing(j); await putJob(j); return toast('Drawing saved to job'); }
  if (a === 'file') {
    const fs = await pickFile('image/*,.dxf', true); if (!fs.length) return;
    for (const f of fs) j.files.push({ name: f.name, type: f.type || (/\.dxf$/i.test(f.name) ? 'application/dxf' : ''), data: await readFile(f, f.type.startsWith('image/') ? 'url' : 'text') });
    await putJob(j); return render();
  }
  if (a === 'rev') {
    const n = prompt('New rev letter', String.fromCharCode((j.rev || 'A').charCodeAt(0) + 1)); if (!n) return;
    j.revs.push({ rev: j.rev, programs: j.programs, drawing: j.drawing, date: new Date().toISOString().slice(0, 10) }); j.rev = n.trim().toUpperCase(); j.programs = [];
    await putJob(j); return render();
  }
  if (a === 'done') { j.done = !j.done; await putJob(j); await refresh(); return render(); }
  if (a === 'export') return saveFile(`${j.part.replace(/[^\w.-]+/g, '_')}.vibecam.json`, JSON.stringify(j), 'application/json');
  if (a === 'close') { await openJob(null); await refresh(); return go('jobs'); }
}
export function input(t) {
  if (t.dataset.jsearch) { q = t.value; const el = document.getElementById('app'); const pos = t.selectionStart; render(); const n = el.querySelector('[data-jsearch]'); n.focus(); n.setSelectionRange(pos, pos); return true; }
  if (t.dataset.jd) { draft[t.dataset.jd] = t.value; return true; }
  if (t.dataset.jdim && S.job?.parts) {
    // Typing a fix confirms it too: the Check flag goes, the new value saves shortly after typing stops.
    const [i, k] = t.dataset.jdim.split(':').map(Number), m = S.job.parts[i].dims[k], j = S.job;
    m.v = t.value; if (m.chk) { m.chk = false; m.fixed = true; const b = t.parentNode.querySelector('[data-jok]'); if (b) b.remove(); t.closest('.dim')?.classList.remove('chk'); }
    clearTimeout(dimT); dimT = setTimeout(() => putJob(j), 400); return true;
  }
  return false;
}
