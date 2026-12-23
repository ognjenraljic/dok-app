// PDF -> Page[] preko pdf.js (ista struktura koju daje aplikacija za digitalni PDF).
import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export async function pdfPages(path) {
  const doc = await getDocument({ data: new Uint8Array(await readFile(path)), verbosity: 0 }).promise;
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 2 });
    const { items } = await page.getTextContent();
    // spoji komade iste riječi, pa podijeli po razmacima
    const words = [];
    let cur = null;
    const flush = () => {
      if (cur) words.push(cur);
      cur = null;
    };
    for (const it of items) {
      if (!it.str) continue;
      const [x, y] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
      const h = Math.hypot(it.transform[2], it.transform[3]) * 2;
      const unit = (it.width * 2) / it.str.length;
      let at = x;
      for (const part of it.str.split(/(\s+)/)) {
        const w = part.length * unit;
        if (/^\s*$/.test(part)) {
          if (part) flush();
        } else if (cur && Math.abs(cur.y1 - (y + 0.2 * h)) < 1 && at - cur.x1 < 0.12 * h && at - cur.x1 > -0.3 * h) {
          cur.t += part;
          cur.x1 = at + w;
        } else {
          flush();
          cur = { t: part, x0: at, y0: y - 0.8 * h, x1: at + w, y1: y + 0.2 * h, c: 100 };
        }
        at += w;
      }
    }
    flush();
    pages.push({ index: p - 1, width: vp.width, height: vp.height, source: 'digital', words });
  }
  await doc.loadingTask.destroy();
  return pages;
}
