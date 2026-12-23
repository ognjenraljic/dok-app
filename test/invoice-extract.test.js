import test from 'node:test';
import assert from 'node:assert/strict';
import { run, noisy, IDS } from './fixtures/invoices/compare.js';

for (const id of IDS) {
  test(`${id}: sva polja iz PDF-a`, async () => {
    const r = await run(id);
    assert.equal(r.invoices.length, 1);
    assert.deepEqual(r.wrong, []);
    const errors = r.invoices[0].warnings.filter((w) => w.level === 'error');
    if (r.expected.wrongSum) assert.ok(errors.some((w) => w.field === 'subtotal' && /Zbir stavki je 1\.240,00/.test(w.msg)));
    else assert.deepEqual(r.invoices[0].warnings, []);
  });
}

test('šum kao kod skena: slaganje redova i cifre', async () => {
  let ok = 0;
  let total = 0;
  for (const id of IDS) {
    for (const seed of [1, 7, 42]) {
      const r = await run(id, noisy(seed));
      // slovo O u slobodnom tekstu (opis, šifra) smije ostati; sve ostalo mora biti tačno
      assert.deepEqual(r.wrong.filter((w) => !/^items\.\d+\.(desc|code):/.test(w)), [], `${id} sjeme ${seed}`);
      ok += r.total - r.wrong.length;
      total += r.total;
    }
  }
  assert.ok(ok / total > 0.99, `${ok}/${total}`);
});
