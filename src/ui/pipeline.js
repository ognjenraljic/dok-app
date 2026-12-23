// Fajl -> strane -> riječi -> dokument. Sve u aplikaciji, bez mreže.
import { wrongCodes, mendCodes } from '../core/doc/codepage.js';
import * as pdfjs from 'pdfjs-dist'; import { createWorker } from 'tesseract.js'; import UTIF from 'utif2'; import mammoth from 'mammoth/mammoth.browser.js';
import { readPage } from '../core/ocr/engine.js'; import { buildPage } from '../core/doc/layout.js';
const at = (p) => new URL(p, location.origin + '/').href; pdfjs.GlobalWorkerOptions.workerSrc = at('pdf.worker.js');
export const A4 = { w: 595.28, h: 841.89 };
const DOCFONT = { sans: 'Arimo', serif: 'Tinos' };

class Proc { constructor(lost) { this.w = new Worker(at('proc.worker.js')); this.n = 0; this.p = new Map(); this.w.onmessage = ({ data }) => { const q = this.p.get(data.id); this.p.delete(data.id); data.e ? q[1](new Error(data.e)) : q[0](data.r); }; this.w.onerror = (e) => { const m = new Error('radnik: ' + (e.message || 'nije učitan')); lost(); for (const q of this.p.values()) q[1](m); this.p.clear(); }; } run(op, a, tr = []) { return new Promise((ok, no) => { const id = ++this.n; this.p.set(id, [ok, no]); this.w.postMessage({ id, op, a }, tr); }); } }
/** Traka čitanja: svoj radnik za sliku i svoji modeli, pa dva dokumenta mogu ići u isto vrijeme. */
class Lane {
  constructor() { this.proc = null; this.engines = {}; this.progress = () => {}; this.queue = Promise.resolve(); }
  run(...a) { this.proc ??= new Proc(() => { this.proc = null; }); return this.proc.run(...a); }
  engine(script) {
    const lang = script === 'cyr' ? 'srp' : script === 'eng' ? 'eng' : 'srp_latn';
    this.engines[script] ??= createWorker(lang, 1, { workerPath: at('tess/worker.js'), corePath: at('tess'), langPath: at('tess/lang'), workerBlobURL: false, cacheMethod: 'none', logger: (m) => { if (m.status === 'recognizing text') this.progress(m.progress); } }).then(async (w) => { await w.setParameters({ user_defined_dpi: '300' }); return { w, psm: null }; });
    return this.engines[script].catch((e) => { delete this.engines[script]; throw e; });
  }
  recognize = (script, bytes, psm) => { const job = this.queue.then(async () => { const e = await this.engine(script); if (e.psm !== psm) { await e.w.setParameters({ tessedit_pageseg_mode: String(psm) }); e.psm = psm; } return (await e.w.recognize(new Blob([bytes]), {}, { text: false, blocks: true })).data.blocks; }); this.queue = job.catch(() => {}); return job; };
  async free() { for (const k of Object.keys(this.engines)) { const e = await this.engines[k].catch(() => null); delete this.engines[k]; await e?.w.terminate(); } this.proc?.w.terminate(); this.proc = null; }
}
const lanes = [new Lane()]; const WIDTH = navigator.hardwareConcurrency >= 12 ? 3 : navigator.hardwareConcurrency >= 6 ? 2 : 1;
/** Obradi redove liste u više traka. next() daje sljedeći red ili null, work(red, traka). Dodatne trake se gase kad posla nestane. */
export async function spread(next, work) {
  const one = async (k) => { let row; while ((row = next())) await work(row, (lanes[k] ??= new Lane())); };
  await Promise.all(Array.from({ length: WIDTH }, (_, k) => one(k))); while (lanes.length > 1) lanes.pop()?.free();
}

let fontsReady = null; export const loadFonts = () => (fontsReady ??= Promise.all(['Arimo', 'Tinos'].flatMap((f) => ['400', '700', 'italic 400', 'italic 700'].map((s) => document.fonts.load(`${s} 20px ${f}`, 'aA0čćšžđЂљњћџя')))));
const mctx = new OffscreenCanvas(10, 10).getContext('2d'), mcache = new Map();
const sctx = new OffscreenCanvas(1400, 90).getContext('2d', { willReadFrequently: true });
function strokeOf(t, family, bold) { // prosječna debljina poteza na 1 px veličine slova
  const Z = 48; t = t.slice(0, 26); sctx.font = `${bold ? 700 : 400} ${Z}px ${DOCFONT[family]}`; const w = Math.min(1400, Math.ceil(sctx.measureText(t).width) + 8); sctx.fillStyle = '#fff'; sctx.fillRect(0, 0, w, 90); sctx.fillStyle = '#000'; sctx.fillText(t, 4, 62); const d = sctx.getImageData(0, 0, w, 90).data; let ink = 0, runs = 0; const m = sctx.measureText(t), lim = Math.max(6, (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) * 0.45);
  for (let y = 0; y < 90; y++) { let r = 0; for (let x = 0; x < w; x++) { if (d[(y * w + x) * 4] < 128) r++; else if (r) { if (r <= lim) { ink += r; runs++; } r = 0; } } } return runs ? ink / runs / Z : 0;
}
export function measure(t, family, bold) { const key = family + (bold ? 1 : 0) + t; let r = mcache.get(key); if (!r) { mctx.font = `${bold ? 700 : 400} 100px ${DOCFONT[family]}`; const m = mctx.measureText(t), S = strokeOf(t, family, bold); r = { s: S, w: (m.actualBoundingBoxRight + m.actualBoundingBoxLeft) / 100, h: (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) / 100 }; if (t === 'n n' || t === 'n') r = { ...r, w: m.width / 100 }; if (mcache.size > 20000) mcache.clear(); mcache.set(key, r); } return r; }

const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; };
export class UserError extends Error {}
const extOf = (n) => (n.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();

/** Otvori fajl. Vraća { kind, n, page(i) -> {canvas, W, H, words|null, pdf}, bytes } */
/** Sadržaj se čita tek kad fajl dođe na red. */
export const bytesOf = async (f) => { try { return f.data ?? (f.blob ? new Uint8Array(await f.blob.arrayBuffer()) : await most.readFile(f.path)); } catch (e) { throw new UserError(/400 MB/.test(e.message) ? 'Fajl je veći od 400 MB.' : 'Fajl više nije na istom mjestu. Ubaci ga ponovo.'); } };
export async function openFile(file) {
  const { name } = file, data = await bytesOf(file);
  const ext = extOf(name), sig = new TextDecoder('latin1').decode(data.subarray(0, 8));
  if (sig.startsWith('%PDF') || ext === 'pdf') {
    let doc; try { doc = await pdfjs.getDocument({ data: data.slice(), cMapUrl: at('pdf/cmaps/'), cMapPacked: true, standardFontDataUrl: at('pdf/standard_fonts/'), wasmUrl: at('pdf/wasm/'), iccUrl: at('pdf/iccs/'), isEvalSupported: false, fontExtraProperties: true, verbosity: 0 }).promise; }
    catch (e) { throw new UserError(e.name === 'PasswordException' ? 'PDF je zaključan lozinkom. Otključaj ga pa ga ubaci ponovo.' : 'Ovaj PDF ne mogu da otvorim, fajl je oštećen.'); }
    return { kind: 'pdf', n: doc.numPages, bytes: data, close: () => doc.loadingTask.destroy(), async page(i) {
      const pg = await doc.getPage(i + 1), v1 = pg.getViewport({ scale: 1 }), scale = Math.min(300 / 72, 5200 / Math.max(v1.width, v1.height)), vp = pg.getViewport({ scale }), c = canvasOf(vp.width, vp.height), x = c.getContext('2d', { willReadFrequently: true });
      x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); await pg.render({ canvasContext: x, canvas: c, viewport: vp }).promise; const words = await pdfWords(pg, vp); pg.cleanup();
      return { canvas: c, W: v1.width, H: v1.height, words: words.length >= 12 && !wrongCodes(words.map((w) => w.t)) ? words : null, toPdf: (px, py) => vp.convertToPdfPoint(px, py) };
    } };
  }
  if (ext === 'docx') { const html = (await mammoth.convertToHtml({ arrayBuffer: data.slice().buffer })).value; return { kind: 'docx', n: 1, bytes: data, close() {}, page: async () => docxPage(html) }; }
  if (ext === 'doc') throw new UserError('Stari Word format (.doc) sačuvaj kao .docx pa ga ubaci ponovo.');
  let frames;
  if (/^(II\*|MM\0)/.test(sig) || ext === 'tif' || ext === 'tiff') { const ifds = UTIF.decode(data.slice().buffer).filter((d) => d.t256); if (!ifds.length) throw new UserError('Ovu TIFF sliku ne mogu da otvorim.'); frames = ifds.map((d) => async () => { UTIF.decodeImage(data.slice().buffer, d); const rgba = UTIF.toRGBA8(d), c = canvasOf(d.width, d.height); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, d.width * d.height * 4), d.width, d.height), 0, 0); return c; }); }
  else frames = [async () => { let b; try { b = await createImageBitmap(new Blob([data]), { imageOrientation: 'from-image' }); } catch { throw new UserError('Ovaj format ne podržavam. Koristi PDF, JPG, PNG, TIFF ili DOCX.'); } const c = canvasOf(b.width, b.height); c.getContext('2d').drawImage(b, 0, 0); b.close(); return c; }];
  return { kind: 'image', n: frames.length, bytes: data, close() {}, async page(i) {
    const src = await frames[i](), land = src.width > src.height, r = Math.max(src.width, src.height) / Math.min(src.width, src.height), long = Math.abs(r - 1.414) < 0.12 ? A4.h : Math.min(A4.h, A4.w * r), W = land ? long : long / r, H = land ? long / r : long, s = Math.min(3, 300 / 72 * W / src.width);
    const c = canvasOf(src.width * s, src.height * s), x = c.getContext('2d', { willReadFrequently: true }); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height); return { canvas: c, W, H, words: null };
  } };
}

async function pdfWords(pg, vp) {
  const { items, styles } = await pg.getTextContent(), words = [], mc = canvasOf(4, 4).getContext('2d'); const boldOf = (n) => { let f = null; try { f = pg.commonObjs.get(n); } catch { return undefined; } const s = f?.name || ''; return f?.bold || f?.black || /bold|black|heavy|demi/i.test(s) ? true : /arial|times|helvet|calibri|cambria|verdana|tahoma|georgia|segoe|roboto|arimo|tinos|liberation|dejavu|regular|garamond|open.?sans/i.test(s) ? false : undefined; }; let cur = null; const flush = () => { if (cur) words.push(cur); cur = null; }, S = vp.scale;
  for (const it of items) { if (!it.str) continue; if (Math.abs(it.transform[1]) > Math.abs(it.transform[0])) continue; const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]), h = Math.hypot(it.transform[2], it.transform[3]) * S, serif = /^serif/i.test(styles?.[it.fontName]?.fontFamily || ''); mc.font = '100px ' + (serif ? 'Tinos' : 'Arimo'); const k = (it.width * S) / (mc.measureText(it.str).width || 1); let q = x, done = ''; const known = boldOf(it.fontName);
    for (const part of it.str.split(/(\s+)/)) { done += part; const w = x + mc.measureText(done).width * k - q; if (/^\s*$/.test(part)) { if (part) flush(); } else if (cur && Math.abs(cur.base - y) < 1 && q - cur.x1 < 0.12 * h && q - cur.x1 > -0.3 * h) { cur.t += part; cur.x1 = q + w; } else { flush(); cur = { t: part, x0: q, y0: y - 0.72 * h, x1: q + w, y1: y + (/[gjpqyČčđšžруђјцщ]/.test(part) ? 0.2 * h : 0), base: y, c: 100, h, ln: 0, known }; } q += w; } }
  flush(); return words.map((w) => ({ ...w, x0: Math.round(w.x0), x1: Math.round(w.x1), y0: Math.round(w.y0), y1: Math.round(w.y1) }));
}

// Word nema koordinate, pa ga složim na nevidljivu stranu i pročitam gdje je koja riječ.
async function docxPage(html) {
  const t = new DOMParser().parseFromString(html, 'text/html'); t.querySelectorAll('script,style,iframe,object,link,meta,a[href]').forEach((e) => (e.tagName === 'A' ? e.removeAttribute('href') : e.remove())); t.querySelectorAll('*').forEach((e) => [...e.attributes].forEach((a) => { if (!/^(colspan|rowspan)$/.test(a.name) && !(a.name === 'src' && a.value.startsWith('data:image/'))) e.removeAttribute(a.name); }));
  const d = document.createElement('div'); d.className = 'docx-measure'; d.append(...t.body.childNodes); const tx = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), nodes = []; while (tx.nextNode()) nodes.push(tx.currentNode); const kind = wrongCodes(nodes.flatMap((q) => q.data.split(/\s+/))); if (kind) for (const q of nodes) q.data = q.data.replace(/\S+/g, (w) => mendCodes(w, kind)); for (const q of nodes) if (/\S[-/]\S/.test(q.data)) q.replaceWith(...q.data.split(/(\S+)/).filter(Boolean).map((w) => { if (!/\S[-/]\S/.test(w) || w.length > 40) return w; const e = document.createElement('span'); e.style.whiteSpace = 'nowrap'; e.textContent = w; return e; })); /* šifra „A-101“ ostaje u jednom redu */ const cells = new Map([...d.querySelectorAll('td,th')].map((c, i) => [c, i])); document.body.append(d); await document.fonts.ready; const k = 2, o = d.getBoundingClientRect(), words = [], tw = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), r = document.createRange();
  for (let n; (n = tw.nextNode());) for (const m of n.data.matchAll(/\S+/g)) { r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const b = r.getBoundingClientRect(); if (b.width) words.push({ t: m[0], c: 100, cell: cells.get(n.parentElement.closest('td,th')), known: +getComputedStyle(n.parentElement).fontWeight >= 600, x0: (b.left - o.left) * k, y0: (b.top - o.top) * k, x1: (b.right - o.left) * k, y1: (b.bottom - o.top) * k }); }
  const W = o.width, H = Math.max(o.height, W * 1.414), c = canvasOf(W * k, H * k), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#111'; x.scale(k, k);
  x.strokeStyle = '#999'; for (const cell of d.querySelectorAll('td,th')) { const b = cell.getBoundingClientRect(); x.strokeRect(b.left - o.left, b.top - o.top, b.width, b.height); }
  const tw2 = document.createTreeWalker(d, NodeFilter.SHOW_TEXT); for (let n; (n = tw2.nextNode());) { const st = getComputedStyle(n.parentElement); x.font = `${st.fontWeight} ${st.fontSize} ${st.fontFamily}`; x.textBaseline = 'middle'; for (const m of n.data.matchAll(/\S+/g)) { r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const b = r.getBoundingClientRect(); x.fillText(m[0], b.left - o.left, (b.top + b.bottom) / 2 - o.top); } }
  d.remove(); return { canvas: c, W: W * 0.75, H: H * 0.75, words, docx: true };
}

const rgba = (c) => c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data.buffer;
function turn(c, deg) { // novi, uspravan papir
  const q = Math.round(deg / 90) * 90, odd = Math.abs(q % 180) === 90, o = canvasOf(odd ? c.height : c.width, odd ? c.width : c.height), x = o.getContext('2d', { willReadFrequently: true }); const s = c.getContext('2d').getImageData(Math.floor(c.width * 0.04), Math.floor(c.height * 0.04), 1, 1).data; x.fillStyle = s[0] + s[1] + s[2] > 500 ? `rgb(${s[0]},${s[1]},${s[2]})` : '#fff'; x.fillRect(0, 0, o.width, o.height); x.imageSmoothingQuality = 'high'; x.translate(o.width / 2, o.height / 2); x.rotate(deg * Math.PI / 180); x.drawImage(c, -c.width / 2, -c.height / 2); return o;
}

const inked = (p) => { let n = 0; for (let i = 0; i < p.bin.length; i += 7) n += p.bin[i]; return n / (p.bin.length / 7) > 0.004; }; // na papiru ima nečega, a tekst nije pročitan

export const debug = { on: false, last: null };
/** Pročitaj stranu. Vraća { canvas(uspravan), W,H, words, script, conf, prep, map(x,y)->izvorni pikseli } */
export async function readOne(src, { script = 'auto', prefer = 'lat', needPrep = true, forceOcr = false, lane = lanes[0], onStage = () => {}, onWords = () => {}, onProgress = () => {}, onCanvas = () => {} } = {}) {
  await loadFonts(); let { canvas, W, H } = src, deg = 0;
  if (src.words && !forceOcr) { onCanvas(canvas); onWords(src.words); const prep = needPrep && !src.docx ? await lane.run('prepare', { rgba: rgba(canvas), w: canvas.width, h: canvas.height }) : null; return { canvas, W, H, words: src.words, script: src.words.filter((w) => /[\u0400-\u04FF]/.test(w.t)).length > src.words.length * 0.3 ? 'cyr' : 'lat', conf: 100, prep, deg: 0, digital: true, lane }; }
  onStage('papir'); const orig = canvas, tilt = (c) => lane.run('skew', { rgba: rgba(c), w: c.width, h: c.height }); let sk = await tilt(orig);
  if (sk.sideways) { deg = 90; [W, H] = [H, W]; sk = await tilt(canvas = turn(orig, 90)); } // nagib se mjeri tek kad je papir uspravan
  if (Math.abs(sk.angle) > 0.08) canvas = turn(orig, deg -= sk.angle); onCanvas(canvas);
  lane.progress = onProgress; let prep, read; const attempt = async () => { prep = await lane.run('prepare', { rgba: rgba(canvas), w: canvas.width, h: canvas.height }); onStage('tekst'); return readPage(prep, lane.recognize, { script, prefer, onWords, onStage }); };
  read = await attempt(); if (read.unreadable || (read.conf < 62 && read.words.length > 5)) { onStage('okretanje'); const keep = { canvas, prep, read, deg }; deg += 180; canvas = turn(orig, deg); onCanvas(canvas); const r2 = await attempt(); if (r2.conf > keep.read.conf + 5) read = r2; else { ({ canvas, prep, read, deg } = keep); onCanvas(canvas); prep = await lane.run('prepare', { rgba: rgba(canvas), w: canvas.width, h: canvas.height }); } }
  lane.progress = () => {}; const a = -deg * Math.PI / 180, cw = canvas.width, ch = canvas.height; const map = (x, y) => { const dx = x - cw / 2, dy = y - ch / 2; return [dx * Math.cos(a) - dy * Math.sin(a) + orig.width / 2, dx * Math.sin(a) + dy * Math.cos(a) + orig.height / 2]; };
  if (debug.on) debug.last = { g: prep.g, w: prep.w, h: prep.h, words: read.words, dark: prep.dark };
  return { canvas, W, H, words: read.words, script: read.script, conf: read.conf, prep, deg, map, lane, unreadable: (read.unreadable && read.conf < 45) || (read.words.length < 3 && inked(prep)) };
}

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
export async function buildDoc(r) {
  const c = r.canvas, x = c.getContext('2d', { willReadFrequently: true });
  const domin = (q) => { const x0 = Math.max(0, q.x0 | 0), y0 = Math.max(0, q.y0 | 0), w = Math.min(c.width - x0, (q.x1 - q.x0) | 0), h = Math.min(c.height - y0, (q.y1 - q.y0) | 0); if (w < 3 || h < 3) return null; const d = x.getImageData(x0, y0, w, h).data, bins = new Map(), st = Math.max(1, Math.floor(w * h / 1500)) * 4; for (let i = 0; i < d.length; i += st) { const k = (d[i] >> 4) << 8 | (d[i + 1] >> 4) << 4 | d[i + 2] >> 4; const b = bins.get(k) || [0, 0, 0, 0]; b[0]++; b[1] += d[i]; b[2] += d[i + 1]; b[3] += d[i + 2]; bins.set(k, b); } const m = [...bins.values()].sort((a, b) => b[0] - a[0])[0]; return [m[1] / m[0], m[2] / m[0], m[3] / m[0]]; };
  const near = (q) => { let best = null; for (const p of [{ ...q, y0: q.y0 - 26, y1: q.y0 - 10 }, { ...q, y0: q.y1 + 10, y1: q.y1 + 26 }, { x0: q.x0 - 40, x1: q.x0 - 14, y0: q.y0, y1: q.y1 }]) { const d = domin(p); if (d && (!best || d[0] + d[1] + d[2] > best[0] + best[1] + best[2])) best = d; } return best || [255, 255, 255]; };
  const page = domin({ x0: 0, y0: 0, x1: c.width, y1: c.height }) || [255, 255, 255];
  // Boja polja se mjeri na slici sa koje su sjenke skinute, da sjenka skenera ne postane siva ćelija.
  const sampleColor = (q, dark) => { const d = domin(q); if (!d) return null; let v = null; const G = r.prep; if (G?.dots && !dark) return null; if (G && !dark) { const hist = new Uint32Array(256); let n = 0; const x0 = Math.max(0, q.x0 | 0), x1 = Math.min(G.w, q.x1 | 0), y0 = Math.max(0, q.y0 | 0), y1 = Math.min(G.h, q.y1 | 0), st = Math.max(1, Math.floor((x1 - x0) / 60)); for (let y = y0; y < y1; y += 2) for (let X = x0; X < x1; X += st) { hist[G.g[y * G.w + X]]++; n++; } let c = 0; v = 255; while (v > 0 && c < n * 0.45) c += hist[v--]; if (n < 20 || v > 238) return null; } const l = (d[0] * 77 + d[1] * 150 + d[2] * 29) / 256, paper = v ? l / (v / 255) : Math.max(120, (page[0] + page[1] + page[2]) / 3); return hex(...d.map((c) => Math.min(255, c / paper * 255))); };
  const inkColor = (q) => { const G = r.prep; if (!G || r.docx) return null; const x0 = Math.max(0, q.x0 | 0), y0 = Math.max(0, q.y0 | 0), w = Math.min(c.width - x0, (q.x1 - q.x0) | 0), h = Math.min(c.height - y0, (q.y1 - q.y0) | 0); if (w < 3 || h < 3) return null; const d = x.getImageData(x0, y0, w, h).data, px = []; for (let y = 0; y < h; y += 2) for (let X = 0; X < w; X++) if (G.bin[(y0 + y) * G.w + x0 + X]) { const i = (y * w + X) * 4; px.push([d[i] + d[i + 1] + d[i + 2], i]); } if (px.length < 30) return null; px.sort((a, b) => a[0] - b[0]); const t = [0, 0, 0], n = Math.max(12, px.length >> 2); for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) t[j] += d[px[i][1] + j]; const v = t.map((a) => a / n), pp = page, k = v.map((a, i) => a / Math.max(1, pp[i]) * 255); return Math.max(...k) - Math.min(...k) > 26 ? hex(...k) : null; };
  const tint = (rows) => { const M = rows.map((q) => { const x0 = Math.max(0, q.x0 | 0), y0 = Math.max(0, q.y0 | 0), w = Math.min(c.width - x0, (q.x1 - q.x0) | 0), h = Math.min(c.height - y0, (q.y1 - q.y0) | 0); if (w < 9 || h < 5) return null; const d = x.getImageData(x0, y0, w, h).data, l = []; for (let i = 0; i < d.length; i += 28) l.push([d[i] + d[i + 1] + d[i + 2], i]); l.sort((a, b) => a[0] - b[0]); const cut = l.slice(l.length * 0.35 | 0, l.length * 0.95 | 0), s = [0, 0, 0]; for (const [, i] of cut) for (let j = 0; j < 3; j++) s[j] += d[i + j]; return s.map((v) => v / cut.length); }), lum = (m) => m[0] + m[1] + m[2], top = M.filter(Boolean).sort((a, b) => lum(b) - lum(a))[0]; return M.map((m) => { if (!m || r.docx || r.prep?.dots) return null; const k = m.map((v, i) => v / top[i] * 255), lo = Math.min(...k); return lo < 249 && lo > 150 ? hex(...k) : null; }); };
  const cropImage = (q, shown = []) => { const x0 = Math.max(0, q.x0 | 0), y0 = Math.max(0, q.y0 | 0), w = Math.min(c.width - x0, (q.x1 - q.x0) | 0), h = Math.min(c.height - y0, (q.y1 - q.y0) | 0); if (w < 4 || h < 4) return null; const im = x.getImageData(x0, y0, w, h), d = im.data, e = near(q); for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) d[i + j] = Math.min(255, d[i + j] / Math.max(90, e[j]) * 262);
    if (q.frame) for (const o of shown) for (let Y = Math.max(0, (o.y0 - 5 - y0) | 0); Y < Math.min(h, o.y1 + 6 - y0); Y++) for (let X = Math.max(0, (o.x0 - 6 - x0) | 0); X < Math.min(w, o.x1 + 6 - x0); X++) d.fill(255, (Y * w + X) * 4, (Y * w + X) * 4 + 3); // pročitan tekst je iznad slike
    const o = canvasOf(w, h); o.getContext('2d').putImageData(im, 0, 0); return o.toDataURL(w * h > 400000 ? 'image/jpeg' : 'image/png', 0.88); };
  let feats, words = r.words.map((w) => ({ ...w })); const prep = r.prep || { bin: new Uint8Array(c.width * c.height), w: c.width, h: c.height, hs: [], vs: [], dark: [] };
  if (r.prep) { const o = await r.lane.run('features', { words }); feats = o.f; words = o.words; }
  if (debug.on && debug.last) debug.last.words = words;
  return buildPage(prep, { words }, { W: r.W, H: r.H, measure, sampleColor, cropImage, inkColor, tint, features: feats });
}
