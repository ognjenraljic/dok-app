import * as I from '../core/ocr/image.js'; import { features } from '../core/doc/layout.js';
let P = null; // zadnja pripremljena strana ostaje u radniku samo dok se obrađuje
self.onmessage = ({ data: { id, op, a } }) => {
  try {
    let r, tr = [];
    if (op === 'skew') { const g = I.toGray(new Uint8ClampedArray(a.rgba), a.w * a.h), n = I.normalize(I.descreen(g, a.w, a.h), a.w, a.h); r = I.skew(I.threshold(n, I.otsu(n, 110, 190)), a.w, a.h); }
    if (op === 'prepare') { const g = I.toGray(new Uint8ClampedArray(a.rgba), a.w * a.h); P = I.prepare(g, a.w, a.h); r = { ...P, g: P.g.slice(), bin: P.bin.slice() }; tr = [r.g.buffer, r.bin.buffer]; }
    if (op === 'features') { r = { f: features(P, a.words), words: a.words }; P = null; }
    self.postMessage({ id, r }, tr);
  } catch (e) { self.postMessage({ id, e: String(e?.stack || e) }); }
};
