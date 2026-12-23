// Podaci koje tip fakture može staviti u kolonu, i prepoznavanje kolona postojeće tabele po naslovu.
import { norm } from '../invoice/text.js';

/** [ključ, naslov, širina, vrsta, uzmi(faktura, stavka, okolnosti)] */
const F = [
  ['rb', 'R. br.', 7, 'int', (f, i, c) => c.rb], ['id', 'ID', 9, '', (f, i, c) => c.id],
  ['name', 'Isporučilac', 32, '', (f) => f.supplier.name], ['ib', 'JIB / PIB / OIB', 17, 'text', (f) => f.supplier.ib], ['pdv', 'PDV broj', 16, 'text', (f) => f.supplier.pdv], ['mb', 'Matični broj', 14, 'text', (f) => f.supplier.mb],
  ['address', 'Adresa', 34, '', (f) => f.supplier.address], ['email', 'Email', 26, '', (f) => f.supplier.email], ['phone', 'Telefon', 18, 'text', (f) => f.supplier.phone], ['accounts', 'Bankovni račun', 30, 'text', (f) => (f.supplier.accounts || []).map((a) => a.number).filter(Boolean).join('; ')],
  ['number', 'Broj fakture', 16, 'text', (f) => f.number], ['issueDate', 'Datum izdavanja', 13, 'date', (f) => f.issueDate], ['supplyDate', 'Datum prometa', 13, 'date', (f) => f.supplyDate], ['dueDate', 'Rok plaćanja', 13, 'date', (f) => f.dueDate],
  ['buyer', 'Primalac', 30, '', (f) => f.buyer.name], ['buyerIb', 'JIB / PIB primaoca', 17, 'text', (f) => f.buyer.ib], ['buyerPdv', 'PDV broj primaoca', 16, 'text', (f) => f.buyer.pdv], ['buyerAddress', 'Adresa primaoca', 34, '', (f) => f.buyer.address],
  ['currency', 'Valuta', 8, '', (f) => f.currency], ['subtotal', 'Osnovica', 14, 'money', (f) => f.subtotal], ['vatTotal', 'PDV', 12, 'money', (f) => f.vatTotal], ['total', 'Ukupno', 14, 'money', (f) => f.total],
  ['count', 'Broj stavki', 10, 'int', (f) => f.items.length], ['check', 'Provjera', 18, '', (f) => (f.warnings?.length ? `Za provjeru: ${f.warnings.length}` : 'U redu')], ['file', 'Naziv fajla', 30, '', (f) => f.file], ['added', 'Datum upisa', 13, 'date', (f, i, c) => c.today],
];
const S = [
  ['no', 'R. br. stavke', 8, 'int', (f, i) => i.no], ['code', 'Šifra', 12, 'text', (f, i) => i.code], ['desc', 'Opis robe ili usluge', 46, '', (f, i) => i.desc], ['qty', 'Količina', 11, 'num', (f, i) => i.qty], ['unit', 'Jedinica mjere', 10, '', (f, i) => i.unit], ['price', 'Cijena', 12, 'money', (f, i) => i.price],
  ['discount', 'Rabat %', 9, 'num', (f, i) => i.discount], ['base', 'Osnovica stavke', 14, 'money', (f, i) => i.base], ['vatRate', 'Stopa PDV %', 10, 'num', (f, i) => i.vatRate], ['vat', 'PDV stavke', 12, 'money', (f, i) => i.vat], ['itemTotal', 'Ukupno stavke', 14, 'money', (f, i) => i.total],
];
const make = (per) => ([k, title, width, kind, get]) => ({ k, title, width, kind, get, per });
export const FIELDS = [...F.map(make('faktura')), ...S.map(make('stavka'))];
export const field = (k) => FIELDS.find((f) => f.k === k) || null;
export const fieldsFor = (per) => (per === 'stavka' ? [...FIELDS.filter((f) => f.per === 'stavka'), ...FIELDS.filter((f) => f.per === 'faktura')] : FIELDS.filter((f) => f.per === 'faktura'));

const cols = (s) => s.split(' ').map((k) => ({ k, title: field(k).title }));
export const STARTERS = {
  faktura: () => ({ name: 'Fakture', per: 'faktura', cols: cols('rb name ib number issueDate dueDate subtotal vatTotal total currency accounts file') }),
  stavka: () => ({ name: 'Stavke', per: 'stavka', cols: cols('rb number name issueDate code desc qty unit price discount base vatRate vat itemTotal currency file') }),
};

// Redoslijed je bitan: uže pravilo prije šireg. Treći član: vrijedi samo u tabeli stavki (s) ili faktura (f).
const RULES = [
  ['added', /datum (upisa|unosa|knjizenja)|^upisano/], ['dueDate', /rok|dospijec|dospec|valuta placanja|platiti do|due/], ['supplyDate', /datum (prometa|isporuke|usluge)|promet/], ['issueDate', /datum|izdat|izdavanja|^date/],
  ['buyerIb', /(jib|pib|oib|^ib|identifik).*(kup|prim|narucioc|narucilac)/], ['buyerPdv', /pdv br.*(kup|prim|naruc)/], ['buyerAddress', /adresa.*(kup|prim|naruc)/], ['buyer', /kup(ac|ca)|primalac|primaoc|narucilac|narucioc|^buyer|customer/],
  ['number', /br(oj|\.)?\s*(fakt|rac|dok|ulazn)|^(faktura|racun|dokument)$|invoice (no|num)|^broj$|faktur[ae]? br|racuna? br/], ['pdv', /pdv\s*(br|id)|^pdv broj|poreski br|vat (no|num)/], ['mb', /maticni/],
  ['ib', /jib|pib|oib|^ib\b|identifik|id broj|poreski id/], ['accounts', /ziro|tekuci|bankovni|^racun za|iban|br.*racuna banke|uplatni/], ['email', /mail/], ['phone', /tel|mob|phone/],
  ['base', /bez pdv|osnovic|neto/, 's'], ['subtotal', /bez pdv|osnovic|neto|subtotal/, 'f'], ['itemTotal', /ukupno|iznos sa|sa pdv|total/, 's'], ['vatRate', /stopa|pdv\s*\(?%|%\s*pdv/, 's'], ['vat', /pdv|porez|vat/, 's'], ['base', /osnovic|bez pdv|neto|iznos|vrijednost|vrednost/, 's'],
  ['total', /ukupno|za (uplatu|placanje)|sa pdv|bruto|total|^iznos$|^iznos (fakt|rac)/, 'f'], ['subtotal', /osnovic|bez pdv|neto|subtotal/, 'f'], ['vatTotal', /pdv|porez|vat/, 'f'],
  ['no', /br\.? stavke|r\.? ?b\.? stavke/, 's'], ['code', /sifra|^kod$|code|sku/, 's'], ['desc', /opis|artik|roba|usluga|proizvod|naziv (robe|artik|usl|stavke)|description/, 's'], ['qty', /kolic|^kol\.?$|qty/, 's'], ['unit', /^j\.? ?m\.?$|jed.*mj|jed.*mer|^mjera|^unit/, 's'], ['price', /cijen|cen[ae]|price/, 's'], ['discount', /rabat|popust|discount/, 's'],
  ['name', /isporucil|dobavlj|prodavac|izdava(lac|telj|oc)|firma|supplier|vendor|partner|komitent|^naziv/], ['address', /adres/], ['currency', /valut|currency/], ['count', /broj stavki/], ['check', /provjer|provera|^status dok/], ['file', /fajl|datoteka|file/],
  ['rb', /^(r\.? ?b\.?r?\.?|rb|r\.? br\.?|red\.? ?br.*|redni broj|#|no\.?)$/], ['id', /^id$/],
];
const ITEMISH = /opis|artik|kolic|^kol\.?$|cijen|cen[ae]\b|jed.*mj|jed.*mer|^j\.? ?m\.?$|rabat/;
export const perOf = (titles) => (titles.map(norm).filter((t) => ITEMISH.test(t.trim())).length > 1 ? 'stavka' : 'faktura');
/** Naslovi postojeće tabele -> ključevi podataka ('' kad kolona nije prepoznata). Isti podatak ide samo jednom. */
export function guess(titles, per = perOf(titles)) {
  const used = new Set(); return titles.map((t) => { const n = norm(t).replace(/\s+/g, ' ').trim(); if (!n) return ''; const hit = RULES.find(([k, re, only]) => !used.has(k) && (!only || only === (per === 'stavka' ? 's' : 'f')) && re.test(n)); if (!hit) return ''; used.add(hit[0]); return hit[0]; });
}

/** Redovi jednog lista: niz nizova vrijednosti po kolonama. start: { rb, id } nastavak brojanja iz postojeće tabele. */
export function rowsFor(sheet, invoices, start = {}) {
  const out = []; let rb = start.rb || 0, id = start.id || 0; const today = start.today || new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  for (const f of invoices) { const c = { id: 'F-' + String(++id).padStart(3, '0'), today }; for (const it of sheet.per === 'stavka' ? f.items : [null]) { c.rb = ++rb; out.push(sheet.cols.map(({ k }) => { const q = field(k); if (!q || (q.per === 'stavka' && !it)) return null; const v = q.get(f, it, c); return v === '' || v === undefined ? null : v; })); } }
  return out;
}
