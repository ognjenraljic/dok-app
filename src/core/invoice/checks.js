// Kontrolne cifre.

/** ISO 7064 mod 97-10 nad dugim nizom cifara. */
export function mod97(digits) {
  let r = 0;
  for (const ch of digits) r = (r * 10 + Number(ch)) % 97;
  return r;
}

/** ISO 7064 mod 11,10 (PIB u Srbiji, OIB u Hrvatskoj). */
export function mod1110(digits) {
  let p = 10;
  for (let i = 0; i < digits.length - 1; i++) {
    let s = (Number(digits[i]) + p) % 10;
    if (s === 0) s = 10;
    p = (s * 2) % 11;
  }
  return (11 - p) % 10 === Number(digits[digits.length - 1]);
}

export function validIban(value) {
  const s = value.replace(/\s/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(s)) return false;
  const moved = (s.slice(4) + s.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return mod97(moved) === 1;
}

/** Domaći račun (BiH 16 cifara, Srbija 18 uz dopunu nulama) ili IBAN. */
export function validAccount(value) {
  const s = String(value ?? '').trim();
  if (/^[A-Z]{2}\d{2}/i.test(s)) return validIban(s);
  const rs = s.match(/^(\d{3})\s?-\s?(\d{1,13})\s?-\s?(\d{2})$/);
  const d = rs ? rs[1] + rs[2].padStart(13, '0') + rs[3] : s.replace(/[\s-]/g, '');
  if (!/^(\d{16}|\d{18})$/.test(d)) return false;
  return mod97(d) === 1;
}
