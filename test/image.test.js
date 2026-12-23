import test from 'node:test'; import assert from 'node:assert/strict'; import * as I from '../src/core/ocr/image.js';
const W = 1200, H = 1600, page = () => ({ g: new Uint8Array(W * H).fill(255), rect(x0, y0, x1, y1) { for (let y = y0; y < y1; y++) this.g.fill(0, y * W + x0, y * W + x1); return this; } });
const ink = (b, x0, y0, x1, y1) => { let n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) n += b[y * W + x]; return n; };
test('stubovi krupnog slova П ostaju na papiru', () => {
  const p = page().rect(300, 300, 312, 420).rect(380, 300, 392, 420).rect(300, 300, 392, 308), r = I.prepare(p.g, W, H);
  assert.equal(r.vs.length, 0); assert.ok(ink(r.bin, 300, 330, 312, 410) > 800); assert.ok(ink(r.bin, 380, 330, 392, 410) > 800);
});
test('ivice niske tabele i dalje su linije', () => {
  const p = page(); for (const y of [300, 400]) p.rect(200, y, 1000, y + 3); for (const x of [200, 500, 997]) p.rect(x, 300, x + 3, 403);
  const r = I.prepare(p.g, W, H); assert.equal(r.hs.length, 2); assert.equal(r.vs.length, 3); assert.equal(ink(r.bin, 0, 0, W, H), 0);
});
test('ukrasni okvir se skloni, a tekst u njemu ostane', () => {
  const p = page(), orn = (x, y) => p.rect(x, y, x + 14, y + 14).rect(x + 14, y + 14, x + 28, y + 28);
  for (let x = 150; x < 1050; x += 28) for (const y of [200, 228, 1300, 1328]) orn(x, y); for (let y = 200; y < 1356; y += 28) for (const x of [150, 178, 994, 1022]) orn(x, y);
  p.rect(400, 700, 430, 730).rect(450, 700, 480, 730); const r = I.prepare(p.g, W, H);
  assert.equal(r.frames.length, 1); assert.equal(ink(r.bin, 150, 200, 1050, 250), 0); assert.ok(ink(r.bin, 400, 700, 480, 730) > 1500);
});
