// AI print read: the user's own API key (Claude, ChatGPT or Gemini), online only, optional.
// Builds the request and turns the reply into grid entities. Every entity still needs a confirm tap in the UI.
// Default model names are only starting values; the user can change them in Settings.
export const AI = {
  claude: { n: 'Claude', model: 'claude-sonnet-5-5' },
  openai: { n: 'ChatGPT', model: 'gpt-4o' },
  gemini: { n: 'Gemini', model: 'gemini-2.5-flash' },
};

export const PROMPT = `You read machining prints. Return ONLY JSON, no prose:
{"units":"in"|"mm","entities":[{"t":"line","a":[x,y],"b":[x,y],"why":"dim text used"},{"t":"circ","c":[x,y],"r":r,"why":"..."},{"t":"arc","c":[x,y],"r":r,"a0":deg,"a1":deg,"why":"..."},{"t":"pt","p":[x,y],"why":"..."}],"notes":"anything unsure"}
Use the print's own datum as 0,0 (lower left corner if none shown). Use only dimensions printed on the drawing; never guess a missing one, list it in notes. Arcs go counterclockwise from a0 to a1.`;

export function buildRequest(prov, key, model, b64, mime) {
  if (!AI[prov]) throw new Error('unknown provider');
  if (!key) throw new Error('no key');
  const m = model || AI[prov].model, hj = { 'content-type': 'application/json' };
  if (prov === 'claude') return { url: 'https://api.anthropic.com/v1/messages', init: { method: 'POST', headers: { ...hj, 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    body: JSON.stringify({ model: m, max_tokens: 4000, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }, { type: 'text', text: PROMPT }] }] }) } };
  if (prov === 'openai') return { url: 'https://api.openai.com/v1/chat/completions', init: { method: 'POST', headers: { ...hj, authorization: 'Bearer ' + key },
    body: JSON.stringify({ model: m, messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT }, { type: 'image_url', image_url: { url: `data:${mime};base64,${b64}` } }] }] }) } };
  return { url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, init: { method: 'POST', headers: { ...hj, 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: PROMPT }, { inline_data: { mime_type: mime, data: b64 } }] }] }) } };
}

export function replyText(prov, j) {
  if (j && j.error) throw new Error(j.error.message || String(j.error));
  const t = prov === 'claude' ? j?.content?.find?.(c => c.type === 'text')?.text
    : prov === 'openai' ? j?.choices?.[0]?.message?.content
      : j?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('');
  if (!t) throw new Error('empty reply');
  return t;
}

const num = v => typeof v === 'number' && isFinite(v);
const pt = p => Array.isArray(p) && p.length === 2 && num(p[0]) && num(p[1]);
// Pull the JSON out of the reply and keep only well-formed entities; mm converts to inches.
export function parseRead(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}'); if (s < 0 || e < s) throw new Error('no JSON in reply');
  const j = JSON.parse(text.slice(s, e + 1)), k = j.units === 'mm' ? 1 / 25.4 : 1, sc = p => p.map(v => +(v * k).toFixed(4));
  const out = [], bad = [];
  for (const x of j.entities || []) {
    const why = String(x.why || '').slice(0, 80);
    if (x.t === 'line' && pt(x.a) && pt(x.b) && (x.a[0] !== x.b[0] || x.a[1] !== x.b[1])) out.push({ t: 'line', a: sc(x.a), b: sc(x.b), why });
    else if (x.t === 'circ' && pt(x.c) && num(x.r) && x.r > 0) out.push({ t: 'circ', c: sc(x.c), r: +(x.r * k).toFixed(4), why });
    else if (x.t === 'arc' && pt(x.c) && num(x.r) && x.r > 0 && num(x.a0) && num(x.a1)) { const d = ((x.a1 - x.a0) % 360 + 360) % 360 || 360; out.push({ t: 'arc', c: sc(x.c), r: +(x.r * k).toFixed(4), a0: x.a0 * Math.PI / 180, sw: d * Math.PI / 180, why }); }
    else if (x.t === 'pt' && pt(x.p)) out.push({ t: 'pt', p: sc(x.p), why });
    else bad.push(x);
  }
  return { ents: out, skipped: bad.length, units: j.units === 'mm' ? 'mm' : 'in', notes: String(j.notes || '') };
}
