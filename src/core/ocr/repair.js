// Ispravke pročitanih riječi prema mastilu na papiru. Svaka gleda samo sliku i kutiju riječi.
const LET = /\p{L}/u, NUM = /\p{N}/u, alnum = (t) => /[\p{L}\p{N}%€]/u.test(t);
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1] || 0; };

/** Grupe kolona sa mastilom u pravougaoniku: [[x0, x1), ...] */
export function glyphs(p, x0, x1, y0, y1, min = 2) {
  const out = []; x0 = Math.max(0, x0); x1 = Math.min(p.w, x1); y0 = Math.max(0, y0); y1 = Math.min(p.h, y1); let a = -1;
  for (let x = x0; x <= x1; x++) { let n = 0; if (x < x1) for (let y = y0; y < y1 && n < min; y++) n += p.bin[y * p.w + x]; if (n >= min) { if (a < 0) a = x; } else if (a >= 0) { out.push([a, x]); a = -1; } }
  return out;
}

const fold = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const joinClose = (g, d) => g.reduce((o, q) => { const l = o.at(-1); if (l && q[0] - l[1] <= d) l[1] = q[1]; else o.push([...q]); return o; }, []);

/** „3m", „Servisi", „Datumračuna:" kad na papiru stoji pravi razmak. read(x0, x1) čita dio riječi. Vraća [lijevo, desno] ili null. */
export async function splitGap(p, w, read) {
  const ch = [...w.t], h = w.y1 - w.y0; if (ch.length < 2 || h < 14 || h > 70 || /[@/\\]/.test(w.t) || !LET.test(w.t)) return null;
  const tall = ([a, b]) => { let n = 0; for (let y = w.y0; y < w.y1; y++) for (let x = a; x < b; x++) if (p.bin[y * p.w + x]) { n++; break; } return n; };
  const g = glyphs(p, w.x0 - 1, w.x1 + 1, w.y0, w.y1).filter((q) => q[1] - q[0] > 2 && tall(q) > 0.1 * h); if (g.length < 2) return null;
  const gaps = g.slice(1).map((q, i) => q[0] - g[i][1]), max = Math.max(...gaps), k = gaps.indexOf(max), second = Math.max(0, ...gaps.filter((_, i) => i !== k)), exact = g.length === ch.length;
  if (max < (gaps.length < 3 ? 0.36 : 0.3) * h || max < 2 * second) return null; if (tall(g[k]) < 0.4 * h || tall(g[k + 1]) < 0.4 * h) return null; // iza zareza i tačke razmak je uvijek veći
  const y = (from, to) => { let y0 = w.y1, y1 = w.y0; for (let r = w.y0; r < w.y1; r++) for (let x = from; x < to; x++) if (p.bin[r * p.w + x]) { y0 = Math.min(y0, r); y1 = r + 1; break; } return { y0, y1 }; };
  const make = (a, b, cb) => [{ ...w, t: a, x1: g[k][1], ...y(w.x0, g[k][1]) }, { ...w, t: b, x0: g[k + 1][0], ...y(g[k + 1][0], w.x1), ...(cb ? { c: cb } : {}) }], digits = (a, b) => !LET.test(a) && !LET.test(b);
  if (exact) return digits(ch[k], ch[k + 1]) || /[^\p{L}\p{N}]/u.test(ch[k] + ch[k + 1]) ? null : make(ch.slice(0, k + 1).join(''), ch.slice(k + 1).join(''));
  const [L, R] = [await read(w.x0, g[k][1]), await read(g[k + 1][0], w.x1)], l = fold(L.t), r = fold(R.t), all = fold(w.t); if (!l) return null;
  if (l + r === all) { let n = 0, i = 0; while (n < l.length) n += fold(ch[i++]).length; return make(ch.slice(0, i).join(''), ch.slice(i).join('')); }
  // Usamljeno slovo je presitno da se čita samo: na papiru je jedno, a u riječi mu nedostaje baš jedno.
  if (!r || r.length > 1) { const last = ch.length - 1; if (k + 1 === g.length - 1 && l && l + fold(ch[last]) === all) return make(ch.slice(0, last).join(''), ch[last]); }
  if (!r) return null; if (l === all && R.c >= 60) return make(w.t, R.t, Math.min(R.c, 80)); if (r === all && L.c >= 60) { const o = make(L.t, w.t); o[0].c = Math.min(L.c, 80); return o; }
  return null;
}

const ALONE = /^[aiuoksаиуокс]$/; // veznici i prijedlozi stoje sami i kad je razmak uzak
/** „osa m": dvije riječi između kojih na papiru nema razmaka kakav ima ostatak reda. */
export function joinSplit(words) {
  for (const ln of new Set(words.map((w) => w.ln))) { const L = words.filter((w) => w.ln === ln).sort((a, b) => a.x0 - b.x0), sp = med(L.slice(1).map((w, i) => w.x0 - L[i].x1).filter((g) => g > 0)); if (L.length < 5) continue;
    for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i], d = b.x0 - a.x1; if (d >= 0 && d < 0.45 * sp && d < 0.34 * Math.max(a.y1 - a.y0, b.y1 - b.y0) && /\p{Ll}$/u.test(a.t) && /^\p{Ll}/u.test(b.t) && Math.min(a.t.length, b.t.length) < 2 && !ALONE.test(a.t) && !ALONE.test(b.t)) { Object.assign(a, { t: a.t + b.t, c: Math.min(a.c, b.c, 80), x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }); words.splice(words.indexOf(b), 1); L.splice(i--, 1); } } }
  return words;
}

/** „Džep -uređaji", „ČI -07": razmak pored crtice ostaje samo kad ga ima i na papiru. */
export function joinHyphen(p, words) {
  const blank = (a, b, h) => { let run = 0, most = 0; for (let x = a.x1 - 2; x < b.x0 + 0.35 * h; x++) { let ink = 0; for (let y = Math.max(0, a.y0); y < Math.min(p.h, Math.max(a.y1, b.y1)); y++) if (p.bin[y * p.w + x]) { ink = 1; break; } run = ink ? 0 : run + 1; most = Math.max(most, run); } return most; };
  for (const ln of new Set(words.map((w) => w.ln))) { const L = words.filter((w) => w.ln === ln).sort((a, b) => a.x0 - b.x0);
    for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i], h = Math.max(a.y1 - a.y0, b.y1 - b.y0); if (!((/[\p{L}\p{N}]$/u.test(a.t) && /^-[\p{L}\p{N}]/u.test(b.t)) || (/[\p{L}\p{N}]-$/u.test(a.t) && /^[\p{L}\p{N}]/u.test(b.t))) || b.x0 - a.x1 > 0.8 * h || blank(a, b, h) > 0.17 * h) continue; Object.assign(a, { t: a.t + b.t, c: Math.min(a.c, b.c), x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }); words.splice(words.indexOf(b), 1); L.splice(i--, 1); } }
  return words;
}

/** Kurzivno „т" u našem pismu izgleda kao „ш" sa crticom iznad. Vraća ispravljen tekst. */
export function italicT(p, w) {
  const ch = [...w.t]; if (!ch.includes('ш') || !/^[\p{Script=Cyrillic}.,;:]+$/u.test(w.t)) return w.t;
  const h = w.y1 - w.y0, bars = []; // vodoravni potez iznad malih slova, sa bjelinom ispod sebe
  const run = (y, x) => { let n = 0; while (x + n < w.x1 + 4 && (p.bin[y * p.w + x + n] || p.bin[y * p.w + x + n + 1])) n++; return n; };
  // crtica slova „е“ ima luk iznad sebe, a krov slova „п“ i „т“ stoji na najviše dva stuba
  const topmost = (x, n, y) => { let ink = 0; for (let i = Math.round(0.2 * n); i < 0.8 * n; i++) for (let r = Math.max(0, w.y0 - 2); r < y - 1; r++) if (p.bin[r * p.w + x + i]) { ink++; break; } return ink < 0.15 * n; };
  const stems = (x, n, y) => { let best = 0; for (const f of [0.25, 0.35, 0.45]) { const r = Math.min(p.h - 1, Math.round(y + f * h)); let k = 0, on = 0; for (let q = Math.round(x - 0.25 * n); q < x + 1.25 * n; q++) { const v = p.bin[r * p.w + q]; if (v && !on) k++; on = v; } best = Math.max(best, k); } return best; };
  for (let y = Math.max(1, w.y0 - 2); y < w.y0 + 0.5 * h; y++) for (let x = w.x0; x < w.x1; x++) { const n = run(y, x); if (n < 0.42 * h) { x += n; continue; }
    let under = 0; for (let i = 0; i < n; i++) { let white = 0; for (let d = 2; d <= 7; d++) if (!p.bin[(y + d) * p.w + x + i]) white++; if (white >= 3) under++; }
    if (under > 0.6 * n && topmost(x, n, y) && stems(x, n, y) > 2 && !bars.some((b) => Math.min(b[1], x + n) - Math.max(b[0], x) > 0)) bars.push([x, x + n]); x += n; }
  if (!bars.length) return w.t;
  const wide = ch.map((c) => (/[шщжмфюШМЖЂ]/.test(c) ? 1.5 : /[.,;:јіЈ]/.test(c) ? 0.5 : 1)), sum = wide.reduce((a, b) => a + b, 0); let pos = w.x0;
  ch.forEach((c, i) => { const l = (w.x1 - w.x0) * wide[i] / sum, m = pos + l / 2; pos += l; if (c === 'ш' && bars.some((b) => Math.abs((b[0] + b[1]) / 2 - m) < 0.75 * l)) ch[i] = 'т'; });
  return ch.join('');
}

/** „Ш." i „П." koje su gore i dole isti su rimski broj: Ш ima podnožje samo dole, П krov samo gore. */
export function roman(p, w) {
  const m = /^([ШП])(\.?)$/.exec(w.t); if (!m) return null; const g = glyphs(p, w.x0 - 2, w.x1 + 2, w.y0, w.y1); if (!g.length) return null;
  const x0 = g[0][0], x1 = (m[2] && g.length > 1 ? g.at(-2) : g.at(-1))[1]; let y0 = w.y1, y1 = w.y0; for (let y = w.y0; y < w.y1; y++) { let n = 0; for (let x = x0; x < x1; x++) n += p.bin[y * p.w + x]; if (n > 0.12 * (x1 - x0)) { y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); } }
  const h = y1 - y0, W = x1 - x0; if (h < 14 || W < 8) return null; const longest = (a, b) => { let best = 0; for (let y = Math.round(a); y < b; y++) { let r = 0; for (let x = x0; x < x1; x++) { r = p.bin[y * p.w + x] ? r + 1 : 0; best = Math.max(best, r); } } return best / W; };
  const top = longest(y0, y0 + 0.16 * h), low = longest(y1 - 0.16 * h, y1); if (Math.abs(top - low) > 0.3) return null; const counts = [0.35, 0.5, 0.65].map((f) => { const y = Math.round(y0 + f * h); let n = 0, on = 0; for (let x = x0; x < x1; x++) { const v = p.bin[y * p.w + x]; if (v && !on) n++; on = v; } return n; });
  const want = m[1] === 'Ш' ? 3 : 2; return counts.every((n) => n === want) ? 'I'.repeat(want) + m[2] : null;
}

/** Sitna nesigurna interpunkcija koja ne stoji na redu, i zalutalo slovo bez susjeda, su mrlje. */
export function dropSpecks(words) {
  const mid = med(words.filter((w) => w.t.length > 2 && alnum(w.t)).map((w) => w.y1 - w.y0)), hOf = (w) => w.y1 - w.y0;
  return words.filter((w) => {
    if (/^[.,;:'`‘’·*"]+$/.test(w.t)) { if (w.c < 62) return false; const n = words.filter((o) => o !== w && alnum(o.t) && Math.min(o.y1, w.y1) - Math.max(o.y0, w.y0) > -4).sort((a, b) => Math.max(a.x0 - w.x1, w.x0 - a.x1) - Math.max(b.x0 - w.x1, w.x0 - b.x1))[0]; return !(n && w.c < 80 && /^[.,]$/.test(w.t) && (n.base ?? n.y1) - w.y1 > 0.3 * hOf(n)); }
    if (/^\p{L}$/u.test(w.t) && w.c < 85 && hOf(w) < 0.8 * mid && !words.some((o) => o !== w && Math.min(o.y1, w.y1) - Math.max(o.y0, w.y0) > 0.3 * hOf(w) && Math.max(o.x0 - w.x1, w.x0 - o.x1) < 3 * mid)) return false;
    return true;
  });
}

/** Tačka na kraju riječi koje na papiru nema. */
export function falseDot(p, w) {
  if (w.c >= 78 || !/\p{L}{3}\.$/u.test(w.t)) return w.t; const g = glyphs(p, w.x0, w.x1 + 3, w.y0, w.y1).at(-1); if (!g) return w.t;
  let top = w.y1; for (let y = w.y0; y < w.y1; y++) { let n = 0; for (let x = g[0]; x < g[1]; x++) n += p.bin[y * p.w + x]; if (n > 1) { top = y; break; } } return w.y1 - top > 0.5 * (w.y1 - w.y0) ? w.t.slice(0, -1) : w.t;
}

/** U istom redu stoje sitna i mnogo krupnija velika slova: to su dva natpisa, svaki svoje veličine. */
export function splitSizes(p, words) {
  const seen = new Map(), h = (w) => { let v = seen.get(w); if (v == null) { let a = w.y1, z = w.y0; for (let y = w.y0; y < w.y1; y++) { let n = 0; for (let x = w.x0; x < w.x1; x++) n += p.bin[y * p.w + x]; if (n > 0.06 * (w.x1 - w.x0)) { a = Math.min(a, y); z = y + 1; } } seen.set(w, v = Math.max(1, z - a)); } return v; }; // mrlja iznad riječi ne pravi krupna slova
  let max = Math.max(0, ...words.map((w) => w.ln)); const caps = (w) => /^\p{Lu}{2,}[.,:]?$|^\d*\p{Lu}+$/u.test(w.t) && w.t.length > 1;
  for (const ln of new Set(words.map((w) => w.ln))) { const L = words.filter((w) => w.ln === ln).sort((a, b) => a.x0 - b.x0); let cur = ln; for (let i = 1; i < L.length; i++) { const a = L[i - 1], b = L[i]; if (caps(a) && caps(b) && Math.max(h(a), h(b)) > 1.6 * Math.min(h(a), h(b))) { cur = ++max; b.cut = true; } L[i].ln = cur; } }
}

export { joinClose };
/** Razmaknuta velika slova („И З Б О Р"): nizovi jednoslovnih riječi istog reda. */
export function spacedRuns(words) {
  const out = []; for (const ln of new Set(words.map((w) => w.ln))) { let g = []; const put = () => { if (g.length > 2 && g.filter((w) => w.t.length === 1).length >= g.length / 2 && g.some((w) => w.c < 72 || w.t.length > 1)) out.push(g); g = []; };
    for (const w of words.filter((o) => o.ln === ln).sort((a, b) => a.x0 - b.x0)) { if (!/^\p{Lu}{1,2}$/u.test(w.t)) { put(); continue; } if (g.length && w.x0 - g.at(-1).x1 > 1.6 * (w.y1 - w.y0)) put(); g.push(w); } put(); }
  return out;
}
