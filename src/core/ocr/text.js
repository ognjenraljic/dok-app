// Pravila za naša slova: slova istog oblika iz drugog pisma vrati u pismo riječi.
const L2C = { A: 'А', B: 'В', E: 'Е', K: 'К', M: 'М', H: 'Н', O: 'О', P: 'Р', C: 'С', T: 'Т', X: 'Х', J: 'Ј', S: 'Ѕ', a: 'а', e: 'е', o: 'о', p: 'р', c: 'с', x: 'х', j: 'ј', y: 'у' };
delete L2C.S; const C2L = Object.fromEntries(Object.entries(L2C).map(([a, b]) => [b, a]));
const CYR = /[\u0400-\u04FF]/, LAT = /[A-Za-zÀ-ž]/;
export const scriptOf = (s) => { let c = 0, l = 0; for (const ch of s) { if (CYR.test(ch)) c++; else if (LAT.test(ch)) l++; } return { c, l }; };
export function fixWord(t, page) {
  t = t.normalize('NFC').replace(/^([РрPpRr])\.?6\.$/, (m, a) => (page === 'cyr' ? 'Р.б.' : m)).replace(/[“”„]/g, (q) => q).replace(/^[РP]\.?[б6][рp]\.?$/, 'Р.бр.').replace(/(\p{Script=Cyrillic})6(?=\p{Script=Cyrillic})/gu, '$1б').replace(/ĳ/g, 'ij').replace(/(\p{Ll}{2}),(\p{Ll}{2})/gu, '$1, $2').replace(/(\p{Lu}{3}),(\p{Lu}{3})/gu, '$1, $2').replace(/^%[oо0]$/, '%').replace(/^(\d+)%[oо0]$/, '$1%').replace(/^(\d{1,3}(?:\.\d{3})*)[;jJ](\d\d)$/, '$1,$2').replace(/^([dд])\.[0oо]\.[0oо]([.,]*)$/i, (m, a, z) => (/д/i.test(a) ? 'д.о.о' : 'd.o.o') + (z || '.')).replace(/^([dд])\.([dд])[.,]?$/i, '$1.$2.').replace(/^-{2,}(?=\d)/, '');
  if (/@|:\/\/|www\./i.test(t)) return [...t].map((ch) => C2L[ch] || ch).join('');
  const { c, l } = scriptOf(t); if (!c || !l) { // cijela riječ od dvosmislenih slova prati stranu (npr. КМ, МЈ)
    if (page === 'cyr' && l && [...t].every((ch) => !LAT.test(ch) || L2C[ch])) return [...t].map((ch) => L2C[ch] || ch).join('');
    if (page === 'lat' && c && [...t].every((ch) => !CYR.test(ch) || C2L[ch])) return [...t].map((ch) => C2L[ch] || ch).join('');
    return t;
  }
  const map = c >= l ? L2C : C2L; return [...t].map((ch) => map[ch] || ch).join('');
}
// Šifre iste kolone imaju isti oblik: 51002 među S1001 i S1003 je pogrešno pročitano S. Vraća ispravljenu listu.
export function sameShape(codes) {
  const out = [...codes], has = codes.filter(Boolean); if (has.length < 3) return out;
  if (has.filter((c) => /^\p{Lu}+\d/u.test(c)).length > 0.6 * has.length) out.forEach((c, i) => { if (c && /^\p{Ll}\d+$/u.test(c)) out[i] = c.toUpperCase(); });
  for (const [letter, digit] of [['S', '5'], ['B', '8'], ['O', '0'], ['I', '1'], ['Z', '2']]) {
    const good = new Set(has.filter((c) => new RegExp('^' + letter + '\\d{2,}$').test(c)).map((c) => c.length)); if (!good.size || has.filter((c) => c[0] === letter).length < 0.4 * has.length) continue;
    out.forEach((c, i) => { if (!c) return; c = out[i]; const f = c.replace(new RegExp('^' + letter + letter.toLowerCase() + '(?=\\d)'), letter); out[i] = f[0] === digit && good.has(f.length) && /^\d+$/.test(f) ? letter + f.slice(1) : f; });
  }
  return out;
}
// Znak @ se na skenu često pročita kao (da, (d, ©... Vrati ga samo kad ostatak izgleda kao mejl.
export function asEmail(t) { const l = [...t].map((ch) => C2L[ch] || ch).join('').replace(/^[(,;:]+|[,;:)]+$/g, ''); if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(l)) return l; const m = /^([A-Za-z0-9][\w.+-]{1,}?)(?:\([dQGO0a@]\)|\(da(?=[a-z]{3})|\(d|[dGQO0]?\)|(?<=[a-z0-9])[GQ](?=[a-z])|\(a\)?|\(Q|\(0|©|®|€)([\w-]{2,}(?:\.[\w-]+)*\.[a-z]{2,8})$/.exec(l); return m ? m[1] + '@' + m[2] : null; }
export const cyrToLat = (s) => { const m = { А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Ђ: 'Đ', Е: 'E', Ж: 'Ž', З: 'Z', И: 'I', Ј: 'J', К: 'K', Л: 'L', Љ: 'Lj', М: 'M', Н: 'N', Њ: 'Nj', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T', Ћ: 'Ć', У: 'U', Ф: 'F', Х: 'H', Ц: 'C', Ч: 'Č', Џ: 'Dž', Ш: 'Š' };
  return s.replace(/[\u0400-\u04FF]/g, (ch, i) => { const up = ch.toUpperCase(), r = m[up]; if (!r) return ch; if (ch !== up) return r.toLowerCase(); const n = s[i + 1], p = s[i - 1]; return r.length > 1 && ((n && CYR.test(n) && n === n.toUpperCase()) || (!n && p && p === p.toUpperCase() && CYR.test(p))) ? r.toUpperCase() : r; }); };
