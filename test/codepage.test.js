import test from 'node:test'; import assert from 'node:assert/strict'; import { wrongCodes, mendCodes } from '../src/core/doc/codepage.js'; import { splitWords } from '../src/core/invoice/layout.js'; import { validateInvoice, emptyInvoice } from '../src/core/invoice/index.js';
const W = (s) => s.split(/\s+/), LAT = 'Član 1. Izvođač se obavezuje da će mjesečno pregledati, očistiti i podmazati šivaće mašine naručioca. Đačka 7, Čaršija, Žičara Servis, Šumska 22, Naručilac plaća račun', CIR = 'Члан први. Извођач се обавезује да ће очистити машине наручиоца. Њива, људи, џеп, Ђачка, Жичара, Шумска, који ће плаћати његову уљану боју';
const back = (s, m) => [...s].map((c) => m[c] ?? c).join('');
const CP = { Č: 'È', č: 'è', Ć: 'Æ', ć: 'æ', Đ: 'Ð', đ: 'ð' }, YU = { Č: '^', č: '~', Ć: ']', ć: '}', Đ: '\\', đ: '|', Š: '[', š: '{', Ž: '@', ž: '`' };
const CY = Object.fromEntries('АA БB ВV ГG ДD ЕE ЗZ ИI ЈJ КK ЛL МM НN ОO ПP РR СS ТT УU ФF ХH ЦC аa бb вv гg дd еe зz иi јj кk лl мm нn оo пp рr сs тt уu фf хh цc ЉQ љq ЊW њw ЏX џx Ч^ ч~ Ћ] ћ} Ђ\\ ђ| Ш[ ш{ Ж@ ж`'.split(' ').map((p) => [p[0], p.slice(1)]));

test('pogrešna kodna strana se prepozna i vrati', () => {
  for (const [src, map, kind] of [[LAT, CP, 'cp1250'], [LAT, YU, 'yuscii'], [CIR, CY, 'yucir']]) { const bad = back(src, map); assert.equal(wrongCodes(W(bad)), kind); assert.equal(W(bad).map((w) => mendCodes(w, kind)).join(' '), src); }
});
test('ispravan tekst se ne dira', () => {
  for (const s of [LAT, CIR, 'Le père de la mère achète très près de la rivière où il préfère espérer un modèle entière règle', 'Dear Sir, please find attached invoice no. 145 for the work done in November, total amount due [see page 2] within 15 days', 'Mejl ana@firma.example ili marko@dok.example, link https://firma.example/a|b, putanja C:\\Racuni\\2026 i cijena 45,00 KM za kom', '1 2 3 4 5 6 7 8 9 10 11 12 380,00 17 64,60 444,60 579,60 98,53 678,13 355,00 60,35 415,35 120,00 20,40']) assert.equal(wrongCodes(W(s)), null, s.slice(0, 30));
  assert.equal(mendCodes('ana@firma.example', 'yuscii'), 'ana@firma.example');
});
test('nečitljiv tekst iz fonta bez tabele ide na čitanje sa slike', () => {
  assert.equal(wrongCodes(W(LAT + ' ' + LAT).map((w) => [...w].map((c) => String.fromCharCode(0xe000 + c.charCodeAt(0) % 200)).join(''))), 'smece');
  const cz = (s) => [...s.normalize('NFD').replace(/\p{M}/gu, '')].map((c) => (/[a-z]/.test(c) ? String.fromCharCode((c.charCodeAt(0) - 97 + 1) % 26 + 97) : c)).join(''); assert.equal(wrongCodes(W(cz(LAT + ' ' + LAT))), 'smece');
  assert.equal(wrongCodes(W(LAT + ' ' + LAT).map((w) => [...w.normalize('NFD').replace(/\p{M}/gu, '')].map((c) => String.fromCharCode(c.charCodeAt(0) - 29)).join(''))), 'smece');
});
test('ćelija iz Worda odvaja kolone i kad je razmak uzak', () => {
  const w = [['Iznos', 0, 40, 3], ['PDV', 44, 70, 3], ['Ukupno', 74, 120, 4]].map(([t, x0, x1, cell]) => ({ t, x0, x1, y0: 0, y1: 20, cell })); assert.deepEqual(splitWords(w, 0.85, {}, 20).map((s) => s.text), ['Iznos PDV', 'Ukupno']);
});
test('stavka čiji zbir ne odgovara osnovici i PDV-u javi upozorenje', () => {
  const inv = emptyInvoice('a.docx'); inv.items = [{ no: 1, qty: 40, price: 9.5, base: 380, vatRate: 17, vat: 64.6, total: 64.6 }]; const has = () => validateInvoice(inv).some((w) => w.field === 'items.0.total');
  assert.ok(has()); inv.items[0].total = 444.6; assert.ok(!has()); inv.items[0].total = 380; assert.ok(!has());
});
