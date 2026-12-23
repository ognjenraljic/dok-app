// Broj fakture, datumi, valuta i zbirovi.
import { findDates, numbersIn, norm, round2 } from './text.js';

const NUMBER_RE = [
  /(?:^|[^a-z])(?:broj (?:fakture|racuna)|(?:faktura|fakture|racun|invoice|racun-otpremnica|faktura-otpremnica|racun - otpremnica|faktura - otpremnica)\s*(?:-\s*otpremnica\s*)?(?:broj|br\.?|no\.?|#)?)\s*[:.]?\s*/g,
  /^(?:broj|br\.|број)\s*(?:dokumenta)?\s*[:.]\s*/g,
];

export function findNumber(layouts) {
  for (const re of NUMBER_RE) {
    for (const layout of layouts) {
      for (const line of layout.lines) {
        for (const seg of line.segs) {
          re.lastIndex = 0;
          let m;
          while ((m = re.exec(seg.n))) {
            if (/(ziro|tekuci|transakcijski|bankovni|devizni|fiskalni)\s*$/.test(seg.n.slice(0, m.index + 1))) continue;
            const skip = m.index + m[0].length;
            let used = 0;
            let i = 0;
            while (i < seg.words.length && used < skip) used += norm(seg.words[i++].t).length + 1;
            let token = seg.words[i];
            let from = seg;
            if (!token) {
              from = line.segs[line.segs.indexOf(seg) + 1] || layout.lines[line.i + 1]?.segs.find((s) => Math.abs(s.x0 - seg.x0) < 6 * layout.h);
              token = from?.words[0];
            }
            const value = token?.t.replace(/^[#:.]+|[.,;:]+$/g, '');
            if (!value || !/\d/.test(value) || value.length > 25 || (value.length < 3 && (token.c ?? 100) < 60)) continue; // sitna mrlja nije broj fakture
            if (findDates(value).length || /^\d{3}-\d+-\d{2}$|^\d{13,}$/.test(value)) continue;
            return { value, page: layout.index, seg: from };
          }
        }
      }
    }
  }
  return null;
}

const DATE_LABELS = [
  ['dueDate', /dospij|dospec|dospjec|rok (?:za )?(?:placanj[ea]|uplat[eu])|valuta|due date|platiti do|rok placanja/g],
  ['supplyDate', /promet|isporuk|otprem|izvrsen|obavljene usluge/g],
  ['issueDate', /datum (?:i mjesto )?(?:izdavanja|izdavanje|izdav|racuna|fakture|dokumenta)|izdat[oa]?\b|izdano|invoice date|(?:mjesto|mesto) i datum|datum|dana\b/g],
];

export function readDates(inv, layouts, mark) {
  const loose = [];
  for (const layout of layouts) {
    for (const line of layout.lines) {
      for (const seg of line.segs) {
        const dates = findDates(seg.n);
        let prevEnd = 0;
        for (const d of dates) {
          let ctx = seg.n.slice(prevEnd, d.at);
          prevEnd = d.end;
          let key = labelOf(ctx);
          if (!key) {
            // labela u ćeliji lijevo ili red iznad
            const left = line.segs[line.segs.indexOf(seg) - 1];
            if (left && !findDates(left.n).length) key = labelOf(left.n);
            if (!key) {
              const above = layout.lines[line.i - 1]?.segs.find((s) => Math.min(s.x1, seg.x1) > Math.max(s.x0, seg.x0));
              if (above && !findDates(above.n).length) key = labelOf(above.n);
            }
          }
          if (key && inv[key] == null) {
            inv[key] = d.date;
            mark(key, seg, 1);
          } else if (!key) loose.push({ d, seg });
        }
      }
    }
  }
  // "Banja Luka, 05.11.2026." bez labele
  if (inv.issueDate == null && loose.length) {
    inv.issueDate = loose[0].d.date;
    mark('issueDate', loose[0].seg, 0.5);
  }
}

function labelOf(text) {
  let best = null;
  let at = -1;
  for (const [key, re] of DATE_LABELS) {
    for (const m of text.matchAll(re)) {
      // zadnja labela ispred datuma pobjeđuje; kod istog mjesta ona određenija
      const end = m.index + m[0].length;
      if (end > at && !(best && key === 'issueDate' && /^datum$|^dana$/.test(m[0]))) [best, at] = [key, end];
    }
  }
  return best;
}

export function findCurrency(layouts) {
  const text = layouts.map((l) => l.lines.map((x) => x.n).join('\n')).join('\n');
  const count = (re) => (text.match(re) || []).length;
  const found = [
    ['BAM', count(/(?<![a-z])(km|bam)(?![a-z])/g)],
    ['RSD', count(/(?<![a-z])(rsd|din\.?|dinara)(?![a-z])/g)],
    ['EUR', count(/(?<![a-z])(eur|eura)(?![a-z])|€/g)],
    ['USD', count(/(?<![a-z])usd(?![a-z])|\$/g)],
    ['CHF', count(/(?<![a-z])chf(?![a-z])/g)],
  ].sort((a, b) => b[1] - a[1]);
  return found[0][1] ? found[0][0] : null;
}

const RATE = /(\d{1,2}(?:[.,]\d+)?)\s*%/;

/** Zbirovi ispod tabele. `lines` su redovi van stavki. */
export function readTotals(lines) {
  const out = { subtotal: null, vatTotal: null, total: null, vat: [] };
  let totalRank = 0;
  const rates = new Map();
  const rate = (r) => {
    if (!rates.has(r)) rates.set(r, { rate: r, base: null, vat: null });
    return rates.get(r);
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const n = line.n;
    const rm = n.match(RATE);
    const r = rm ? Number(rm[1].replace(',', '.')) : null;
    let numbers = numbersIn(n.replace(new RegExp(RATE, 'g'), ' '));
    if (!numbers.length && lines[i + 1] && /^[\d\s.,]+(km|bam|rsd|din\.?|eur|€)?$/.test(lines[i + 1].n) && /ukupno|uplatu|total|osnovica|pdv/.test(n)) {
      numbers = numbersIn(lines[i + 1].n);
    }
    if (!numbers.length) continue;
    const value = numbers[numbers.length - 1];
    const set = (key, v) => (out[key] = { value: v, line });
    // red rekapitulacije: "20% 1.000,00 200,00"
    if (r != null && /^\W*(?:pdv\s*)?\d{1,2}(?:[.,]\d+)?\s*%/.test(n) && numbers.length >= 2 && Math.abs((numbers[0] * r) / 100 - numbers[1]) <= 0.05) {
      Object.assign(rate(r), { base: numbers[0], vat: numbers[1] });
      continue;
    }
    if (/slovima|racun|iban|jib|pib|oib|pdv broj|pdv br|fiskaln/.test(n)) continue;
    const withVat = /(?<![a-z])(sa|s|uklj\w*) pdv|za uplatu|za placanje|za naplatu|sveukupno|ukupan iznos/.test(n);
    if (!withVat && /osnovic|bez pdv|bez poreza|subtotal|medjuzbir|ukupno neto|neto iznos/.test(n)) {
      if (r != null && r > 0) rate(r).base = value;
      else if (/pdv|porez/.test(n) && !/bez|osnovic/.test(n)) continue;
      else set('subtotal', value);
      continue;
    }
    if (!withVat && /pdv|porez|(?<![a-z])vat(?![a-z])/.test(n)) {
      if (/nije|bez|oslobod|obveznik|sistem|sustav|clan/.test(n)) continue;
      if (r != null) rate(r).vat = value;
      else set('vatTotal', value);
      continue;
    }
    const rank = withVat ? 3 : /^(ukupno|total|svega|za)/.test(n) || /ukupno|total/.test(n) ? 2 : 0;
    if (rank && rank >= totalRank) {
      // "Ukupno: 100,00 17,00 117,00"
      if (numbers.length === 3 && Math.abs(numbers[0] + numbers[1] - numbers[2]) <= 0.03) {
        out.subtotal ||= { value: numbers[0], line };
        out.vatTotal ||= { value: numbers[1], line };
      }
      set('total', value);
      totalRank = rank;
    }
  }
  out.vat = [...rates.values()].sort((a, b) => b.rate - a.rate);
  return out;
}

export const sum = (list) => round2(list.reduce((a, v) => a + (v || 0), 0));
