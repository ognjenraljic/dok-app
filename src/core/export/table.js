// Dopisivanje redova u postojeću Excel tabelu. Fajl se ne pravi ponovo: u listu se samo dodaju redovi ispod zadnjeg,
// a sve ostalo (podaci, boje, formule, grafikoni, drugi listovi) ostaje bajt po bajt kakvo je bilo.
import JSZip from 'jszip';
import { norm } from '../invoice/text.js';
import { field, guess, perOf, rowsFor } from './fields.js';

export class TableError extends Error {}
const dec = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, h, d, n) => (h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[n] ?? m));
const enc = (s) => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').slice(0, 32000).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const attr = (s, n) => { const m = new RegExp(`(?:^|\\s)${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(s || ''); return m ? dec(m[1] ?? m[2]) : null; };
const setAttr = (tag, n, v) => { const re = new RegExp(`(\\s${n}\\s*=\\s*)(?:"[^"]*"|'[^']*')`); return re.test(tag) ? tag.replace(re, (m, a) => `${a}"${enc(v)}"`) : tag.replace(/\s*(\/?)>$/, ` ${n}="${enc(v)}"$1>`); };
export const colName = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const colNo = (s) => [...s].reduce((a, c) => a * 26 + c.charCodeAt(0) - 64, 0);
const refOf = (r) => { const m = /^\$?([A-Z]+)\$?(\d+)$/.exec(r || ''); return m ? [colNo(m[1]), +m[2]] : null; };
const TOTAL = /^(ukupno|sveukupno|zbir|suma|svega|total|grand total)\s*:?\s*(km|bam|eur|rsd|din\.?|€)?\s*:?$/;

async function open(bytes) {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new TableError('Tabela je zaključana lozinkom ili je u starom .xls formatu. Sačuvaj je kao .xlsx bez lozinke.');
  let zip; try { zip = await JSZip.loadAsync(bytes); } catch { throw new TableError('Ovaj fajl nije ispravna Excel tabela.'); }
  const txt = async (p) => (zip.file(p) ? zip.file(p).async('string') : null), wb = await txt('xl/workbook.xml'), rels = await txt('xl/_rels/workbook.xml.rels'); if (!wb || !rels || !/<sheets\b/.test(wb)) throw new TableError('Ovu tabelu ne mogu da dopunjavam. Otvori je u Excelu i sačuvaj ponovo kao .xlsx.');
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(([m]) => [attr(m, 'Id'), attr(m, 'Target')])), path = (t) => (t.startsWith('/') ? t.slice(1) : 'xl/' + t);
  const sheets = [...wb.matchAll(/<sheet\b[^>]*>/g)].map(([m]) => ({ name: attr(m, 'name'), path: path(target.get(attr(m, 'r:id') ?? attr(m, 'id')) || '') })).filter((s) => zip.file(s.path) && /worksheets\//.test(s.path));
  const ss = await txt('xl/sharedStrings.xml'), strings = ss ? [...ss.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map(([, b]) => plain(b)) : [];
  return { zip, txt, wb, sheets, strings, d1904: /<workbookPr\b[^>]*date1904\s*=\s*["'](?:1|true)/.test(wb) };
}
const plain = (b) => [...(b || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => dec(m[1] || '')).join('');

/** XML lista -> redovi. Ćelija: { c, raw, open, s, v, f } */
function parse(xml, strings) {
  const m = /<sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/sheetData>)/.exec(xml); if (!m) throw new TableError('Ovu tabelu ne mogu da dopunjavam. Otvori je u Excelu i sačuvaj ponovo kao .xlsx.');
  const rows = []; let r = 0; for (const q of (m[1] || '').matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    r = +attr(q[1], 'r') || r + 1; const cells = []; let c = 0; for (const k of (q[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      c = refOf(attr(k[1], 'r'))?.[0] ?? c + 1; const t = attr(k[1], 't'), body = k[2] || '', raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1], f = /<f\b/.test(body) ? dec(/<f\b[^>]*>([\s\S]*?)<\/f>/.exec(body)?.[1] || '') : null; let v = null;
      if (t === 'inlineStr') v = plain(body); else if (raw != null && raw !== '') v = t === 's' ? strings[+raw] ?? '' : t === 'str' || t === 'e' || t === 'd' ? dec(raw) : t === 'b' ? raw === '1' : +raw; cells.push({ c, raw: k[0], s: +attr(k[1], 's') || 0, v: v === '' ? null : v, f });
    }
    rows.push({ r, attrs: q[1], cells, raw: q[0] });
  }
  return { rows, at: m.index, len: m[0].length };
}
const cellAt = (row, c) => row?.cells.find((q) => q.c === c);

/** Nađi red sa naslovima i zadnji popunjen red. */
function shape(name, P) {
  let head = null, best = 1; for (const row of P.rows.filter((q) => q.r <= 25)) { const t = row.cells.filter((c) => typeof c.v === 'string' && c.v.length < 60); if (t.length < 2) continue; const n = guess(t.map((c) => c.v)).filter(Boolean).length; if (n > best) { best = n; head = { row, t }; } }
  if (!head) return null; const cols = head.t.map((c) => ({ c: c.c, title: String(c.v).replace(/\s+/g, ' ').trim() })), lo = cols[0].c, hi = cols.at(-1).c, start = head.row.r;
  let last = start; const inside = (c) => c.c >= lo && c.c <= hi; for (const row of P.rows) if (row.r > start && row.cells.some((c) => inside(c) && c.v != null && c.f == null)) last = Math.max(last, row.r);
  const titles = cols.map((c) => c.title), per = perOf(titles), map = guess(titles, per), own = cols.filter((c, i) => ['number', 'issueDate'].includes(map[i])).map((c) => c.c); // red sa brojem ili datumom je faktura, i kad se firma zove „Total"
  const sums = P.rows.find((row) => row.r > start && row.r >= last && row.cells.some((c) => inside(c) && ((typeof c.v === 'string' && c.f == null && TOTAL.test(norm(c.v).trim()) && !own.some((k) => cellAt(row, k)?.v != null)) || (c.f && /\b(SUM|SUBTOTAL|AGGREGATE)\s*\(/i.test(c.f)))));
  return { name, head: start, last, cols, per, map, sums: sums?.r ?? null, count: P.rows.filter((q) => q.r > start && q.r <= last).length };
}

/** Pregled tabele: listovi u koje može da se dopisuje, sa prepoznatim kolonama. */
export async function inspect(bytes) {
  const X = await open(bytes), out = []; for (const s of X.sheets) { const xml = await X.txt(s.path); if (!/<sheetData\b/.test(xml)) continue; const q = shape(s.name, parse(xml, X.strings)); if (q) out.push(q); }
  return { all: X.sheets.map((s) => s.name), sheets: out };
}

const key = (v) => norm(v).replace(/[^a-z0-9]/g, '');
/** Fakture koje su već u tabeli: isti broj i isti isporučilac. */
function present(shapeOf, P, cols, invoices) {
  const at = (k) => cols.find((c) => c.k === k)?.c, n = at('number'); if (!n) return new Set(); const ib = at('ib'), nm = at('name'), tot = at('total'), d = at('issueDate'), seen = P.rows.filter((r) => r.r > shapeOf.head).map((r) => ({ n: key(cellAt(r, n)?.v), ib: ib && key(cellAt(r, ib)?.v), nm: nm && key(cellAt(r, nm)?.v), tot: tot && cellAt(r, tot)?.v, d: d && cellAt(r, d)?.v })).filter((x) => x.n);
  return new Set(invoices.filter((f) => f.number && seen.some((x) => { if (x.n !== key(f.number)) return false; const a = key(f.supplier.ib), b = key(f.supplier.name); if (x.ib && a) return x.ib === a; if (x.nm && b) return x.nm === b; if (typeof x.tot === 'number' && f.total != null) return Math.abs(x.tot - f.total) < 0.01; return true; })));
}

// ---- stilovi: kolona zadržava izgled reda iznad; datum i iznos dobiju svoj format samo kad ga kolona nema
function styler(xml) {
  const m = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml || ''); if (!m) return { get: (s) => s, xml: () => xml, changed: false };
  const xfs = [...m[1].matchAll(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)].map((q) => q[0]), n0 = xfs.length, custom = new Map([...(/<numFmts\b[^>]*>([\s\S]*?)<\/numFmts>/.exec(xml)?.[1] || '').matchAll(/<numFmt\b[^>]*>/g)].map(([q]) => [+attr(q, 'numFmtId'), attr(q, 'formatCode')])), cache = new Map(), id = (s) => +attr(/<xf\b[^>]*>/.exec(xfs[s] || '')?.[0] || '', 'numFmtId') || 0;
  const isDate = (n) => (n >= 14 && n <= 22) || (n >= 27 && n <= 36) || (n >= 45 && n <= 47) || /[dmyh]/i.test((custom.get(n) || '').replace(/"[^"]*"|\[[^\]]*\]|\\./g, '')); let dateId = [...custom].find(([, c]) => /^dd?[.\-/]mm?[.\-/]yyyy\.?$/i.test(c || ''))?.[0], added = false;
  const like = (s, fmt) => { const k = s + '|' + fmt; if (!cache.has(k)) { const base = xfs[s] || xfs[0] || '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'; xfs.push(base.replace(/<xf\b[^>]*>/, (t) => setAttr(setAttr(t, 'numFmtId', fmt), 'applyNumberFormat', '1'))); cache.set(k, xfs.length - 1); } return cache.get(k); };
  return {
    get(s, kind) { const n = id(s); if (kind === 'date' && !isDate(n)) { if (dateId == null) { dateId = Math.max(163, ...custom.keys()) + 1; custom.set(dateId, 'dd.mm.yyyy'); added = true; } return like(s, dateId); } if (kind === 'money' && n === 0) return like(s, 4); if ((kind === 'money' || kind === 'num' || kind === 'int') && (n === 49 || isDate(n))) return like(s, kind === 'money' ? 4 : 0); return s; },
    get changed() { return xfs.length > n0; },
    xml() { let o = xml.replace(m[0], () => m[0].replace(/<cellXfs\b[^>]*>/, (t) => setAttr(t, 'count', xfs.length)).replace(/<\/cellXfs>$/, xfs.slice(n0).join('') + '</cellXfs>')); if (added) { const f = `<numFmt numFmtId="${dateId}" formatCode="dd.mm.yyyy"/>`; o = /<numFmts\b[^>]*>[\s\S]*?<\/numFmts>/.test(o) ? o.replace(/<numFmts\b[^>]*>/, (t) => setAttr(t, 'count', custom.size)).replace('</numFmts>', f + '</numFmts>') : o.replace(/(<numFmts\b[^>]*\/>)|(<styleSheet\b[^>]*>)/, (t, a, b) => (b || '') + `<numFmts count="1">${f}</numFmts>`); } return o; },
  };
}
const serial = (iso, d1904) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(iso || ''); return m ? Math.round((Date.UTC(+m[1], m[2] - 1, +m[3]) - Date.UTC(1899, 11, 30)) / 864e5) - (d1904 ? 1462 : 0) : null; };

/**
 * plan: [{ name, per, cols: [{ title, k }] }] — kolone se traže po naslovu, pa korisnik smije da ih u Excelu premjesti.
 * mode: 'provjeri' vraća samo spisak faktura koje su već tu, inače { bytes, added, sheets }.
 */
export async function append(bytes, plan, invoices, { force = false, today } = {}) {
  const X = await open(bytes), S = styler(await X.txt('xl/styles.xml')), jobs = [];
  for (const q of plan) {
    const s = X.sheets.find((o) => o.name === q.name); if (!s) throw new TableError(`U tabeli više nema lista „${q.name}“. Otvori tip fakture i izaberi list ponovo.`);
    const xml = await X.txt(s.path), P = parse(xml, X.strings), H = shape(q.name, P); if (!H) throw new TableError(`Na listu „${q.name}“ nema reda sa nazivima kolona.`);
    if (H.sums) throw new TableError(`Na listu „${q.name}“ red ${H.sums} sabira kolone na dnu tabele. Premjesti zbir iznad zaglavlja ili na drugi list, da novi redovi imaju mjesta.`);
    const used = new Set(), cols = []; for (const c of q.cols) { if (!c.k) continue; const t = norm(c.title).replace(/\s+/g, ' ').trim(), hit = H.cols.find((o) => !used.has(o.c) && norm(o.title).trim() === t); if (!hit) throw new TableError(`Na listu „${q.name}“ više nema kolone „${c.title}“. Otvori tip fakture i podesi kolone ponovo.`); used.add(hit.c); cols.push({ ...c, c: hit.c }); }
    if (!cols.length) continue; jobs.push({ q, s, xml, P, H, cols });
  }
  if (!jobs.length) throw new TableError('Nijedna kolona nije povezana sa podacima iz fakture.');
  const dup = new Set(); for (const j of jobs) for (const f of present(j.H, j.P, j.cols, invoices)) dup.add(f); if (dup.size && !force) return { dup: [...dup] };

  // ID fakture nastavlja se isto na svim listovima
  let id = 0; for (const j of jobs) { const c = j.cols.find((o) => o.k === 'id')?.c; if (c) for (const r of j.P.rows) { const m = /^F-(\d+)$/.exec(cellAt(r, c)?.v ?? ''); if (m) id = Math.max(id, +m[1]); } }
  const report = []; let extra = new Map();
  for (const j of jobs) {
    const { P, H, cols } = j, c0 = cols.find((o) => o.k === 'rb')?.c; let rb = 0; if (c0) for (const r of P.rows) if (r.r > H.head && typeof cellAt(r, c0)?.v === 'number') rb = Math.max(rb, cellAt(r, c0).v);
    const values = rowsFor({ per: j.q.per, cols }, invoices, { rb, id, today }), lastRow = P.rows.find((r) => r.r === H.last), byR = new Map(P.rows.map((r) => [r.r, r])), colStyle = (c) => { for (const [m] of j.xml.matchAll(/<col\b[^>]*>/g)) if (+attr(m, 'min') <= c && +attr(m, 'max') >= c) return +attr(m, 'style') || 0; return 0; };
    const like = (c) => (H.last > H.head ? cellAt(lastRow, c)?.s ?? 0 : colStyle(c)), fresh = new Map();
    values.forEach((vals, i) => {
      const r = H.last + 1 + i, old = byR.get(r), cells = new Map((old?.cells || []).map((c) => [c.c, c.raw]));
      cols.forEach((col, k) => {
        const v = vals[k], was = cellAt(old, col.c); if (was?.f != null) return; if (was && was.v != null) throw new TableError(`Polje ${colName(col.c)}${r} na listu „${j.q.name}“ nije prazno, pa ništa nije upisano.`); // nikad preko postojećeg
        const kind = field(col.k).kind; let st = was?.s || like(col.c); const ref = `${colName(col.c)}${r}`; if (v == null) { if (!was && st) cells.set(col.c, `<c r="${ref}" s="${st}"/>`); return; }
        const n = kind === 'date' ? serial(v, X.d1904) : typeof v === 'number' && Number.isFinite(v) ? v : null; if (n != null) st = S.get(st, kind);
        cells.set(col.c, n != null ? `<c r="${ref}"${st ? ` s="${st}"` : ''}><v>${n}</v></c>` : `<c r="${ref}"${st ? ` s="${st}"` : ''} t="inlineStr"><is><t xml:space="preserve">${enc(v)}</t></is></c>`);
      });
      const at = (old?.attrs || ` r="${r}"`).replace(/\sspans\s*=\s*(?:"[^"]*"|'[^']*')/, ''); fresh.set(r, `<row${/\sr\s*=/.test(at) ? at : at + ` r="${r}"`}>${[...cells].sort((a, b) => a[0] - b[0]).map((c) => c[1]).join('')}</row>`);
    });
    const end = H.last + values.length, body = [...P.rows.filter((r) => !fresh.has(r.r)).map((r) => [r.r, r.raw]), ...fresh].sort((a, b) => a[0] - b[0]).map((r) => r[1]).join('');
    const grow = (ref) => { const [a, b] = ref.split(':').map(refOf); return a && b && a[1] <= H.head && b[1] >= H.last && b[1] < end ? `${colName(a[0])}${a[1]}:${colName(b[0])}${end}` : ref; };
    let xml = j.xml.slice(0, P.at) + `<sheetData>${body}</sheetData>` + j.xml.slice(P.at + P.len); const lo = Math.min(...H.cols.map((c) => c.c)), hi = Math.max(...H.cols.map((c) => c.c));
    xml = xml.replace(/<dimension\b[^>]*>/, (t) => { const [a, b] = (attr(t, 'ref') || '').split(':').map(refOf); const A = a || [lo, H.head], B = b || a || [hi, end]; return setAttr(t, 'ref', `${colName(Math.min(A[0], lo))}${A[1]}:${colName(Math.max(B[0], hi))}${Math.max(B[1], end)}`); }).replace(/<autoFilter\b[^>]*>/, (t) => setAttr(t, 'ref', grow(attr(t, 'ref') || '')));
    // Excel „tabela" (sa svojim okvirom i filterom) mora se proširiti na nove redove
    const dir = j.s.path.replace(/[^/]+$/, ''), rel = await X.txt(`${dir}_rels/${j.s.path.slice(dir.length)}.rels`); for (const [m] of (rel || '').matchAll(/<Relationship\b[^>]*>/g)) { if (!/\/table$/.test(attr(m, 'Type') || '')) continue; const t = attr(m, 'Target'), p = t.startsWith('/') ? t.slice(1) : new URL(t, 'x://x/' + dir).pathname.slice(1), tx = await X.txt(p); if (!tx) continue; extra.set(p, tx.replace(/<table\b[^>]*>/, (q) => setAttr(q, 'ref', grow(attr(q, 'ref') || ''))).replace(/<autoFilter\b[^>]*>/, (q) => setAttr(q, 'ref', grow(attr(q, 'ref') || '')))); }
    extra.set(j.s.path, xml); report.push({ name: j.q.name, from: H.last + 1, rows: values.length });
  }
  if (S.changed) extra.set('xl/styles.xml', S.xml());
  extra.set('xl/workbook.xml', /<calcPr\b/.test(X.wb) ? X.wb.replace(/<calcPr\b[^>]*>/, (t) => setAttr(t, 'fullCalcOnLoad', '1')) : X.wb.replace(/(?:<\/sheets>)(?:[\s\S]*(?:<\/externalReferences>|<\/definedNames>))?/, (t) => t + '<calcPr fullCalcOnLoad="1"/>')); // zbirovi drugdje u fajlu da se osvježe pri otvaranju
  const orig = new Map(); for (const s of X.sheets) orig.set(s.path, await X.txt(s.path)); for (const [p, x] of extra) X.zip.file(p, x); const out = await X.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });

  // Provjera prije upisa: svaka ranija ćelija mora biti ista, a novi redovi na svom mjestu.
  const Y = await open(out); if (Y.sheets.length !== X.sheets.length) throw new TableError('Provjera nije prošla, tabela nije mijenjana.');
  for (const s of X.sheets) { if (!/<sheetData\b/.test(orig.get(s.path))) continue; const a = parse(orig.get(s.path), X.strings), b = new Map(parse(await Y.txt(s.path), Y.strings).rows.map((r) => [r.r, r])); for (const r of a.rows) for (const c of r.cells) if (c.v != null || c.f != null) { const d = cellAt(b.get(r.r), c.c); if (!d || d.v !== c.v || d.f !== c.f) throw new TableError('Provjera nije prošla, tabela nije mijenjana.'); } }
  return { bytes: out, added: invoices.length, sheets: report, dup: [...dup] };
}
