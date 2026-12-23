import test from 'node:test';
import assert from 'node:assert/strict';
import { parseNumber, findDates, norm } from '../src/core/invoice/text.js';
import { validAccount, mod1110 } from '../src/core/invoice/checks.js';
import { repairItem } from '../src/core/invoice/repair.js';
import { extractInvoices, emptyInvoice, validateInvoice } from '../src/core/invoice/index.js';

test('brojevi i datumi', () => {
  for (const [s, n] of [['1.234,56', 1234.56], ['1,234.56', 1234.56], ['1 234,56', 1234.56], ['1234.5', 1234.5], ['1.234', 1234]]) assert.equal(parseNumber(s), n);
  for (const s of ['22.12.2026.', '22/12/2026', '2026-12-22', '22. decembar 2026.', '22. децембар 2026.']) assert.equal(findDates(norm(s))[0]?.date, '2026-12-22', s);
  assert.deepEqual(findDates('31.02.2026.'), []);
});

test('kontrolne cifre', () => {
  assert.ok(validAccount('HR1210010051863000160'));
  assert.ok(!validAccount('HR1310010051863000160'));
  assert.ok(mod1110('69435151530'));
  assert.ok(!mod1110('69435151531'));
});

test('prazna faktura i provjere', () => {
  const inv = emptyInvoice('a.pdf');
  assert.equal(inv.total, null);
  assert.ok(validateInvoice(inv).some((w) => w.field === 'number'));
  Object.assign(inv, { subtotal: 100, vatTotal: 17, total: 120, issueDate: '2026-12-10', dueDate: '2026-12-01' });
  const fields = validateInvoice(inv).map((w) => w.field);
  assert.ok(fields.includes('total') && fields.includes('dueDate'));
  assert.ok(validateInvoice(inv).every((w) => !w.msg.includes('—')));
});

test('dvije fakture u jednom fajlu i prazne strane', () => {
  const page = (index, no) => ({
    index, width: 600, height: 800, source: 'ocr',
    words: ['Faktura', 'broj:', no].map((t, i) => ({ t, x0: 10 + i * 60, y0: 10, x1: 60 + i * 60, y1: 20, c: 90 })),
  });
  const got = extractInvoices([page(0, '1/26'), page(1, '2/26'), { index: 2, words: [] }], { fileName: 'x.pdf' });
  assert.deepEqual(got.map((i) => [i.number, i.pages]), [['1/26', [0]], ['2/26', [1]]]);
});

test('jedna pogrešna cifra: ispravlja je samo kad PDV i ukupno potvrde', () => {
  const it = { qty: 40, price: 5.25, discount: 0, base: 250, vatRate: 17, vat: 42.5, total: 292.5 };
  assert.deepEqual(repairItem(it), { field: 'price', was: 5.25, now: 6.25 }); assert.equal(it.price, 6.25);
  assert.equal(repairItem({ qty: 40, price: 5.25, base: 250 }), null); // nema druge računice
  assert.equal(repairItem({ qty: 40, price: 4.75, base: 250, vatRate: 17, vat: 42.5, total: 292.5 }), null); // dvije cifre: ne pogađam
  const b = { qty: 2, price: 100, base: 208, vatRate: 17, vat: 34, total: 234 }; assert.equal(repairItem(b).field, 'base'); assert.equal(b.base, 200);
  assert.equal(repairItem({ qty: 2, price: 100, base: 200, vatRate: 17, vat: 34, total: 234 }), null);
});
