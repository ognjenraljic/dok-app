// Pravi PDF čiji tekst ima pogrešnu kodnu stranu, a na papiru izgleda ispravno. node scripts/pokvari-kod.mjs ulaz.pdf izlaz.pdf cp1250|yuscii
import fs from 'node:fs'; import zlib from 'node:zlib'; import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
const [src, out, kind = 'cp1250'] = process.argv.slice(2);
const MAP = { cp1250: { Č: 'È', č: 'è', Ć: 'Æ', ć: 'æ', Đ: 'Ð', đ: 'ð' }, yuscii: { Č: '^', č: '~', Ć: ']', ć: '}', Đ: '\\', đ: '|', Š: '[', š: '{', Ž: '@', ž: '`' } }[kind];
const hx = (c) => c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0'), swap = new Map(Object.entries(MAP).map(([a, b]) => [hx(a), hx(b)])), doc = await PDFDocument.load(fs.readFileSync(src)); let n = 0;
for (const [ref, o] of doc.context.enumerateIndirectObjects()) { if (!(o instanceof PDFRawStream) || o.dict.get(PDFName.of('Subtype')) || !o.contents.length) continue; let t; try { t = zlib.inflateSync(o.contents).toString('latin1'); } catch { continue; } if (!t.includes('begincmap')) continue; const u = t.replace(/(<[0-9A-Fa-f]+>\s+)<([0-9A-Fa-f]{4})>(?=\s*(?:\r?\n|$))/g, (m, a, c) => { const r = swap.get(c.toUpperCase()); if (r) n++; return r ? `${a}<${r}>` : m; }); doc.context.assign(ref, doc.context.flateStream(Buffer.from(u, 'latin1'))); }
fs.writeFileSync(out, await doc.save()); console.log(kind, 'zamijenjeno', n);
