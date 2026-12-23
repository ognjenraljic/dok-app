import { crop, pgm, blobs } from './image.js';
import { fixWord, asEmail } from './text.js';
import { glyphs, splitGap, italicT, roman, dropSpecks, falseDot, splitSizes, spacedRuns, joinClose, joinSplit, joinHyphen } from './repair.js';

const flat = (blocks, dx = 0, dy = 0) => {
  const out = []; let ln = 0;
  for (const b of blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    ln++; for (const w of l.words || []) { const t = w.text.trim(); if (!t) continue;
      const bl = l.baseline, slope = bl && bl.x1 > bl.x0 ? (bl.y1 - bl.y0) / (bl.x1 - bl.x0) : 0;
      out.push({ t, c: w.confidence, x0: w.bbox.x0 + dx, y0: w.bbox.y0 + dy, x1: w.bbox.x1 + dx, y1: w.bbox.y1 + dy, base: bl && Math.abs(slope) < 0.05 ? bl.y0 + slope * ((w.bbox.x0 + w.bbox.x1) / 2 - bl.x0) + dy : null, ln }); }
  }
  return out;
};
export const meanConf = (ws) => { let s = 0, n = 0; for (const w of ws) { const k = Math.max(1, w.t.replace(/[^\p{L}\p{N}]/gu, '').length); s += w.c * k; n += k; } return n ? s / n : 0; };
const alnum = (t) => /[\p{L}\p{N}%€]/u.test(t);

/** recognize(script:'lat'|'cyr', pgmBytes, psm) -> tesseract blocks. Vraća riječi u pikselima slike. */
export async function readPage(p, recognize, { script = 'auto', prefer = 'lat', onWords = () => {}, onStage = () => {} } = {}) {
  const full = pgm(p.g, p.w, p.h), other = (s) => (s === 'lat' ? 'cyr' : 'lat');
  let s = script === 'auto' ? prefer : script, words = flat(await recognize(s, full, 3)), conf = meanConf(words);
  if (script === 'auto' && conf < 80 && words.length) {
    onStage('pismo'); const w2 = flat(await recognize(other(s), full, 3)), c2 = meanConf(w2);
    if (c2 > conf) { s = other(s); words = w2; conf = c2; }
  }
  const density = (o) => { let n = 0; for (let y = o.y0; y < o.y1; y++) for (let x = o.x0; x < o.x1; x++) n += p.bin[y * p.w + x]; return n / Math.max(1, (o.x1 - o.x0) * (o.y1 - o.y0)); };
  if (conf < 45 && words.length > 8) return { script: s, conf, words, unreadable: true };
  words = words.filter((w) => !(w.c < 30 && !alnum(w.t)) && w.y1 - w.y0 < p.h * 0.12 && !(w.y1 - w.y0 > 24 && w.x1 - w.x0 > 24 && alnum(w.t) && density(w) > 0.62));
  // Kvačica pročitana kao posebna riječ (v, ", ~) iznad druge riječi: ukloni je, niže se vraća na slovo.
  const snug = () => { for (const w of words) if (w.t.length < 3 && w.c < 62) { // redovi mastila bez zrna: ostaje najveća cjelina
    let best = null, cur = null; for (let y = w.y0; y <= w.y1; y++) { let n = 0, a = 1e9, z = -1; if (y < w.y1) for (let x = w.x0; x < w.x1; x++) if (p.bin[y * p.w + x]) { n++; a = Math.min(a, x); z = Math.max(z, x + 1); } if (n > 2) { cur ??= { ink: 0, x0: 1e9, x1: -1, y0: y }; cur.ink += n; cur.x0 = Math.min(cur.x0, a); cur.x1 = Math.max(cur.x1, z); cur.y1 = y + 1; } else if (cur) { if (!best || cur.ink > best.ink) best = cur; cur = null; } }
    if (best && best.y1 - best.y0 < 0.6 * (w.y1 - w.y0)) Object.assign(w, { x0: best.x0, x1: best.x1, y0: best.y0, y1: best.y1 }); } }; snug(); // kutija mrlje ili kvačice zna biti mnogo veća od mastila
  const pending = [], isAccentOf = (w, o) => { const H = o.y1 - o.y0, c = (w.x0 + w.x1) / 2; return o !== w && alnum(o.t) && w.y1 - w.y0 < 0.5 * H && c > o.x0 - 4 && c < o.x1 + 4 && o.y0 - w.y1 > -0.5 * H && o.y0 - w.y1 < 0.3 * H && w.y1 < o.y0 + 0.5 * H; };
  words = words.filter((w) => { if (w.t.length > 2 || !words.some((o) => isAccentOf(w, o))) return true; pending.push({ x0: w.x0, y0: w.y0, x1: w.x1, y1: w.y1 }); return false; }); onWords(words);

  // Kratka riječ čija je kutija pala pored mastila: pomjeri je na najbliži potez, a ako ga nema, to nije slovo.
  const inkCol = (x, y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) n += p.bin[y * p.w + x]; return n; };
  words = words.filter((w) => {
    const h = w.y1 - w.y0; if (w.t.length > 2 || !alnum(w.t) || h < 8) return true; let n = 0; for (let x = w.x0; x < w.x1; x++) n += inkCol(x, w.y0, w.y1); if (n > 0.4 * h) return true;
    const own = (x) => words.some((o) => o !== w && x >= o.x0 && x < o.x1 && Math.min(o.y1, w.y1) - Math.max(o.y0, w.y0) > 0.3 * h), cols = []; for (let x = Math.max(0, w.x0 - 18); x < Math.min(p.w, w.x1 + 18); x++) if (!own(x) && inkCol(x, w.y0, w.y1) > 0.3 * h) cols.push(x);
    if (!cols.length) return false; w.x0 = cols[0]; w.x1 = cols.at(-1) + 1; let a = w.y1, z = w.y0; for (let y = w.y0; y < w.y1; y++) for (let x = w.x0; x < w.x1; x++) if (p.bin[y * p.w + x]) { a = Math.min(a, y); z = Math.max(z, y + 1); } w.y0 = a; w.y1 = z; return true;
  });

  const box = (ws, pad) => ({ x0: Math.min(...ws.map((w) => w.x0)) - pad, y0: Math.min(...ws.map((w) => w.y0)) - pad, x1: Math.max(...ws.map((w) => w.x1)) + pad, y1: Math.max(...ws.map((w) => w.y1)) + pad });
  const sub = async (sc, r, psm) => { const c = crop(p.g, p.w, p.h, r); if (c.w < 8 || c.h < 8) return []; for (let i = 0; i < c.g.length; i++) if (c.g[i] > 205) c.g[i] = 255; /* bez zrna podloge kratak isječak se čita mnogo sigurnije */ return flat(await recognize(sc, padded(c), psm), c.x0 - 20, c.y0 - 20); };
  for (const w of words) { const e = asEmail(w.t); if (e) { w.t = e; w.c = Math.max(w.c, 72); } }
  // Jedna „riječ" preko dvije kolone (razmak veći od slova): podijeli je po praznini i pročitaj dijelove posebno.
  for (const w of [...words]) {
    const h = w.y1 - w.y0; if (h < 14 || h > 80 || w.x1 - w.x0 < 2.6 * h || w.c > 88) continue; const cut = []; let run = 0, start = w.x0;
    for (let x = w.x0; x < w.x1; x++) { let n = 0; for (let y = w.y0; y < w.y1; y++) n += p.bin[y * p.w + x]; if (n) { if (run > 0.95 * h && x - run > start) { cut.push([start, x - run]); start = x; } run = 0; } else run++; }
    if (!cut.length) continue; cut.push([start, w.x1]); const parts = []; for (const [x0, x1] of cut) { let y0 = 1e9, y1 = -1; for (let y = w.y0; y < w.y1; y++) for (let x = x0; x < x1; x++) if (p.bin[y * p.w + x]) { y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); } if (x1 - x0 < 6 && y1 - y0 < 8) continue; const q = (await sub(s, { x0: x0 - 8, x1: x1 + 8, y0: w.y0 - 6, y1: w.y1 + 6 }, 7)).filter((z) => alnum(z.t)); parts.push(...q); }
    if (parts.length) { for (const q of parts) { q.ln = w.ln; q.base = w.base; } words = words.filter((z) => z !== w).concat(parts); }
  }
  // Kutija mnogo šira od pročitanog teksta krije preskočen znak (npr. „PDV %" pročitano kao „PDV").
  const cw = (w) => (w.x1 - w.x0) / w.t.length / (w.y1 - w.y0), cws = words.filter((w) => w.t.length > 2 && alnum(w.t)).map(cw).sort((a, b) => a - b), cwm = cws[cws.length >> 1] || 0.6;
  for (const w of words.filter((q) => q.t.length > 1 && q.t.length < 9 && /^[\p{L}.]+$/u.test(q.t) && q.y1 - q.y0 > 14 && cw(q) > 1.75 * cwm).slice(0, 10)) {
    const q = (await sub(s, { x0: w.x0 - 8, x1: w.x1 + 8, y0: w.y0 - 6, y1: w.y1 + 6 }, 7)).filter((z) => alnum(z.t)); if (q.length > 1 && q[0].t === w.t && meanConf(q) > 60) { for (const z of q) { z.ln = w.ln; z.base = w.base; } words = words.filter((z) => z !== w).concat(q); }
  }
  // Na papiru je bar dva slova više nego što je pročitano („Ugovor je" pročitano kao „Ugovor"): pročitaj kutiju ponovo kao red.
  const inkOf = (w) => glyphs(p, w.x0 - 1, w.x1 + 1, w.y0, w.y1).filter(([a, b]) => b - a > 3).length;
  for (const w of words.filter((q) => q.t.length > 1 && /^[\p{L}\d.,]+$/u.test(q.t) && q.y1 - q.y0 > 14 && q.y1 - q.y0 < 80 && inkOf(q) >= q.t.length + 2).slice(0, 14)) {
    const q = (await sub(s, { x0: w.x0 - 8, x1: w.x1 + 6, y0: w.y0 - 6, y1: w.y1 + 6 }, 7)).filter((z) => alnum(z.t)); if (q.length < 2 || q.length > 3 || (q[0].t !== w.t && q.at(-1).t !== w.t) || Math.min(...q.map((z) => z.c)) < 70 || q.map((z) => z.t).join('').length > inkOf(w) + 1) continue;
    for (const z of q) { z.ln = w.ln; z.base = w.base; z.c = Math.min(z.c, w.c); } words = words.filter((z) => z !== w).concat(q);
  }
  // Nesigurni dijelovi reda (mejl u ćirilici, strano ime): pročitaj isječak drugim pismom, pa veći isječak istim.
  onStage('provjera'); const groups = [];
  for (const ln of new Set(words.map((w) => w.ln))) {
    const L = words.filter((w) => w.ln === ln).sort((a, b) => a.x0 - b.x0); let g = null;
    for (const w of L) { if (w.c < 72 && (alnum(w.t) || w.x1 - w.x0 > 30)) { if (g && w.x0 - g.at(-1).x1 < 40) g.push(w); else groups.push(g = [w]); } else g = null; }
  }
  for (const g of groups.sort((a, b) => meanConf(a) - meanConf(b)).slice(0, 24)) {
    const r = box(g, 6), before = meanConf(g); if (r.y1 - r.y0 > 160) continue; let best = null;
    for (const sc of script === 'auto' ? [other(s), s] : [s]) { const w = (await sub(sc, r, 7)).filter((x) => alnum(x.t)); for (const x of w) { const e = asEmail(x.t); if (e) { x.t = e; x.c = Math.max(x.c, 68); } } const c = meanConf(w); const T = w.map((x) => x.t).join(''), web = sc === 'lat' && /[a-z0-9-]{3,}\.[a-z]{2,8}$/i.test(T) && !/[\u0400-\u04ff]/.test(T), letters = (T.match(/\p{L}/gu) || []).length, alien = sc !== s && !web && letters > 0 && (c < (sc === 'cyr' ? 82 : 62) || (sc === 'cyr' && letters < 4)); if (web && s === 'cyr' && w.length) { best = { w, c: 200 }; for (const x of w) x.c = Math.max(40, Math.min(x.c, 68)); } else if (w.length && !alien && c > (best?.c ?? before + 6)) best = { w, c }; }
    if (best) { const base = g[0].base; for (const w of best.w) { w.ln = g[0].ln; w.base = w.base ?? base; } words = words.filter((w) => !g.includes(w)).concat(best.w); }
  }

  splitSizes(p, words);
  // Preskočena kratka riječ usred reda („умерене и утврђене"): u bjelini ima mastila visine slova, pa pročitaj oba susjeda zajedno.
  { let quota = 8; for (const a of [...words]) {
    const b = words.filter((o) => o.ln === a.ln && o.x0 >= a.x1).sort((q, z) => q.x0 - z.x0)[0], h = a.y1 - a.y0; if (!b || !alnum(a.t) || !alnum(b.t) || h < 16 || h > 120 || b.x0 - a.x1 < 0.7 * h || b.x0 - a.x1 > 5 * h || quota <= 0) continue;
    const y0 = Math.max(a.y0, b.y0), y1 = Math.min(a.y1, b.y1), g = glyphs(p, a.x1 + 5, b.x0 - 5, y0, y1).filter(([x0, x1]) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (p.bin[y * p.w + x]) { n++; break; } return n > 0.4 * (y1 - y0); }); if (!g.length) continue; quota--;
    const q = (await sub(s, { x0: a.x0 - 8, x1: b.x1 + 8, y0: Math.min(a.y0, b.y0) - 8, y1: Math.max(a.y1, b.y1) + 8 }, 7)).filter((z) => alnum(z.t) && z.x0 > a.x1 - 4 && z.x1 < b.x0 + 4 && z.c >= 60); for (const z of q) { z.ln = a.ln; z.base = a.base; z.c = Math.min(z.c, 80); words.push(z); }
  } }

  // Krupni naslovi: model je učen na slovima visine ~30 px, na smanjenoj slici ne gubi kvačice.
  for (const ln of [...new Set(words.filter((w) => w.y1 - w.y0 > 50 && alnum(w.t)).map((w) => w.ln))].slice(0, 12)) {
    const L = words.filter((w) => w.ln === ln).sort((a, b) => a.x0 - b.x0), r = box(L, 10), H = r.y1 - r.y0; if (H > 400) continue; const c = crop(p.g, p.w, p.h, r), k = Math.max(2, Math.round((H - 20) / 34)), sm = shrink(c, k); const w = flat(await recognize(s, padded(sm), 7)).filter((x) => alnum(x.t)); if (!w.length || meanConf(w) < meanConf(L) - 4 || w.map((x) => x.t).join('').length < 0.8 * L.map((x) => x.t).join('').length) continue;
    for (const x of w) { for (const q of ['x0', 'x1']) x[q] = Math.round((x[q] - 20) * k + c.x0); for (const q of ['y0', 'y1', 'base']) if (x[q] != null) x[q] = Math.round((x[q] - 20) * k + c.y0); x.ln = ln; }
    const pairs = L.length === w.length ? L.map((o, i) => { const n = w[i], more = (z) => [...z.normalize('NFD')].filter((ch) => /\p{M}/u.test(ch)).length; return n.c > o.c + 3 || (more(n.t) > more(o.t) && n.c > 55) ? { ...o, t: n.t, c: n.c } : o; }) : meanConf(w) > meanConf(L) + 3 ? w : L; words = words.filter((x) => !L.includes(x)).concat(pairs);
  }

  // Nesiguran broj: dva druga čitanja (naše i englesko) koja se slažu vrijede više od prvog.
  for (const w of words.filter((o) => /^[\d.,]{2,}%?$/.test(o.t) && /\d/.test(o.t) && (o.c < 90 || /^[.,]/.test(o.t))).slice(0, 16)) {
    const h = w.y1 - w.y0, left = words.some((o) => o !== w && o.ln === w.ln && w.x0 - o.x1 >= 0 && w.x0 - o.x1 < 1.2 * h) ? 6 : h, r = { x0: w.x0 - left, x1: w.x1 + 8, y0: w.y0 - 8, y1: w.y1 + 8 }, a = await sub(s, r, 7), b = await sub('eng', r, 7), A = a.map((x) => x.t).join(''), B = b.map((x) => x.t).join('');
    if (A === B && A !== w.t && /^\d[\d.,]*%?$/.test(A)) { w.t = A; w.c = Math.min(76, meanConf(a)); w.x0 = Math.min(w.x0, a[0].x0); }
  }

  // Krupna nesigurna riječ sa tačno onoliko odvojenih slova koliko je pročitano ostaje tekst, ali traži pogled.
  for (const w of words) { const n = w.t.replace(/[^\p{L}]/gu, '').length; if (w.y1 - w.y0 > 50 && w.c >= 45 && w.c < 72 && n > 2 && n >= 0.8 * w.t.length && Math.abs(joinClose(glyphs(p, w.x0 - 1, w.x1 + 1, w.y0, w.y1, 3), 3).length - w.t.length) < 1) { w.c = 73; w.ask = true; } }
  // Razmaknut natpis (И З Б О Р): slova skupljena u riječ čitaju se sigurno, a na strani ostaju gdje jesu.
  for (const g of spacedRuns(words).slice(0, 6)) {
    const y0 = Math.min(...g.map((w) => w.y0)), y1 = Math.max(...g.map((w) => w.y1)), x0 = g[0].x0, x1 = g.at(-1).x1, box = joinClose(glyphs(p, x0 - 2, x1 + 2, y0, y1, 3), 3).filter(([a, b]) => b - a > 0.12 * (y1 - y0)), q = await sub(s, { x0: x0 - 8, x1: x1 + 8, y0: y0 - 8, y1: y1 + 8 }, 7), ch = [...q.map((x) => x.t).join('')];
    if (ch.length !== box.length || !ch.every((c) => /\p{Lu}/u.test(c)) || meanConf(q) < 60) continue; words = words.filter((w) => !g.includes(w)).concat(ch.map((t, i) => ({ t, c: 78, x0: box[i][0], x1: box[i][1], y0, y1, base: g[0].base, ln: g[0].ln })));
  }

  // Tekst koji je prvo čitanje preskočilo (usamljen broj u ćeliji, tekst uz logo).
  onStage('dopuna'); const rest = p.bin.slice();
  for (const w of words) for (let y = Math.max(0, w.y0 - (s === 'lat' && /[cszCSZ]/.test(w.t) ? 2 : 5)); y < Math.min(p.h, w.y1 + 6); y++) rest.fill(0, y * p.w + Math.max(0, w.x0 - 5), y * p.w + Math.min(p.w, w.x1 + 6));
  const miss = blobs(rest, p.w, p.h, 6, (d) => d > 0.05, 2).filter((r) => { const H = r.y1 - r.y0, W = r.x1 - r.x0; return H >= 18 && H <= 110 && W >= 10 && r.ink > 60 && W / H < 60 && r.x0 > p.w * 0.01 && r.x1 < p.w * 0.99 && r.y0 > p.h * 0.005 && r.y1 < p.h * 0.995; });
  // Kvačica ostala iznad slova (naslovi, razmaknuta slova): pročitaj riječ ponovo sa njom, a ako ne pomogne, vrati je na slovo ispod.
  const caron = async (r, w) => { if (s !== 'lat') return; const cx = (r.x0 + r.x1) / 2, ch = [...w.t], wide = ch.map((c) => (/[mwMW@]/.test(c) ? 1.5 : /[ijlI.,:;'|1ftr]/.test(c) ? 0.5 : 1)), sum = wide.reduce((a, b) => a + b, 0); let pos = w.x0, best = null; ch.forEach((c, i) => { const l = (w.x1 - w.x0) * wide[i] / sum, m = pos + l / 2; pos += l; if (/[cszCSZ]/.test(c)) { const d = Math.abs(m - cx); if (d < l * 1.6 && (!best || d < best.d)) best = { i, d }; } });
    w.y0 = Math.min(w.y0, r.y0); if (!best) return; const h = w.y1 - w.y0, c = crop(p.g, p.w, p.h, { x0: w.x0 - 8, x1: w.x1 + 8, y0: w.y0 - 8, y1: w.y1 + 8 }), again = flat(await recognize(s, padded(h > 52 ? shrink(c, Math.max(2, Math.round(h / 34))) : c), 8)).map((x) => x.t).join(''), base = (z) => z.normalize('NFD').replace(/\p{M}/gu, ''); if (again !== w.t && base(again) === base(w.t)) { w.t = again; return; } if (base(again) !== base(w.t)) { const line = (await sub(s, { x0: w.x0 - 8, x1: w.x1 + 8, y0: w.y0 - 8, y1: w.y1 + 8 }, 7)).map((x) => x.t).join(''); if (line !== w.t && base(line) === base(w.t)) { w.t = line; return; } } ch[best.i] = (ch[best.i] + '\u030c').normalize('NFC'); w.t = ch.join(''); };
  const taken = new Set();
  for (const r of [...pending, ...blobs(rest, p.w, p.h, 3, (d) => d > 0.2, 1)]) {
    const W = r.x1 - r.x0, H = r.y1 - r.y0; if (W < 6 || H < 5 || H > 48 || W > 70) continue; const cx = (r.x0 + r.x1) / 2, w = words.find((o) => { const h = o.y1 - o.y0; return alnum(o.t) && cx > o.x0 - 4 && cx < o.x1 + 4 && (pending.includes(r) ? isAccentOf(r, o) : o.y0 - r.y1 > -0.25 * h) && o.y0 - r.y1 < 0.3 * h && H < 0.5 * h && W < 0.95 * h; }); if (!w) continue;
    taken.add(r); await caron(r, w);
  }
  const accents = [...taken]; let maxLn = Math.max(0, ...words.map((w) => w.ln));
  for (const r of miss.filter((m) => !accents.some((a) => m.x0 <= a.x0 + 4 && m.x1 >= a.x1 - 4 && m.x1 - m.x0 < (a.x1 - a.x0) + 26 && m.y1 - m.y0 < (a.y1 - a.y0) + 26)).sort((a, b) => b.ink - a.ink).slice(0, 40)) {
    const fit = (q) => q.filter((x) => alnum(x.t) && !words.some((o) => Math.min(o.x1, x.x1) - Math.max(o.x0, x.x0) > 0.3 * (x.x1 - x.x0) && Math.min(o.y1, x.y1) - Math.max(o.y0, x.y0) > 0.3 * (x.y1 - x.y0)) && (x.x0 + x.x1) / 2 > r.x0 - 4 && (x.x0 + x.x1) / 2 < r.x1 + 4);
    const R = { x0: r.x0 - 8, y0: r.y0 - 8, x1: r.x1 + 8, y1: r.y1 + 8 }; let w = fit(await sub(s, R, 7));
    if (!w.length || meanConf(w) < 62) { const e = fit(await sub('eng', R, 7)); if (e.length && /^\d[\d.,]*%?$/.test(e.map((x) => x.t).join('')) && meanConf(e) >= 62) w = e; } // usamljen broj
    if (w.length && meanConf(w) >= 62) { maxLn++; for (const x of w) { x.ln = maxLn; x.found = true; } words.push(...w); }
  }
  // Znak @ i € naši modeli slabo poznaju: takve riječi pročitaj engleskim modelom.
  const lat = (t) => fixWord(t + '@', s).slice(0, -1); let quota = 14;
  for (const w of words) {
    const t = lat(w.t), mail = /^[^\s]{4,}\.[a-z]{2,8}[.,;]?$/i.test(t) && !/^(www|https?)/i.test(t) && /[a-z]{3}/i.test(t) && w.x1 - w.x0 > 5 * (w.y1 - w.y0); if (!mail || quota-- <= 0) continue;
    const r = (await sub('eng', { x0: w.x0 - 8, y0: w.y0 - 6, x1: w.x1 + 8, y1: w.y1 + 6 }, 7)), e = r.map((x) => x.t).join('').replace(/^[^\w]+|[^\w]+$/g, ''); if (/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(e)) { w.t = e; w.c = Math.max(40, Math.min(94, meanConf(r))); w.mail = true; }
  }
  for (const w of words) {
    const h = w.y1 - w.y0, a = words.find((o) => /^\d[\d.]*,\d\d$/.test(o.t) && w.x0 - o.x1 > 0 && w.x0 - o.x1 < 0.9 * (o.y1 - o.y0) && Math.abs((o.y0 + o.y1) - (w.y0 + w.y1)) < 0.8 * (o.y1 - o.y0)); if (!a || !/^[6eEеЕCСcс£&€]$/.test(w.t) || w.x1 - w.x0 > 1.3 * h || quota-- <= 0) continue;
    const r = await sub('eng', { x0: a.x0 - 8, y0: Math.min(a.y0, w.y0) - 6, x1: w.x1 + 8, y1: Math.max(a.y1, w.y1) + 6 }, 7); if (/€/.test(r.map((x) => x.t).join(''))) { w.t = '€'; w.c = 90; }
  }
  snug(); for (const w of [...words]) if (w.t.length < 3) { const o = words.find((q) => isAccentOf(w, q)); if (o) { words = words.filter((q) => q !== w); await caron(w, o); } }
  // Ista riječ pročitana dvaput: ostaje sigurnija.
  { const drop = new Set(); for (const a of words) for (const b of words) { if (a === b || drop.has(a) || drop.has(b)) continue; const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); if (ox <= 0 || oy <= 0) continue; const m = Math.min((a.x1 - a.x0) * (a.y1 - a.y0), (b.x1 - b.x0) * (b.y1 - b.y0)); if (ox * oy > 0.5 * m) drop.add((a.c + (a.found ? -10 : 0)) < (b.c + (b.found ? -10 : 0)) ? a : b); } words = words.filter((w) => !drop.has(w)); }
  // Naknadno nađena „riječ" mora ličiti na tekst oko sebe, inače je mrlja ili dio crteža.
  const typical = [...words].filter((w) => !w.found && alnum(w.t)).map((w) => w.y1 - w.y0).sort((a, b) => a - b), mid = typical[typical.length >> 1] || 30;
  words = words.filter((w) => !w.found || (w.y1 - w.y0 > 0.45 * mid && (w.c >= 80 || w.y1 - w.y0 < 1.7 * mid)));
  // Razmaknuta slova krupnog naslova pročitana kao više riječi („Šu ma rak"): spoji ih kad između nema pravog razmaka.
  const tall = (ln) => Math.max(...words.filter((w) => w.ln === ln).map((w) => w.y1 - w.y0));
  for (let again = true; again;) { again = false; for (const a of words) { const h = a.y1 - a.y0, b = words.find((o) => o !== a && o.ln === a.ln && o.x0 >= a.x1 - 3 && o.x0 - a.x1 < 0.2 * tall(a.ln) && Math.abs(o.y1 - a.y1) < 0.35 * h && tall(a.ln) > 58 && /\p{L}$/u.test(a.t) && /^\p{L}/u.test(o.t)); if (b) { Object.assign(a, { t: a.t + b.t, c: Math.min(a.c, b.c), x1: b.x1, y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) }); a.joined = true; words = words.filter((o) => o !== b); again = true; break; } } }
  for (const w of words) if (w.joined) { const c = crop(p.g, p.w, p.h, { x0: w.x0 - 8, x1: w.x1 + 8, y0: w.y0 - 8, y1: w.y1 + 8 }), n = flat(await recognize(s, padded(shrink(c, Math.max(2, Math.round((w.y1 - w.y0) / 34)))), 8)), t = n.map((x) => x.t).join(''); if (t.toLowerCase() === w.t.toLowerCase()) w.t = t; else if (/^\p{Ll}/u.test(w.t)) { const nx = words.find((o) => o.ln === w.ln && o !== w && /^\p{Lu}/u.test(o.t)); if (nx) w.t = w.t[0].toUpperCase() + w.t.slice(1); } }
  // Mrlja daleko od teksta nije interpunkcija.
  words = words.filter((w) => alnum(w.t) || (/^[#№§&]$/.test(w.t) && w.c > 70) || words.some((o) => alnum(o.t) && Math.min(o.y1, w.y1) - Math.max(o.y0, w.y0) > -4 && Math.max(o.x0 - w.x1, w.x0 - o.x1) < (o.y1 - o.y0) * 0.9));
  for (const w of words) { if (w.mail) continue; const e = asEmail(w.t); if (e) { if (e !== w.t) w.c = Math.min(w.c, 68); w.t = e; } else w.t = fixWord(w.t, s); }
  words = words.filter((w) => { if (w.t !== '|') return true; const o = words.find((q) => q.ln === w.ln && w.x0 - q.x1 > 0 && w.x0 - q.x1 < 40); if (o && /\d$/.test(o.t)) { w.t = s === 'cyr' ? 'л' : 'l'; return true; }
    // Uspravan potez visine slova između dvije riječi je „I", a ne ostatak linije.
    const near = words.find((q) => q !== w && q.ln === w.ln && q.t.length > 1 && alnum(q.t) && Math.max(q.x0 - w.x1, w.x0 - q.x1) < 40); if (!near) return false;
    const H = near.y1 - near.y0; let m = 0; for (let x = w.x0 - 2; x < w.x1 + 4; x++) { let r = 0; for (let y = near.y0 - 14; y < near.y1 + 14; y++) if (p.bin[y * p.w + x]) m = Math.max(m, ++r); else r = 0; }
    if (m < 0.55 * H || m > 1.15 * H) return false; w.t = 'I'; w.c = Math.min(w.c, 68); return true; });
  // m² i m³: eksponent stoji iznad reda. „мг" (miligram) stoji na redu i ne dira se.
  const raised = (w) => { let x = w.x1 - 1; const ink = (c) => { for (let y = w.y0; y < w.y1; y++) if (p.bin[y * p.w + c]) return true; return false; }; while (x > w.x0 && !ink(x)) x--; const right = x; while (x > w.x0 && ink(x)) x--; if (x <= w.x0 + 2) return false; let low = 0, base = 0; for (let y = w.y0; y < w.y1; y++) for (let c = w.x0; c <= right; c++) if (p.bin[y * p.w + c]) { if (c > x) low = Math.max(low, y); else base = Math.max(base, y); } return base - low > 0.22 * (w.y1 - w.y0); };
  for (const w of words) if (/^[mмМM][“”"'*?гr23zZ²³]$/.test(w.t) && words.some((o) => /^\d[\d.,]*$/.test(o.t) && Math.abs(o.y1 - w.y1) < 14 && w.x0 - o.x1 > 0 && w.x0 - o.x1 < 40) && (/[“”"'*?²³]$/.test(w.t) || raised(w))) { w.t = (s === 'cyr' ? 'м' : 'm') + (/[3³]$/.test(w.t) ? '³' : '²'); w.c = Math.max(w.c, 72); }
  // Rimski broj ili usamljeno „I": broj uspravnih poteza na papiru je broj slova (I klasa nije II klasa).
  for (const w of words) if (/^[Il|]{1,3}\.?$/.test(w.t) && /[Il]/.test(w.t) && !/^l$/.test(w.t)) {
    const h = w.y1 - w.y0, a = Math.max(0, w.x0 - 3), z = Math.min(p.w - 1, w.x1 + 5), hits = []; for (const f of [0.35, 0.5, 0.62]) { const y = Math.round(w.y0 + f * h); let n = 0, on = 0; for (let x = a; x <= z; x++) { const v = p.bin[y * p.w + x]; if (v && !on) n++; on = v; } hits.push(n); }
    if (hits[0] === hits[1] && hits[1] === hits[2] && hits[0] >= 1 && hits[0] <= 3) { const dot = w.t.endsWith('.') ? '.' : '', t = 'I'.repeat(hits[0]) + dot; if (t !== w.t) { w.t = t; w.c = Math.min(w.c, 68); } }
  }
  // „5 I" je pet litara; „1. 2. 3," u istoj koloni je redni broj.
  for (const w of words) if (w.t === 'I' && words.some((o) => /^\d+([.,]\d+)?$/.test(o.t) && w.x0 - o.x1 > 0 && w.x0 - o.x1 < 1.1 * (o.y1 - o.y0) && Math.abs(o.y1 - w.y1) < 0.4 * (o.y1 - o.y0)) && !words.some((o) => o.x0 - w.x1 > 0 && o.x0 - w.x1 < 1.1 * (w.y1 - w.y0) && Math.abs(o.y1 - w.y1) < 14 && /\p{L}/u.test(o.t))) w.t = s === 'cyr' ? 'л' : 'l';
    else if (/^\d{1,3},$/.test(w.t) && words.filter((o) => Math.abs(o.x0 - w.x0) < 24 && /^\d{1,3}\.$/.test(o.t)).length > 1) w.t = w.t.slice(0, -1) + '.';
  // Usamljeno „1" ispred riječi, a potez bez kukice i podnožja: to je „I" (I klasa, I razred).
  for (const w of words) if (w.t === '1') {
    const h = w.y1 - w.y0, next = words.find((o) => o.x0 - w.x1 > 0 && o.x0 - w.x1 < 1.1 * h && Math.abs(o.y0 - w.y0) < 0.4 * h && /^\p{Ll}{3,}/u.test(o.t)), prev = words.find((o) => o !== w && w.x0 - o.x1 > -8 && w.x0 - o.x1 < 1.1 * h && Math.abs(o.y0 - w.y0) < 0.4 * h && /\p{L}/u.test(o.t)); if (!next || !prev) continue; const H = Math.min(h, Math.round((next.base ?? next.y1) - next.y0)); // red ispod može zaći u kutiju
    let a = 1e9, z = -1; for (let x = Math.max(0, w.x0 - 3, prev.x1 + 1); x < w.x1 + 5; x++) if (inkCol(x, next.y0, Math.min(w.y1, next.y0 + H)) > 1) { a = Math.min(a, x); z = Math.max(z, x); } if (z >= a && z - a + 1 < 0.22 * H) { w.t = 'I'; w.c = Math.min(w.c, 68); }
  }
  // Veliko „I" na početku reda pročitano kao „i": bez razmaka ispod tačke to je jedan potez pune visine.
  const plainI = (w) => { const col = (x) => { let r = 0, m = 0, a = -1, z = 0; for (let y = w.y0; y < w.y1; y++) { if (p.bin[y * p.w + x]) { m = Math.max(m, ++r); if (a < 0) a = y; z = y; } else r = 0; } return [m, a < 0 ? 0 : z - a + 1]; }; let best = [0, 0], all = 0, x = w.x0; while (x < w.x1 && !col(x)[0]) x++; for (const e = x + 0.12 * (w.y1 - w.y0); x < e; x++) { const c = col(x); all = Math.max(all, c[1]); if (c[0] > best[0]) best = c; } return best[0] > 0.92 * all && best[0] > 0.45 * (w.y1 - w.y0); };
  for (const w of words) if (/^i\p{Ll}{2,}[:.,]?$/u.test(w.t) && !words.some((o) => o !== w && Math.min(o.y1, w.y1) - Math.max(o.y0, w.y0) > 0.4 * (w.y1 - w.y0) && w.x0 - o.x1 >= -4 && w.x0 - o.x1 < 1.2 * (w.y1 - w.y0)) && plainI(w)) w.t = 'I' + w.t.slice(1);
  words = words.filter((w) => !/^[~¬¦]$/.test(w.t));
  // Sitne ispravke prema mastilu: razmak, kurzivno т, rimski broj, tačka koje nema.
  { const out = [], part = (w) => async (x0, x1) => { const q = await sub(s, { x0: x0 - 8, x1: x1 + 8, y0: w.y0 - 6, y1: w.y1 + 6 }, 7); return { t: q.map((x) => x.t).join(''), c: meanConf(q) }; }; for (const w of words) out.push(...((!w.mail && (await splitGap(p, w, part(w)))) || [w])); words = joinHyphen(p, joinSplit(out)); }
  for (const w of words) { if (s === 'cyr') { w.t = italicT(p, w); const r = roman(p, w); if (r) { w.t = r; w.c = Math.max(w.c, 72); } } w.t = falseDot(p, w); if (/^['`’‘·](?=\p{L})/u.test(w.t) && !/['`’‘]$/.test(w.t)) w.t = w.t.slice(1); }
  for (const w of words) w.t = w.t.replace(/^[.,·](?=\d[\d.]*,\d\d$)/, ''); // mrlja ispred iznosa
  words = dropSpecks(words);
  // Navodnik bez para je trag ivice ćelije.
  const closes = words.some((w) => /[“”"»]$/.test(w.t)); if (!closes) for (const w of words) if (/^[„«‚](?=[\p{L}\p{N}])/u.test(w.t)) w.t = w.t.slice(1);
  onWords(words); return { script: s, conf: meanConf(words), words };
}

function padded(c) { const P = 20, w = c.w + 2 * P, h = c.h + 2 * P, g = new Uint8Array(w * h).fill(255); for (let y = 0; y < c.h; y++) g.set(c.g.subarray(y * c.w, y * c.w + c.w), (y + P) * w + P); return pgm(g, w, h); }

function shrink(c, k) { const w = Math.max(1, Math.floor(c.w / k)), h = Math.max(1, Math.floor(c.h / k)), g = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) s += c.g[(y * k + j) * c.w + x * k + i]; g[y * w + x] = s / (k * k); } return { g, w, h }; }
