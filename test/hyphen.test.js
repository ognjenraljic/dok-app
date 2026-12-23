import test from 'node:test'; import assert from 'node:assert/strict'; import { joinHyphen } from '../src/core/ocr/repair.js';
/** Slika od 200 x 40 na kojoj su crni pravougaonici [x0, x1, y0, y1]. */
const page = (...ink) => { const w = 200, h = 40, bin = new Uint8Array(w * h); for (const [a, b, c, d] of ink) for (let y = c; y < d; y++) for (let x = a; x < b; x++) bin[y * w + x] = 1; return { w, h, bin }; };
const word = (t, x0, x1) => ({ t, x0, x1, y0: 4, y1: 36, ln: 1, c: 90 }), run = (p, ...w) => joinHyphen(p, w).map((q) => q.t);
test('crtica bez bjeline na papiru spaja riječ', () => {
  assert.deepEqual(run(page([10, 50, 4, 36], [53, 65, 22, 25], [68, 110, 4, 36]), word('Džep', 10, 50), word('-uređaji', 68, 110)), ['Džep-uređaji']);
  assert.deepEqual(run(page([10, 50, 4, 36], [53, 65, 22, 25], [68, 110, 4, 36]), word('ČI-', 10, 65), word('07', 68, 110)), ['ČI-07']);
});
test('pravi razmak pored crtice ostaje', () => {
  assert.deepEqual(run(page([10, 50, 4, 36], [66, 76, 22, 25], [79, 110, 4, 36]), word('KM', 10, 50), word('-5,00', 66, 110)), ['KM', '-5,00']);
  assert.deepEqual(run(page([10, 50, 4, 36], [53, 63, 22, 25], [78, 110, 4, 36]), word('jedno-', 10, 63), word('i', 78, 110)), ['jedno-', 'i']);
  assert.deepEqual(run(page([10, 50, 4, 36], [53, 110, 4, 36]), word('Džep', 10, 50), word('uređaji', 53, 110)), ['Džep', 'uređaji']);
});
