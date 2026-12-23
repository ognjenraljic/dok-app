// Isporučilac, primalac, identifikacioni brojevi, računi i kontakt.
import { norm, fixDigits } from './text.js';
import { validAccount } from './checks.js';
import { TOTALS_RE } from './items.js';

const SUPPLIER_RE = /^(prodavac|prodavalac|isporucilac|isporucitelj|isporucioc|dobavljac|izdavalac|izdavatelj|izdavac|izvrsilac|pruzalac usluge?|seller|supplier|from|od(?=\s*:))(?![a-z])\s*(?:\/\s*[a-z]+)?\s*:?\s*/;
const BUYER_RE = /^(kupac|primalac(?! uplate)|primatelj(?! uplate)|primaoc|narucilac|narucitelj|narucioc|klijent|korisnik usluge?|platilac|bill to|buyer|customer|kome(?=\s*:|$)|za(?=\s*:|$))(?![a-z])\s*(?:\/\s*[a-z]+)?\s*:?\s*/;

const LEGAL = /(^|[\s,"'])(d\.?\s?o\.?\s?o\.?|j\.d\.o\.o\.?|d\.?\s?d\.|a\.?\s?d\.|s\.\s?p\.|o\.d\.|szr|str|sur|s\.z\.r\.?|obrt|preduzetnik|poduzetnik)(?![a-z])|(\bpr\b)|(\sod$)/;
const ID_LABEL = /^(jib|id\b|id broj|ib\b|pib|oib|pdv|mb\b|mbs\b|maticni|identifikacioni|poreski|porezni|vat)/;
const CONTACT = /@|www\.|^(tel|telefon|mob|fax|faks|e-?mail|e-?posta|web|phone|kontakt)\b/;
const BANK = /(ziro|tekuci|transakcij|bankovni|devizni)\s*(ra)?cun|iban|\bbank|banka/;
const STOP = /^(faktura|racun|predracun|profaktura|invoice|otpremnica|datum|rok |broj|br\.|valuta|mjesto|mesto|nacin|napomena|strana|stranica|fiskalni|paritet|predmet)/;

const titleLine = (n) => STOP.test(n);

export function findLabel(layouts, re) {
  for (const layout of layouts) {
    for (const line of layout.lines) {
      for (const seg of line.segs) {
        const m = seg.n.match(re);
        if (m) return { layout, line, seg, rest: m[0].length };
      }
    }
  }
  return null;
}

/** Ostatak ćelije poslije labele, u izvornom pismu. */
function afterLabel(seg, len) {
  let used = 0;
  let i = 0;
  while (i < seg.words.length && used < len) used += norm(seg.words[i++].t).length + 1;
  return seg.words.slice(i);
}

const wordsSeg = (words, line) => ({
  words,
  line,
  text: words.map((w) => w.t).join(' '),
  n: norm(words.map((w) => w.t).join(' ')),
  x0: words[0].x0,
});

/** Blok ispod labele, u njenoj koloni. */
function labelledBlock(found, otherX, tableStart) {
  const { layout, line, seg, rest } = found;
  const { lines, h } = layout;
  const out = [];
  const left = seg.x0 - 2 * h;
  const right = otherX != null && otherX > seg.x0 + 4 * h ? otherX - h : Infinity;
  const inline = afterLabel(seg, rest);
  if (inline.length) out.push(wordsSeg(inline, line));
  else {
    const side = line.segs.find((s) => s.x0 > seg.x1 && s.x0 < Math.min(right, seg.x1 + 8 * h) && !SUPPLIER_RE.test(s.n) && !BUYER_RE.test(s.n));
    if (side) out.push(side);
  }
  let lastY = line.y;
  const limit = tableStart.get(layout.index) ?? lines.length;
  for (let i = line.i + 1; i < limit && out.length < 9; i++) {
    const l = lines[i];
    const mine = l.segs.filter((s) => s.x0 >= left && s.x0 < right && s.x0 < seg.x0 + 18 * h);
    if (!mine.length) continue;
    if (l.y - lastY > 2.6 * h) break;
    const s = mine[0];
    if (SUPPLIER_RE.test(s.n) || BUYER_RE.test(s.n) || titleLine(s.n) || (TOTALS_RE.test(s.n) && !/^pdv (broj|br|id)|^pdv\s*:?\s*(hr)?\d{8}/.test(s.n))) break;
    out.push(mine.length > 1 ? wordsSeg(mine.flatMap((m) => m.words), l) : s);
    lastY = l.y;
  }
  return out;
}

/** Bez labele: kolona na vrhu prve strane sa nazivom firme. */
function headerBlock(layout, taken, tableStart) {
  const { lines, h } = layout;
  const limit = tableStart.get(layout.index) ?? Math.ceil(lines.length / 2);
  const free = lines.slice(0, limit).flatMap((l) => l.segs).filter((s) => !s.words.some((w) => taken.has(w)));
  const usable = free.filter((s) => !titleLine(s.n) && !BUYER_RE.test(s.n));
  const anchor = usable.find((s) => LEGAL.test(s.n)) || usable[0];
  if (!anchor) return [];
  const out = [anchor];
  let lastY = anchor.line.y;
  for (const s of usable) {
    if (s.line.y <= lastY || Math.abs(s.x0 - anchor.x0) > 4 * h && Math.abs(s.x1 - anchor.x1) > 2 * h) continue;
    if (s.line.y - lastY > 2.8 * h) break;
    out.push(s);
    lastY = s.line.y;
  }
  return out;
}

const digitsAfter = (n, labelRe) => {
  const re = new RegExp(`(?:^|[^a-z])(?:${labelRe})(?![a-z])\\.?\\s*(?:broj|br\\.?)?\\s*[:.]?\\s*((?:[a-z]{2})?[0-9oli|sb][0-9oli|sb/-]{5,})`, 'i');
  return n.match(re)?.[1] ?? null;
};

/** Cifre iz tokena, uz OCR ispravke, samo ako dužina odgovara. */
function digitsOf(token, lengths) {
  if (!token) return null;
  const fixed = token.replace(/^[a-z]{2}(?=\d)/i, '').replace(/[o]/gi, '0').replace(/[li|]/gi, '1').replace(/s/gi, '5').replace(/b/gi, '8').replace(/\D/g, '');
  return lengths.includes(fixed.length) ? fixed : fixed.length >= 8 ? fixed : null;
}

function readAccounts(seg) {
  const text = seg.text.split(/\s+/).map(fixDigits).join(' ');
  const re = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?\d{1,3})?\b|(?<![\d/-])(?:\d{3}-\d{1,13}-\d{2}|\d{3}-\d{3}-\d{8}-\d{2}|\d{16}|\d{18})(?![\d/-])/g;
  const out = [];
  let m;
  let from = 0;
  while ((m = re.exec(text))) {
    const before = text.slice(from, m.index);
    const bank = before
      .replace(/(жиро|žiro|ziro|текући|tekući|transakcijski|трансакцијски|bankovni|devizni)?\s*(рачун|račun|racun)(\s*(бр|br)\.?)?/gi, '')
      .replace(/\b(IBAN|ИБАН)\b/gi, '')
      .replace(/(^[\s:,;|/-]+|[\s:,;|/-]+$)/g, '')
      .replace(/\s+(kod|код)$/i, '');
    from = m.index + m[0].length;
    out.push({ bank: /bank|banka|банк|d\.d|a\.d|а\.д/i.test(bank) ? bank : null, number: m[0], valid: validAccount(m[0]) });
  }
  return out;
}

export function emptyParty(supplier) {
  const p = { name: null, address: null, ib: null, pdv: null, email: null, phone: null };
  return supplier ? { ...p, mb: null, accounts: [], web: null } : p;
}

function fillParty(party, block, prefix, mark) {
  const nameSeg =
    block.slice(0, 3).find((s) => LEGAL.test(s.n)) ||
    block.find((s) => !ID_LABEL.test(s.n) && !CONTACT.test(s.n) && !BANK.test(s.n) && /[a-z]{3}/.test(s.n));
  if (nameSeg) {
    party.name = nameSeg.text.replace(/[,;:]+$/, '');
    mark(`${prefix}.name`, nameSeg, LEGAL.test(nameSeg.n) ? 1 : 0.8);
  }
  const address = [];
  for (const s of block) {
    if (s === nameSeg || ID_LABEL.test(s.n) || CONTACT.test(s.n) || BANK.test(s.n)) continue;
    if (address.length < 2 && /\d|ulica|^ul\.|trg |bb\b/.test(s.n) && /[a-z]{2}/.test(s.n) && !/\d{8,}/.test(s.n)) {
      address.push(s.text.replace(/^(adresa|адреса|sjediste|сједиште)\s*:\s*/i, '').replace(/[,;]+$/, ''));
      mark(`${prefix}.address`, s, 0.8);
    }
  }
  party.address = address.join(', ') || null;
}

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

function fillIds(party, segs, prefix, mark) {
  const set = (key, value, seg, conf = 1) => {
    if (value == null || party[key] != null) return;
    party[key] = value;
    mark(`${prefix}.${key}`, seg, conf);
  };
  for (const s of segs) {
    set('ib', digitsOf(digitsAfter(s.n, 'jib|jib/pib|id|id broj|ib|pib|oib|identifikacioni broj|identifikacijski broj|poreski broj|porezni broj'), [8, 9, 11, 13]), s);
    const me = s.n.match(/pdv[^0-9]{0,8}(3[01]\/\d{2}-\d{4,6}-\d)/);
    if (me) set('pdv', me[1], s);
    const hr = s.n.match(/(?:pdv|vat)\s*(?:id|identifikacijski broj|broj|br\.?)?\s*:?\s*(hr\d{11})/);
    if (hr) set('pdv', hr[1].toUpperCase(), s);
    set('pdv', digitsOf(digitsAfter(s.n, 'pdv broj|pdv br\\.?|pdv id|pdv|vat id|vat no\\.?'), [9, 11, 12]), s);
    if ('mb' in party) set('mb', digitsOf(digitsAfter(s.n, 'mb|mbs|maticni broj|mat\\. br\\.?'), [8, 13]), s);
    const email = s.text.match(EMAIL);
    if (email) set('email', email[0], s);
    const phone = s.text.match(/(?:\b(?:tel|telefon|mob|mobitel|phone|kontakt)\b|(?<![а-я])(?:тел|телефон|моб)(?![а-я]))\.?(?:\s*\/\s*fax)?\s*[:.]?\s*(\+?[\d(][\d\s()/.-]{5,}\d)/i);
    if (phone) set('phone', phone[1].trim(), s);
    if ('web' in party) {
      const web = s.text.match(/www\.[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
      if (web) set('web', web[0], s);
    }
  }
}

export function readParties(inv, layouts, tableStart, mark) {
  const s = findLabel(layouts, SUPPLIER_RE);
  const b = findLabel(layouts, BUYER_RE);
  const sameLayout = s && b && s.layout === b.layout;
  const buyerBlock = b ? labelledBlock(b, sameLayout ? s.seg.x0 : null, tableStart) : [];
  let supplierBlock = s ? labelledBlock(s, sameLayout ? b.seg.x0 : null, tableStart) : [];
  const taken = new Set(buyerBlock.flatMap((x) => x.words));
  if (b) b.seg.words.forEach((w) => taken.add(w));
  if (!supplierBlock.length) supplierBlock = headerBlock(layouts[0], taken, tableStart);
  fillParty(inv.supplier, supplierBlock, 'supplier', mark);
  fillParty(inv.buyer, buyerBlock, 'buyer', mark);
  fillIds(inv.buyer, buyerBlock, 'buyer', mark);
  fillIds(inv.supplier, supplierBlock, 'supplier', mark);
  // zaglavlje i podnožje: sve što ne pripada kupcu
  supplierBlock.forEach((x) => x.words.forEach((w) => taken.add(w)));
  const rest = layouts
    .flatMap((l) => l.lines.flatMap((line) => line.segs))
    .filter((x) => !x.words.some((w) => taken.has(w)));
  const keep = { ib: inv.supplier.ib, pdv: inv.supplier.pdv };
  fillIds(inv.supplier, rest, 'supplier', mark);
  if (keep.ib && inv.supplier.pdv === keep.ib && !keep.pdv) inv.supplier.pdv = null;
  const lines = layouts.flatMap((l) => l.lines);
  const buyerWords = new Set(buyerBlock.flatMap((x) => x.words));
  for (const line of lines) {
    const words = line.words.filter((w) => !buyerWords.has(w));
    if (!words.length) continue;
    const seg = wordsSeg(words, line);
    for (const acc of readAccounts(seg)) {
      if (inv.supplier.accounts.some((a) => a.number === acc.number)) continue;
      mark(`supplier.accounts.${inv.supplier.accounts.length}.number`, seg, acc.valid ? 1 : 0.6);
      inv.supplier.accounts.push(acc);
    }
  }
}
