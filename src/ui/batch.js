// Više dokumenata odjednom: spisak, čitanje u pozadini, pregled svakog i jedno čuvanje u folder.
import { $, $$, h, esc, toast, ask, plural, stem, settings } from './util.js'; import * as Doc from './docview.js'; import { spread } from './pipeline.js';
const root = $('#dok'); export const B = []; let uid = 0, running = false, open = null, saving = false;
const OUT = [['pdf', 'PDF', Doc.makePdf, ' (uređen).pdf'], ['sken', 'PDF sa izgledom skena', Doc.makeScan, ' (čitljiv).pdf'], ['word', 'Word', Doc.makeWord, '.docx']];
export const active = () => B.length > 0, shown = () => active() && !open; const unsaved = () => B.some((r) => r.doc && (!r.saved || r.doc.dirty)), done = () => B.filter((r) => r.doc), mark = () => most.dirty(unsaved());
addEventListener('batch-dirty', () => { if (open && open.doc.dirty) open.saved = 0; mark(); });

export async function add(files) {
  for (const f of files) B.push({ id: ++uid, file: f, name: f.name, status: 'ceka', p: 0, job: {} }); if (!open) draw(); if (running) return; running = true;
  try { await spread(() => { const r = B.find((q) => q.status === 'ceka'); if (r) r.status = 'radi'; return r; }, one); } finally { running = false; } mark(); if (!open) draw();
}
async function one(r, lane) {
  const upd = () => { const e = $(`[data-b="${r.id}"].bt`, root); if (e) { e.style.setProperty('--p', r.p); $('.st', e).textContent = state(r); } foot(); }; let at = 0, n = 1; upd();
  try { const d = await Doc.readDoc(r.file, { lane, whole: true, job: r.job, v: { page: (i, m) => { at = i; n = m; r.t = m > 1 ? `Čitam stranu ${i + 1} od ${m}` : 'Čitam'; upd(); }, progress: (p) => { r.p = Math.max(at / n, p); upd(); } } }); if (!d) return; Object.assign(r, { doc: d, status: 'gotovo', low: Doc.lowCount(d) }); }
  catch (e) { console.error(e?.stack || String(e)); r.status = 'greska'; r.msg = Doc.why(e); } finally { r.job.over = true; if (!open) draw(); mark(); }
}
const state = (r) => (r.status === 'greska' ? r.msg : r.status === 'ceka' ? 'Čeka na red' : r.status === 'radi' ? r.t || 'Otvaram' : r.doc.pages.every((p) => p.unreadable) ? 'Tekst se ne može pouzdano pročitati, skeniraj ponovo' : [plural(r.doc.pages.length, 'strana', 'strane', 'strana'), r.low ? plural(r.low, 'nesigurna riječ', 'nesigurne riječi', 'nesigurnih riječi') : 'sve pročitano sigurno', ...(r.saved ? ['sačuvano'] : [])].join(', '));

export function draw() {
  if (!active()) { Doc.S.back = null; return Doc.showEmpty(); } const top = $('.bl-l', root)?.scrollTop || 0, want = settings.out;
  root.replaceChildren(h(`<section class="many"><div class="bl-h"><h2></h2><div class="barx"><i></i></div></div><div class="bl-l"></div><div class="foot"><button class="btn" id="bA">Dodaj dokumente</button><span class="grow"></span><button class="btn q" id="bC">Isprazni</button><div class="seg multi" role="group" aria-label="Sačuvaj kao">${OUT.map(([k, l]) => `<button data-o="${k}" aria-pressed="${want.includes(k)}">${l}</button>`).join('')}</div><button class="btn p" id="bS">Sačuvaj sve u folder</button></div></section>`));
  $('.bl-l', root).append(...B.map((r) => { const e = h(`<div class="bt ${r.status}" data-b="${r.id}" style="--p:${r.p}"><button class="go" ${r.doc ? '' : 'disabled'}>${r.doc ? `<img src="${r.doc.pages[0].url}" alt="">` : '<span class="ph"></span>'}<span class="tx2"><b>${esc(r.name)}</b><span class="st ${r.low ? 'low' : ''}">${esc(state(r))}</span></span>${r.status === 'radi' || r.status === 'ceka' ? '<span class="barx"><i></i></span>' : r.doc ? '<span class="see">Otvori</span>' : ''}</button><button class="btn q rm">Ukloni</button></div>`); $('.go', e).onclick = () => view(r); $('.rm', e).onclick = () => { r.job.stop = true; if (r.status === 'ceka') r.status = 'uklonjen'; B.splice(B.indexOf(r), 1); r.doc?.pages.forEach((p) => URL.revokeObjectURL(p.url)); mark(); draw(); }; return e; }));
  $('.bl-l', root).scrollTop = top; $('#bA').onclick = async () => { const f = await most.pick('dokument'); if (f.length) add(f); }; $('#bC').onclick = async () => { if (unsaved() && (await ask('Isprazniti spisak?', 'Dokumenti koji nisu sačuvani u folder biće uklonjeni sa spiska. Originalni fajlovi ostaju gdje jesu.', [['Otkaži', null, 'q'], ['Isprazni', 1, 'p']])) !== 1) return; clear(); };
  $$('[data-o]', root).forEach((b) => { b.onclick = () => { const s = new Set(settings.out); s.has(b.dataset.o) ? s.delete(b.dataset.o) : s.add(b.dataset.o); if (!s.size) return toast('Bar jedan format mora ostati uključen.'); settings.out = OUT.map((o) => o[0]).filter((k) => s.has(k)); b.setAttribute('aria-pressed', s.has(b.dataset.o)); }; }); $('#bS').onclick = saveAll; foot();
}
function foot() { const T = $('.bl-h h2', root); if (!T) return; const n = B.length, ok = B.filter((r) => r.status === 'gotovo' || r.status === 'greska').length, bad = B.filter((r) => r.status === 'greska').length, live = B.reduce((a, r) => a + (r.status === 'radi' ? r.p : 0), 0); T.textContent = ok < n ? `Čitam ${plural(n, 'dokument', 'dokumenta', 'dokumenata')}, gotovo ${ok}` : `${plural(n - bad, 'dokument pročitan', 'dokumenta pročitana', 'dokumenata pročitano')}${bad ? `, ${bad} nije` : ''}`; const bar = $('.bl-h .barx', root); bar.style.setProperty('--p', (ok + live) / n); bar.classList.toggle('off', ok === n); $('#bS').disabled = saving || !done().length; }
export function clear() { for (const r of B) { r.job.stop = true; if (r.status === 'ceka') r.status = 'uklonjen'; r.doc?.pages.forEach((p) => URL.revokeObjectURL(p.url)); } B.length = 0; open = null; Doc.S.back = null; Doc.S.doc = null; mark(); draw(); }

export function view(r) { open = r; Doc.S.back = back; Doc.openDoc(r.doc); }
export function back() { if (open) { Doc.leaveDoc(); open.low = Doc.lowCount(open.doc); } open = null; Doc.S.back = null; draw(); }

export async function saveAll() {
  if (saving) return null; const list = done(); if (!list.length) return null; const left = B.length - list.length - B.filter((r) => r.status === 'greska').length; if (left && (await ask('Još čitam', `${plural(left, 'dokument još nije pročitan', 'dokumenta još nisu pročitana', 'dokumenata još nije pročitano')}. Sačuvati gotove odmah?`, [['Sačekaću', null, 'q'], ['Sačuvaj gotove', 1, 'p']])) !== 1) return null;
  const dir = await most.folder(); if (!dir) return null; saving = true; foot(); let n = 0, err = null;
  try { for (const r of list) { const e = $(`[data-b="${r.id}"].bt .st`, root); if (e) e.textContent = 'Čuvam'; for (const [k, , make, sfx] of OUT) if (settings.out.includes(k)) { await most.saveIn({ id: dir.id, name: stem(r.name) + sfx, data: await make(r.doc) }); n++; } r.saved = 1; r.doc.dirty = false; if (e) e.textContent = state(r); } } catch (e) { console.error(e?.stack || String(e)); err = e.message.replace(/^Error invoking.*?Error: /, ''); } finally { saving = false; }
  mark(); if (!open) draw(); if (err) toast(`Sačuvano ${plural(n, 'fajl', 'fajla', 'fajlova')}, pa stalo. ${err}`, { err: true }); else toast(`Sačuvano u „${dir.name}“: ${plural(n, 'fajl', 'fajla', 'fajlova')}`, { actions: [['Otvori folder', () => most.open(dir.dir)]] }); return err ? null : dir;
}
export async function guard() { if (!unsaved()) return true; return (await ask('Zatvoriti bez čuvanja?', 'Na spisku ima pročitanih dokumenata koji nisu sačuvani u folder.', [['Otkaži', null, 'q'], ['Zatvori', 1, 'p']])) === 1; }
