// Provjere. Čista funkcija: UI je zove poslije svake ručne izmjene.
import { fmt, round2 } from './text.js';
import { mod1110, validAccount } from './checks.js';

const has = (v) => v !== null && v !== undefined && v !== '';

export function validateInvoice(inv) {
  const out = [];
  const add = (level, field, msg) => out.push({ level, field, msg });
  const items = inv.items || [];
  const sup = inv.supplier || {};

  for (const [field, value, msg] of [
    ['number', inv.number, 'Nije pronađen broj fakture.'],
    ['issueDate', inv.issueDate, 'Nije pronađen datum izdavanja.'],
    ['supplier.name', sup.name, 'Nije pronađen naziv isporučioca.'],
    ['supplier.ib', sup.ib, 'Nije pronađen identifikacioni broj isporučioca.'],
    ['total', inv.total, 'Nije pronađen ukupan iznos.'],
  ]) if (!has(value)) add('error', field, msg);

  // Nesiguran podatak bez kojeg se ne može platiti: neka čovjek pogleda sken.
  for (const [field, value, name] of [['number', inv.number, 'Broj fakture'], ['total', inv.total, 'Ukupan iznos'], ['supplier.ib', sup.ib, 'Identifikacioni broj isporučioca'], ['supplier.accounts.0.number', sup.accounts?.[0]?.number, 'Bankovni račun']]) if (has(value) && inv.conf?.[field] < 0.6) add('warn', field, `${name} (${field === 'total' ? fmt(value) : value}) nije siguran, uporedi sa skenom.`);

  for (const [prefix, party] of [['supplier', sup], ['buyer', inv.buyer || {}]]) {
    const ib = party.ib;
    if (!has(ib)) continue;
    const who = prefix === 'supplier' ? 'isporučioca' : 'primaoca';
    if (!/^(\d{8}|\d{9}|\d{11}|\d{13})$/.test(ib)) add('warn', `${prefix}.ib`, `Identifikacioni broj ${who} (${ib}) nema ispravan broj cifara.`);
    else if ((ib.length === 9 || ib.length === 11) && !mod1110(ib)) add('warn', `${prefix}.ib`, `Kontrolna cifra broja ${ib} (${who}) nije ispravna.`);
    else if (inv.currency === 'BAM' && ib.length !== 13) add('warn', `${prefix}.ib`, `JIB ${who} treba da ima 13 cifara, a ima ${ib.length}.`);
  }
  (sup.accounts || []).forEach((a, i) => {
    if (has(a.number) && !validAccount(a.number)) add('warn', `supplier.accounts.${i}.number`, `Broj računa ${a.number} ne prolazi kontrolu.`);
  });

  if (has(inv.dueDate) && has(inv.issueDate) && inv.dueDate < inv.issueDate) add('warn', 'dueDate', 'Rok plaćanja je prije datuma izdavanja.');

  items.forEach((it, i) => {
    const row = `Stavka ${it.no ?? i + 1}`;
    if (has(it.qty) && has(it.price) && has(it.base)) {
      const calc = round2(it.qty * it.price * (1 - (it.discount || 0) / 100));
      if (Math.abs(calc - it.base) > 0.03) add('warn', `items.${i}.base`, `${row}: količina puta cijena daje ${fmt(calc)}, a piše ${fmt(it.base)}.`);
    }
    if (has(it.base) && has(it.vatRate) && has(it.vat)) {
      const calc = round2((it.base * it.vatRate) / 100);
      if (Math.abs(calc - it.vat) > 0.03) add('warn', `items.${i}.vat`, `${row}: PDV od ${it.vatRate}% je ${fmt(calc)}, a piše ${fmt(it.vat)}.`);
    }
    if (has(it.base) && has(it.vat) && has(it.total)) {
      const calc = round2(it.base + it.vat);
      if (Math.abs(calc - it.total) > 0.03 && Math.abs(it.base - it.total) > 0.03) add('warn', `items.${i}.total`, `${row}: osnovica i PDV zajedno daju ${fmt(calc)}, a ukupno piše ${fmt(it.total)}.`);
    }
  });

  for (const n of inv.notes || []) if (inv.conf?.[n.field] !== 1) add('warn', n.field, n.msg);

  const tol = 0.02 + 0.01 * items.length + 1e-9;
  const complete = (key) => items.length > 0 && items.every((it) => has(it[key]));
  const total = (key) => round2(items.reduce((a, it) => a + it[key], 0));
  if (has(inv.subtotal) && complete('base') && Math.abs(total('base') - inv.subtotal) > tol) {
    add('error', 'subtotal', `Zbir stavki je ${fmt(total('base'))}, a na fakturi piše ${fmt(inv.subtotal)}.`);
  }
  if (has(inv.total) && !has(inv.subtotal) && complete('total') && Math.abs(total('total') - inv.total) > tol) {
    add('error', 'total', `Zbir stavki je ${fmt(total('total'))}, a na fakturi piše ${fmt(inv.total)}.`);
  }
  if (has(inv.subtotal) && has(inv.total)) {
    const calc = round2(inv.subtotal + (inv.vatTotal || 0));
    if (Math.abs(calc - inv.total) > tol) add('error', 'total', `Osnovica i PDV zajedno daju ${fmt(calc)}, a na fakturi piše ${fmt(inv.total)}.`);
  }
  (inv.vat || []).forEach((v, i) => {
    if (has(v.base) && has(v.rate) && has(v.vat)) {
      const calc = round2((v.base * v.rate) / 100);
      if (Math.abs(calc - v.vat) > tol) add('warn', `vat.${i}.vat`, `PDV od ${v.rate}% na ${fmt(v.base)} je ${fmt(calc)}, a piše ${fmt(v.vat)}.`);
    }
  });
  return out;
}
