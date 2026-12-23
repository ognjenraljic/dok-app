import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { pdfPages } from './pdf-words.js';
import { extractInvoices } from '../../../src/core/invoice/index.js';

export const IDS = ['01-bih-linije', '02-srbija-cirilica', '03-hrvatska-eur', '04-dvije-strane', '05-bez-linija', '06-rabat-dva-reda', '07-pausalac', '08-pogresan-zbir'];
const path = (name) => fileURLToPath(new URL(name, import.meta.url));

export async function load(id) {
  const expected = JSON.parse(await readFile(path(`${id}.json`), 'utf8'));
  return { expected, pages: await pdfPages(path(`${id}.pdf`)) };
}

/** Poredi svako očekivano polje; vraća {total, wrong:[opis]} */
export function compare(expected, got) {
  let total = 0;
  const wrong = [];
  const eq = (field, e, g) => {
    total++;
    const same = typeof e === 'number' ? typeof g === 'number' && Math.abs(e - g) < 0.011 : e === (g ?? null);
    if (!same) wrong.push(`${field}: očekivano ${JSON.stringify(e)}, dobijeno ${JSON.stringify(g)}`);
  };
  for (const k of ['number', 'issueDate', 'supplyDate', 'dueDate', 'currency', 'subtotal', 'vatTotal', 'total']) {
    if (k in expected) eq(k, expected[k], got[k]);
  }
  for (const who of ['supplier', 'buyer']) {
    for (const [k, v] of Object.entries(expected[who])) {
      if (k === 'accounts') {
        eq(`${who}.accounts`, v.join(' '), got[who].accounts.map((a) => a.number).join(' '));
        eq(`${who}.accounts.valid`, true, got[who].accounts.every((a) => a.valid));
      } else eq(`${who}.${k}`, v, got[who][k]);
    }
  }
  eq('items.length', expected.items.length, got.items.length);
  expected.items.forEach((item, i) => {
    for (const [k, v] of Object.entries(item)) eq(`items.${i}.${k}`, v, got.items[i]?.[k]);
  });
  eq('vat.length', expected.vat.length, got.vat.length);
  expected.vat.forEach((row, i) => {
    for (const [k, v] of Object.entries(row)) eq(`vat.${i}.${k}`, v, got.vat[i]?.[k]);
  });
  return { total, wrong };
}

export async function run(id, mutate = (p) => p) {
  const { expected, pages } = await load(id);
  const invoices = extractInvoices(mutate(pages), { fileName: `${id}.pdf` });
  return { expected, invoices, ...compare(expected, invoices[0] ?? { supplier: { accounts: [] }, buyer: {}, items: [], vat: [] }) };
}

/** Šum kao kod skena: pomjeraj ±1,5 px, nagib 0,4 stepena, dio nula pročitan kao slovo O. */
export function noisy(seed) {
  let s = seed;
  const rnd = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const a = (0.4 * Math.PI) / 180;
  return (pages) =>
    pages.map((page) => ({
      ...page,
      source: 'ocr',
      words: page.words.map((w) => {
        const cx = (w.x0 + w.x1) / 2;
        const cy = (w.y0 + w.y1) / 2;
        const dx = cx * Math.cos(a) - cy * Math.sin(a) - cx + (rnd() * 3 - 1.5);
        const dy = cx * Math.sin(a) + cy * Math.cos(a) - cy + (rnd() * 3 - 1.5);
        // 2% svih cifara: nule su oko petina cifara, pa je vjerovatnoća po nuli 0,1
        const t = /\d/.test(w.t) ? w.t.replace(/0/g, (z) => (rnd() < 0.1 ? 'O' : z)) : w.t;
        return { ...w, t, c: 90, x0: w.x0 + dx, x1: w.x1 + dx, y0: w.y0 + dy, y1: w.y1 + dy };
      }),
    }));
}
