import { sameShape } from '../ocr/text.js';
import { buildLines } from './layout.js';
import { readTable, rowToItem, deriveItem } from './items.js';
import { readParties, emptyParty } from './parties.js';
import { findNumber, readDates, findCurrency, readTotals, sum } from './fields.js';
import { validateInvoice } from './validate.js';
import { repairItem, NAMES } from './repair.js';
import { fmt } from './text.js';

export { validateInvoice };

export function emptyInvoice(file = '') {
  return {
    file, pages: [], number: null, issueDate: null, supplyDate: null, dueDate: null, currency: null,
    supplier: emptyParty(true), buyer: emptyParty(false),
    items: [], vat: [], subtotal: null, vatTotal: null, total: null,
    src: {}, conf: {}, warnings: [],
  };
}

function readOne(layouts, file) {
  const inv = emptyInvoice(file);
  inv.pages = layouts.map((l) => l.index);
  const mark = (path, seg, factor = 1) => {
    if (!seg?.words?.length) return;
    const w = seg.words;
    inv.src[path] = {
      page: seg.line.page,
      box: [Math.min(...w.map((x) => x.x0)), Math.min(...w.map((x) => x.y0)), Math.max(...w.map((x) => x.x1)), Math.max(...w.map((x) => x.y1))],
    };
    const c = w.reduce((a, x) => a + (x.c ?? 100), 0) / w.length / 100;
    inv.conf[path] = Math.round(c * factor * 100) / 100;
  };
  const asSeg = (line) => ({ words: line.words, line });

  const number = findNumber(layouts);
  if (number) {
    inv.number = number.value;
    mark('number', number.seg);
  }
  readDates(inv, layouts, mark);
  inv.currency = findCurrency(layouts);

  const { rows, regions, numbered } = readTable(layouts);
  const tableStart = new Map(regions.map((r) => [r.page, r.from]));
  readParties(inv, layouts, tableStart, mark);

  const outside = layouts.flatMap((l) => {
    const region = regions.find((r) => r.page === l.index);
    return region ? l.lines.slice(region.to) : regions.length ? [] : l.lines;
  });
  const totals = readTotals(outside);
  for (const key of ['subtotal', 'vatTotal', 'total']) {
    if (totals[key]) {
      inv[key] = totals[key].value;
      mark(key, asSeg(totals[key].line));
    }
  }

  const items = rows.map(rowToItem);
  const columnRates = [...new Set(items.map((i) => i.vatRate).filter((r) => r != null))];
  const onlyRate = !columnRates.length && totals.vat.length === 1 ? totals.vat[0].rate : null;
  const noVat = !columnRates.length && !totals.vat.length && !inv.vatTotal;
  items.forEach((item, i) => {
    const derived = deriveItem(item, onlyRate, noVat);
    for (const [key, value] of Object.entries(item)) {
      if (value == null) continue;
      const cellKey = key === 'vat' ? 'vatAmt' : key;
      const seg = rows[i].cells[cellKey] || (key === 'vatRate' || key === 'vat' ? rows[i].cells.pdv : null);
      if (derived.includes(key)) inv.conf[`items.${i}.${key}`] = 0.6;
      else if (seg) mark(`items.${i}.${key}`, seg);
    }
  });
  items.forEach((item, i) => {
    const fix = repairItem(item, (k) => inv.conf[`items.${i}.${k}`] !== 0.6); if (!fix) return;
    const field = `items.${i}.${fix.field}`; inv.conf[field] = 0.55; (inv.notes ||= []).push({ field, msg: `Stavka ${item.no ?? i + 1}: ${NAMES[fix.field]} je pročitana kao ${fmt(fix.was)}, a računica daje ${fmt(fix.now)}. Ispravljeno, uporedi sa skenom.` });
  });
  sameShape(items.map((i) => i.code)).forEach((code, i) => {
    if (code !== items[i].code) { items[i].code = code; inv.conf[`items.${i}.code`] = 0.6; }
  });
  // Redni broj koji se nije pročitao slijedi iz redoslijeda.
  if ((numbered || rows.some((r) => r.cells.no?.text)) && items.every((item, i) => item.no == null || item.no === i + 1)) items.forEach((item, i) => {
    if (item.no == null) { item.no = i + 1; inv.conf[`items.${i}.no`] = 0.6; }
  });
  inv.items = items;

  // PDV po stopama: odštampano, a što fali iz stavki
  const rates = new Set([...totals.vat.map((v) => v.rate), ...items.map((i) => i.vatRate).filter((r) => r != null)]);
  inv.vat = [...rates].sort((a, b) => b - a).map((rate) => {
    const printed = totals.vat.find((v) => v.rate === rate);
    const mine = items.filter((i) => i.vatRate === rate && i.base != null);
    let base = printed?.base ?? null;
    let vat = printed?.vat ?? null;
    if (base == null && rates.size === 1) base = inv.subtotal;
    if (base == null && mine.length) base = sum(mine.map((i) => i.base));
    if (vat == null && rates.size === 1) vat = inv.vatTotal;
    if (vat == null && base != null) vat = Math.round(base * rate + 1e-7) / 100;
    return { rate, base, vat };
  });
  if (inv.vatTotal == null && totals.vat.length && totals.vat.every((v) => v.vat != null)) {
    inv.vatTotal = sum(totals.vat.map((v) => v.vat));
    inv.conf.vatTotal = 0.7;
  }
  if (inv.subtotal == null && totals.vat.length && totals.vat.every((v) => v.base != null)) {
    inv.subtotal = sum(totals.vat.map((v) => v.base));
    inv.conf.subtotal = 0.7;
  }
  inv.warnings = validateInvoice(inv);
  return inv;
}

/** Page[] -> Invoice[]. Nov broj fakture na novoj strani = nova faktura. */
export function extractInvoices(pages, { fileName = '' } = {}) {
  const groups = [];
  for (const page of pages || []) {
    const layout = buildLines(page);
    if (!layout.lines.length) continue;
    const number = findNumber([layout])?.value ?? null;
    const last = groups[groups.length - 1];
    if (last && (number == null || last.number == null || number === last.number)) {
      last.layouts.push(layout);
      last.number ??= number;
    } else groups.push({ number, layouts: [layout] });
  }
  return groups.map((g) => readOne(g.layouts, fileName));
}
