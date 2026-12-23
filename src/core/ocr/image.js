// Obrada skena prije čitanja. Čist JS nad Uint8Array (siva slika), radi u pregledaču i u Node-u.
// Mjere u pikselima su za ~300 DPI (A4 = 2480 px širine).

export function toGray(rgba, n) {
  const g = new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return g;
}

export function otsu(g, lo = 0, hi = 255) {
  const hist = new Float64Array(256); for (let i = 0; i < g.length; i += 3) hist[g[i]]++;
  let total = 0, sum = 0; for (let i = 0; i < 256; i++) { total += hist[i]; sum += i * hist[i]; }
  let wB = 0, sB = 0, best = -1, t = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break;
    sB += i * hist[i]; const d = sB / wB - (sum - sB) / wF, v = wB * wF * d * d;
    if (v > best) { best = v; t = i; }
  }
  return Math.max(lo, Math.min(hi, t));
}

// Papir dobije jednaku bjelinu: sjenke od kičme skenera i požutjele ivice nestaju.
export function normalize(g, w, h) {
  const B = 24, bw = Math.ceil(w / B), bh = Math.ceil(h / B), bg = new Float32Array(bw * bh), hist = new Uint32Array(256);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    hist.fill(0); let n = 0;
    for (let y = by * B; y < Math.min(h, by * B + B); y += 2) for (let x = bx * B; x < Math.min(w, bx * B + B); x += 2) { hist[g[y * w + x]]++; n++; }
    let c = 0, v = 255; while (v > 0 && c < n * 0.25) c += hist[v--];
    bg[by * bw + bx] = v + 1;
  }
  const sorted = Float32Array.from(bg).sort(), paper = sorted[Math.floor(sorted.length * 0.8)] || 255;
  const box = (src, r, op) => { // razdvojeni prolaz
    const tmp = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let a = op === 'max' ? 0 : 0, n = 0; for (let k = -r; k <= r; k++) { const X = x + k; if (X < 0 || X >= bw) continue; const v = src[y * bw + X]; a = op === 'max' ? Math.max(a, v) : a + v; n++; } tmp[y * bw + x] = op === 'max' ? a : a / n; }
    for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) { let a = 0, n = 0; for (let k = -r; k <= r; k++) { const Y = y + k; if (Y < 0 || Y >= bh) continue; const v = tmp[Y * bw + x]; a = op === 'max' ? Math.max(a, v) : a + v; n++; } out[y * bw + x] = op === 'max' ? a : a / n; }
    return out;
  };
  const sm = box(box(bg, 3, 'max'), 3, 'avg');
  for (let i = 0; i < sm.length; i++) sm[i] = Math.max(sm[i], paper * 0.6); // velika tamna polja ostaju tamna
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = Math.min(bh - 1, Math.max(0, y / B - 0.5)), y0 = fy | 0, y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(bw - 1, Math.max(0, x / B - 0.5)), x0 = fx | 0, x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
      const b = (sm[y0 * bw + x0] * (1 - tx) + sm[y0 * bw + x1] * tx) * (1 - ty) + (sm[y1 * bw + x0] * (1 - tx) + sm[y1 * bw + x1] * tx) * ty;
      const v = g[y * w + x] / b * 262; out[y * w + x] = v > 255 ? 255 : v;
    }
  }
  return out;
}

export function threshold(g, t) { const b = new Uint8Array(g.length); for (let i = 0; i < g.length; i++) b[i] = g[i] < t ? 1 : 0; return b; }

// Nagib u stepenima (pozitivno = papir je okrenut u smjeru kazaljke) + da li je strana položena na bok.
export function skew(bin, w, h) {
  const S = Math.max(1, Math.round(w / 900)), pts = [], ptsV = [];
  for (let y = 0; y + S < h; y += S) for (let x = 0; x + S < w; x += S) if (bin[y * w + x]) {
    if (!bin[(y + S) * w + x]) pts.push(x / S, y / S);
    if (!bin[y * w + x + S]) ptsV.push(y / S, x / S);
  }
  const score = (p, deg) => {
    const t = Math.tan(deg * Math.PI / 180), H = Math.ceil(Math.max(w, h) / S) * 2, acc = new Float32Array(H * 2), step = Math.max(2, Math.floor(p.length / 120000) * 2);
    for (let i = 0; i < p.length; i += step) { const k = (p[i + 1] - p[i] * t + H * 0.5) | 0; if (k >= 0 && k < acc.length) acc[k]++; }
    let s = 0; for (let i = 0; i < acc.length; i++) s += acc[i] * acc[i]; return s / Math.max(1, (p.length / step) ** 1.5);
  };
  const find = (p) => { let best = [-1, 0]; for (let a = -9; a <= 9; a += 0.5) { const s = score(p, a); if (s > best[0]) best = [s, a]; } const c = best[1]; for (let a = c - 0.45; a <= c + 0.45; a += 0.05) { const s = score(p, a); if (s > best[0]) best = [s, a]; } return best; };
  const H = find(pts), V = find(ptsV);
  return { angle: Math.abs(H[1]) < 0.06 ? 0 : H[1], sideways: V[0] > H[0] * 1.35, scoreH: H[0], scoreV: V[0], sideAngle: -V[1] };
}

export function rotateGray(g, w, h, deg) {
  const out = new Uint8Array(w * h).fill(255), a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy, sx = dx * c - dy * s + cx, sy = dx * s + dy * c + cy, ix = Math.floor(sx), iy = Math.floor(sy);
    if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) continue;
    const fx = sx - ix, fy = sy - iy, k = iy * w + ix;
    out[y * w + x] = (g[k] * (1 - fx) + g[k + 1] * fx) * (1 - fy) + (g[k + w] * (1 - fx) + g[k + w + 1] * fx) * fy;
  }
  return out;
}

// Prave linije (ivice tabela, crte za potpis). dir 'h' ili 'v'.
export function findLines(bin, w, h, dir) {
  const L = dir === 'h' ? w : h, M = dir === 'h' ? h : w, at = dir === 'h' ? (l, m) => bin[m * w + l] : (l, m) => bin[l * w + m];
  const minRun = 46, gap = 3, active = [], done = [];
  for (let m = 0; m < M; m++) {
    let s = -1, last = -1;
    const push = (a, b) => {
      if (b - a + 1 < minRun) return;
      const hits = active.filter((q) => q.a <= b + 6 && q.b >= a - 6 && m - q.m1 <= 3);
      if (!hits.length) { active.push({ a, b, m0: m, m1: m, area: b - a + 1 }); return; }
      const q = hits[0]; q.a = Math.min(q.a, a); q.b = Math.max(q.b, b); q.m1 = m; q.area += b - a + 1;
      for (const o of hits.slice(1)) { q.a = Math.min(q.a, o.a); q.b = Math.max(q.b, o.b); q.m0 = Math.min(q.m0, o.m0); q.area += o.area; active.splice(active.indexOf(o), 1); }
    };
    for (let l = 0; l < L; l++) if (at(l, m)) { if (s < 0) s = l; last = l; } else if (s >= 0 && l - last > gap) { push(s, last); s = -1; }
    if (s >= 0) push(s, last);
    for (let i = active.length - 1; i >= 0; i--) if (m - active[i].m1 > 3) done.push(active.splice(i, 1)[0]);
  }
  done.push(...active);
  // Luk pečata, stub slova i ivica obojenog polja imaju mastilo odmah uz sebe, prava linija nema.
  const beside = (q) => { let up = 0, dn = 0, n = 0; for (let l = q.a; l <= q.b; l += 2) { n++; let c0 = q.m0, c1 = q.m1; while (c0 <= q.m1 && !at(l, c0)) c0++; while (c1 >= q.m0 && !at(l, c1)) c1--; if (c0 > c1) { up++; continue; } if (q.m0 - 4 >= 0 && at(l, q.m0 - 3) && at(l, q.m0 - 4)) up++; if (q.m1 + 4 < M && at(l, q.m1 + 3) && at(l, q.m1 + 4)) dn++; } return Math.max(up, dn) / n; };
  return done.filter((q) => { const len = q.b - q.a + 1, th = q.m1 - q.m0 + 1; return len >= 80 && th <= 16 && len / th >= 9 && q.area / len <= 14 && beside(q) < 0.3; })
    .map((q) => ({ a: q.a, b: q.b, m: (q.m0 + q.m1) / 2, m0: q.m0, m1: q.m1, t: Math.max(1, Math.round(q.area / (q.b - q.a + 1))) }));
}

// Stub krupnog slova (П, Н, И) nije linija: kratak je, ne dodiruje vodoravnu liniju i nema nastavka iznad ili ispod.
export function dropStems(hs, vs) {
  const stems = vs.filter((q) => { const len = q.b - q.a + 1; if (len >= 260) return false;
    if (hs.some((o) => o.b - o.a > 1.6 * len && o.a - 12 < q.m && o.b + 12 > q.m && Math.min(Math.abs(o.m - q.a), Math.abs(o.m - q.b)) <= 8)) return false;
    return !vs.some((o) => o !== q && Math.abs(o.m - q.m) < 5 && Math.max(o.a - q.b, q.a - o.b) < 60 && Math.max(o.a - q.b, q.a - o.b) > -4); });
  const bars = hs.filter((q) => q.b - q.a < 240 && stems.some((o) => o.m > q.a - 10 && o.m < q.b + 10 && Math.min(Math.abs(o.a - q.m), Math.abs(o.b - q.m)) < 14 && q.b - q.a < 1.6 * (o.b - o.a)));
  for (const [l, d] of [[vs, stems], [hs, bars]]) for (const q of d) l.splice(l.indexOf(q), 1);
}

// Ukrasni okvir oko teksta čitač uzme za sliku i preskoči sve u njemu. Nađi ga (mastilo samo uz četiri ivice) i skloni.
export function eraseFrames(g, bin, w, h) {
  const B = 8, bw = Math.ceil(w / B), bh = Math.ceil(h / B), d = new Uint8Array(bw * bh), m = new Uint8Array(bw * bh), seen = new Uint8Array(bw * bh), out = [];
  for (let y = 0; y < h; y++) { const r = ((y / B) | 0) * bw, o = y * w; for (let x = 0; x < w; x++) if (bin[o + x]) d[r + ((x / B) | 0)]++; }
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (d[y * bw + x] > 3) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < bw && Y < bh) m[Y * bw + X] = 1; }
  for (let i = 0; i < m.length; i++) if (m[i] && !seen[i]) {
    const st = [i], all = []; seen[i] = 1; let x0 = bw, y0 = bh, x1 = -1, y1 = -1;
    while (st.length) { const k = st.pop(), x = k % bw, y = (k / bw) | 0; all.push(k); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); for (const q of [x > 0 ? k - 1 : -1, x < bw - 1 ? k + 1 : -1, k - bw, k + bw]) if (q >= 0 && q < m.length && m[q] && !seen[q]) { seen[q] = 1; st.push(q); } }
    const W = x1 - x0 + 1, H = y1 - y0 + 1; if (W < 0.3 * bw || H < 0.12 * bh) continue;
    const T = Math.max(4, Math.min(24, Math.round(0.12 * Math.min(W, H)))), sides = [new Uint8Array(H), new Uint8Array(H), new Uint8Array(W), new Uint8Array(W)]; let ring = 0;
    for (const k of all) { const x = k % bw - x0, y = ((k / bw) | 0) - y0, a = [x < T, W - 1 - x < T, y < T, H - 1 - y < T]; if (a.some(Boolean)) ring++; if (a[0]) sides[0][y] = 1; if (a[1]) sides[1][y] = 1; if (a[2]) sides[2][x] = 1; if (a[3]) sides[3][x] = 1; }
    if (ring < 0.9 * all.length || sides.some((q) => q.reduce((a, b) => a + b, 0) < 0.75 * q.length)) continue;
    for (const k of all) { const X = (k % bw) * B, Y = ((k / bw) | 0) * B; for (let y = Y; y < Math.min(h, Y + B); y++) for (let x = X; x < Math.min(w, X + B); x++) { g[y * w + x] = 255; bin[y * w + x] = 0; } }
    if (x0 > 0.012 * bw && x1 < 0.988 * bw && y0 > 0.008 * bh && y1 < 0.992 * bh) out.push({ x0: x0 * B, y0: y0 * B, x1: Math.min(w, (x1 + 1) * B), y1: Math.min(h, (y1 + 1) * B), t: T * B });
  }
  return out;
}

export function eraseLines(g, bin, w, h, hs, vs) {
  const wipe = (x, y) => { const i = y * w + x; g[i] = 255; bin[i] = 0; };
  for (const q of hs) for (let x = Math.max(0, q.a - 3); x <= Math.min(w - 1, q.b + 3); x++) {
    let y0 = Math.max(0, q.m0 - 1), y1 = Math.min(h - 1, q.m1 + 1);
    while (y0 > 0 && q.m0 - y0 < 5 && bin[(y0 - 1) * w + x]) y0--; while (y1 < h - 1 && y1 - q.m1 < 5 && bin[(y1 + 1) * w + x]) y1++;
    if (q.m0 - y0 >= 5 || y1 - q.m1 >= 5) continue; // potez slova prelazi preko linije, ostaje
    for (let y = Math.max(0, y0 - 2); y <= Math.min(h - 1, y1 + 2); y++) wipe(x, y);
  }
  for (const q of vs) for (let y = Math.max(0, q.a - 3); y <= Math.min(h - 1, q.b + 3); y++) {
    let x0 = Math.max(0, q.m0 - 1), x1 = Math.min(w - 1, q.m1 + 1);
    while (x0 > 0 && q.m0 - x0 < 5 && bin[y * w + x0 - 1]) x0--; while (x1 < w - 1 && x1 - q.m1 < 5 && bin[y * w + x1 + 1]) x1++;
    if (q.m0 - x0 >= 5 || x1 - q.m1 >= 5) continue;
    for (let x = Math.max(0, x0 - 2); x <= Math.min(w - 1, x1 + 2); x++) wipe(x, y);
  }
}

// Povezane oblasti na mreži blokova; keep(gustina) bira blokove.
export function blobs(bin, w, h, B, keep, grow = 0) {
  const bw = Math.ceil(w / B), bh = Math.ceil(h / B), d = new Float32Array(bw * bh);
  for (let y = 0; y < h; y++) { const r = ((y / B) | 0) * bw, o = y * w; for (let x = 0; x < w; x++) if (bin[o + x]) d[r + ((x / B) | 0)]++; }
  let m = new Uint8Array(bw * bh); for (let i = 0; i < d.length; i++) m[i] = keep(d[i] / (B * B)) ? 1 : 0;
  const raw = m;
  if (grow) { const g2 = new Uint8Array(m.length); for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (m[y * bw + x]) for (let j = -grow; j <= grow; j++) for (let i = -grow; i <= grow; i++) { const X = x + i, Y = y + j; if (X >= 0 && Y >= 0 && X < bw && Y < bh) g2[Y * bw + X] = 1; } m = g2; }
  const seen = new Uint8Array(m.length), out = [];
  for (let i = 0; i < m.length; i++) if (m[i] && !seen[i]) {
    const st = [i]; seen[i] = 1; let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0, ink = 0;
    while (st.length) { const k = st.pop(), x = k % bw, y = (k / bw) | 0; if (raw[k]) { n++; ink += d[k]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } for (const q of [x > 0 ? k - 1 : -1, x < bw - 1 ? k + 1 : -1, k - bw, k + bw]) if (q >= 0 && q < m.length && m[q] && !seen[q]) { seen[q] = 1; st.push(q); } }
    if (x1 >= 0) out.push({ x0: x0 * B, y0: y0 * B, x1: Math.min(w, (x1 + 1) * B), y1: Math.min(h, (y1 + 1) * B), fill: n / ((x1 - x0 + 1) * (y1 - y0 + 1)), ink });
  }
  return out;
}

// Tamna zaglavlja sa bijelim slovima: okreni ih da bi se tekst pročitao.
export function invertDark(g, bin, w, h) {
  const out = blobs(bin, w, h, 8, (d) => d > 0.5, 2).filter((r) => r.x1 - r.x0 >= 110 && r.y1 - r.y0 >= 30 && r.fill > 0.55);
  // Granice polja po pikselima: red teksta tik uz polje ne smije se okrenuti zajedno sa njim.
  for (const r of out) {
    const W = r.x1 - r.x0, row = (y) => { let n = 0; for (let x = r.x0; x < r.x1; x++) n += bin[y * w + x]; return n / W; };
    const ys = []; for (let y = r.y0; y < r.y1; y++) ys.push(row(y) > 0.36 ? 1 : 0);
    let best = [0, 0], a = -1, last = -1; for (let i = 0; i <= ys.length; i++) { if (ys[i]) { if (a < 0) a = i; last = i; } else if (a >= 0 && (i - last > 3 || i === ys.length)) { if (last - a > best[1] - best[0]) best = [a, last]; a = -1; } }
    if (best[1] > best[0]) { r.y1 = r.y0 + best[1] + 1; r.y0 += best[0]; }
    const H = r.y1 - r.y0, col = (x) => { let n = 0; for (let y = r.y0; y < r.y1; y++) n += bin[y * w + x]; return n / H; };
    while (r.x0 < r.x1 - 60 && col(r.x0) < 0.5) r.x0++; while (r.x1 > r.x0 + 60 && col(r.x1 - 1) < 0.5) r.x1--;
  }
  for (const r of out) for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const i = y * w + x; const v = 255 - g[i]; g[i] = v < 0 ? 0 : v; }
  for (const r of out) { // razvuci kontrast unutar polja
    let lo = 255, hi = 0; const hist = new Uint32Array(256); let n = 0; for (let y = r.y0; y < r.y1; y += 2) for (let x = r.x0; x < r.x1; x += 2) { hist[g[y * w + x]]++; n++; }
    let c = 0; for (let v = 0; v < 256; v++) { c += hist[v]; if (c > n * 0.02) { lo = v; break; } } c = 0; for (let v = 255; v >= 0; v--) { c += hist[v]; if (c > n * 0.4) { hi = v; break; } }
    const k = 255 / Math.max(30, hi - lo); for (let y = r.y0; y < r.y1; y++) for (let x = r.x0; x < r.x1; x++) { const i = y * w + x; g[i] = Math.max(0, Math.min(255, (g[i] - lo) * k)); bin[i] = g[i] < 128 ? 1 : 0; }
  }
  // Ivica polja poslije okretanja ostane kao tanak okvir: obriši je, da se ne čita uz slova.
  const wipe = (x0, y0, x1, y1) => { for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) { g[y * w + x] = 255; bin[y * w + x] = 0; } };
  for (const r of out) { wipe(r.x0 - 5, r.y0 - 5, r.x1 + 5, r.y0 + 4); wipe(r.x0 - 5, r.y1 - 4, r.x1 + 5, r.y1 + 5); wipe(r.x0 - 5, r.y0, r.x0 + 4, r.y1); wipe(r.x1 - 4, r.y0, r.x1 + 5, r.y1); }
  return out;
}

// Zrnca prašine sa stakla skenera: manja su od tačke najsitnijeg teksta.
export function despeckle(g, bin, w, h, max = 7) {
  const seen = new Uint8Array(w * h);
  for (let i = 0; i < bin.length; i++) if (bin[i] && !seen[i]) {
    const st = [i], px = []; seen[i] = 1;
    while (st.length) { const k = st.pop(), x = k % w; px.push(k); for (let j = -1; j <= 1; j++) for (let e = -1; e <= 1; e++) { const X = x + e, q = k + j * w + e; if (X < 0 || X >= w || q < 0 || q >= bin.length) continue; if (bin[q] && !seen[q]) { seen[q] = 1; st.push(q); } } }
    if (px.length > max) continue;
    // Uz slovo može biti tačka od „i" ili tačka u najsitnijem tekstu: tu briši samo trunje.
    const x0 = px[0] % w, y0 = (px[0] / w) | 0; let near = 0; for (let Y = Math.max(0, y0 - 14); Y <= Math.min(h - 1, y0 + 14) && near < 30; Y++) for (let X = Math.max(0, x0 - 14); X <= Math.min(w - 1, x0 + 14); X++) near += bin[Y * w + X]; near -= px.length;
    if (near > 0) { if (px.length <= 3) for (const k of px) { g[k] = 255; bin[k] = 0; } continue; }
    for (const k of px) { const x = k % w, y = (k / w) | 0; for (let Y = Math.max(0, y - 2); Y <= Math.min(h - 1, y + 2); Y++) for (let X = Math.max(0, x - 2); X <= Math.min(w - 1, x + 2); X++) { const q = Y * w + X; if (!bin[q]) g[q] = 255; } }
    for (const k of px) { g[k] = 255; bin[k] = 0; }
  }
}

export function pgm(g, w, h) { const head = new TextEncoder().encode(`P5\n${w} ${h}\n255\n`), o = new Uint8Array(head.length + g.length); o.set(head); o.set(g, head.length); return o; }

export function crop(g, w, h, r) { const x0 = Math.max(0, r.x0 | 0), y0 = Math.max(0, r.y0 | 0), x1 = Math.min(w, Math.ceil(r.x1)), y1 = Math.min(h, Math.ceil(r.y1)), cw = x1 - x0, ch = y1 - y0, o = new Uint8Array(cw * ch); for (let y = 0; y < ch; y++) o.set(g.subarray((y0 + y) * w + x0, (y0 + y) * w + x1), y * cw); return { g: o, w: cw, h: ch, x0, y0 }; }

// Kompletna priprema uspravne sive slike.
// Crno-bijeli aparati sjenku crtaju tačkicama. Pretvori ih nazad u sivo, inače se tekst izgubi među njima.
const box = (g, w, h, r) => {
  const t = new Uint8Array(g.length), o = new Uint8Array(g.length), n = 2 * r + 1;
  for (let y = 0; y < h; y++) { const k = y * w; let s = g[k] * (r + 1); for (let i = 1; i <= r; i++) s += g[k + Math.min(i, w - 1)]; for (let x = 0; x < w; x++) { t[k + x] = s / n; s += g[k + Math.min(x + r + 1, w - 1)] - g[k + Math.max(x - r, 0)]; } }
  for (let x = 0; x < w; x++) { let s = t[x] * (r + 1); for (let i = 1; i <= r; i++) s += t[Math.min(i, h - 1) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[Math.min(y + r + 1, h - 1) * w + x] - t[Math.max(y - r, 0) * w + x]; } }
  return o;
};
export function dotted(g, w, h) { // udio polja koja su puna sitnih tačkica: šarena izbliza, ravna čim se zamute
  const f = box(g, w, h, 4), B = 24; let hit = 0, all = 0;
  const dev = (a, x0, y0) => { let s = 0, q = 0, n = 0; for (let y = y0; y < y0 + B; y++) for (let x = x0; x < x0 + B; x++) { const v = a[y * w + x]; s += v; q += v * v; n++; } return Math.sqrt(Math.max(0, q / n - (s / n) ** 2)); };
  for (let y = 0; y + B <= h; y += 2 * B) for (let x = 0; x + B <= w; x += 2 * B) { all++; const a = dev(g, x, y); if (a > 22 && dev(f, x, y) < 0.3 * a) hit++; }
  return hit / Math.max(1, all);
}
export function descreen(g, w, h) { for (let i = 0; i < 4 && dotted(g, w, h) > 0.06; i++) g = box(g, w, h, 1); return g; }

export function prepare(gray, w, h) {
  const flat = descreen(gray, w, h), dots = flat !== gray, g = normalize(flat, w, h), t = otsu(g, 110, 190), bin = threshold(g, t);
  const hs = findLines(bin, w, h, 'h'), vs = findLines(bin, w, h, 'v'); dropStems(hs, vs);
  const frames = eraseFrames(g, bin, w, h);
  // Prave crte unutar ukrasa su dio slike okvira.
  for (const [list, a, b, c, e] of [[hs, 'x0', 'x1', 'y0', 'y1'], [vs, 'y0', 'y1', 'x0', 'x1']]) for (let i = list.length; i--;) if (frames.some((f) => list[i].a > f[a] - 12 && list[i].b < f[b] + 12 && list[i].m > f[c] - 12 && list[i].m < f[e] + 12 && (Math.min(list[i].m - f[c], f[e] - list[i].m) < f.t || list[i].b < f[a] + f.t || list[i].a > f[b] - f.t))) list.splice(i, 1);
  eraseLines(g, bin, w, h, hs, vs);
  // Svijetle linije (sive ivice modernih faktura) ne vide se na crno-bijeloj slici: traži ih na osjetljivijem pragu.
  const soft = threshold(g, 235), pale = (q, dir) => { let s = 0, n = 0; const m = Math.round(q.m); for (let l = q.a; l <= q.b; l += 3) { s += dir === 'h' ? g[m * w + l] : g[l * w + m]; n++; } return Math.round(s / n); };
  if (!dots) for (const [dir, list, min] of [['h', hs, 0.12 * w], ['v', vs, 90]]) { const found = findLines(soft, w, h, dir); if (dir === 'v') dropStems([...hs], found); for (const q of found) {
    if (q.b - q.a < min || list.some((o) => Math.abs(o.m - q.m) < 8 && Math.min(o.b, q.b) - Math.max(o.a, q.a) > 0.5 * (q.b - q.a))) continue;
    const v = pale(q, dir); if (v < 90) continue; q.light = v; q.t = Math.max(1, Math.min(3, q.m1 - q.m0)); list.push(q);
    for (let l = Math.max(0, q.a - 2); l <= q.b + 2; l++) for (let k = Math.max(0, q.m0 - 2); k <= q.m1 + 2; k++) { const i = dir === 'h' ? k * w + l : l * w + k; if (i < g.length && !bin[i]) g[i] = 255; }
  } }
  // Ivica papira na skeneru nije linija dokumenta.
  for (const [list, M] of [[hs, h], [vs, w]]) for (let i = list.length; i--;) if (list[i].m < 0.018 * M || list[i].m > 0.982 * M) list.splice(i, 1);
  const dark = invertDark(g, bin, w, h); despeckle(g, bin, w, h);
  return { g, bin, w, h, hs, vs, dark, dots, t, frames };
}
