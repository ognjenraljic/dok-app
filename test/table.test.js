import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { buildTyped, buildWorkbook } from '../src/core/export/excel.js';
import { typedCSV } from '../src/core/export/json.js';
import { append, inspect, TableError } from '../src/core/export/table.js';
import { STARTERS, guess } from '../src/core/export/fields.js';
import { run } from './fixtures/invoices/compare.js';

const load = async (b) => { const w = new ExcelJS.Workbook(); await w.xlsx.load(Buffer.from(b)); return w; };
const a = (await run('01-bih-linije')).invoices[0], b = (await run('03-hrvatska-eur')).invoices[0], today = '2026-12-22';

/** Tabela kakvu bi čovjek sam napravio: naslov iznad, svoji nazivi, boje, formula u koloni, Excel tabela na drugom listu. */
async function mine() {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Ulazni računi'); ws.getCell('A1').value = 'Ulazni računi 2026'; ws.getCell('A1').font = { size: 18, bold: true };
  ws.getRow(3).values = ['Datum', 'Dobavljač', 'JIB', 'Broj računa', 'Osnovica', 'PDV', 'Ukupno', 'Plaćeno', 'Ostatak']; ws.getRow(3).font = { bold: true };
  ws.getRow(4).values = [new Date('2026-11-02T00:00:00Z'), 'Total d.o.o. & sin', '4400000000001', 'A-1', 100, 17, 117, 'da', { formula: 'G4*0', result: 0 }];
  ws.getRow(5).values = [new Date('2026-11-03T00:00:00Z'), 'Total', '4400000000002', 15, 10.5, 1.79, 12.29, 'ne', { formula: 'G5', result: 12.29 }];
  for (const r of [4, 5]) { ws.getCell('A' + r).numFmt = 'd.m.yyyy'; ws.getCell('B' + r).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFEEAA' } }; ws.getCell('G' + r).numFmt = '#,##0.00 "KM"'; }
  ws.getCell('L4').value = 'moja bilješka sa strane'; ws.getCell('L9').value = 'još jedna'; ws.autoFilter = 'A3:I5';
  const z = wb.addWorksheet('Zbir'); z.getCell('A1').value = 'Ukupno'; z.getCell('B1').value = { formula: "SUM('Ulazni računi'!G4:G500)", result: 129.29 };
  const t = wb.addWorksheet('Stavke'); t.addTable({ name: 'Stavke', ref: 'A1', headerRow: true, columns: ['Broj fakture', 'Opis', 'Količina', 'Cijena', 'Ukupno'].map((name) => ({ name, filterButton: true })), rows: [['A-1', 'Daske', 2, 50, 117]] });
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
const planOf = (info) => info.sheets.map((s) => ({ name: s.name, per: s.per, cols: s.cols.map((c, i) => ({ title: c.title, k: s.map[i] })) }));

test('postojeća tabela: kolone prepoznate, redovi dodati, sve ranije isto', async () => {
  const src = await mine(), info = await inspect(src); assert.deepEqual(info.sheets.map((s) => [s.name, s.head, s.last, s.per]), [['Ulazni računi', 3, 5, 'faktura'], ['Stavke', 1, 2, 'stavka']]);
  assert.deepEqual(info.sheets[0].map, ['issueDate', 'name', 'ib', 'number', 'subtotal', 'vatTotal', 'total', '', '']);
  const r = await append(src, planOf(info), [a, b], { today }), old = await load(src), wb = await load(r.bytes), ws = wb.getWorksheet('Ulazni računi');
  for (const w of old.worksheets) w.eachRow((row) => row.eachCell((c) => { const n = wb.getWorksheet(w.name).getCell(c.address); assert.deepEqual(n.value, c.value, w.name + c.address); assert.deepEqual(n.style, c.style, 'stil ' + c.address); }));
  assert.equal(ws.getCell('B6').value, a.supplier.name); assert.equal(ws.getCell('C6').value, a.supplier.ib); assert.equal(ws.getCell('G6').value, a.total); assert.equal(ws.getCell('G6').numFmt, '#,##0.00 "KM"'); assert.equal(ws.getCell('B6').fill.fgColor.argb, 'FFFFEEAA');
  assert.equal(ws.getCell('A6').value.toISOString().slice(0, 10), a.issueDate); assert.equal(ws.getCell('A6').numFmt, 'd.m.yyyy'); assert.equal(ws.getCell('B7').value, b.supplier.name); assert.equal(ws.getCell('L9').value, 'još jedna'); assert.equal(ws.autoFilter, 'A3:I7');
  const t = await (await JSZip.loadAsync(r.bytes)).file('xl/tables/table1.xml').async('string'); assert.match(t, new RegExp(`<table[^>]* ref="A1:E${2 + a.items.length + b.items.length}"`));
  assert.equal(wb.getWorksheet('Stavke').getCell('B3').value, a.items[0].desc);
});

test('dopisivanje više puta: brojanje se nastavlja, duplikat se prijavi', async () => {
  const sheets = [STARTERS.faktura(), STARTERS.stavka()]; let x = await buildTyped(sheets, [], { today });
  x = (await append(x, sheets, [a], { today })).bytes; const again = await append(x, sheets, [a, b], { today }); assert.equal(again.dup.length, 1); assert.equal(again.dup[0], a); assert.equal(again.bytes, undefined);
  x = (await append(x, sheets, [b], { today })).bytes; const wb = await load(x), f = wb.getWorksheet('Fakture'), s = wb.getWorksheet('Stavke');
  assert.deepEqual([f.getCell('A2').value, f.getCell('A3').value, f.getCell('B2').value, f.getCell('B3').value], [1, 2, a.supplier.name, b.supplier.name]); assert.equal(s.rowCount, 1 + a.items.length + b.items.length); assert.equal(s.getCell('A' + s.rowCount).value, s.rowCount - 1);
  assert.equal(f.getCell('H2').numFmt, '#,##0.00'); assert.ok(f.getCell('E2').value instanceof Date); assert.equal(f.getCell('C2').value, a.supplier.ib);
});

test('formula iz teksta ostaje tekst, datum u koloni bez formata dobija format', async () => {
  const wb0 = new ExcelJS.Workbook(), w0 = wb0.addWorksheet('L'); w0.addRow(['Dobavljač', 'Datum', 'Ukupno']); const evil = structuredClone(a); evil.supplier.name = '=1+1 <b>&"'; const src = new Uint8Array(await wb0.xlsx.writeBuffer()), info = await inspect(src);
  const w = (await load((await append(src, planOf(info), [evil])).bytes)).getWorksheet('L'); assert.equal(w.getCell('A2').value, '=1+1 <b>&"'); assert.equal(w.getCell('A2').type, ExcelJS.ValueType.String); assert.ok(w.getCell('B2').value instanceof Date); assert.equal(w.getCell('B2').numFmt, 'dd.mm.yyyy');
});

test('jasna poruka umjesto štete', async () => {
  const wb = await load(await mine()), ws = wb.getWorksheet('Ulazni računi'); ws.getCell('B6').value = 'Ukupno:'; ws.getCell('G6').value = { formula: 'SUM(G4:G5)', result: 129.29 }; const src = new Uint8Array(await wb.xlsx.writeBuffer()), plan = planOf(await inspect(src));
  await assert.rejects(append(src, plan, [a]), /red 6 sabira/); const ok = await mine(), p = planOf(await inspect(ok)); p[0].cols[1].title = 'Partner'; await assert.rejects(append(ok, p, [a]), /nema kolone „Partner“/);
  await assert.rejects(inspect(new Uint8Array([0xd0, 0xcf, 1, 1])), TableError); await assert.rejects(inspect(new Uint8Array([1, 2, 3])), TableError);
  const full = await inspect(await buildWorkbook([a])); assert.ok(full.sheets.some((s) => s.name === 'Fakture'));
});

test('tip fakture: samo izabrane kolone, CSV i prepoznavanje naslova', async () => {
  const s = { name: 'Uvoz', per: 'stavka', cols: [{ k: 'number', title: 'Faktura' }, { k: 'desc', title: 'Artikal' }, { k: 'itemTotal', title: 'Iznos' }] }, w = (await load(await buildTyped([s], [a]))).getWorksheet('Uvoz');
  assert.deepEqual(w.getRow(1).values.slice(1), ['Faktura', 'Artikal', 'Iznos']); assert.equal(w.getCell('B2').value, a.items[0].desc); assert.equal(typedCSV(s, [a]).trim().split('\r\n').length, 1 + a.items.length);
  assert.deepEqual(guess(['Šifra', 'Naziv artikla', 'Kol.', 'JM', 'Cijena', 'Rabat', 'Iznos bez PDV', 'PDV %', 'PDV', 'Ukupno', 'Faktura br.']), ['code', 'desc', 'qty', 'unit', 'price', 'discount', 'base', 'vatRate', 'vat', 'itemTotal', 'number']);
});
