// Pravi 8 izmišljenih faktura: HTML, očekivani JSON i PDF (sistemski Chrome, headless).
import { writeFile, mkdir, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

const OUT = fileURLToPath(new URL('../test/fixtures/invoices/', import.meta.url));

const r2 = (n) => Math.round(n * 100 + 1e-7) / 100;
const mod97 = (s) => [...s].reduce((r, c) => (r * 10 + +c) % 97, 0);
const check97 = (body) => String(98 - mod97(body + '00')).padStart(2, '0');
const control1110 = (body) => {
  let p = 10;
  for (const c of body) p = (((+c + p) % 10 || 10) * 2) % 11;
  return body + ((11 - p) % 10);
};
const acc16 = (b) => b + check97(b);
const accRs = (bank, num) => `${bank}-${num}-${check97(bank + String(num).padStart(13, '0'))}`;
const iban = (country, bban) => {
  const digits = (country + '00').replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55);
  return country + String(98 - mod97(bban + digits)).padStart(2, '0') + bban;
};

const money = (n) => n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?=,))/g, '.');

function calc(rows, vatPayer = true) {
  const items = rows.map(([code, desc, qty, unit, price, rate, discount], i) => {
    const base = r2(qty * price * (1 - (discount || 0) / 100));
    const vatRate = vatPayer ? rate : null;
    const vat = vatPayer ? r2((base * rate) / 100) : null;
    return { no: i + 1, code, desc, qty, unit, price, discount: discount ?? null, base, vatRate, vat, total: r2(base + (vat || 0)) };
  });
  const s = (k, list = items) => r2(list.reduce((a, x) => a + (x[k] || 0), 0));
  const rates = [...new Set(items.map((i) => i.vatRate).filter((r) => r != null))].sort((a, b) => b - a);
  const vat = rates.map((rate) => {
    const mine = items.filter((i) => i.vatRate === rate);
    const base = s('base', mine);
    return { rate, base, vat: r2((base * rate) / 100) };
  });
  const subtotal = s('base');
  const vatTotal = vatPayer ? r2(vat.reduce((a, v) => a + v.vat, 0)) : null;
  return { items, vat, subtotal, vatTotal, total: r2(subtotal + (vatTotal || 0)) };
}

const page = (body, css = '') => `<!doctype html><meta charset="utf-8"><style>
@page{size:A4;margin:14mm}body{font:10.5px Arial,Helvetica,sans-serif;margin:0;color:#111}
h1{font-size:19px;margin:14px 0 8px}p{margin:0;line-height:1.45}.row{display:flex;justify-content:space-between;gap:30px}
table{border-collapse:collapse;width:100%;margin-top:16px}th,td{padding:4px 6px;text-align:left;vertical-align:top}
.r{text-align:right}.c{text-align:center}.lines th,.lines td{border:1px solid #444}
.sum{margin-top:12px;margin-left:auto;width:44%}.sum td{padding:2px 6px}b{font-weight:700}
${css}</style><body>${body}</body>`;
const ps = (...l) => l.map((x) => `<p>${x}</p>`).join('');

/** cols: [naslov, ključ, klasa] */
const table = (items, cols, cls = '') => `<table class="${cls}"><thead><tr>${cols.map(([t, , c]) => `<th class="${c || ''}">${t}</th>`).join('')}</tr></thead><tbody>${items
  .map((it) => `<tr>${cols.map(([, k, c]) => {
    const v = typeof k === 'function' ? k(it) : it[k];
    return `<td class="${c || ''}">${v ?? ''}</td>`;
  }).join('')}</tr>`).join('')}</tbody></table>`;
const sumTable = (rows) => `<table class="sum">${rows.map(([l, v]) => `<tr><td>${l}</td><td class="r">${v}</td></tr>`).join('')}</table>`;
const m = (k) => (it) => money(it[k]);
const q = (it) => String(it.qty).replace('.', ',');

function fixtures() {
  const list = [];

  { // 1: BiH, latinica, 17%, tabela sa linijama
    const sup = { name: 'Zelena Dolina d.o.o.', address: 'Krajiška 41, 78000 Banja Luka', ib: '4401234560007', pdv: '401234560007', acc: acc16('55200012345678'), email: 'prodaja@zelenadolina.example', phone: '+387 51 222 333' };
    const buy = { name: 'Gradnja Komerc d.o.o.', address: 'Vojvode Mišića 8, 89101 Trebinje', ib: '4403999880001', pdv: '403999880001' };
    const c = calc([['A-101', 'Cement Portland 25 kg', 40, 'vreća', 9.5, 17], ['A-205', 'Armaturna mreža Q188', 12, 'kom', 48.3, 17], ['B-017', 'Građevinski ljepak fleksibilni', 25, 'vreća', 14.2, 17], ['U-001', 'Prevoz robe do gradilišta', 1, 'usluga', 120, 17]]);
    const html = page(`${ps(`<b>${sup.name}</b>`, sup.address, `JIB: ${sup.ib}`, `PDV broj: ${sup.pdv}`, `Tel: ${sup.phone}`, `E-mail: ${sup.email}`, `Žiro račun: Nova banka ${sup.acc}`)}
<h1>FAKTURA br. 0145/2026</h1>${ps('Datum izdavanja: 03.11.2026.', 'Datum isporuke: 02.11.2026.', 'Rok plaćanja: 18.11.2026.')}
<div style="margin-top:12px">${ps('<b>Kupac:</b>', buy.name, buy.address, `JIB: ${buy.ib}`, `PDV broj: ${buy.pdv}`)}</div>
${table(c.items, [['R.br', 'no', 'c'], ['Šifra', 'code'], ['Naziv robe / usluge', 'desc'], ['JM', 'unit', 'c'], ['Količina', q, 'r'], ['Cijena', m('price'), 'r'], ['Osnovica', m('base'), 'r'], ['PDV %', 'vatRate', 'r'], ['Iznos PDV', m('vat'), 'r'], ['Ukupno', m('total'), 'r']], 'lines')}
${sumTable([['Osnovica:', money(c.subtotal) + ' KM'], ['PDV 17%:', money(c.vatTotal) + ' KM'], ['<b>Ukupno za uplatu:</b>', `<b>${money(c.total)} KM</b>`]])}`);
    list.push({ id: '01-bih-linije', html, expected: { number: '0145/2026', issueDate: '2026-11-03', supplyDate: '2026-11-02', dueDate: '2026-11-18', currency: 'BAM', supplier: sup, buyer: buy, ...c } });
  }

  { // 2: Srbija, ćirilica, 20% i 10%
    const sup = { name: 'Златни Клас д.о.о.', address: 'Булевар ослобођења 112, 21000 Нови Сад', ib: control1110('10456789'), mb: '20876543', acc: accRs('160', 445566), email: 'office@zlatniklas.example', phone: '021/555-123' };
    const buy = { name: 'Пекара Сунцокрет ПР', address: 'Кнеза Милоша 7, 11000 Београд', ib: control1110('11223344') };
    const c = calc([['101', 'Брашно тип 500, џак 25 кг', 30, 'ком', 1450, 10], ['102', 'Квасац свежи', 15.5, 'кг', 320, 10], ['210', 'Услуга достављања робе', 1, 'ком', 2500, 20], ['305', 'Кутије за пециво', 500, 'ком', 18.4, 20]]);
    const html = page(`<div class="row"><div>${ps(`<b>Продавац:</b>`, sup.name, sup.address, `ПИБ: ${sup.ib}`, `Матични број: ${sup.mb}`, `Телефон: ${sup.phone}`, `Е-пошта: ${sup.email}`)}</div>
<div>${ps('<b>Купац:</b>', buy.name, buy.address, `ПИБ: ${buy.ib}`)}</div></div>
<h1>РАЧУН-ОТПРЕМНИЦА број: 2026-00871</h1>${ps('Датум издавања: 5. новембар 2026.', 'Датум промета: 4. новембар 2026.', 'Валута плаћања: 20.11.2026.', `Текући рачун: ${sup.acc} Банка Интеса`)}
${table(c.items, [['Р.бр.', 'no', 'c'], ['Шифра', 'code'], ['Назив робе', 'desc'], ['Јед. мере', 'unit', 'c'], ['Количина', q, 'r'], ['Цена', m('price'), 'r'], ['Основица', m('base'), 'r'], ['Стопа ПДВ', (i) => i.vatRate + '%', 'r'], ['Износ ПДВ', m('vat'), 'r'], ['Укупно', m('total'), 'r']], 'lines')}
${sumTable([['Основица 20%:', money(c.vat[0].base)], ['ПДВ 20%:', money(c.vat[0].vat)], ['Основица 10%:', money(c.vat[1].base)], ['ПДВ 10%:', money(c.vat[1].vat)], ['<b>Укупно за уплату (РСД):</b>', `<b>${money(c.total)}</b>`]])}`);
    list.push({ id: '02-srbija-cirilica', html, expected: { number: '2026-00871', issueDate: '2026-11-05', supplyDate: '2026-11-04', dueDate: '2026-11-20', currency: 'RSD', supplier: sup, buyer: buy, ...c } });
  }

  { // 3: Hrvatska, EUR, IBAN
    const sup = { name: 'Plavi Jadran Studio d.o.o.', address: 'Ulica kralja Zvonimira 25, 21000 Split', ib: control1110('5566778899'), acc: iban('HR', '23600001101234567'), email: 'info@plavijadran.example', phone: '+385 21 444 555' };
    sup.pdv = 'HR' + sup.ib;
    const buy = { name: 'Hotel Borik d.d.', address: 'Obala 3, 23000 Zadar', ib: control1110('1234509876') };
    const c = calc([['D-1', 'Izrada vizualnog identiteta', 1, 'kom', 1250, 25], ['D-2', 'Fotografiranje soba', 14, 'sat', 45, 25], ['T-9', 'Tisak brošura A5', 1000, 'kom', 0.42, 25]]);
    const html = page(`<div class="row"><div>${ps(`<b>${sup.name}</b>`, sup.address, `OIB: ${sup.ib}`, `PDV ID: ${sup.pdv}`)}</div><div style="text-align:right">${ps(`Telefon: ${sup.phone}`, sup.email, 'www.plavijadran.example')}</div></div>
<h1>Račun br. 312-1-1</h1><div class="row"><div>${ps('Kupac:', buy.name, buy.address, `OIB: ${buy.ib}`)}</div><div>${ps('Datum računa: 12/11/2026', 'Datum isporuke: 10/11/2026', 'Dospijeće: 27/11/2026')}</div></div>
${table(c.items, [['Rb', 'no', 'c'], ['Šifra', 'code'], ['Opis usluge', 'desc'], ['Jed. mjere', 'unit', 'c'], ['Kol.', q, 'r'], ['Jed. cijena', m('price'), 'r'], ['PDV %', 'vatRate', 'r'], ['Iznos', m('base'), 'r']], '')}
${sumTable([['Ukupno bez PDV-a', money(c.subtotal) + ' €'], ['PDV 25%', money(c.vatTotal) + ' €'], ['<b>Ukupno za plaćanje</b>', `<b>${money(c.total)} €</b>`]])}
<p style="margin-top:30px">IBAN: ${sup.acc} otvoren kod Primorske banke d.d.</p>`, 'thead tr{border-bottom:1px solid #000}');
    list.push({ id: '03-hrvatska-eur', html, expected: { number: '312-1-1', issueDate: '2026-11-12', supplyDate: '2026-11-10', dueDate: '2026-11-27', currency: 'EUR', supplier: sup, buyer: buy, ...c } });
  }

  { // 4: dvije strane, 35 stavki
    const sup = { name: 'Metalpromet a.d.', address: 'Industrijska zona bb, 74000 Doboj', ib: '4400555660009', pdv: '400555660009', acc: acc16('56210098765432') };
    const buy = { name: 'Servis Novaković s.p.', address: 'Srpskih boraca 19, 76300 Bijeljina', ib: '4500111220003' };
    const goods = ['Vijak M8x40 pocinčani', 'Matica M8', 'Podloška široka', 'Sidreni vijak 10x80', 'Elektroda 2,5 mm', 'Rezna ploča 125 mm', 'Brusni disk'];
    const c = calc(Array.from({ length: 35 }, (_, i) => [`S${1000 + i}`, `${goods[i % goods.length]} serija ${i + 1}`, 5 + ((i * 7) % 23), 'kom', r2(0.35 + ((i * 13) % 41) * 0.85), 17]));
    const cols = [['R.br', 'no', 'c'], ['Šifra', 'code'], ['Naziv artikla', 'desc'], ['JM', 'unit', 'c'], ['Količina', q, 'r'], ['Cijena', m('price'), 'r'], ['Iznos bez PDV', m('base'), 'r']];
    const html = page(`${ps(`<b>${sup.name}</b>`, sup.address, `JIB: ${sup.ib}, PDV: ${sup.pdv}`, `Transakcijski račun: ${sup.acc}`)}
<h1>FAKTURA broj: F-778/26</h1>${ps('Datum fakture: 2026-11-15', 'Rok plaćanja: 2026-12-15')}
<div style="margin-top:10px">${ps(`Kupac: ${buy.name}`, buy.address, `JIB: ${buy.ib}`)}</div>
${table(c.items.slice(0, 24), cols, 'lines')}<p class="r">Strana 1/2</p>
<div style="break-before:page">${ps('FAKTURA broj: F-778/26')}${table(c.items.slice(24), cols, 'lines')}
${sumTable([['Ukupno bez PDV:', money(c.subtotal)], ['PDV 17%:', money(c.vatTotal)], ['ZA UPLATU KM:', money(c.total)]])}<p class="r">Strana 2/2</p></div>`);
    list.push({ id: '04-dvije-strane', html, expected: { number: 'F-778/26', issueDate: '2026-11-15', dueDate: '2026-12-15', currency: 'BAM', supplier: sup, buyer: buy, ...c } });
  }

  { // 5: bez linija i bez labele prodavca, kupac desno
    const sup = { name: 'Agencija Lastavica d.o.o.', address: 'Njegoševa 54, 81000 Podgorica', ib: '02987654', pdv: '30/31-01234-5', acc: accRs('510', 8877), email: 'kontakt@lastavica.example', phone: '020 123 456' };
    const buy = { name: 'Marina Kotor d.o.o.', address: 'Stari grad 12, 85330 Kotor', ib: '03123456' };
    const c = calc([[null, 'Zakup reklamnog prostora', 2, 'mj', 350, 21], [null, 'Dizajn letka', 1, 'kom', 90, 21], [null, 'Distribucija materijala', 16, 'sat', 8.5, 21]]);
    const html = page(`<div class="row"><div>${ps(`<b>${sup.name}</b>`, sup.address, `PIB: ${sup.ib}`, `PDV: ${sup.pdv}`, `Tel: ${sup.phone}`, sup.email)}</div>
<div style="width:38%">${ps('Primalac:', `<b>${buy.name}</b>`, buy.address, `PIB: ${buy.ib}`)}</div></div>
<h1>Faktura 58/2026</h1>${ps('Podgorica, 20.11.2026.', 'Valuta: 05.12.2026.')}
${table(c.items, [['Opis', 'desc'], ['Količina', q, 'r'], ['JM', 'unit', 'c'], ['Cijena', m('price'), 'r'], ['PDV %', 'vatRate', 'r'], ['Vrijednost sa PDV', m('total'), 'r']])}
${sumTable([['Osnovica', money(c.subtotal) + ' EUR'], ['PDV 21%', money(c.vatTotal) + ' EUR'], ['Ukupno', money(c.total) + ' EUR']])}
<p style="margin-top:24px">Uplatu izvršiti na žiro račun ${sup.acc}</p>`);
    list.push({ id: '05-bez-linija', html, expected: { number: '58/2026', issueDate: '2026-11-20', dueDate: '2026-12-05', currency: 'EUR', supplier: sup, buyer: buy, ...c, items: c.items.map((i) => ({ ...i, code: null, no: null })) } });
  }

  { // 6: rabat i opis u dva reda (brojevi vertikalno centrirani)
    const sup = { name: 'Komorno Drvo d.o.o.', address: 'Šumska 3, 71000 Sarajevo', ib: '4200777880002', pdv: '200777880002', acc: acc16('33800022334455'), email: 'fakture@komornodrvo.example' };
    const buy = { name: 'Enterijer Plus d.o.o.', address: 'Zmaja od Bosne 90, 71000 Sarajevo', ib: '4200999000004', pdv: '200999000004' };
    const c = calc([['H-20', 'Hrastova daska sušena, I klasa, debljine 25 mm, širine 120 do 180 mm, dužine 2 do 3 m', 3.5, 'm3', 1480, 17, 10], ['J-11', 'Jasenova lajsna profilisana', 120, 'm', 3.6, 17, 5], ['L-02', 'Lak za drvo na vodenoj bazi, polumat, pakovanje od deset litara sa učvršćivačem', 4, 'kom', 189.9, 17, 0]]);
    const html = page(`<p>Isporučilac:</p>${ps(`<b>${sup.name}</b>`, sup.address, `ID broj: ${sup.ib}`, `PDV broj: ${sup.pdv}`, `Email: ${sup.email}`)}
<h1>RAČUN broj 2201</h1><div class="row"><div>${ps('Naručilac:', buy.name, buy.address, `ID broj: ${buy.ib}`, `PDV broj: ${buy.pdv}`)}</div><div>${ps('Datum izdavanja: 25.11.2026.', 'Datum dospijeća: 10.12.2026.')}</div></div>
${table(c.items, [['Red.<br>broj', 'no', 'c'], ['Šifra', 'code'], ['Opis robe', 'desc'], ['Jed.<br>mjere', 'unit', 'c'], ['Količina', q, 'r'], ['Cijena<br>bez PDV', m('price'), 'r'], ['Rabat<br>%', 'discount', 'r'], ['Osnovica', m('base'), 'r'], ['PDV<br>iznos', m('vat'), 'r'], ['Ukupno', m('total'), 'r']], 'lines mid')}
${sumTable([['Poreska osnovica:', money(c.subtotal)], ['Iznos PDV (17%):', money(c.vatTotal)], ['Ukupno sa PDV (KM):', money(c.total)]])}
<p style="margin-top:20px">Račun za uplatu: ${sup.acc.slice(0, 3)}-${sup.acc.slice(3, 6)}-${sup.acc.slice(6, 14)}-${sup.acc.slice(14)} UniCredit banka</p>`, '.mid td{vertical-align:middle}td:nth-child(3){width:30%}');
    sup.acc = `${sup.acc.slice(0, 3)}-${sup.acc.slice(3, 6)}-${sup.acc.slice(6, 14)}-${sup.acc.slice(14)}`;
    list.push({ id: '06-rabat-dva-reda', html, expected: { number: '2201', issueDate: '2026-11-25', dueDate: '2026-12-10', currency: 'BAM', supplier: sup, buyer: buy, ...c } });
  }

  { // 7: paušalac bez PDV-a
    const sup = { name: 'Јелена Видић ПР Преводи', address: 'Цара Душана 15, 18000 Ниш', ib: control1110('10998877'), mb: '64123987', acc: accRs('265', 1234567), email: 'jelena@prevodi.example', phone: '064 111 2233' };
    const buy = { name: 'Нова Фармација а.д.', address: 'Немањина 2, 11000 Београд', ib: control1110('10112233') };
    const c = calc([[null, 'Превод уговора са енглеског језика', 24, 'стр', 1200], [null, 'Лектура текста упутства', 10, 'стр', 450]], false);
    const html = page(`${ps(`<b>${sup.name}</b>`, sup.address, `ПИБ: ${sup.ib}  МБ: ${sup.mb}`, `Моб: ${sup.phone}`, sup.email)}
<h1>ФАКТУРА бр. 14/2026</h1>${ps('Датум: 28.11.2026.', 'Рок за плаћање: 13.12.2026.')}
<div style="margin-top:12px">${ps('Прималац:', buy.name, buy.address, `ПИБ: ${buy.ib}`)}</div>
${table(c.items, [['Р.бр', 'no', 'c'], ['Опис услуге', 'desc'], ['ЈМ', 'unit', 'c'], ['Количина', q, 'r'], ['Цена', m('price'), 'r'], ['Износ', m('total'), 'r']], 'lines')}
${sumTable([['Укупно за уплату:', money(c.total) + ' РСД']])}
<p style="margin-top:16px">Уплата на текући рачун: ${sup.acc}</p><p>Нисам у систему ПДВ-а.</p>`);
    list.push({ id: '07-pausalac', html, expected: { number: '14/2026', issueDate: '2026-11-28', dueDate: '2026-12-13', currency: 'RSD', supplier: sup, buyer: buy, ...c, subtotal: null, items: c.items.map((i) => ({ ...i, code: null })) } });
  }

  { // 8: namjerno pogrešan zbir
    const sup = { name: 'Tehno Servis Bor d.o.o.', address: 'Mladena Stojanovića 33, 79000 Prijedor', ib: '4400222330005', pdv: '400222330005', acc: acc16('55500711223344') };
    const buy = { name: 'Mljekara Kozara a.d.', address: 'Omarska bb, 79203 Omarska', ib: '4400333440001' };
    const c = calc([['1', 'Servis rashladnog agregata', 1, 'kom', 620, 17], ['2', 'Freon R449A', 6, 'kg', 70, 17], ['3', 'Radni sat servisera', 5, 'h', 40, 17]]);
    const subtotal = r2(c.subtotal + 180);
    const vatTotal = r2(subtotal * 0.17);
    const total = r2(subtotal + vatTotal);
    const html = page(`<div class="row"><div>${ps('Dobavljač:', sup.name, sup.address, `JIB: ${sup.ib}`, `PDV broj: ${sup.pdv}`)}</div><div>${ps('Kupac:', buy.name, buy.address, `JIB: ${buy.ib}`)}</div></div>
<h1>FAKTURA</h1>${ps('Broj: 903-11/26', 'Datum izdavanja: 30.11.2026.', `Žiro račun: ${sup.acc}`)}
${table(c.items, [['R.br.', 'no', 'c'], ['Naziv usluge', 'desc'], ['JM', 'unit', 'c'], ['Količina', q, 'r'], ['Cijena', m('price'), 'r'], ['PDV %', 'vatRate', 'r'], ['Iznos', m('base'), 'r']], 'lines')}
${sumTable([['Osnovica:', money(subtotal) + ' KM'], ['PDV 17%:', money(vatTotal) + ' KM'], ['UKUPNO:', money(total) + ' KM']])}`);
    list.push({ id: '08-pogresan-zbir', html, expected: { number: '903-11/26', issueDate: '2026-11-30', currency: 'BAM', supplier: sup, buyer: buy, ...c, items: c.items.map((i) => ({ ...i, code: null })), subtotal, vatTotal, total, vat: [{ rate: 17, base: subtotal, vat: vatTotal }], wrongSum: true } });
  }

  // oblik očekivanog = oblik Invoice
  for (const f of list) {
    const e = f.expected;
    const { acc, ...supplier } = e.supplier;
    e.supplier = { ...supplier, accounts: [acc] };
  }
  return list;
}

const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
].filter(Boolean);

async function printPdf(chrome, html, pdf) {
  // Chrome zna ostati otvoren poslije pisanja: čekamo poruku o upisu, pa gasimo samo svoj proces
  await new Promise((resolve, reject) => {
    const child = spawn(chrome, ['--headless', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${pdf}`, pathToFileURL(html).href]);
    let log = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Chrome nije završio: ' + log.slice(-600))); }, 30000);
    child.stderr.on('data', (d) => {
      log += d;
      if (log.includes('bytes written to file')) child.kill('SIGKILL');
    });
    child.on('error', reject);
    child.on('exit', () => {
      clearTimeout(timer);
      log.includes('bytes written') ? resolve() : reject(new Error('Chrome: ' + log.slice(-600)));
    });
  });
}

await mkdir(OUT, { recursive: true });
let chrome;
for (const c of CHROME) if (!chrome) await access(c).then(() => { chrome = c; }, () => {});
const only = process.argv[2];
for (const f of fixtures()) {
  if (only && !f.id.startsWith(only)) continue;
  const html = join(OUT, `${f.id}.html`);
  await writeFile(html, f.html);
  await writeFile(join(OUT, `${f.id}.json`), JSON.stringify(f.expected, null, 2) + '\n');
  await printPdf(chrome, html, join(OUT, `${f.id}.pdf`));
  console.log(f.id);
}
