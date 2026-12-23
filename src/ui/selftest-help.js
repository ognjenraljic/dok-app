// Provjera Pomoći: svaka tema se otvara, ništa ne ispada iz okvira, a primjeri u njoj rade. Prvi fajl služi da se vidi izlazak iz Pomoći.
import { $, $$ } from './util.js'; import * as Doc from './docview.js'; import * as Help from './help.js'; import ExcelJS from 'exceljs';
import { buildWorkbook } from '../core/export/excel.js'; import { emptyInvoice } from '../core/invoice/index.js';
const W = (n, d) => most.testWrite(n, d), wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function guide(files, shots, res, go, narrow) {
  const T = (name, ok, info) => { res.files.push({ t: name, ok: !!ok, info }); if (!ok) res.ok = false; console.log('[t] ' + (ok ? 'ok   ' : 'PALO ') + name + (info != null ? ' · ' + info : '')); };
  const open = () => !$('#pom').hidden, art = () => $('#pom article'), cur = () => $('.sadr [aria-current=true]')?.dataset.id, esc = () => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })), snap = async (n) => { if (shots) { await wait(120); await W(n + '.png', 'shot'); } };
  const SKIP = '.xt, pre, .cmp, .m, .pl, .papir, .mprozor, .pisma';
  const over = () => $$('#pom .tema *').filter((e) => {
    if (e.closest(SKIP) || !e.offsetParent) return false; const a = e.getBoundingClientRect(), b = art().getBoundingClientRect(); if (a.right > b.right + 1 || a.left < b.left - 1) return true;
    return !/^(SPAN|B|SMALL|A|I)$/.test(e.tagName) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === 'visible' && getComputedStyle(e).display !== 'inline';
  }).map((e) => `${e.tagName}.${e.className} ${e.scrollWidth}>${e.clientWidth}`);
  const tour = async (tag) => {
    const bad = [];
    for (const id of Help.IDS) {
      Help.show(id); await wait(60); for (const i of $$('#pom img')) try { await i.decode(); } catch { bad.push(id + ' slika'); }
      const o = over(); if (o.length) bad.push(`${id}: ${[...new Set(o)].slice(0, 3)}`); if (!shots) continue;
      await wait(id === 'sken' ? 3000 : 180); await snap(`pomoc-${tag}-${id}`); const a = art(); if (a.scrollHeight > a.clientHeight + 40) { a.scrollTop = 1e6; await snap(`pomoc-${tag}-${id}-dole`); }
    }
    T(`sve teme cijele, ${tag}`, !bad.length, bad.join(' | ') || Help.IDS.length);
  };

  if (narrow) { $('#bHelp').click(); resizeTo(900, 700); await wait(600); return tour('usko'); }
  $('#bHelp').click(); await wait(80); T('dugme otvara Pomoć', open() && cur() === 'kako' && $('#dok').hidden); $('#bHelp').click(); T('isto dugme je zatvara', !open() && !$('#dok').hidden);
  $('#helpD').click(); T('Kako radi, dokument', open() && cur() === 'sken'); esc(); T('Esc zatvara', !open()); go('fak'); $('#helpF').click(); T('Kako radi, fakture', open() && cur() === 'fakture'); $('#tabs [data-tab="fak"]').click(); T('tab vodi nazad', !open() && !$('#fak').hidden); go('dok'); $('#bHelp').click();

  const q = $('#poQ'), find = (t) => { q.value = t; q.oninput(); return $$('.sadr button').filter((b) => !b.hidden).map((b) => b.dataset.id); };
  const a1 = find('kodna strana'), a2 = find('ŠTAMPAN'), a3 = find('xyzq'), none = !$('.sadr .nema').hidden, a4 = find('racun bankovni'); T('pretraga', a1.includes('slova') && a2.includes('problemi') && !a3.length && none && a4.includes('fakture'), [a1, a2, a3, a4].map((x) => x.length).join()); find('');
  await tour('siroko');

  Help.show('nesigurne'); for (let i = 0; i < 3; i++) $('.nesig .btn').click(); T('primjer nesigurnih riječi', /Nema više/.test($('.nesig .of').textContent)); await snap('pomoc-siroko-nesigurne-kraj');
  Help.show('tabele'); $('.tabl2 [data-a="1"]').click(); const n1 = $$('.tabl2 tbody tr').length; await snap('pomoc-siroko-tabele-red'); $('.tabl2 [data-a="0"]').click(); T('primjer tabele', n1 === 4 && $$('.tabl2 tbody tr').length === 3);
  Help.show('tabela'); $('.dopis .btn').click(); await wait(400); T('primjer dopisivanja', $('.dopis.ima')); await snap('pomoc-siroko-tabela-ima');
  Help.show('json'); let ok = true; try { JSON.parse($('.kod pre').textContent); } catch { ok = false; } T('primjer JSON je ispravan', ok); $('[data-k="c"]').click(); T('primjer CSV', /^ID;Ispo/.test($('.kod pre').textContent));

  Help.show('excel'); const look = {}, bad = [];
  for (const b of $$('.xl [data-s]')) { b.click(); const head = $$('.xt th').map((e) => e.textContent); look[b.dataset.s] = head; if ($$('.xt tbody tr').some((r) => r.cells.length !== head.length)) bad.push(b.dataset.s); await snap('pomoc-siroko-excel-' + b.dataset.s); } T('redovi u primjeru imaju sve kolone', !bad.length, bad.join());
  $$('.xl [data-s]')[0].click(); $('.xt a').click(); T('ID vodi na stavke', $('.xl [data-s="Stavke"]').getAttribute('aria-pressed') === 'true' && $$('.xt tr.sel').length === 4);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await buildWorkbook([{ ...emptyInvoice('x'), warnings: [] }])); const real = Object.fromEntries(wb.worksheets.map((s) => [s.name, s.getRow(1).values.slice(1)])); T('listovi i kolone su isti kao u pravom Excelu', JSON.stringify(real) === JSON.stringify(look), Object.keys(real).join());

  Help.show('slova'); $('#pom [data-go]').click(); await wait(150); T('Podešavanja iz Pomoći', $('#pop').classList.contains('on')); esc(); T('Esc prvo zatvara izbor', open()); esc(); T('pa Pomoć', !open());
  $('#bHelp').click(); dispatchEvent(new CustomEvent('take-docs', { detail: [files[0]] })); for (let i = 0; i < 300 && !$('.edit .tx'); i++) await wait(100); T('ubačen fajl zatvara Pomoć', !open() && !!Doc.S.doc); $('#bHelp').click(); T('tema prati ekran', cur() === 'uredjivanje'); $('#bHelp').click(); await wait(200); T('dokument ostaje otvoren', $('.edit .pg').getBoundingClientRect().width > 200); await snap('pomoc-nazad');
  await most.widget(true); await wait(900); T('mali prozor je bez dugmeta', $('#bHelp').hidden); dispatchEvent(new CustomEvent('help', { detail: 'mali' })); await wait(1200); T('Pomoć iz malog prozora otvara veliki', open() && cur() === 'mali' && innerWidth > 800, innerWidth); go('dok');
}
