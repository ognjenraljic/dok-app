// PDF koji izgleda kao sken, a tekst u njemu može da se traži i kopira.
import { PDFDocument, PDFName, PDFString, PDFHexString, degrees } from 'pdf-lib';
const u16 = (s) => [...Array(s.length)].map((_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('').toUpperCase();
async function glyphless(doc) {
  const c = doc.context, ttf = new Uint8Array(await (await fetch('/glyphless.ttf')).arrayBuffer()), file = c.register(c.flateStream(ttf, { Length1: ttf.length })), N = PDFName.of;
  const map = new Uint8Array(65536 * 2); for (let i = 1; i < map.length; i += 2) map[i] = 1; const cid = c.register(c.flateStream(map));
  const cmap = '/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def\n/CMapName /Adobe-Identify-UCS def\n/CMapType 2 def\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n1 beginbfrange\n<0000> <FFFF> <0000>\nendbfrange\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend', tu = c.register(c.flateStream(cmap));
  const fd = c.register(c.obj({ Type: 'FontDescriptor', FontName: 'GlyphLessFont', FontFile2: file, FontBBox: [0, 0, 500, 1000], Ascent: 1000, Descent: -1, CapHeight: 1000, Flags: 5, ItalicAngle: 0, StemV: 80 }));
  const df = c.obj({ Type: 'Font', Subtype: 'CIDFontType2', BaseFont: 'GlyphLessFont', DW: 500, FontDescriptor: fd, CIDToGIDMap: cid }); df.set(N('CIDSystemInfo'), c.obj({ Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 })); const d = c.register(df);
  return c.register(c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'GlyphLessFont', Encoding: 'Identity-H', DescendantFonts: [d], ToUnicode: tu }));
}
const f = (v) => (Math.abs(v) < 1e-6 ? '0' : v.toFixed(4).replace(/\.?0+$/, ''));
/** pages: [{ words, digital, place(x,y)->[pdfX,pdfY], blob(JPEG uspravne strane), cw, W, H }], original: bytes PDF-a ili null */
export async function searchablePdf({ pages, original, title }) {
  let doc = null; if (original) try { doc = await PDFDocument.load(original, { updateMetadata: false }); } catch { doc = null; }
  const own = !doc || doc.getPageCount() !== pages.length; if (own) doc = await PDFDocument.create(); const font = await glyphless(doc), c = doc.context, key = PDFName.of('DokTxt');
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]; let pg, place = p.place; const flat = !own && !p.digital && Math.abs(p.deg) > 0.25; // kriv ili okrenut sken: strana se zamijeni ispravljenom
    if (own || flat) { if (flat) doc.removePage(i); pg = flat ? doc.insertPage(i, [p.W, p.H]) : doc.addPage([p.W, p.H]); const im = await doc.embedJpg(await p.blob.arrayBuffer()); pg.drawImage(im, { x: 0, y: 0, width: p.W, height: p.H, rotate: degrees(0) }); const k = p.cw / p.W; place = (x, y) => [x / k, p.H - y / k]; } else pg = doc.getPage(i);
    if (p.digital && !own) continue;
    pg.node.normalize(); let ops = 'q BT 3 Tr\n';
    for (const w of p.words) { const base = w.base ?? w.y1, [ax, ay] = place(w.x0, base), [bx, by] = place(w.x1, base), [tx, ty] = place(w.x0, base - Math.max(6, (w.y1 - w.y0))), L = Math.hypot(bx - ax, by - ay), S = Math.max(2, Math.hypot(tx - ax, ty - ay)), t = w.t + ' ', cw = L / (w.t.length * 0.5 * S), cos = (bx - ax) / (L || 1), sin = (by - ay) / (L || 1); if (!L) continue;
      ops += `${f(cos)} ${f(sin)} ${f(-sin)} ${f(cos)} ${f(ax)} ${f(ay)} Tm /DokTxt ${f(S)} Tf ${f(cw * 100)} Tz <${u16(t)}> Tj\n`; }
    ops += 'ET Q'; const st = c.register(c.flateStream(ops)); pg.node.wrapContentStreams(c.register(c.stream('q')), c.register(c.stream('Q'))); pg.node.addContentStream(st); const res = pg.node.Resources() ; const fd = res.lookup(PDFName.of('Font')); if (fd) fd.set(key, font); else res.set(PDFName.of('Font'), c.obj({ DokTxt: font }));
  }
  doc.setTitle(title); doc.setProducer('Dok'); doc.catalog.set(PDFName.of('Lang'), PDFHexString.fromText('sr')); return doc.save();
}
