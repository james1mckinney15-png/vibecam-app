// AI print read UI: Settings section, the read itself, and the confirm page. Hidden when no key is set.
// The key lives only in this device's localStorage under its own name; it is never in jobs, exports or the folder sync.
import { esc, fx, toast, render, go, msg, pickFile, readFile } from './util.js';
import { AI, buildRequest, replyText, parseRead } from '../core/airead.js';

const K = 'vibecad.ai.v1';
const ai = Object.assign({ prov: 'claude', key: '', model: '' }, JSON.parse(localStorage.getItem(K) || '{}'));
const saveAI = () => localStorage.setItem(K, JSON.stringify(ai));
export const hasAI = () => !!ai.key;
let R = null, busy = false; // R = { ents, ok: [], notes, skipped, units }

export const settingsHTML = () => `<div class="grp"><div class="ghd"><b>AI read</b></div>
  <div class="fl wide"><label>AI</label><div class="seg">${Object.entries(AI).map(([k, a]) => `<button data-ai="prov" data-v="${k}" class="${ai.prov === k ? 'on' : ''}">${a.n}</button>`).join('')}</div></div>
  <div class="fl wide"><label for="aikey">Key</label><input id="aikey" data-aik="key" type="password" autocomplete="off" value="${esc(ai.key)}"></div>
  <div class="fl wide"><label for="aimod">Model</label><input id="aimod" data-aik="model" placeholder="${esc(AI[ai.prov].model)}" value="${esc(ai.model)}"></div>
  <div class="sm">Pay per use on your own key. Online only. Blank key hides AI read.</div></div>`;

export const readHTML = () => {
  if (busy) return '<p class="empty">Reading print...</p>';
  if (!R) return msg('bad', 'No read yet') + '<div class="chips"><button class="chip on" data-ai="read">AI read</button></div>';
  const n = R.ok.filter(Boolean).length;
  const d = e => e.t === 'line' ? `Line ${fx(e.a[0])},${fx(e.a[1])} to ${fx(e.b[0])},${fx(e.b[1])}` : e.t === 'circ' ? `Circle ${fx(e.c[0])},${fx(e.c[1])} R${fx(e.r)}`
    : e.t === 'arc' ? `Arc ${fx(e.c[0])},${fx(e.c[1])} R${fx(e.r)}` : `Point ${fx(e.p[0])},${fx(e.p[1])}`;
  return `${R.notes ? msg('bad', R.notes) : ''}${R.skipped ? msg('bad', `${R.skipped} unreadable skipped`) : ''}
  <div class="chips"><button class="chip" data-ai="all">Confirm all</button><button class="chip" data-ai="none">None</button></div>
  <div class="list">${R.ents.map((e, i) => `<button class="row${R.ok[i] ? ' on' : ''}" data-ai="tog" data-i="${i}"><span>${d(e)}${e.why ? `<i class="sm"> ${esc(e.why)}</i>` : ''}</span><b>${R.ok[i] ? 'OK' : 'Tap'}</b></button>`).join('')}</div>
  <button class="btn" data-ai="add"${n ? '' : ' disabled'}>Add ${n}</button>`;
};

const b64 = f => readFile(f, 'url').then(u => String(u).split(',')[1]);
export async function click(d) {
  const a = d.ai;
  if (a === 'prov') { ai.prov = d.v; ai.model = ''; saveAI(); return render(); }
  if (a === 'read') {
    if (!ai.key) return toast('Set a key in Settings');
    if (!navigator.onLine) return toast('Offline: use DXF or Draw');
    const [f] = await pickFile('image/*'); if (!f) return;
    busy = true; R = null; go('airead');
    try {
      const q = buildRequest(ai.prov, ai.key, ai.model, await b64(f), f.type || 'image/jpeg');
      const r = await fetch(q.url, q.init), j = await r.json().catch(() => ({}));
      if (!r.ok && !j.error) throw new Error('HTTP ' + r.status);
      const p = parseRead(replyText(ai.prov, j)); R = { ...p, ok: p.ents.map(() => false) };
      if (!p.ents.length) toast('Nothing readable');
    } catch (e) { toast("Can't read: " + e.message); }
    busy = false; return render();
  }
  if (!R) return;
  if (a === 'tog') { R.ok[+d.i] = !R.ok[+d.i]; return render(); }
  if (a === 'all' || a === 'none') { R.ok = R.ents.map(() => a === 'all'); return render(); }
  if (a === 'add') {
    const ents = R.ents.filter((e, i) => R.ok[i]).map(({ why, ...e }) => e); if (!ents.length) return toast('Confirm some first');
    const { addEnts } = await import('./grid.js'); addEnts(ents); R = null; toast(`${ents.length} added`); return go('print');
  }
}
export function input(t) { if (!t.dataset.aik) return false; ai[t.dataset.aik] = t.value.trim(); saveAI(); return true; }
