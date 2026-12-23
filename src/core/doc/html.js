import { esc, METRICS } from './layout.js';
export const FONT = { sans: "Arimo, Arial, sans-serif", serif: "Tinos, 'Times New Roman', serif" };
const n = (v) => Math.round(v * 100) / 100, col = (c) => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : null);
/** HTML -> dozvoljene oznake (b,i,u,br). keepMarks čuva oznake nesigurnih riječi. */
export function clean(html, keepMarks = false) {
  let s = html.replace(/\r?\n/g, ' ').replace(/<(\/?)strong\b[^>]*>/gi, '<$1b>').replace(/<(\/?)em\b[^>]*>/gi, '<$1i>').replace(/<(div|p)\b[^>]*>(<br\s*\/?>)?<\/\1>/gi, '<br>').replace(/(?!^)<(div|p)\b[^>]*>/gi, '<br>');
  s = s.replace(/<(\/?)([a-z0-9]+)\b([^>]*)>/gi, (m, sl, t, a) => { t = t.toLowerCase(); if (t === 'br') return '<br>'; if (/^(b|i|u)$/.test(t)) return `<${sl}${t}>`; if (keepMarks && t === 'mark') { if (sl) return '</mark>'; const w = /data-w="(\d+)"/.exec(a); return `<mark data-w="${w ? w[1] : ''}">`; } return ''; }).replace(/<!--.*?-->/g, '');
  return s.replace(/(<br>)+$/, (m) => (m === '<br>' ? '' : m.slice(4)));
}
export const plain = (html) => clean(html).replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export const textStyle = (b) => `left:${n(b.x)}pt;top:${n(b.y)}pt;width:${n(b.w)}pt;font:${b.italic ? 'italic ' : ''}${b.bold ? 700 : 400} ${b.size}pt/${b.lh} ${FONT[b.font] || FONT.sans};text-align:${b.align};${b.lines === 1 ? 'white-space:nowrap;' : ''}${b.indent ? `text-indent:${n(b.indent)}pt;` : ''}${b.spacing ? `letter-spacing:${b.spacing}em;` : ''}${col(b.fg) ? `color:${b.fg};` : ''}`;
export function tableHtml(b, { edit = false } = {}) {
  const R = b.rows.map(() => ''), line = `${n(b.line)}pt solid ${col(b.lineColor) || '#222'}`;
  for (const [i, c] of b.cells.entries()) { const top = !b.border && c.r === 0 && b.topLine, bot = !b.border && b.rows[c.r + c.rs - 1]?.line; const st = `font-size:${c.size || b.size}pt;font-weight:${c.bold ? 700 : 400};text-align:${c.align || 'left'};${c.one ? 'white-space:nowrap;' : ''}${c.top ? 'vertical-align:top;padding-top:5pt;' : ''}${b.border ? `border:${line};` : `${top ? `border-top:${line};` : ''}${bot ? `border-bottom:${line};` : ''}`}${col(c.bg) ? `background:${c.bg};` : ''}${col(c.fg) ? `color:${c.fg};` : ''}`;
    R[c.r] += `<td${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}${c.cs > 1 ? ` colspan="${c.cs}"` : ''} style="${st}"${edit ? ` data-c="${i}" contenteditable="true"` : ''}>${edit ? clean(c.html, true) : clean(c.html)}</td>`; }
  return `<table style="width:${n(b.w)}pt;font-family:${(FONT[b.font] || FONT.sans).replace(/"/g, "'")}"><colgroup>${b.cols.map((w) => `<col style="width:${n(w)}pt">`).join('')}</colgroup><tbody>${R.map((r, i) => `<tr style="height:${n(b.rows[i].h)}pt">${r}</tr>`).join('')}</tbody></table>`;
}
export const DOC_CSS = '.pg{position:relative;background:#fff;color:#111;font-kerning:normal}.pg>.bl{position:absolute;box-sizing:border-box}.pg table{border-collapse:collapse;table-layout:fixed}.pg td{padding:1.5pt 4pt;vertical-align:middle;line-height:1.18;overflow-wrap:break-word;box-sizing:border-box}.pg .tx{overflow-wrap:break-word;white-space:normal}';
export function blockHtml(b) {
  if (b.type === 'text') return `<div class="bl tx" style="${textStyle(b)}${col(b.bg) ? `box-shadow:0 0 0 3pt ${b.bg};background:${b.bg};` : ''}">${clean(b.html)}</div>`;
  if (b.type === 'table') return `<div class="bl" style="left:${n(b.x)}pt;top:${n(b.y)}pt">${tableHtml(b)}</div>`;
  if (b.type === 'image') return `<img class="bl" alt="" style="left:${n(b.x)}pt;top:${n(b.y)}pt;width:${n(b.w)}pt;height:${n(b.h)}pt" src="${/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(b.src) ? b.src : ''}">`;
  return `<div class="bl" style="left:${n(b.x)}pt;top:${n(b.y)}pt;width:${n(b.w)}pt;height:${n(b.h)}pt;background:${b.type === 'fill' ? col(b.color) || '#333' : col(b.color) || '#222'}"></div>`;
}
/** heights: id -> stvarna visina bloka (pt). Ono što ne stane ide na novu stranu. */
export function paginate(page, heights) {
  const M = 28, out = [{ w: page.w, h: page.h, blocks: [] }]; let shift = 0, cur = 0;
  for (const b of [...page.blocks].sort((a, c) => a.y - c.y)) { const h = heights[b.id] ?? b.h ?? 0; let y = b.y - shift; if (y + h > page.h - 6 && y > M + 1 && h < page.h - 2 * M && (b.type === 'text' || b.type === 'table') && b.y + h > page.h - 6) { if (y + h > page.h - 6) { cur++; shift = b.y - M; y = M; out.push({ w: page.w, h: page.h, blocks: [] }); } } out[cur].blocks.push({ ...b, y }); }
  return out;
}
export function documentHtml(pages, title) {
  const sizes = [...new Set(pages.map((p) => `${n(p.w)}x${n(p.h)}`))];
  return `<!doctype html><html lang="sr"><head><meta charset="utf-8"><title>${esc(title)}</title><link rel="stylesheet" href="/fonts.css"><style>*{margin:0}html,body{background:#fff}${sizes.map((s, i) => { const [w, h] = s.split('x'); return `@page p${i}{size:${w}pt ${h}pt;margin:0}.p${i}{page:p${i}}`; }).join('')}${DOC_CSS}.pg{overflow:hidden;break-after:page;-webkit-print-color-adjust:exact}.pg:last-child{break-after:auto}</style></head><body>${pages.map((p) => `<div class="pg p${sizes.indexOf(`${n(p.w)}x${n(p.h)}`)}" style="width:${n(p.w)}pt;height:${n(p.h) - 0.4}pt">${p.blocks.map(blockHtml).join('')}</div>`).join('')}</body></html>`;
}
void METRICS;
