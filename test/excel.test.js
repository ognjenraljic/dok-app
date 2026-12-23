import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildWorkbook } from '../src/core/export/excel.js';
import { toJSON, toCSV } from '../src/core/export/json.js';
import { run } from './fixtures/invoices/compare.js';

test('Excel: vrijednosti, tipovi, formule i zaštita od formula iz teksta', async () => {
  const a = (await run('01-bih-linije')).invoices[0];
  const b = (await run('03-hrvatska-eur')).invoices[0];
  a.items[0].desc = '=1+1';
  b.supplier.name = '=HYPERLINK("x")';
  const bytes = await buildWorkbook([a, b]);
  assert.ok(bytes instanceof Uint8Array);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(bytes));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Fakture', 'Stavke', 'Po dobavljačima', 'Po primaocima', 'PDV po stopama', 'Provjera']);

  const f = wb.getWorksheet('Fakture');
  assert.deepEqual(f.getCell('B2').value, { text: 'F-001', hyperlink: "#'Stavke'!B2" });
  assert.deepEqual(f.getCell('B3').value, { text: 'F-002', hyperlink: `#'Stavke'!B${2 + a.items.length}` });
  assert.equal(f.getCell('G2').value, '0145/2026');
  assert.equal(f.getCell('D2').value, a.supplier.ib);
  assert.ok(f.getCell('H2').value instanceof Date);
  assert.equal(f.getCell('V2').value, a.total);
  assert.equal(f.getCell('V2').numFmt, '#,##0.00');
  assert.equal(f.views[0].ySplit, 1);
  assert.equal(f.getCell('C3').type, ExcelJS.ValueType.String);

  const s = wb.getWorksheet('Stavke');
  assert.equal(s.getCell('I2').value, '=1+1');
  assert.equal(s.getCell('I2').type, ExcelJS.ValueType.String);
  assert.equal(s.rowCount, 1 + a.items.length + b.items.length);

  const sup = wb.getWorksheet('Po dobavljačima');
  const totals = [];
  sup.eachRow((r) => {
    if (String(r.getCell(1).value).startsWith('Ukupno ')) totals.push([r.getCell(3).value, r.getCell(7).value.result]);
  });
  assert.deepEqual(totals, [['BAM', a.total], ['EUR', b.total]]);
  assert.match(sup.getCell('G2').value.formula, /^SUMIFS/);
  const buy = wb.getWorksheet('Po primaocima');
  assert.deepEqual([buy.getCell('A1').value, buy.getCell('A2').value, buy.getCell('G2').value.result], ['Primalac', a.buyer.name, a.total]);
  assert.match(buy.getCell('G2').value.formula, /\$O\$2.*\$P\$2/);
  assert.deepEqual(s.getCell('B2').value, { text: 'F-001', hyperlink: "#'Fakture'!B2" });
  assert.equal(wb.getWorksheet('PDV po stopama').getCell('C2').value.result, a.subtotal);
  assert.equal(wb.getWorksheet('Provjera').getCell('F2').value.result ?? 0, 0);
});

test('prazan spisak daje ispravan fajl', async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await buildWorkbook([])));
  assert.equal(wb.worksheets.length, 6);
});

test('JSON bez src, CSV sa BOM i neutralisanim formulama', async () => {
  const a = (await run('01-bih-linije')).invoices[0];
  a.items[0].desc = '=1+1; "x"';
  a.items[1].desc = '@SUM(A1)';
  assert.ok(!('src' in JSON.parse(toJSON([a]))[0]));
  const csv = toCSV([a], 'stavke');
  assert.ok(csv.startsWith('\ufeffID;'));
  assert.ok(csv.includes('"\'=1+1; ""x"""'));
  assert.ok(csv.includes(";'@SUM(A1);"));
  assert.ok(csv.includes(';9,5;'));
  assert.equal(toCSV([a], 'fakture').trim().split('\r\n').length, 2);
});
