// Tabela stavki: zaglavlje po rječniku, kolone po x položaju.
import { norm, numbersIn, isNumericText, round2 } from './text.js';
import { splitWords, makeSegment } from './layout.js';

const COLS = [
  ['vatAmt', /(iznos\s*(pdv|poreza))|(pdv\s*iznos)/],
  ['vatRate', /(stopa)|((pdv|porez|vat)\s*\(?%)|(%\s*(pdv|poreza))/],
  ['price', /cij|cen[ae]\b|price/],
  ['discount', /rabat|popust|discount/],
  ['qty', /kolic|^kol\b|^kol\.|qty|quantity/],
  ['unit', /^j\s*\.?\s*m\b|^jm|jed.*(mj|mer)|^jedinica|^mjera|^mera|^unit$/],
  ['base', /osnovic|bez\s*pdv|^neto/],
  ['no', /^(r\s*\.?\s*b|red|rb|rbr|#|poz|no\.?$)/],
  ['code', /sifra|^kod\b|code|sku|katal/],
  ['desc', /opis|naziv|artik|roba|usluge|usluga|description|proizvod/],
  ['total', /ukupno|iznos|vrijednost|vrednost|total|amount|sa\s*pdv/],
  ['pdv', /^(pdv|vat|porez)$/],
];

const classify = (n) => COLS.find(([, re]) => re.test(n))?.[0] ?? null;
export const TOTALS_RE = /^(ukupno|ukupan|sveukupno|svega|zbir|osnovica|por[ez]+[sz]?ka osnovica|za uplatu|za placanje|za naplatu|total|subtotal|medjuzbir|iznos bez|iznos pdv|slovima|rekapitulacija|pdv\b|porez\b|napomena)/;

function headerAt(lines, i, h) {
  for (const span of [2, 1]) {
    const band = lines.slice(i, i + span);
    if (band.length < span || (span === 2 && band[1].y - band[0].y > 1.9 * h)) continue;
    if (span === 2 && band.some((l) => l.segs.some((s) => isNumericText(s.text)))) continue;
    // u Wordu se zna koje riječi čine ćeliju, i kad je naslov kolone prelomljen u tri reda
    const ids = new Set(band.flatMap((l) => l.words).map((w) => w.cell).filter((c) => c != null)); let end = i + span;
    if (ids.size) while (end < lines.length && lines[end].words.every((w) => ids.has(w.cell))) band.push(lines[end++]);
    const cells = [];
    for (const seg of band.flatMap((l) => splitWords(l.words, 0.85, l, h))) {
      const hit = cells.find((c) => (seg.words[0].cell != null ? c.words[0].cell === seg.words[0].cell : Math.min(c.x1, seg.x1) - Math.max(c.x0, seg.x0) > 0));
      if (hit) {
        hit.words.push(...seg.words);
        hit.x0 = Math.min(hit.x0, seg.x0);
        hit.x1 = Math.max(hit.x1, seg.x1);
      } else cells.push({ words: [...seg.words], x0: seg.x0, x1: seg.x1 });
    }
    const cols = cells
      .map((c) => ({ x0: c.x0, x1: c.x1, key: classify(norm(c.words.map((w) => w.t).join(' '))) }))
      .sort((a, b) => a.x0 - b.x0);
    const keys = new Set(cols.map((c) => c.key).filter(Boolean));
    const numeric = ['qty', 'price', 'base', 'total', 'vatAmt'].filter((k) => keys.has(k)).length;
    if (keys.size >= 3 && keys.has('desc') && numeric >= 1) {
      // drugi red zaglavlja mora stvarno nešto dodati
      if (span === 2 && !headerAt([band[1]], 0, h) && !band[1].segs.every((s) => s.n.length < 14)) continue;
      return { cols, end };
    }
  }
  return null;
}

export function findHeader(layout) {
  for (let i = 0; i < layout.lines.length; i++) {
    const found = headerAt(layout.lines, i, layout.h);
    if (found) return { ...found, start: i };
  }
  return null;
}

function assign(seg, cols, h) {
  const numeric = isNumericText(seg.text);
  const di = cols.findIndex((c) => c.key === 'desc');
  if (!numeric && di >= 0) {
    const d = cols[di];
    const next = cols[di + 1];
    const short = seg.n.length <= 6 && cols.some((c) => c.key === 'unit' && Math.abs((c.x0 + c.x1) / 2 - (seg.x0 + seg.x1) / 2) < 2.5 * h);
    if (!short && seg.x0 >= d.x0 - 2 * h && (!next || seg.x0 < next.x0 - h)) return d;
  }
  let best = null;
  let score = Infinity;
  for (const c of cols) {
    if (numeric && c.key === 'desc') continue;
    const overlap = Math.min(c.x1, seg.x1) - Math.max(c.x0, seg.x0);
    const dist = Math.min(Math.abs(c.x0 - seg.x0), Math.abs(c.x1 - seg.x1), Math.abs(c.x0 + c.x1 - seg.x0 - seg.x1) / 2);
    const s = dist - (overlap > 0 ? Math.min(overlap, 3 * h) : 0);
    if (s < score) [best, score] = [c, s];
  }
  return best;
}

function readRow(line, cols, h) {
  // brojčane riječi koje su zbijene (uske kolone) razdvoji
  const segs = line.segs.flatMap((s) =>
    s.words.length > 1 && s.words.every((w) => isNumericText(w.t) || w.t === '%') && !/^\d{1,3}( \d{3})+([.,]\d+)?$/.test(s.text)
      ? splitWords(s.words, 0.35, line, h)
      : [s],
  );
  const cells = {};
  for (const seg of segs) {
    const col = assign(seg, cols, h);
    if (col?.key) (cells[col.key] ||= []).push(seg);
  }
  const out = {};
  for (const [key, list] of Object.entries(cells)) out[key] = makeSegment(list.flatMap((s) => s.words), line);
  return out;
}

const NUMERIC_KEYS = ['qty', 'price', 'base', 'total', 'vatAmt'];

/**
 * Vraća {rows:[{cells, extra:[seg], page}], regions:[{page, from, to}]}
 */
export function readTable(layouts) {
  const rows = [];
  const regions = [];
  let cols = null;
  let open = false;
  for (const layout of layouts) {
    const { lines, h } = layout;
    const header = findHeader(layout);
    let start;
    if (header) {
      cols = header.cols;
      start = header.end;
    } else if (open && cols) start = 0;
    else continue;
    const region = { page: layout.index, from: header ? header.start : 0, to: lines.length };
    const pageRows = [];
    const loose = [];
    open = true;
    for (let i = start; i < lines.length; i++) {
      const line = lines[i];
      if (/^(strana|stranica|страна)\b|^str\.\s*\d/.test(line.n) || /^(prenos|prijenos|donos)/.test(line.n)) continue;
      const first = line.segs[0];
      if (TOTALS_RE.test(first.n) || line.segs.some((s) => /^(ukupno|sveukupno|za uplatu|za placanje|osnovica|total|svega)\b.*:?$/.test(s.n) && line.segs.length <= 3)) {
        region.to = i;
        open = false;
        break;
      }
      const cells = readRow(line, cols, h);
      const nums = NUMERIC_KEYS.filter((k) => cells[k] && isNumericText(cells[k].text)).length;
      if (nums >= (header ? 1 : 2) && (nums >= 2 || cells.desc || cells.no)) {
        pageRows.push({ cells, extra: [], page: layout.index, y: line.y, lastY: line.y });
      } else if (!nums && cells.desc) loose.push({ cells, y: line.y });
    }
    // red opisa bez brojeva pripada najbližoj stavci (prednost ima gornja)
    for (const l of loose) {
      let best = null;
      let score = Infinity;
      for (const r of pageRows) {
        const d = l.y > r.y ? l.y - r.lastY : (r.y - l.y) * 1.15;
        if (d < score) [best, score] = [r, d];
      }
      if (best && score < 2.2 * h) {
        best.extra.push({ y: l.y, seg: l.cells.desc });
        if (l.y > best.y) best.lastY = l.y;
      }
    }
    rows.push(...pageRows);
    regions.push(region);
  }
  return { rows, regions, numbered: !!cols?.some((c) => c.key === 'no') };
}

export function rowToItem(row) {
  const { cells } = row;
  const num = (k) => (cells[k] ? (numbersIn(cells[k].text)[0] ?? null) : null);
  const descParts = [...row.extra, ...(cells.desc ? [{ y: row.y, seg: cells.desc }] : [])].sort((a, b) => a.y - b.y);
  const item = {
    no: num('no'),
    code: cells.code?.text ?? null,
    desc: descParts.map((p) => p.seg.text).join(' ') || null,
    qty: num('qty'),
    unit: cells.unit?.text ?? null,
    price: num('price'),
    discount: num('discount'),
    base: num('base'),
    vatRate: num('vatRate'),
    vat: num('vatAmt'),
    total: num('total'),
  };
  if (cells.pdv) {
    const v = num('pdv');
    if (/%/.test(cells.pdv.text) || [0, 5, 7, 10, 13, 15, 17, 20, 21, 25].includes(v)) item.vatRate = v;
    else item.vat = v;
  }
  // "Ime   12" bez kolone r.br.
  if (item.no == null && item.desc) {
    const m = item.desc.match(/^(\d{1,3})[.)]\s+(.*)$/);
    if (m) [item.no, item.desc] = [Number(m[1]), m[2]];
  }
  return item;
}

/** Popuni ono što jednoznačno slijedi; vraća imena izvedenih polja. */
export function deriveItem(item, onlyRate, noVat) {
  const derived = [];
  const set = (k, v) => {
    if (item[k] == null && v != null) {
      item[k] = round2(v);
      derived.push(k);
    }
  };
  if (item.vatRate == null && onlyRate != null) set('vatRate', onlyRate);
  const net = item.qty != null && item.price != null ? item.qty * item.price * (1 - (item.discount || 0) / 100) : null;
  if (item.base == null && net != null) {
    const r = item.vatRate || 0;
    // kolona "Ukupno" može biti sa PDV-om ili bez njega
    if (item.total != null && Math.abs(item.total - net) <= 0.02) {
      set('base', item.total);
      if (r) item.total = null;
    } else set('base', net);
  }
  if (noVat) set('total', item.base);
  else if (item.base != null && item.vatRate != null) {
    set('vat', (item.base * item.vatRate) / 100);
    set('total', item.base + item.vat);
  }
  return derived;
}
