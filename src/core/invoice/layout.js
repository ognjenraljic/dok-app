// Slaganje riječi u redove (uz ispravljanje nagiba) i ćelije.
import { norm } from './text.js';

/** O/l/I u riječi koja je inače sva od cifara i znakova je greška skena. */
function cleanWord(w) {
  let t = w.t;
  if (/^[\dOoОоlI|.,/:%()-]+$/.test(t) && /\d/.test(t) && t.length > 1) t = t.replace(/[OoОо]/g, '0').replace(/[lI|]/g, '1');
  else t = t.replace(/(?<=\d)[OО](?=\d)/g, '0'); // šifre tipa A-2O5
  return t === w.t ? w : { ...w, t, c: (w.c ?? 100) * 0.8 };
}

const median = (a) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);

function estimateSkew(words, h) {
  const slopes = [];
  const byX = [...words].sort((a, b) => a.x0 - b.x0);
  for (let i = 0; i < byX.length; i++) {
    const a = byX[i];
    const ay = (a.y0 + a.y1) / 2;
    for (let j = i + 1; j < byX.length; j++) {
      const b = byX[j];
      if (b.x0 - a.x1 > 4 * h) break;
      const dy = (b.y0 + b.y1) / 2 - ay;
      const dx = (b.x0 + b.x1 - a.x0 - a.x1) / 2;
      if (b.x0 >= a.x1 && dx > 2 * h && Math.abs(dy) < 0.4 * h) {
        slopes.push(dy / dx);
        break;
      }
    }
  }
  return slopes.length >= 5 ? median(slopes) : 0;
}

export function makeSegment(words, line) {
  const text = words.map((w) => w.t).join(' ');
  return {
    words,
    line,
    text,
    n: norm(text),
    x0: Math.min(...words.map((w) => w.x0)),
    x1: Math.max(...words.map((w) => w.x1)),
    y0: Math.min(...words.map((w) => w.y0)),
    y1: Math.max(...words.map((w) => w.y1)),
  };
}

/** Dijeli riječi reda na ćelije gdje je razmak veći od `gap`. */
/** `k` je najveći razmak unutar ćelije u odnosu na visinu slova (naslovi imaju krupniji razmak). */
export function splitWords(words, k, line, h) {
  const out = [];
  let cur = [];
  for (const w of words) {
    const prev = cur[cur.length - 1];
    // Word zna ćeliju svake riječi, pa se razmak gleda samo tamo gdje ćelija nema
    if (prev && (w.cell !== prev.cell || (w.cell == null && w.x0 - prev.x1 > k * Math.max(h, Math.min(w.y1 - w.y0, prev.y1 - prev.y0))))) {
      out.push(makeSegment(cur, line));
      cur = [];
    }
    cur.push(w);
  }
  if (cur.length) out.push(makeSegment(cur, line));
  return out;
}

export function buildLines(page) {
  const words = (page.words || []).filter((w) => w.t && w.t.trim() && !/^[|_—–-]+$/.test(w.t.trim())).map(cleanWord);
  if (!words.length) return { lines: [], h: 10, index: page.index };
  const h = median(words.map((w) => w.y1 - w.y0)) || 10;
  const k = estimateSkew(words, h);
  const items = words.map((w) => ({ w, y: (w.y0 + w.y1) / 2 - k * ((w.x0 + w.x1) / 2) })).sort((a, b) => a.y - b.y);
  const groups = [];
  for (const it of items) {
    const g = groups[groups.length - 1];
    if (g && it.y - g.y < 0.55 * h) {
      g.items.push(it);
      g.y += (it.y - g.y) / g.items.length;
    } else groups.push({ y: it.y, items: [it] });
  }
  const lines = groups.map((g, i) => {
    const ws = g.items.map((it) => it.w).sort((a, b) => a.x0 - b.x0);
    const line = { y: g.y, i, page: page.index, words: ws, text: ws.map((w) => w.t).join(' ') };
    line.n = norm(line.text);
    line.segs = splitWords(ws, 0.7, line, h);
    return line;
  });
  return { lines, h, index: page.index, width: page.width, height: page.height };
}
