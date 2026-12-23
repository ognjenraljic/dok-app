// Normalizacija, brojevi i datumi. Bez DOM-a i bez node modula.

const CYR = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'dj', е: 'e', ж: 'z', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm',
  н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'dz', ш: 's',
};

/** Ćirilica u latinicu, mala slova, bez kvačica. */
export function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u0430-\u045f]/g, (ch) => CYR[ch] ?? ch)
    .replace(/đ/g, 'dj')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export const round2 = (n) => (n == null ? null : Math.round((n + Math.sign(n) * 1e-9) * 100) / 100);

const DIGITISH = { O: '0', o: '0', О: '0', о: '0', l: '1', I: '1', '|': '1', S: '5', B: '8' };

/** Ispravlja OCR zamjene samo u tokenima koji su pretežno cifre. */
export function fixDigits(token) {
  const digits = (token.match(/\d/g) || []).length;
  const odd = (token.match(/[OoОоlI|SB]/g) || []).length;
  if (!odd || digits < 2 || digits < odd * 2) return token;
  return token.replace(/[OoОоlI|SB]/g, (ch) => DIGITISH[ch]);
}

const NUM = /-?(?:\d{1,3}(?:[ .\u00a0]\d{3})+(?:,\d+)?(?!\d)|\d{1,3}(?:(?:,\d{3}){2,}(?:\.\d+)?|,\d{3}\.\d+)(?!\d)|\d+(?:[.,]\d+)?)/g;

export function parseNumber(str) {
  let s = String(str).replace(/[\s\u00a0]/g, '');
  const dot = s.lastIndexOf('.');
  const comma = s.lastIndexOf(',');
  if (dot >= 0 && comma >= 0) {
    s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (comma >= 0) {
    s = s.indexOf(',') === comma ? s.replace(',', '.') : s.replace(/,/g, '');
  } else if (dot >= 0) {
    if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Svi brojevi u tekstu, redom. */
export function numbersIn(text) {
  const clean = String(text).split(/\s+/).map(fixDigits).join(' ');
  return (clean.match(NUM) || []).map(parseNumber).filter((n) => n != null);
}

/** Da li je ćelija "samo broj" (uz valutu ili %). */
export function isNumericText(text) {
  const t = String(text).split(/\s+/).map(fixDigits).join(' ');
  const rest = norm(t).replace(NUM, '').replace(/km|bam|rsd|din\.?|eur|usd|chf|€|\$|%|[\s.,:-]/g, '');
  return /\d/.test(t) && rest === '';
}

const MONTHS = [
  [/^(januar|jan|sijec)/, 1], [/^(februar|feb|veljac)/, 2], [/^(mart|mar|ozuj)/, 3], [/^(april|apr|travanj|travnj)/, 4],
  [/^(maj|svib)/, 5], [/^(juni|jun|lipanj|lipnj)/, 6], [/^(juli|jul|srpanj|srpnj)/, 7], [/^(avgust|august|avg|aug|kolovoz)/, 8],
  [/^(septemb|sept|sep|rujan|rujn)/, 9], [/^(oktob|okt|listopad)/, 10], [/^(novemb|nov|studen)/, 11], [/^(decemb|dec|prosin)/, 12],
];

const iso = (y, m, d) => {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  if (t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d || y < 1990 || y > 2100) return null;
  return t.toISOString().slice(0, 10);
};

/** Datumi u normalizovanom tekstu: [{date, at}] */
export function findDates(n) {
  const out = [];
  const re = /(?<![\d./-])(?:(\d{4})-(\d{2})-(\d{2})|(\d{1,2})\s?([./-])\s?(\d{1,2})\s?\5\s?(\d{4}|\d{2})|(\d{1,2})\.?\s+([a-z]{3,10})\s+(\d{4}))(?![\d/-])/g;
  let m;
  while ((m = re.exec(n))) {
    let date = null;
    if (m[1]) date = iso(+m[1], +m[2], +m[3]);
    else if (m[4]) date = iso(+m[7], +m[6], +m[4]);
    else {
      const month = MONTHS.find(([r]) => r.test(m[9]));
      if (month) date = iso(+m[10], month[1], +m[8]);
    }
    if (date) out.push({ date, at: m.index, end: m.index + m[0].length });
  }
  return out;
}

export const fmt = (n) =>
  n == null ? '' : n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?=,))/g, '.');
