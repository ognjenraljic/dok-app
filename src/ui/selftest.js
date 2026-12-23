// Automatska provjera iz komandne linije: Dok --provjera=<fajlovi> --izlaz=<folder> --vrsta=dokument|faktura|ui|novo|pomoc [--snimci]
import { $, $$, ask } from './util.js'; import * as Doc from './docview.js'; import * as Inv from './invview.js'; import { debug, bytesOf } from './pipeline.js'; import * as Batch from './batch.js'; import * as Types from './types.js'; import { guide } from './selftest-help.js'; import { settings } from './util.js'; import { buildTyped } from '../core/export/excel.js'; import { inspect } from '../core/export/table.js';
const W = (n, d) => most.testWrite(n, d), wait = (ms) => new Promise((r) => setTimeout(r, ms)), stem = (n) => n.replace(/\.[^.]+$/, '');

async function documents(files, shots, res) {
  for (const f of files) {
    const n = stem(f.name); debug.on = shots; console.log('[t] citam ' + f.name); const run = Doc.load(f); if (shots) { await wait(1500); await W(n + '-obrada.png', 'shot'); }
    const d = await run; if (!d) { res.ok = false; res.files.push({ f: f.name, err: $('#toast').textContent }); continue; } console.log('[t] procitano');
    await W(n + '.uredjen.pdf', await Doc.makePdf()); await W(n + '.citljiv.pdf', await Doc.makeScan()); await W(n + '.docx', await Doc.makeWord()); await W(n + '.txt', Doc.makeTxt());
    await W(n + '.json', JSON.stringify(d.pages.map((p) => ({ ...p.model, blocks: p.model.blocks.map((b) => (b.src?.length ? { ...b, src: b.src.length } : b)) })), null, 1));
    res.files.push({ f: f.name, ms: Math.round(d.ms), str: d.pages.length, pismo: d.pages[0].script, conf: d.pages.map((p) => Math.round(p.conf)), nesig: Doc.debug.marks().length }); Doc.setDirty(false);
    if (!shots) continue; await wait(300); await W(n + '-editor.png', 'shot'); const L = debug.last;
    if (L) { const head = new TextEncoder().encode(`P5\n${L.w} ${L.h}\n255\n`), o = new Uint8Array(head.length + L.g.length); o.set(head); o.set(L.g, head.length); await W(n + '.priprema.pgm', o); await W(n + '.rijeci.json', JSON.stringify({ dark: L.dark, why: L.words.why, words: L.words })); }
    if (Doc.debug.marks().length) { Doc.debug.go(0); await wait(700); await W(n + '-provjera.png', 'shot'); }
  }
}

async function invoices(files, shots, res, go) {
  const t = performance.now(); go('fak'); await Inv.add(files); res.ms = Math.round(performance.now() - t); await W('fakture.xlsx', await Inv.makeExcel()); await W('fakture.json', JSON.stringify(Inv.L.map((r) => r.inv || { file: r.name, error: r.msg }), null, 1));
  for (const r of Inv.L) res.files.push({ f: r.name, st: r.status, w: r.inv?.warnings.length }); if (shots) { await wait(500); $('[data-f="total"]').focus(); await wait(600); await W('fakture.png', 'shot'); }
}

// Prolazi kroz uređivanje kao čovjek. Prvi fajl mora biti ugovor-lat kao digitalan PDF, ostali se prepoznaju po imenu.
async function ui(files, shots, res) {
  const doc = globalThis.document;
  const T = (name, ok, info) => { res.files.push({ t: name, ok: !!ok, info }); if (!ok) res.ok = false; console.log('[t] ' + (ok ? 'ok   ' : 'PALO ') + name + (info != null ? ' · ' + info : '')); };
  const txt = () => Doc.makeTxt(), blocks = () => Doc.S.doc.pages.flatMap((p) => p.model.blocks), click = async (id) => { $('#' + id).click(); await wait(60); };
  const focus = (el) => { el.focus(); el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); }; // prozor u provjeri nema fokus sistema
  const type = (el, s) => { focus(el); const r = doc.createRange(); r.selectNodeContents(el); r.collapse(false); const g = getSelection(); g.removeAllRanges(); g.addRange(r); doc.execCommand('insertText', false, s); };

  await Doc.load(files[0]); T('digitalan PDF čita se bez OCR-a', Doc.S.doc?.pages[0].digital && /Džep-uređaji, čekrk/.test(txt()));
  await wait(200); console.log('[t] blokova u editoru: ' + $$('.edit .tx').map((e) => e.textContent.slice(0, 14)).join(' · '));
  type($$('.edit .tx').find((e) => /Član 1/.test(e.textContent)), ' ŠĐČĆŽ'); await wait(700); T('kucanje ulazi u dokument', /Član 1\. ŠĐČĆŽ/.test(txt()));
  await click('tU'); T('poništi', !/ŠĐČĆŽ/.test(txt())); await click('tR'); T('ponovi', /ŠĐČĆŽ/.test(txt()));

  const cellOf = () => $$('.edit [data-c]').find((e) => /KP-118/.test(e.textContent)), tb = () => blocks().find((b) => b.type === 'table'), n0 = tb()?.rows.length; T('tabela prepoznata', n0 === 4, n0);
  if (cellOf()) {
    focus(cellOf()); await wait(50); await click('tRa'); T('dodat red', tb().rows.length === n0 + 1 && tb().cells.length === (n0 + 1) * tb().cols.length);
    focus(cellOf()); await wait(50); await click('tRd'); T('obrisan red', tb().rows.length === n0 && !/KP-118/.test(txt())); await click('tU'); T('poništi vraća red', /KP-118/.test(txt()));
  }
  const p1 = $$('.edit .tx').find((e) => /Izvođač se obavezuje/.test(e.textContent)); focus(p1); await wait(50); const of = () => blocks().find((b) => b.id === p1.dataset.b), s0 = of().size, low = () => Math.max(...blocks().map((b) => b.y)), y0 = low();
  for (let i = 0; i < 8; i++) await click('tP'); T('veća slova', of().size === s0 + 4, of().size); T('uvećan tekst ostaje na papiru', of().x + of().w <= Doc.S.doc.pages[0].model.w - 10, Math.round(of().x + of().w)); T('podebljano iz digitalnog PDF-a', blocks().some((b) => /<b>350,00 KM<\/b>/.test(b.html || ''))); T('tekst ispod se pomjera', low() > y0 + 5, Math.round(low() - y0)); if (shots) await W('ui-uredjivanje.png', 'shot');

  await click('tF'); $('#q1').value = 'Sporove'; $('#q1').oninput(); $('#q2').value = 'Sve <sporove> & "ostalo"'; $('#q3').click(); await wait(100); T('pronađi i zamijeni', /Sve <sporove> & "ostalo" rješava/.test(txt()));
  await click('tT'); await wait(100); T('dodat tekst', /Novi tekst/.test(txt())); focus($$('.edit .tx').find((e) => /Novi tekst/.test(e.textContent))); await click('tD'); T('obrisan tekst', !/Novi tekst/.test(txt()));
  const pdf = await Doc.makePdf(), docx = new Uint8Array(await Doc.makeWord()); await W('ui-uredjen.pdf', pdf); await W('ui-uredjen.docx', docx); T('PDF i Word napravljeni', pdf.length > 20000 && docx.length > 5000, `${pdf.length} / ${docx.length}`); Doc.setDirty(false);
  await Doc.load({ name: 'ui.docx', data: docx }); T('Word se otvara nazad', /KP-118/.test(txt()) && /Sve <sporove>/.test(txt())); if (shots) await W('ui-word.png', 'shot'); Doc.setDirty(false);

  for (const f of files.slice(1)) {
    $('#toast').textContent = ''; const d = await Doc.load(f), t = d ? txt() : '', msg = $('#toast').textContent;
    if (/pokvaren|zakljucan/.test(f.name)) T(f.name + ' daje jasnu poruku', !d && msg.length > 10, msg); else if (/prazan/.test(f.name)) T(f.name + ' ne ruši aplikaciju', true, d ? `otvoren, tekst "${t.trim()}"` : msg);
    else T(f.name, d && /ODRŽAVANJU/.test(t) && /Džep-uređaji/.test(t) && /Šćepanović/.test(t), d ? `${d.pages.length} str., ${Math.round(d.ms / 1000)} s, sigurnost ${d.pages.map((p) => Math.round(p.conf))}` : msg);
    if (d && shots) { await wait(200); await W('ui-' + stem(f.name) + '.png', 'shot'); } Doc.setDirty(false);
  }
  await most.widget(true); await wait(900); T('mali prozor', doc.body.classList.contains('mini') && innerWidth <= 400, innerWidth); if (shots) await W('ui-mali.png', 'shot'); await most.widget(false); await wait(900); T('povratak u veliki prozor', innerWidth > 1000, innerWidth);
  $('#bSet').click(); await wait(1800); T('podešavanja', /Ollam/.test($('#pop').textContent), $('#aiS')?.textContent); if (shots) await W('ui-podesavanja.png', 'shot');
}

// Više dokumenata, tip fakture i stalna tabela. Ulaz: dokumenti, pa '-' u imenu kind 'novo' odvaja fakture po nazivu.
async function fresh(files, shots, res, go) {
  const T = (name, ok, info) => { res.files.push({ t: name, ok: !!ok, info }); if (!ok) res.ok = false; console.log('[t] ' + (ok ? 'ok   ' : 'PALO ') + name + (info != null ? ' · ' + info : '')); }, shot = async (n) => { if (shots) { await wait(350); await W(n, 'shot'); } }, click = async (s) => { $(s).click(); await wait(120); }, answer = async (t) => { await wait(150); const b = $$('#dlg .btn').find((e) => e.textContent === t); if (b) b.click(); await wait(150); return !!b; };
  const bills = files.filter((f) => /faktura|BiH|Srbija|Hrvatska|zbir/.test(f.name)), docs = files.filter((f) => !bills.includes(f)), t0 = performance.now(); settings.out = ['pdf', 'word']; settings.types = []; settings.tip = '';
  dispatchEvent(new CustomEvent('take-docs', { detail: docs })); await wait(2500); await shot('novo-1-cita.png'); while (Batch.B.some((r) => /ceka|radi/.test(r.status))) await wait(100);
  T('spisak pročitan', Batch.B.length === docs.length && Batch.B.every((r) => r.doc), `${docs.length} dokumenata, ${Math.round((performance.now() - t0) / 1000)} s`); await wait(100); await shot('novo-2-spisak.png');
  const one = Batch.B[0]; $('[data-b] .go').click(); await wait(200); T('dokument sa spiska se otvara', Doc.S.doc === one.doc && /Nazad na spisak/.test($('#tN').textContent)); const el = $$('.edit .tx')[0]; el.focus(); el.dispatchEvent(new FocusEvent('focusin', { bubbles: true })); const g = getSelection(), q = document.createRange(); q.selectNodeContents(el); q.collapse(false); g.removeAllRanges(); g.addRange(q); document.execCommand('insertText', false, ' IZMJENA'); await wait(100); await click('#tN');
  T('izmjena ostaje poslije povratka na spisak', !Doc.S.doc && Batch.shown() && Doc.makeTxt.length === 0 && one.doc.pages[0].model.blocks.some((b) => /IZMJENA/.test(b.html || '')) && one.doc.dirty); const dir = await Batch.saveAll(); T('sačuvano sve u folder', !!dir && Batch.B.every((r) => r.saved) && !one.doc.dirty, $('#toast span')?.textContent); await shot('novo-3-sacuvano.png'); const dir2 = await Batch.saveAll(); T('drugo čuvanje ne prepisuje prvo', !!dir2); Batch.clear(); T('prazan spisak vraća početni ekran', !!$('#pickD'));

  go('fak'); await Inv.add(bills); T('fakture pročitane', Inv.L.every((r) => r.inv), Inv.L.length); const n = Inv.L.length, inv = Inv.L[0].inv;
  await click('#iT'); await shot('novo-4-tip.png'); $$('#pop .btn').at(-1).click(); await wait(200); await shot('novo-5-nov-tip.png'); $('#tyN').value = 'Probni'; $('#tyN').oninput({ target: $('#tyN') });
  await W('tabela.xlsx', await buildTyped([{ name: 'Ulazni računi', per: 'faktura', cols: [['issueDate', 'Datum'], ['name', 'Dobavljač'], ['number', 'Broj računa'], ['subtotal', 'Iznos bez PDV'], ['total', 'Za uplatu'], ['file', 'Napomena']].map(([k, title]) => ({ k, title })) }], [{ ...structuredClone(inv), number: 'STARA-1', file: 'ne diraj' }]));
  $$('[data-s="where"] button')[1].click(); await wait(80); await click('#tyO'); await wait(300); T('postojeća tabela: kolone prepoznate', settings && $$('#dlg select').slice(0, 5).map((e) => e.value).join() === 'issueDate,name,number,subtotal,total', $$('#dlg select').map((e) => e.value || '-').join()); await shot('novo-6-tabela.png'); await click('#tyS'); await wait(200);
  T('tip sačuvan', settings.types.length === 1 && settings.tip === settings.types[0].id && $('#iX').textContent === 'Dopiši u tabelu', $('#iX').textContent); await shot('novo-7-lista.png');
  const id = settings.types[0].table.id, rows = async () => { const s = (await inspect((await most.tableRead(id)).data)).sheets[0]; return s.count; }, press = async () => { const p = Inv.saveExcel(); for (let i = 0; i < 2; i++) { await wait(150); if ($('#dlg').open) asks.push($('#dlg h2')?.textContent); await answer('Dopiši ipak'); } return p; }, asks = [];
  T('prije dopisivanja', (await rows()) === 1); await press(); const vs = new Set(Inv.L.map((r) => r.inv.currency)); T('upozorenje za različite valute', (vs.size > 1) === asks.includes('Različite valute'), [...vs].join()); T('dopisane sve fakture', (await rows()) === n + 1, $('#toast span')?.textContent); await shot('novo-8-dopisano.png'); await press(); T('isto dugme drugi put ne dupla', (await rows()) === n + 1, $('#toast span')?.textContent);
  for (const r of Inv.L) r.in = null; const p = Inv.saveExcel(); await answer('Dopiši ipak'); await wait(200); await shot('novo-9-vec-postoje.png'); const asked = await answer('Preskoči ih'); await p; T('duplikati se prijave i preskoče', asked && (await rows()) === n + 1);
  await W('tabela-poslije.xlsx', (await most.tableRead(id)).data); for (const r of Inv.L) r.in = null; const p2 = Inv.saveExcel(); await answer('Dopiši ipak'); await wait(200); await answer('Dopiši svejedno'); await p2; T('izričito dvaput je dozvoljeno', (await rows()) === 2 * n + 1); $$('#toast .btn').find((b) => b.textContent === 'Poništi').click(); await wait(500); T('poništi vraća tabelu', (await rows()) === n + 1, $('#toast span')?.textContent);
  Types.edit(null, inv, Inv.draw); await wait(150); $$('[data-s="where"] button')[1].click(); await wait(50); $$('[data-s="per"] button')[2].click(); await wait(50); await shot('novo-10-nova-tabela.png'); await click('#tyI'); await click('#tyS'); await wait(300); T('nova tabela napravljena i vezana za isporučioca', settings.types.length === 2 && settings.types[1].ibs[0] === inv.supplier.ib && Types.typeOf(inv) === settings.types[1] && $('#iX').textContent === 'Dopiši u tabelu'); Inv.L.forEach((r) => { r.in = null; }); const p3 = Inv.addTo(settings.types[1], [Inv.L[0]]); await answer('Dopiši ipak'); await p3; const nova = await inspect((await most.tableRead(settings.types[1].table.id)).data); T('nova tabela: fakture i stavke', nova.sheets.map((s) => s.count).join() === `1,${inv.items.length}`, nova.sheets.map((s) => s.count).join()); await W('nova-poslije.xlsx', (await most.tableRead(settings.types[1].table.id)).data);
  settings.types = []; settings.tip = '';

  // prevučen folder sa podfolderom, pa mali prozor sa više fajlova
  go('dok'); const F = await Promise.all(docs.slice(-2).map(async (f) => new File([await bytesOf(f)], f.name))), file = (f) => ({ isFile: true, file: (ok) => ok(f) }), mapa = (a) => ({ isDirectory: true, createReader: () => { let k = 0; return { readEntries: (ok) => ok(k++ ? [] : a) }; } });
  const e = new Event('drop', { cancelable: true }); e.dataTransfer = { files: [new File([], 'folder')], items: [{ kind: 'file', webkitGetAsEntry: () => mapa([file(F[0]), mapa([file(F[1]), file(new File(['x'], 'biljeske.txt')), file(new File(['x'], '.sakriven.pdf'))])]) }] }; dispatchEvent(e); await wait(400); while (Batch.B.some((r) => /ceka|radi/.test(r.status))) await wait(100);
  T('prevučen folder sa podfolderom', Batch.B.length === 2 && Batch.B.every((r) => r.doc), Batch.B.map((r) => r.name).join()); Batch.clear();
  await most.widget(true); await wait(900); dispatchEvent(new CustomEvent('take-docs', { detail: docs.slice(-2) })); for (let i = 0; i < 300 && !/Gotovo/.test($('#mini strong')?.textContent); i++) await wait(100);
  const bt = $$('#mini .btn').map((b) => b.textContent); T('mali prozor čita više fajlova', /^2 dokumenta/.test($('#mini .muted')?.textContent) && bt[0] === 'Sačuvaj sve u folder', $('#mini .muted')?.textContent); await shot('novo-11-mali.png'); await Batch.saveAll(); await shot('novo-12-mali-sacuvano.png'); const m = ask('Već su u tabeli', '3 fakture sa istim brojem i isporučiocem već postoje u „tabela.xlsx“: 0145/2026, 312-1-1, 903-11/26.', [['Otkaži', null, 'q'], ['Dopiši svejedno', 'all'], ['Preskoči ih', 'skip', 'p']]); await shot('novo-13-mali-pitanje.png'); await answer('Otkaži'); await m; await most.widget(false); await wait(700); Batch.clear();
}

export function start(go) {
  most.onTest(async ({ files, kind, shots }) => {
    const res = { ok: true, files: [] };
    try { if (shots) { await wait(700); await W('00-prazno.png', 'shot'); } if (kind === 'faktura') await invoices(files, shots, res, go); else if (kind === 'novo') await fresh(files, shots, res, go); else if (/^pomoc/.test(kind)) await guide(files, shots, res, go, kind === 'pomoc-usko'); else if (kind === 'ui') await ui(files, shots, res); else await documents(files, shots, res); most.dirty(false); } catch (e) { res.ok = false; res.err = String(e?.stack || e); }
    most.testDone(res);
  });
}
