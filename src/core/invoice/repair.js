// Jedna pogrešno pročitana cifra u stavci: ostale brojke u redu kažu koja je. Ispravi samo kad ih dvije nezavisne računice potvrde.
import { round2, fmt } from './text.js';
const oneDigit = (a, b) => { const x = fmt(a), y = fmt(b); if (x.length !== y.length) return false; let d = 0; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) { if (!/\d/.test(x[i]) || !/\d/.test(y[i])) return false; d++; } return d === 1; };
const near = (a, b, t = 0.03) => Math.abs(a - b) <= t;

/** Vraća { field, was, now } ili null. Mijenja stavku. */
export function repairItem(it, printed = () => true) {
  const { qty, price, base, vatRate, vat, total } = it, k = 1 - (it.discount || 0) / 100; if ([qty, price, base].some((v) => v == null) || !qty || !price || !k) return null; const net = round2(qty * price * k); if (near(net, base)) return null;
  const backs = (b) => { let n = 0; if (vatRate && vat != null && printed('vat') && near(b * vatRate / 100, vat)) n++; if (vatRate != null && total != null && printed('total') && near(b * (1 + vatRate / 100), total)) n++; return n; };
  const put = (field, now) => { const was = it[field]; it[field] = now; return { field, was, now }; };
  if (backs(base) && !backs(net)) { // osnovica stoji, pa je greška u cijeni ili količini
    const p = round2(base / (qty * k)), q = round2(base / (price * k)), okP = near(qty * p * k, base) && oneDigit(price, p), okQ = near(q * price * k, base) && oneDigit(qty, q); if (okP !== okQ) return okP ? put('price', p) : put('qty', q);
  } else if (backs(net) && !backs(base) && oneDigit(base, net)) return put('base', net);
  return null;
}
export const NAMES = { price: 'cijena', qty: 'količina', base: 'osnovica' };
