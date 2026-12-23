// JSON i CSV izvoz.
import { rowsFor } from './fields.js';

export function toJSON(invoices) {
  return JSON.stringify(invoices.map(({ src, conf, notes, ...rest }) => rest), null, 2);
}

/** Tekst koji bi tabela shvatila kao formulu dobija apostrof; brojevi ostaju brojevi. */
function cell(v) {
  if (v == null) return '';
  if (typeof v === 'number') return String(v).replace('.', ',');
  let s = String(v);
  if (/^[\s]*[=+\-@]|^[\t\r]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const INVOICE = [
  ['ID', (f, id) => id], ['Isporučilac', (f) => f.supplier.name], ['IB/JIB/PIB', (f) => f.supplier.ib], ['PDV broj', (f) => f.supplier.pdv],
  ['Matični broj', (f) => f.supplier.mb], ['Broj fakture', (f) => f.number], ['Datum izdavanja', (f) => f.issueDate], ['Datum prometa', (f) => f.supplyDate],
  ['Rok plaćanja', (f) => f.dueDate], ['Bankovni račun(i)', (f) => f.supplier.accounts.map((a) => a.number).join(', ')], ['Email', (f) => f.supplier.email],
  ['Telefon', (f) => f.supplier.phone], ['Adresa', (f) => f.supplier.address], ['Primalac', (f) => f.buyer.name], ['IB primaoca', (f) => f.buyer.ib],
  ['PDV broj primaoca', (f) => f.buyer.pdv], ['Adresa primaoca', (f) => f.buyer.address], ['Valuta', (f) => f.currency], ['Osnovica', (f) => f.subtotal],
  ['PDV', (f) => f.vatTotal], ['Ukupno', (f) => f.total], ['Broj stavki', (f) => f.items.length], ['Naziv fajla', (f) => f.file],
];
const ITEM = [
  ['ID', (f, id) => id], ['Broj fakture', (f) => f.number], ['Isporučilac', (f) => f.supplier.name], ['IB', (f) => f.supplier.ib],
  ['Datum izdavanja', (f) => f.issueDate], ['Primalac', (f) => f.buyer.name], ['Šifra', (f, id, i) => i.code], ['Opis robe/usluge', (f, id, i) => i.desc],
  ['Količina', (f, id, i) => i.qty], ['Jedinica mjere', (f, id, i) => i.unit], ['Cijena', (f, id, i) => i.price], ['Rabat %', (f, id, i) => i.discount],
  ['Osnovica', (f, id, i) => i.base], ['Stopa PDV', (f, id, i) => i.vatRate], ['Iznos PDV', (f, id, i) => i.vat], ['Ukupno', (f, id, i) => i.total],
  ['Valuta', (f) => f.currency], ['Naziv fajla', (f) => f.file],
];

export function toCSV(invoices, kind = 'fakture') {
  const cols = kind === 'stavke' ? ITEM : INVOICE;
  const rows = [cols.map(([h]) => h)];
  invoices.forEach((f, n) => {
    const id = `F-${String(n + 1).padStart(3, '0')}`;
    for (const item of kind === 'stavke' ? f.items : [null]) rows.push(cols.map(([, get]) => get(f, id, item)));
  });
  return '\ufeff' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
}

/** CSV po sačuvanom tipu fakture. */
export const typedCSV = (sheet, invoices) => '\ufeff' + [sheet.cols.map((c) => c.title), ...rowsFor(sheet, invoices)].map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n';
