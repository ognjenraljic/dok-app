// Od riječi i linija do dokumenta: tabele, pasusi, naslovi, slike. Izlaz je u tačkama (pt), y nadolje.
import { blobs } from '../ocr/image.js'; import { sameShape } from '../ocr/text.js';

/** Sitan natpis uz mnogo krupniji u istoj visini su dva teksta. */
const uneven = (a, b) => /^\p{Lu}{2,}[.,:]?$/u.test(a.t) && /^\p{Lu}{2,}[.,:]?$/u.test(b.t) && Math.max(a.sizeH, b.sizeH) > 1.6 * Math.min(a.sizeH, b.sizeH);

export const METRICS = { sans: { asc: 0.905, desc: 0.212 }, serif: { asc: 0.891, desc: 0.216 } };
const med = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), n = s.length >> 1; return s.length % 2 ? s[n] : (s[n - 1] + s[n]) / 2; };
export const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let uid = 0; export const newId = () => 'b' + (++uid).toString(36) + Math.random().toString(36).slice(2, 6);

// Debljina poteza po riječi + ono što nije tekst (logo, pečat, potpis).
export function features(p, words) {
  const { bin, w: W, h: H } = p;
  for (const w of words) {
    let ink = 0, runs = 0; const lim = Math.max(6, (w.y1 - w.y0) * 0.45);
    for (let y = Math.max(0, w.y0); y < Math.min(H, w.y1); y++) { let r = 0; for (let x = Math.max(0, w.x0); x <= Math.min(W - 1, w.x1); x++) { if (bin[y * W + x]) r++; else if (r) { if (r <= lim) { ink += r; runs++; } r = 0; } } }
    w.stroke = runs ? ink / runs : 0;
  }
  const rest = bin.slice(); const wipe = (r, q) => { for (let y = Math.max(0, r.y0 - q); y < Math.min(H, r.y1 + q); y++) rest.fill(0, y * W + Math.max(0, r.x0 - q), y * W + Math.min(W, r.x1 + q)); };
  for (const w of words) if (w.c >= 55) wipe(w, 5);
  for (const d of p.dark) wipe(d, 12);
  let pics = blobs(rest, W, H, 10, (d) => d > 0.06, 3).filter((r) => r.x0 > W * 0.012 && r.x1 < W * 0.988 && r.y0 > H * 0.008 && r.y1 < H * 0.992 && r.ink > 260 && (r.x1 - r.x0) >= 50 && (r.y1 - r.y0) >= 30);
  const bands = []; for (const d of p.dark) { const inside = words.filter((w) => w.c >= 55 && w.t.length > 1 && w.x0 >= d.x0 - 4 && w.x1 <= d.x1 + 4 && w.y0 >= d.y0 - 4 && w.y1 <= d.y1 + 4); (inside.length ? bands : pics).push({ ...d }); }
  // Komad slova uz riječ (npr. prvo slovo logotipa) pripada riječi, nije slika.
  pics = pics.filter((r) => { const h = r.y1 - r.y0, w = words.find((o) => o.c >= 55 && Math.min(o.y1, r.y1) - Math.max(o.y0, r.y0) > 0.55 * h && r.x1 - r.x0 < 1.3 * (o.y1 - o.y0) && Math.max(o.x0 - r.x1, r.x0 - o.x1) < 0.35 * (o.y1 - o.y0) && h < 1.5 * (o.y1 - o.y0)); if (!w || r.x1 - r.x0 > 140) return true; w.x0 = Math.min(w.x0, r.x0 + 4); w.x1 = Math.max(w.x1, r.x1 - 4); return false; });
  for (let again = true; again;) { again = false; outer: for (let i = 0; i < pics.length; i++) for (let j = i + 1; j < pics.length; j++) { const a = pics[i], b = pics[j]; if (a.x0 - 45 < b.x1 && b.x0 - 45 < a.x1 && a.y0 - 30 < b.y1 && b.y0 - 30 < a.y1) { pics[i] = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1), ink: a.ink + b.ink }; pics.splice(j, 1); again = true; break outer; } } }
  // Ukrasni okvir je jedna slika; sličice u njemu su već na njoj.
  for (const f of p.frames || []) { for (const r of pics) if (r.x0 > f.x0 && r.x1 < f.x1 && r.y0 > f.y0 && r.y1 < f.y1) r.sub = true; pics.unshift({ ...f, frame: true }); }
  return { pics, bands };
}

const mergeCollinear = (ls) => { const s = [...ls].sort((a, b) => a.m - b.m || a.a - b.a), out = []; for (const q of s) { const o = out.find((r) => Math.abs(r.m - q.m) <= 7 && q.a <= r.b + 26 && q.b >= r.a - 26); if (o) { o.a = Math.min(o.a, q.a); o.b = Math.max(o.b, q.b); o.t = Math.max(o.t, q.t); if (!q.light) o.light = 0; } else out.push({ ...q }); } return out; };
const cluster = (vals, tol) => { const s = [...vals].sort((a, b) => a - b), g = []; for (const v of s) { const l = g.at(-1); if (l && v - l.at(-1) <= tol) l.push(v); else g.push([v]); } return g.map((x) => x.reduce((a, b) => a + b, 0) / x.length); };

const grey = (v) => (v ? '#' + Math.min(215, v).toString(16).padStart(2, '0').repeat(3) : undefined);
export function findGrids(p) {
  const H = mergeCollinear(p.hs), V = mergeCollinear(p.vs), T = 14, all = [...H.map((q) => ({ q, d: 'h' })), ...V.map((q) => ({ q, d: 'v' }))], par = all.map((_, i) => i);
  const root = (i) => { while (par[i] !== i) i = par[i]; return i; };
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) { if (all[i].d === all[j].d) continue; const h = all[i].d === 'h' ? all[i].q : all[j].q, v = all[i].d === 'v' ? all[i].q : all[j].q; if (v.m >= h.a - T && v.m <= h.b + T && h.m >= v.a - T && h.m <= v.b + T) par[root(i)] = root(j); }
  const groups = new Map(); all.forEach((x, i) => { const r = root(i); if (!groups.has(r)) groups.set(r, { h: [], v: [] }); groups.get(r)[x.d].push(x.q); });
  const grids = [], rules = [];
  for (const g of groups.values()) {
    if (g.h.length < 2 || g.v.length < 1 || (g.v.length < 2 && g.h.length < 3)) { rules.push(...g.h.map((q) => ({ ...q, dir: 'h' })), ...g.v.map((q) => ({ ...q, dir: 'v' }))); continue; }
    let xs = cluster(g.v.map((q) => q.m), 12), ys = cluster(g.h.map((q) => q.m), 9); const x0 = Math.min(...g.h.map((q) => q.a)), x1 = Math.max(...g.h.map((q) => q.b));
    if (xs[0] - x0 > 40) xs.unshift(x0); if (x1 - xs.at(-1) > 40) xs.push(x1);
    const cov = (ls, m, a, b, tol) => { let c = 0; for (const q of ls) if (Math.abs(q.m - m) <= tol) c += Math.max(0, Math.min(q.b, b) - Math.max(q.a, a)); return c / Math.max(1, b - a); };
    const nx = xs.length - 1, ny = ys.length - 1; if (nx < 1 || ny < 1) continue;
    const right = (i, j) => cov(g.v, xs[j + 1], ys[i], ys[i + 1], 14) > 0.55, bottom = (i, j) => cov(g.h, ys[i + 1], xs[j], xs[j + 1], 11) > 0.55, seen = new Set(), cells = [];
    for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) { if (seen.has(i * 999 + j)) continue; let cs = 1, rs = 1; while (j + cs < nx && !right(i, j + cs - 1) && !seen.has(i * 999 + j + cs)) cs++; const open = (r) => { for (let k = 0; k < cs; k++) if (bottom(r, j + k)) return false; return true; }; while (i + rs < ny && open(i + rs - 1)) rs++; for (let a = 0; a < rs; a++) for (let b = 0; b < cs; b++) seen.add((i + a) * 999 + j + b); cells.push({ r: i, c: j, rs, cs, x0: xs[j], y0: ys[i], x1: xs[j + cs], y1: ys[i + rs] }); }
    grids.push({ xs, ys, cells, x0: xs[0], y0: ys[0], x1: xs.at(-1), y1: ys.at(-1), t: med(g.h.map((q) => q.t)), light: [...g.h, ...g.v].every((q) => q.light) ? med(g.h.map((q) => q.light)) : 0 });
  }
  return { grids, rules: mendRules(rules) };
}
// Tanka linija ispucala na skenu: komadi iste visine uz dužu paralelnu liniju su jedna linija.
function mendRules(rules) {
  const out = [], left = [...rules]; while (left.length) { const q = left.shift(), same = left.filter((o) => o.dir === q.dir && Math.abs(o.m - q.m) < 6); if (!same.length) { out.push(q); continue; }
    const all = [q, ...same], a = Math.min(...all.map((o) => o.a)), b = Math.max(...all.map((o) => o.b)), cov = all.reduce((s, o) => s + o.b - o.a, 0) / (b - a), long = rules.find((o) => !all.includes(o) && o.dir === q.dir && Math.abs(o.m - q.m) < 26 && Math.min(o.b, b) - Math.max(o.a, a) > 0.85 * (b - a));
    if (long && cov > 0.4) { out.push({ ...q, a, b, m: all.sort((x, y) => (y.b - y.a) - (x.b - x.a))[0].m }); for (const o of same) left.splice(left.indexOf(o), 1); } else out.push(q); }
  return out;
}

// Riječi -> redovi -> odsječci (dijelovi reda razdvojeni velikim razmakom).
export function toSegments(words) {
  const ws = [...words].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1)), lines = [];
  for (const w of ws) {
    const cy = w.base ?? w.y1, h = w.y1 - w.y0; let best = null, bd = 1e9;
    for (let k = lines.length - 1; k >= 0 && k > lines.length - 14; k--) { const l = lines[k], d = Math.abs(l.base - cy), ov = Math.min(l.y1, w.y1) - Math.max(l.y0, w.y0); if (ov > 0.45 * Math.min(h, l.h) && d < bd && d < 0.55 * Math.max(h, l.h)) { best = l; bd = d; } }
    if (best) { best.w.push(w); best.y0 = Math.min(best.y0, w.y0); best.y1 = Math.max(best.y1, w.y1); best.base = med(best.w.map((x) => x.base ?? x.y1)); best.h = med(best.w.map((x) => x.y1 - x.y0)); }
    else lines.push({ w: [w], y0: w.y0, y1: w.y1, base: cy, h });
  }
  const segs = [];
  for (const l of lines) {
    l.w.sort((a, b) => a.x0 - b.x0); const em = l.h / 0.78, gaps = l.w.slice(1).map((w, i) => w.x0 - l.w[i].x1).filter((g) => g > 0), small = gaps.filter((g) => g < 1.3 * em), typical = small.length >= 5 ? med(small) : Math.min(med(small) || em * 0.28, em * 0.36), cut = Math.max(0.85 * em, 2.6 * typical);
    let cur = [l.w[0]]; const put = () => segs.push(mkSeg(cur, l)); for (let i = 1; i < l.w.length; i++) { if (l.w[i].cut || uneven(l.w[i - 1], l.w[i]) || l.w[i].x0 - l.w[i - 1].x1 > cut) { put(); cur = []; } cur.push(l.w[i]); } put();
  }
  return segs;
}
const mkSeg = (w, line) => ({ w, line, x0: w[0].x0, x1: Math.max(...w.map((q) => q.x1)), y0: Math.min(...w.map((q) => q.y0)), y1: Math.max(...w.map((q) => q.y1)), base: med(w.map((q) => q.base ?? q.y1)) });

// Font: širina i visina iste riječi moraju dati istu veličinu slova samo u pravom fontu.
function fonts(words, measure) {
  const good = words.filter((w) => w.c >= 80 && w.t.replace(/[^\p{L}]/gu, '').length >= 4), err = { sans: [], serif: [] };
  for (const f of ['sans', 'serif']) for (const w of good.slice(0, 160)) { const m = measure(w.t, f, false); if (m.w > 0 && m.h > 0) err[f].push(Math.abs(Math.log(((w.x1 - w.x0) / m.w) / ((w.y1 - w.y0) / m.h)))); }
  const lines = new Map(); for (const w of words) if (w.c >= 75 && w.t.replace(/[^\p{L}\p{N}]/gu, '').length >= 3) { if (!lines.has(w.ln)) lines.set(w.ln, []); lines.get(w.ln).push(w); }
  const spread = { sans: [], serif: [] }; for (const f of ['sans', 'serif']) for (const L of lines.values()) { if (L.length < 2) continue; const v = L.map((w) => Math.log((w.x1 - w.x0) / (measure(w.t, f, false).w || 1))), m = med(v); for (const q of v) spread[f].push(Math.abs(q - m)); }
  const votes = spread.sans.length >= 8 ? Math.log((med(spread.serif) + 0.004) / (med(spread.sans) + 0.004)) : 0, byHeight = Math.log((med(err.serif) + 0.01) / (med(err.sans) + 0.01)), family = 2 * votes + byHeight < 0 ? 'serif' : 'sans'; words.why = { votes, byHeight };
  // Podebljano: izmjerena debljina poteza prema debljini iste riječi u običnom i u podebljanom fontu.
  for (const w of words) { const m = measure(w.t, family, false), B = measure(w.t, family, true); w.sizeH = m.h > 0 ? (w.y1 - w.y0) / m.h : 0; const byW = m.w > 0 && w.t.length > 3 ? (w.x1 - w.x0) / m.w : 0; if (byW && Math.abs(Math.log(w.sizeH / byW)) > 0.15) w.sizeH = byW; /* kutija zahvatila nešto iznad reda */ w.q = m.s && w.sizeH ? w.stroke / (m.s * w.sizeH) : 0; w.gap = m.s ? B.s / m.s - 1 : 0; }
  const qs = words.filter((w) => w.q && w.t.replace(/[^\p{L}\p{N}]/gu, '').length >= 3).map((w) => w.q).sort((a, b) => a - b), cal = qs[Math.floor(qs.length * 0.4)] || 1;
  for (const w of words) { w.br = w.gap > 0.08 ? Math.max(-1, Math.min(2, (w.q / cal - 1) / w.gap)) : 0; w.b = w.known ?? w.br > 0.55; }
  return family;
}
const segBold = (ws, big = false) => { // cijeli odsječak zajedno, pa tek onda pojedine riječi
  if (ws.some((w) => w.known != null)) { for (const w of ws) w.b = !!w.known; return; } // digitalan fajl sam kaže šta je podebljano
  const L = ws.filter((w) => /[\p{L}\p{N}]/u.test(w.t)); if (!L.length) return; let s = 0, n = 0; for (const w of L) { const k = Math.min(8, w.t.length); s += k * w.br; n += k; } const avg = s / n, lo = Math.min(...L.filter((w) => w.t.length > 2 || L.length < 3).map((w) => w.br)), hi = Math.max(...L.map((w) => w.br));
  if (n < 5 && !(avg > 0.85)) { for (const w of ws) w.b = false; return; }
  if (big && avg > 0.35) { for (const w of ws) w.b = true; return; } /* krupan naslov: prag je niži */
  if (avg > 0.55 && (lo > 0.15 || L.length < 3)) { for (const w of ws) w.b = true; return; } if (avg < 0.3 && (hi < 0.8 || L.length < 3)) { for (const w of ws) w.b = false; return; }
  ws.forEach((w, i) => { if (w.t.length < 4) { const a = ws[i - 1], b = ws[i + 1]; if (a && b && a.b === b.b) w.b = a.b; else if (a && !/[\p{L}\p{N}]/u.test(w.t)) w.b = a.b; } });
};
const sizeOf = (ws, family, measure) => { const v = []; for (const w of ws) { if (w.t.replace(/[^\p{L}\p{N}]/gu, '').length < 3) continue; const m = measure(w.t, family, w.b); if (m.w) v.push((w.x1 - w.x0) / m.w); } if (v.length) return med(v); return med(ws.map((w) => w.sizeH).filter(Boolean)) || 30; };

const LOW = 70;
const wordHtml = (ws, base = false) => { let out = '', open = false; ws.forEach((w, i) => { const b = !!w.b && !base; if (b !== open && open) { out += '</b>'; open = false; } if (i) out += ' '; if (b && !open) { out += '<b>'; open = true; } out += (w.c < LOW || w.ask) && /[\p{L}\p{N}]/u.test(w.t) ? `<mark data-w="${w.i}">${esc(w.t)}</mark>` : esc(w.t); }); return out + (open ? '</b>' : ''); };

const isBullet = (t) => /^(?:[-–•·▪*]|\(?\d{1,2}[.)]|[a-zčćšžđа-шђјљњћџ][)])$/iu.test(t);

// Red koji počinje sa „Tel:" ili je samo mejl stoji za sebe, ne nastavlja prethodnu rečenicu.
const MAIL = /^\S+@\S+\.\S+$/, startsRecord = (ws, only) => (ws.length === 1 && MAIL.test(ws[0].t)) || (!only && /^\p{Lu}/u.test(ws[0].t) && ws.slice(0, 3).some((w) => /^[\p{L}.\/-]+:$/u.test(w.t)));

function paragraph(segs, ctx) {
  const { family, k, measure } = ctx, all = segs.flatMap((s) => s.w), size = med(segs.map((s) => s.size)), left = Math.min(...segs.map((s) => s.x0)), right = Math.max(...segs.map((s) => s.x1)), em = size;
  const sp = measure('n n', family, false).w - 2 * measure('n', family, false).w || 0.27, n = segs.length;
  const ind = n > 1 ? segs[0].x0 - segs[1].x0 : 0, indOk = Math.abs(ind) < 0.7 * em || (ind > 0 && ind < 3.4 * em && right - segs[0].x1 < 1.5 * em && (n > 2 || segs[1].x1 < right - 1.5 * em)), dl = n > 1 ? Math.max(...segs.slice(1).map((s) => Math.abs(s.x0 - segs[1].x0)), indOk ? 0 : 9999) : 0, cs = segs.map((s) => (s.x0 + s.x1) / 2), dc = Math.max(...cs) - Math.min(...cs), dr = right - Math.min(...segs.map((s) => s.x1));
  let align = 'left'; if (n > 1) { const inner = segs.slice(0, -1), rj = inner.every((s) => right - s.x1 < 0.45 * em); if (dl < 0.7 * em) align = n >= 3 && rj && ctx.just(inner, left, right) ? 'justify' : 'left'; else if (dr < 0.7 * em && dr < 0.6 * dc) align = 'right'; else if (dc < 0.9 * em) align = 'center'; else if (dr < 0.7 * em) align = 'right'; }
  else { const c = cs[0], w = right - left; if (Math.abs(c - ctx.mid) < 0.9 * em && left - ctx.left > 2.5 * em && ctx.right - right > 2.5 * em) align = 'center'; else if (ctx.right - right < 0.8 * em && left - ctx.mid > 0) align = 'right'; void w; }
  const narrow = right - left < 14 * em || all.length / n < 3, list = n > 2 && segs.every((s, i) => /^[„"(]?\p{Lu}/u.test(s.w[0].t) && (i === n - 1 || /[.;:!?]$/.test(s.w.at(-1).t))); /* svaki red je svoja rečenica: spisak, ne pasus */ const bold = all.every((w) => w.b || !/[\p{L}\p{N}]/u.test(w.t)); let html = '';
  segs.forEach((s, i) => { if (i) { const p = segs[i - 1], need = p.x1 + sp * size + (s.w[0].x1 - s.w[0].x0), short = align === 'left' || align === 'justify' ? need < right - 0.35 * em : true; html += short || narrow || list || isBullet(s.w[0].t) || startsRecord(s.w) || startsRecord(p.w, true) ? '<br>' : ' '; } html += wordHtml(s.w, bold); });
  const pitch = n > 1 ? (segs.at(-1).base - segs[0].base) / (n - 1) : size * 1.2, pt = Math.max(5, Math.round(size / k * 2) / 2), lh = Math.max(1, Math.min(2.2, pitch / k / pt)), M = METRICS[family], base = segs[0].base / k, top = base - (lh * pt - (M.asc + M.desc) * pt) / 2 - M.asc * pt;
  const pad = n > 1 ? 0.6 : 0; let x = left / k, w = (right - left) / k + pad;
  if (n === 1) { const slack = pt * 1.2; if (align === 'center') { x -= slack; w += 2 * slack; } else if (align === 'right') { x -= slack; w += slack + 0.5; } else w += slack; } else { x -= align === 'left' || align === 'justify' ? 0 : 1; w += align === 'left' ? (right - left) / k * 0.012 + 0.6 : align === 'justify' ? 0.6 : 2; }
  const indent = n > 1 && align !== 'center' && align !== 'right' && segs[0].x0 - segs[1].x0 > 0.8 * em && segs.slice(1).every((s) => Math.abs(s.x0 - segs[1].x0) < 0.8 * em) ? (segs[0].x0 - segs[1].x0) / k : 0;
  return { id: newId(), type: 'text', x, y: top, w, size: pt, lh: Math.round(lh * 100) / 100, align, bold, font: family, html, indent, lines: n, src: { x0: left, y0: segs[0].y0, x1: right, y1: segs.at(-1).y1 } };
}

function cellContent(ws, ctx, cell) {
  if (!ws.length) return { html: '', align: 'left', bold: false, size: null };
  const segs = toSegments(ws), rows = []; for (const s of segs.sort((a, b) => a.base - b.base || a.x0 - b.x0)) { const r = rows.at(-1); if (r && r[0].line === s.line) r.push(s); else rows.push([s]); }
  for (const s of segs) segBold(s.w); const bold = ws.every((w) => w.b || !/[\p{L}\p{N}]/u.test(w.t)), size = med(segs.map((s) => sizeOf(s.w, ctx.family, ctx.measure))), x0 = Math.min(...ws.map((w) => w.x0)), x1 = Math.max(...ws.map((w) => w.x1));
  const L = x0 - cell.x0, R = cell.x1 - x1, align = R < L * 0.55 && L - R > size * 0.8 ? 'right' : Math.abs(L - R) < size * 0.7 && L > size * 0.9 ? 'center' : 'left';
  let html = ''; rows.forEach((r, i) => { if (i) { const p = rows[i - 1], end = Math.max(...p.map((s) => s.x1)), f = r[0].w[0]; html += end + 0.3 * size + (f.x1 - f.x0) < cell.x1 - Math.min(L, size) || isBullet(f.t) ? '<br>' : ' '; } html += r.map((s) => wordHtml(s.w, bold)).join(' &nbsp; '); });
  return { html, align, bold, size, one: rows.length === 1, src: { x0, y0: Math.min(...ws.map((w) => w.y0)), x1, y1: Math.max(...ws.map((w) => w.y1)) } };
}

// Zaglavlje tabele je ili cijelo podebljano ili nije: kratke riječi se same ne mogu pouzdano izmjeriti.
const fixCodes = (cells) => { for (const c of new Set(cells.map((q) => q.c))) { const col = cells.filter((q) => q.c === c && q.r > 0 && q.one && /^[A-Za-z]{0,2}\d{2,}$/.test(q.html)); sameShape(col.map((q) => q.html)).forEach((t, i) => { col[i].html = t; }); } };
const headBold = (cells) => { fixCodes(cells); const z = med(cells.map((c) => c.size).filter(Boolean)); for (const c of cells) if (c.size > 1.3 * z && c.one) c.size = z; // jedna krupna ćelija je pogrešna mjera, ne namjera
  const H = cells.filter((c) => c.r === 0 && c.html), len = (c) => c.html.replace(/<[^>]+>/g, '').length, all = H.reduce((a, c) => a + len(c), 0), b = H.reduce((a, c) => a + (c.bold ? len(c) : 0), 0); if (H.length > 1 && b >= 0.45 * all) for (const c of H) { c.bold = true; c.html = c.html.replace(/<\/?b>/g, ''); }
  // Jedna podebljana ćelija, a ni red ni kolona nisu: to je deblji otisak, ne stil.
  const B = cells.filter((c) => c.r > 0 && c.src); for (const c of B) if (c.bold) { const col = B.filter((o) => o !== c && o.c === c.c), row = B.filter((o) => o !== c && o.r === c.r); if (col.length > 1 && row.length && col.filter((o) => o.bold).length <= 0.2 * col.length && !row.some((o) => o.bold)) c.off = true; } for (const c of B) if (c.off) { c.bold = false; delete c.off; } };

// Tabele bez linija: bar 3 reda sa 3+ kolone koje se poklapaju po širini.
function looseTables(segs) {
  const lines = []; for (const s of segs) { let l = lines.find((q) => q.line === s.line); if (!l) lines.push(l = { line: s.line, s: [], base: s.base, h: s.line.h }); l.s.push(s); }
  lines.sort((a, b) => a.base - b.base); const tables = []; let i = 0;
  while (i < lines.length) {
    if (lines[i].s.length < 3) { i++; continue; }
    let cols = lines[i].s.map((s) => [s.x0, s.x1]).sort((a, b) => a[0] - b[0]), j = i + 1, take = [lines[i]], strong = 1; const gapOK = (c) => c.every((q, n) => !n || q[0] - c[n - 1][1] > 14);
    for (; j < lines.length; j++) {
      const L = lines[j]; if (L.base - lines[j - 1].base > Math.max(4.2 * L.h, 90)) break;
      const next = cols.map((c) => [...c]); let ok = true, extra = 0; const used = new Set();
      for (const s of L.s) { const hit = next.map((c, n) => [Math.min(c[1], s.x1) - Math.max(c[0], s.x0), n]).filter(([o]) => o > -10); if (hit.length === 1 || (hit.length > 1 && hit.filter(([o]) => o > 4).length === 1)) { const n = hit.sort((a, b) => b[0] - a[0])[0][1]; if (used.has(n)) { ok = false; break; } used.add(n); next[n] = [Math.min(next[n][0], s.x0), Math.max(next[n][1], s.x1)]; } else if (!hit.length) { extra++; next.push([s.x0, s.x1]); } else { ok = false; break; } }
      next.sort((a, b) => a[0] - b[0]); if (!ok || extra > 1 || !gapOK(next) || (L.s.length < 2 && (L.s[0].x1 - L.s[0].x0 > 0.5 * (next.at(-1)[1] - next[0][0]) || used.has(0)))) break; if (L.s.length === 2 && strong < 2 && cols.length > 3) break;
      cols = next; take.push(L); if (L.s.length >= 3) strong++;
    }
    while (take.length && take.at(-1).s.length < 2) take.pop();
    if (strong >= 3 && cols.length >= 3) { tables.push({ cols, lines: take }); i += take.length; } else i++;
  }
  return tables;
}

/** ctxIn: { W,H (pt), measure(text,family,bold)->{w,h} na 1px, cropImage(rect px)->dataURL, sampleColor(rect px)->'#rrggbb'|null } */
export async function buildPage(p, read, ctxIn) {
  const k = p.w / ctxIn.W, words = read.words.filter((w) => w.c > 22 || w.t.length > 3); words.forEach((w, i) => { w.i = i; });
  const { pics, bands } = ctxIn.features || features(p, words), { grids, rules } = findGrids(p);
  const inside = (w, r, q = 6) => (w.x0 + w.x1) / 2 > r.x0 - q && (w.x0 + w.x1) / 2 < r.x1 + q && (w.y0 + w.y1) / 2 > r.y0 - q && (w.y0 + w.y1) / 2 < r.y1 + q;
  let live = words.filter((w) => !pics.some((r) => !r.frame && inside(w, r, 0) && (w.c < 72 || w.t.length < 3) && !(r.y1 - r.y0 < 75 && w.x1 - w.x0 > 0.5 * (r.x1 - r.x0) && w.t.length > 5)));
  const family = fonts(live, ctxIn.measure), blocks = [], ctx = { ...ctxIn, family, k };

  for (const r of pics) { if (r.sub) continue; const over = live.filter((w) => inside(w, r, 0)); if (r.y1 - r.y0 < 75 && over.length && over.reduce((a, w) => a + (w.x1 - w.x0), 0) > 0.5 * (r.x1 - r.x0)) continue; if (grids.some((g) => r.x0 > g.x0 - 8 && r.x1 < g.x1 + 8 && r.y0 > g.y0 - 8 && r.y1 < g.y1 + 8 && (r.y1 - r.y0) < 60)) continue; const q = { x0: r.x0 - 6, y0: r.y0 - 6, x1: r.x1 + 6, y1: r.y1 + 6, frame: r.frame }, src = await ctxIn.cropImage(q, live); if (src) blocks.push({ id: newId(), type: 'image', x: q.x0 / k, y: q.y0 / k, w: (q.x1 - q.x0) / k, h: (q.y1 - q.y0) / k, src }); }

  const color = async (r) => { const d = bands.find((b) => Math.min(b.x1, r.x1) - Math.max(b.x0, r.x0) > 0.6 * (r.x1 - r.x0) && Math.min(b.y1, r.y1) - Math.max(b.y0, r.y0) > 0.6 * (r.y1 - r.y0)); const bg = await ctxIn.sampleColor(d || r, !!d); return { bg, fg: d ? '#ffffff' : null, band: !!d }; }, ink = (r) => ctxIn.inkColor?.(r) || null;
  for (const g of grids) {
    const ws = live.filter((w) => inside(w, g)); if (!ws.length && g.cells.length < 4) { for (const y of [g.y0, g.y1]) rules.push({ dir: 'h', a: g.x0, b: g.x1, m: y, t: 3 }); for (const x of [g.x0, g.x1]) rules.push({ dir: 'v', a: g.y0, b: g.y1, m: x, t: 3 }); continue; }
    live = live.filter((w) => !ws.includes(w)); const cells = []; for (const c of g.cells) { const o = cellContent(ws.filter((w) => inside(w, c, 0)), ctx, c); cells.push({ r: c.r, c: c.c, rs: c.rs, cs: c.cs, ...o, size: o.size ? Math.round(o.size / k * 2) / 2 : null, ...(await color({ x0: c.x0 + 8, y0: c.y0 + 8, x1: c.x1 - 8, y1: c.y1 - 8 })) }); const z = cells.at(-1); if (!z.fg && z.src) z.fg = ink(z.src); delete z.band; }
    for (const q of cells) if (q.r === 0 && q.src && q.align === 'left' && q.cs === 1) { const c = g.cells.find((z) => z.r === q.r && z.c === q.c), below = cells.filter((z) => z.c === q.c && z.r > 0 && z.src && z.cs === 1); if (c && q.src.x1 - q.src.x0 > 0.6 * (c.x1 - c.x0) && c.x1 - q.src.x1 < q.src.x0 - c.x0 + 6 && below.length && below.every((z) => z.align === 'right')) q.align = 'right'; }
    headBold(cells); const size = med(cells.map((c) => c.size).filter(Boolean)) || 10;
    blocks.push({ id: newId(), type: 'table', x: g.x0 / k, y: g.y0 / k, w: (g.x1 - g.x0) / k, border: true, lineColor: grey(g.light), line: Math.min(1.5, Math.max(0.5, g.t / k)), font: family, size, cols: g.xs.slice(1).map((x, i) => (x - g.xs[i]) / k), rows: g.ys.slice(1).map((y, i) => ({ h: (y - g.ys[i]) / k })), cells, src: { x0: g.x0, y0: g.y0, x1: g.x1, y1: g.y1 } });
  }

  const bodyH = med(live.filter((w) => w.t.length > 2).map((w) => w.sizeH).filter(Boolean)); let segs = toSegments(live); for (const s of segs) { segBold(s.w, med(s.w.map((w) => w.sizeH).filter(Boolean)) > 1.25 * bodyH); s.size = sizeOf(s.w, family, ctxIn.measure); }
  // Dva podnaslova u istom redu (Izvođač / Naručilac) imaju isti stil.
  const isText = (w) => /[\p{L}\p{N}]/u.test(w.t), whole = (s) => s.w.every((w) => w.b || !isText(w)), brOf = (s) => { const L = s.w.filter((w) => w.t.length > 2); return L.reduce((a, w) => a + w.br, 0) / Math.max(1, L.length); };
  for (const s of segs) if (s.w[0].known == null && !whole(s) && s.w.length <= 4 && brOf(s) > 0.2 && segs.some((o) => o !== s && o.line === s.line && whole(o) && o.w.length <= 4 && Math.abs(o.size - s.size) < 0.15 * s.size)) { for (const w of s.w) w.b = true; s.size = sizeOf(s.w, family, ctxIn.measure); }
  for (const s of segs) if (s.w[0].known == null && !whole(s) && s.w.length <= 3 && /:$/.test(s.w.at(-1).t) && brOf(s) > 0.41 && !segs.some((o) => o !== s && o.line === s.line && !whole(o) && brOf(o) < 0.3)) { for (const w of s.w) w.b = true; s.size = sizeOf(s.w, family, ctxIn.measure); }
  for (const t of looseTables(segs)) {
    const used = new Set(t.lines.flatMap((l) => l.s)); segs = segs.filter((s) => !used.has(s)); const C = t.cols, xs = [C[0][0] - 8, ...C.slice(1).map((c, i) => (c[0] + C[i][1]) / 2), C.at(-1)[1] + 8], rows = [];
    for (const l of t.lines) { const cont = rows.length && l.s.length < Math.min(3, C.length) && !(l.s.length > 1 && l.s.some((s) => /\d[.,]\d\d\b/.test(s.w.map((w) => w.t).join(' ')))) && !l.s.some((s) => s.x0 < C[0][1] + 6) && l.base - rows.at(-1).last < 2 * l.h; const row = cont ? rows.at(-1) : { cells: C.map(() => []), y0: l.line.y0, last: 0 }; if (!cont) rows.push(row); row.last = l.base; row.y1 = l.line.y1; for (const s of l.s) { const n = xs.findIndex((x, i) => i && (s.x0 + s.x1) / 2 < x) - 1; row.cells[Math.max(0, n)].push(...s.w); } }
    const ys = [rows[0].y0 - 8, ...rows.slice(1).map((r, i) => (r.y0 + rows[i].y1) / 2), rows.at(-1).y1 + 8], cells = [], below = Math.max(14, 0.9 * med(rows.map((r) => r.y1 - r.y0)));
    // Obojeno zaglavlje i linije pokazuju pravu širinu tabele, šira je od samog teksta.
    const head = bands.find((d) => Math.min(d.y1, rows[0].y1) - Math.max(d.y0, rows[0].y0) > 0.6 * (rows[0].y1 - rows[0].y0) && d.x0 < C[0][1] && d.x1 > C.at(-1)[0]), wide = rules.filter((q) => q.dir === 'h' && q.m > ys[0] - 14 && q.m < ys.at(-1) + below && q.a < C[1][0] && q.b > C.at(-2)[1]);
    if (head) { ys[0] = head.y0; if (rows.length > 1 && head.y1 < rows[1].y0 + 6) ys[1] = head.y1; }
    for (const q of [...(head ? [{ a: head.x0, b: head.x1 }] : []), ...wide]) { xs[0] = Math.min(xs[0], q.a); xs[xs.length - 1] = Math.max(xs.at(-1), q.b); }
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < C.length; c++) { const box = { x0: C[c][0], x1: C[c][1], y0: ys[r], y1: ys[r + 1] }, o = cellContent(rows[r].cells[c], ctx, box); cells.push({ r, c, rs: 1, cs: 1, ...o, size: o.size ? Math.round(o.size / k * 2) / 2 : null, ...(await color({ x0: box.x0, x1: box.x1, y0: ys[r] + 4, y1: ys[r + 1] - 4 })) }); const z = cells.at(-1); if (!z.fg && z.src) z.fg = ink(z.src); delete z.band; }
    // Blago obojeni redovi: porede se međusobno, da sjenka skenera ne prođe kao boja.
    if (ctxIn.tint) { const T = ctxIn.tint(rows.map((_, i) => ({ x0: xs[0], x1: xs.at(-1), y0: ys[i] + 5, y1: ys[i + 1] - 5 }))); T.forEach((c, i) => { if (c) for (const q of cells) if (q.r === i && !q.fg) q.bg = c; else if (q.r === i && !q.bg) q.bg = c; }); }
    for (let c = 0; c < C.length; c++) { const col = cells.filter((q) => q.c === c && q.html && q.src); const dl = med(col.map((q) => q.src.x0 - C[c][0])), dr = med(col.map((q) => C[c][1] - q.src.x1)), a = dr < dl * 0.6 ? 'right' : 'left'; for (const q of cells) if (q.c === c) q.align = a; }
    // Kolona počinje tamo gdje joj počinje tekst, da razmaci ostanu kao na papiru.
    { const pad = 4 * k, al = C.map((_, c) => cells.find((q) => q.c === c)?.align); for (let c = 1; c < C.length; c++) { const L1 = C[c - 1][1] + 2, R0 = C[c][0] - 2; if (al[c] === 'left') xs[c] = Math.max(L1, C[c][0] - pad); else if (al[c - 1] === 'right') xs[c] = Math.min(R0, C[c - 1][1] + pad); } if (!head && !wide.length) { if (al[0] === 'left') xs[0] = C[0][0] - pad; if (al.at(-1) === 'right') xs[xs.length - 1] = C.at(-1)[1] + pad; } }
    // Red sa opisom u više redova: ostale ćelije stoje gore, kao na papiru.
    rows.forEach((_, r) => { const R = cells.filter((q) => q.r === r && q.src), many = R.filter((q) => !q.one), single = R.filter((q) => q.one); if (!many.length || !single.length) return; const y = Math.min(...many.map((q) => q.src.y0)); if (med(single.map((q) => Math.abs(q.src.y0 - y))) < 0.35 * med(single.map((q) => q.src.y1 - q.src.y0)) + 4) for (const q of cells) if (q.r === r) q.top = true; });
    headBold(cells); const lined = rules.filter((q) => q.dir === 'h' && q.a < C[1][0] && q.b > C.at(-2)[1] && q.m > ys[0] - 14 && q.m < ys.at(-1) + below); for (const q of lined) { let n = 0; ys.forEach((y, i) => { if (Math.abs(y - q.m) < Math.abs(ys[n] - q.m)) n = i; }); ys[n] = q.m; q.used = n; }
    blocks.push({ id: newId(), type: 'table', x: xs[0] / k, y: ys[0] / k, w: (xs.at(-1) - xs[0]) / k, border: false, lineColor: grey(lined.length && lined.every((q) => q.light) ? med(lined.map((q) => q.light)) : 0), line: 0.75, topLine: lined.some((q) => q.used === 0), font: family, size: med(cells.map((c) => c.size).filter(Boolean)) || 10, cols: xs.slice(1).map((x, i) => (x - xs[i]) / k), rows: rows.map((r, i) => ({ h: (ys[i + 1] - ys[i]) / k, line: lined.some((q) => q.used === i + 1) })), cells, src: { x0: xs[0], y0: ys[0], x1: xs.at(-1), y1: ys.at(-1) } });
  }

  for (const q of rules) { if (q.used !== undefined) continue; const b = q.dir === 'h' ? { x: q.a / k, y: (q.m - q.t / 2) / k, w: (q.b - q.a) / k, h: Math.max(0.5, q.t / k * 0.7) } : { x: (q.m - q.t / 2) / k, y: q.a / k, w: Math.max(0.5, q.t / k * 0.7), h: (q.b - q.a) / k }; blocks.push({ id: newId(), type: 'rule', ...b, color: grey(q.light) }); }

  const xsL = segs.map((s) => s.x0), xsR = segs.map((s) => s.x1); for (const b of blocks) if (b.type === 'table') { xsL.push(b.x * k); xsR.push((b.x + b.w) * k); }
  ctx.left = Math.min(p.w * 0.2, ...xsL); ctx.right = Math.max(p.w * 0.8, ...xsR); ctx.mid = (ctx.left + ctx.right) / 2; ctx.just = (inner, l, r) => inner.some((s) => { const g = s.w.slice(1).map((w, i) => w.x0 - s.w[i].x1); return Math.max(...g, 0) > 0.42 * s.size; }) || inner.every((s) => r - s.x1 < 4);
  segs.sort((a, b) => a.base - b.base || a.x0 - b.x0); const paras = [];
  for (const s of segs) {
    const em = s.size; let best = null;
    for (const b of paras) { const q = b.at(-1), pitch = s.base - q.base, bl = b[0]; if (pitch < 0.8 * em || pitch > 1.95 * em || q.line === s.line) continue; if (Math.abs(q.size - em) > 0.13 * Math.max(q.size, em)) continue; if (b.length > 1 && Math.abs(pitch - (q.base - b.at(-2).base)) > 0.24 * em) continue;
      const l = Math.abs(s.x0 - q.x0) < 0.75 * em || (b.length === 1 && q.x0 - s.x0 > 0 && q.x0 - s.x0 < 3.4 * em && q.x1 > s.x0 + 12 * em), c = Math.abs((s.x0 + s.x1) - (q.x0 + q.x1)) < 1.1 * em, r = Math.abs(s.x1 - q.x1) < 0.5 * em; if (!l && !c && !r) continue; const wa = Math.min(s.x1 - s.x0, q.x1 - q.x0), wb = Math.max(s.x1 - s.x0, q.x1 - q.x0); if (!l && wa < 0.4 * wb && wb > 0.8 * (ctx.right - ctx.left)) continue; if (Math.min(s.x1, q.x1) - Math.max(s.x0, q.x0) < 0) continue;
      const headB = (z) => z.w.every((w) => w.b), end = /[.:!?;]$/.test(q.w.at(-1).t); if (headB(q) !== headB(s) && Math.min(q.x1 - q.x0, s.x1 - s.x0) < 0.6 * Math.max(q.x1 - q.x0, s.x1 - s.x0) && !l) continue; void end; void bl; best = b; }
    if (best) best.push(s); else paras.push([s]);
  }
  // Podnaslov u boji iznad običnog teksta je poseban blok, da zadrži svoju boju.
  for (let i = 0; i < paras.length; i++) { const b = paras[i]; if (b.length > 1 && whole(b[0]) && !whole(b[1]) && ink(b[0])) paras.splice(i, 1, [b[0]], b.slice(1)); }
  for (const b of paras) { const o = paragraph(b, ctx); const d = await color({ x0: o.src.x0 - 4, y0: o.src.y0, x1: o.src.x1 + 4, y1: o.src.y1 }); if (d.band) o.fg = d.fg; else o.fg = ink(o.src); blocks.push(o); }
  // Skoro iste veličine slova na strani su ista veličina.
  const pop = new Map(), each = (f) => { for (const b of blocks) { if (b.type === 'text') f(b, b.lines); if (b.cells) for (const c of b.cells) if (c.size) f(c, 1); } }; each((o, n) => pop.set(o.size, (pop.get(o.size) || 0) + n * Math.min(60, o.html.length))); const order = [...pop].sort((a, b) => b[1] - a[1]).map(([z]) => z);
  each((o) => { const z = order.find((q) => Math.abs(q - o.size) <= Math.max(0.5, o.size * 0.055)); if (z && z !== o.size) { if (o.lh) { const c = o.y + o.lh * o.size / 2; o.lh = Math.round(o.lh * o.size / z * 100) / 100; o.y = c - o.lh * z / 2; } o.size = z; } });
  for (const d of bands) { const inTable = grids.some((g) => d.x0 > g.x0 - 20 && d.x1 < g.x1 + 20 && d.y0 > g.y0 - 20 && d.y1 < g.y1 + 20); const row = blocks.some((b) => b.type === 'table' && !b.border && d.y0 / k > b.y - 8 && d.y1 / k < b.y + 40); if (!inTable && !row) blocks.unshift({ id: newId(), type: 'fill', x: d.x0 / k, y: d.y0 / k, w: (d.x1 - d.x0) / k, h: (d.y1 - d.y0) / k, color: (await ctxIn.sampleColor(d, true)) || '#333' }); }
  blocks.sort((a, b) => (a.type === 'fill' ? -1 : 0) - (b.type === 'fill' ? -1 : 0) || a.y - b.y || a.x - b.x);
  return { w: ctxIn.W, h: ctxIn.H, blocks, words, font: family, scale: k };
}
