// Excel izvoz. Tekst iz dokumenta uvijek ide kao string ćelija, nikad kao formula.
import ExcelJS from 'exceljs';
import { field, rowsFor } from './fields.js';

const MONEY = '#,##0.00';
const id = (i) => `F-${String(i + 1).padStart(3, '0')}`;
const sum = (list) => Math.round(list.reduce((a, v) => a + (v || 0), 0) * 100) / 100;
/** Kontrolni znakovi ruše XML, pa ih izbacujemo. */
const text = (v) => (v == null || v === '' ? null : String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, 32000));
const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? new Date(`${v}T00:00:00Z`) : text(v));
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** cols: [naslov, širina, vrsta] gdje je vrsta '', 'money', 'date' ili 'text' */
function sheet(wb, name, cols) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = cols.map(([header, width, kind]) => ({
    header,
    width,
    style: kind === 'money' ? { numFmt: MONEY } : kind === 'date' ? { numFmt: 'dd.mm.yyyy' } : kind === 'text' ? { numFmt: '@' } : {},
  }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
  return ws;
}

/** 'Fakture'!$B$2:$B$9 */
const range = (name, col, last) => `'${name}'!$${col}$2:$${col}$${Math.max(last, 2)}`;
const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
/** Kriterijum za SUMIFS: tačna jednakost (bez džoker znakova); predugačak tekst Excel ne prima u formuli. */
const criterion = (v) => quote('=' + String(v).replace(/[~*?]/g, '~$&'));

export async function buildWorkbook(invoices) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Dok';

  const inv = sheet(wb, 'Fakture', [
    ['R. br.', 7], ['ID', 8], ['Isporučilac', 32], ['IB/JIB/PIB', 16, 'text'], ['PDV broj', 16, 'text'], ['Matični broj', 14, 'text'],
    ['Broj fakture', 16, 'text'], ['Datum izdavanja', 13, 'date'], ['Datum prometa', 13, 'date'], ['Rok plaćanja', 13, 'date'],
    ['Bankovni račun(i)', 30, 'text'], ['Email', 26], ['Telefon', 18, 'text'], ['Adresa', 34], ['Primalac', 30], ['IB primaoca', 16, 'text'],
    ['PDV broj primaoca', 16, 'text'], ['Adresa primaoca', 34], ['Valuta', 8], ['Osnovica', 14, 'money'], ['PDV', 12, 'money'],
    ['Ukupno', 14, 'money'], ['Broj stavki', 10], ['Provjera', 16], ['Naziv fajla', 30],
  ]);
  invoices.forEach((f, i) => {
    const s = f.supplier;
    const b = f.buyer;
    const n = f.warnings?.length || 0;
    inv.addRow([
      i + 1, id(i), text(s.name), text(s.ib), text(s.pdv), text(s.mb), text(f.number), date(f.issueDate), date(f.supplyDate), date(f.dueDate),
      text((s.accounts || []).map((a) => a.number).join('; ')), text(s.email), text(s.phone), text(s.address), text(b.name), text(b.ib),
      text(b.pdv), text(b.address), text(f.currency), num(f.subtotal), num(f.vatTotal), num(f.total), f.items.length,
      n ? `Upozorenja: ${n}` : 'OK', text(f.file),
    ]);
  });

  const items = sheet(wb, 'Stavke', [
    ['R. br.', 7], ['ID', 8], ['Broj fakture', 16, 'text'], ['Isporučilac', 30], ['IB', 16, 'text'], ['Datum izdavanja', 13, 'date'],
    ['Primalac', 28], ['Šifra', 12, 'text'], ['Opis robe/usluge', 46], ['Količina', 11], ['Jedinica mjere', 10], ['Cijena', 12, 'money'],
    ['Rabat %', 9], ['Osnovica', 14, 'money'], ['Stopa PDV', 9], ['Iznos PDV', 12, 'money'], ['Ukupno', 14, 'money'], ['Valuta', 8], ['Naziv fajla', 30],
  ]);
  const allItems = [];
  invoices.forEach((f, i) => {
    f.items.forEach((it, j) => {
      allItems.push({ ...it, currency: f.currency ?? '' });
      items.addRow([
        allItems.length, id(i), text(f.number), text(f.supplier.name), text(f.supplier.ib), date(f.issueDate), text(f.buyer.name), text(it.code),
        text(it.desc), num(it.qty), text(it.unit), num(it.price), num(it.discount), num(it.base), num(it.vatRate), num(it.vat), num(it.total),
        text(f.currency), text(f.file),
      ]);
    });
  });
  // ID vodi sa fakture na njene stavke i nazad
  const jump = (ws, row, tab, to) => { const c = ws.getRow(row).getCell(2); c.value = { text: String(c.value), hyperlink: `#'${tab}'!B${to}` }; c.font = { color: { argb: 'FF0563C1' }, underline: true }; };
  let at = 2;
  invoices.forEach((f, i) => { if (f.items.length) jump(inv, i + 2, 'Stavke', at); f.items.forEach(() => jump(items, at++, 'Fakture', i + 2)); });
  const lastInv = invoices.length + 1;
  const lastItem = allItems.length + 1;
  const cell = (ws, row, col, formula, result) => {
    const c = ws.getRow(row).getCell(col);
    c.value = formula ? { formula, result } : result;
  };

  // Zbir po isporučiocima i po primaocima (prazne ćelije u kriterijumu: "=" pogađa samo prazno)
  let row;
  for (const [tab, head, side, nameCol, ibCol] of [['Po dobavljačima', 'Isporučilac', 'supplier', 'C', 'D'], ['Po primaocima', 'Primalac', 'buyer', 'O', 'P']]) {
    const sup = sheet(wb, tab, [[head, 34], ['IB', 16, 'text'], ['Valuta', 8], ['Broj faktura', 12], ['Osnovica', 15, 'money'], ['PDV', 13, 'money'], ['Ukupno', 15, 'money']]);
    const groups = new Map();
    for (const f of invoices) {
      const key = JSON.stringify([text(f[side].name) ?? '', text(f[side].ib) ?? '', f.currency ?? '']);
      (groups.get(key) || groups.set(key, []).get(key)).push(f);
    }
    row = 2;
    for (const [key, list] of [...groups].sort()) {
      const [name, ib, currency] = JSON.parse(key);
      sup.getRow(row).values = [name || null, ib || null, currency || null];
      const usable = name.length < 250;
      const where = `${range('Fakture', nameCol, lastInv)},${criterion(name)},${range('Fakture', ibCol, lastInv)},${criterion(ib)},${range('Fakture', 'S', lastInv)},${criterion(currency)}`;
      cell(sup, row, 4, usable && `COUNTIFS(${where})`, list.length);
      [['T', 'subtotal', 5], ['U', 'vatTotal', 6], ['V', 'total', 7]].forEach(([col, k, at]) => cell(sup, row, at, usable && `SUMIFS(${range('Fakture', col, lastInv)},${where})`, sum(list.map((f) => f[k]))));
      row++;
    }
    const lastSup = row - 1;
    for (const currency of [...new Set(invoices.map((f) => f.currency ?? ''))].sort()) {
      const list = invoices.filter((f) => (f.currency ?? '') === currency);
      sup.getRow(row).values = [`Ukupno ${currency || '(bez valute)'}`, null, currency || null];
      sup.getRow(row).font = { bold: true };
      [['D', null, 4], ['E', 'subtotal', 5], ['F', 'vatTotal', 6], ['G', 'total', 7]].forEach(([col, k, at]) =>
        cell(sup, row, at, `SUMIFS($${col}$2:$${col}$${Math.max(lastSup, 2)},$C$2:$C$${Math.max(lastSup, 2)},${criterion(currency)})`, k ? sum(list.map((f) => f[k])) : list.length));
      row++;
    }
  }

  const vat = sheet(wb, 'PDV po stopama', [['Valuta', 8], ['Stopa PDV %', 12], ['Osnovica', 15, 'money'], ['PDV', 13, 'money']]);
  const rates = [...new Set(allItems.filter((i) => num(i.vatRate) != null).map((i) => `${i.currency}|${i.vatRate}`))].sort();
  rates.forEach((key, i) => {
    const [currency, r] = key.split('|');
    const rate = Number(r);
    const list = allItems.filter((x) => x.currency === currency && x.vatRate === rate);
    const where = `${range('Stavke', 'R', lastItem)},${criterion(currency)},${range('Stavke', 'O', lastItem)},${rate}`;
    vat.getRow(i + 2).values = [currency || null, rate];
    cell(vat, i + 2, 3, `SUMIFS(${range('Stavke', 'N', lastItem)},${where})`, sum(list.map((x) => x.base)));
    cell(vat, i + 2, 4, `SUMIFS(${range('Stavke', 'P', lastItem)},${where})`, sum(list.map((x) => x.vat)));
  });

  const check = sheet(wb, 'Provjera', [['ID', 8], ['Naziv fajla', 30], ['Polje', 24], ['Poruka', 80], ['Zbir stavki', 15, 'money'], ['Razlika prema osnovici', 15, 'money']]);
  row = 2;
  invoices.forEach((f, i) => {
    const list = f.warnings?.length ? f.warnings : [{ field: null, msg: 'OK' }];
    for (const w of list) {
      check.getRow(row).values = [id(i), text(f.file), text(w.field), text(w.msg)];
      const total = sum(f.items.map((x) => x.base));
      cell(check, row, 5, `SUMIFS(${range('Stavke', 'N', lastItem)},${range('Stavke', 'B', lastItem)},${quote(id(i))})`, total);
      // bez odštampane osnovice (npr. bez PDV-a) poredi se sa ukupnim iznosom
      const col = f.subtotal != null ? 'T' : 'V';
      const printed = f.subtotal ?? f.total;
      if (printed != null) cell(check, row, 6, `E${row}-'Fakture'!${col}${i + 2}`, Math.round((total - printed) * 100) / 100);
      row++;
    }
  });

  return new Uint8Array(await wb.xlsx.writeBuffer());
}

/** Fajl po sačuvanom tipu fakture: samo izabrane kolone, svojim redom i pod svojim nazivima. */
export async function buildTyped(sheets, invoices, start) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Dok';
  for (const s of sheets) {
    const ws = sheet(wb, s.name, s.cols.map((c) => { const f = field(c.k); return [c.title, f?.width || 16, f?.kind === 'int' || f?.kind === 'num' ? '' : f?.kind || '']; }));
    for (const r of rowsFor(s, invoices, start)) ws.addRow(r.map((v, i) => { const kind = field(s.cols[i].k)?.kind; return kind === 'date' ? date(v) : typeof v === 'number' ? num(v) : text(v); }));
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
