// Tekst sa pogrešnom kodnom stranom: na ekranu piše „Član", a u fajlu „Èlan" ili „^lan".
// Kod PDF-a tada vjerujemo slici, ne tekstu. Word nema sliku, pa se slova vraćaju po tabeli.
const CP = { È: 'Č', è: 'č', Æ: 'Ć', æ: 'ć', Ð: 'Đ', ð: 'đ' };
const YU = { '^': 'Č', '~': 'č', ']': 'Ć', '}': 'ć', '\\': 'Đ', '|': 'đ', '[': 'Š', '{': 'š', '@': 'Ž', '`': 'ž' };
const CYR = { '^': 'Ч', '~': 'ч', ']': 'Ћ', '}': 'ћ', '\\': 'Ђ', '|': 'ђ', '[': 'Ш', '{': 'ш', '@': 'Ж', '`': 'ж', Q: 'Љ', q: 'љ', W: 'Њ', w: 'њ', X: 'Џ', x: 'џ', A: 'А', B: 'Б', V: 'В', G: 'Г', D: 'Д', E: 'Е', Z: 'З', I: 'И', J: 'Ј', K: 'К', L: 'Л', M: 'М', N: 'Н', O: 'О', P: 'П', R: 'Р', S: 'С', T: 'Т', U: 'У', F: 'Ф', H: 'Х', C: 'Ц', a: 'а', b: 'б', v: 'в', g: 'г', d: 'д', e: 'е', z: 'з', i: 'и', j: 'ј', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', t: 'т', u: 'у', f: 'ф', h: 'х', c: 'ц' };
const address = (w) => /@[\w-]+\.|:\/\/|^www\.|^[A-Za-z]:\\/.test(w); // mejl, link i putanja nisu pokvarena slova
const letters = (w) => w.match(/\p{L}/gu)?.length || 0;

/** Vraća 'cp1250', 'yuscii', 'yucir', 'smece' ili null. */
export function wrongCodes(list) {
  const W = list.filter((w) => w && !address(w)), n = W.length; if (n < 6) return null; const all = W.join(' '), count = (re) => all.match(re)?.length || 0, many = Math.max(2, n * 0.01);
  if (count(/[\uFFFD\uE000-\uF8FF\u0000-\u0008\u000E-\u001F]/g) > 0.03 * all.length || count(/Ä[\u0080-\u00BF‡‘]|Å[¡¾½\u00A0]|Ð[\u0090-\u00BF]Ñ/g) >= many) return 'smece';
  const yu = W.filter((w) => /\p{L}[~^{}|`\]\\[]+\p{L}/u.test(w) || /^[[{^\\~|`][a-zčćšž]{3}/.test(w)).length; if (yu >= Math.max(3, n * 0.02)) return W.filter((w) => /[qwx]/i.test(w) && letters(w) > 2).length >= n * 0.03 ? 'yucir' : 'yuscii';
  const cp = count(/[ÈèÆæÐð]/g), good = count(/[ČčĆćĐđ]/g); if (cp >= many && cp > 3 * good && /[ÆæÐðŠšŽž]/.test(all) && !/[åøÅØœêàùçÞþ]/.test(all)) return 'cp1250';
  // pomjerena slova: u našim jezicima je svako drugo ili treće slovo samoglasnik, a tu ih skoro nema
  const L = W.filter((w) => !/\d/.test(w)).join('').normalize('NFD').replace(/[^\p{L}]/gu, ''); if (L.length > 80 && (L.match(/[aeiouyаеиоуыяюэ]/gi)?.length || 0) / L.length < 0.27) return 'smece';
  return n >= 20 && W.filter((w) => letters(w) > 0).length < 0.15 * n && count(/[^\p{L}\p{N}\s.,:;%/()€$-]/gu) > 0.35 * all.length ? 'smece' : null;
}

/** Vrati naša slova u jednoj riječi. */
export function mendCodes(w, kind) {
  if (address(w) || !letters(w)) return w; if (kind === 'cp1250') return w.replace(/[ÈèÆæÐð]/g, (c) => CP[c]);
  const map = kind === 'yuscii' ? YU : kind === 'yucir' ? CYR : null; return map ? [...w].map((c) => map[c] ?? c).join('') : w;
}
