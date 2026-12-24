// Folder layout for one job on a real disk folder (PC jobs folder) and the two-way merge rule.
import { fmtO } from './offsets.js';

// Same app on every copy (Lenovo, work PC, phone): no copy is "home". Job folders and
// job.vibecam.json are the whole contract, so sync runs the same in either direction.
export const JOB_SCHEMA = 1;
// App was VibeCad until 2026-12-23: folders written then hold job.vibecad.json; sync reads it and replaces it.
export const JOB_FILE = 'job.vibecam.json', OLD_JOB_FILE = 'job.vibecad.json';
// Unique across copies: time + random, so two PCs making a job the same ms can't collide.
export const newJobId = (now = Date.now(), rnd = Math.random) => 'j' + now.toString(36) + Math.floor(rnd() * 36 ** 4).toString(36).padStart(4, '0');

export const safe =s => String(s || '').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/[. ]+$/, '').trim() || '_';
export const jobDir = j => safe(j.company ? `${j.part} - ${j.company}` : j.part);

// Every file the job folder should hold: { path: [dir, ..., name], text } or { path, dataUrl }.
export function jobTree(j) {
  const out = [{ path: [JOB_FILE], text: JSON.stringify(j) }];
  const progs = (list, base) => list.forEach(p => out.push({ path: [...base, `${fmtO(p.o)} try ${p.attempt || 1}.nc`], text: p.text }));
  progs(j.programs || [], [`Rev ${safe(j.rev)}`, 'programs']);
  (j.revs || []).forEach(r => progs(r.programs || [], ['Old revs', `Rev ${safe(r.rev)}`, 'programs']));
  const seen = {};
  (j.files || []).forEach(f => {
    const base = safe(f.name), c = seen[base] || 0; seen[base] = c + 1;
    let n = base; if (c) { const m = base.match(/^(.*?)(\.[^.]*)?$/); n = `${m[1]} (${c})${m[2] || ''}`; }
    out.push(f.type && f.type.startsWith('image/') ? { path: ['files', n], dataUrl: f.data } : { path: ['files', n], text: f.data });
  });
  if ((j.programs || []).length) {
    const last = j.programs[j.programs.length - 1];
    out.push({ path: ['USB', `${fmtO(last.o)}.nc`], text: last.text });
  }
  return out;
}

// Two-way merge: newest `updated` wins per job id. Returns what to write where.
export function mergeJobs(local, disk) {
  const L = new Map(local.map(j => [j.id, j])), D = new Map(disk.map(j => [j.id, j]));
  const toDisk = [], toLocal = [];
  for (const [id, j] of L) { const d = D.get(id); if (!d || (j.updated || 0) > (d.updated || 0)) toDisk.push(j); }
  for (const [id, d] of D) { const j = L.get(id); if (!j || (d.updated || 0) > (j.updated || 0)) toLocal.push(d); }
  return { toDisk, toLocal };
}

export function dataUrlBytes(u) {
  const [h, b] = String(u).split(','); const bin = /;base64/.test(h) ? atob(b) : decodeURIComponent(b);
  const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a;
}
