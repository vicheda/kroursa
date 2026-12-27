// HTML for book pages, shared by the editor in the browser and the PDF export.
// Layout data comes from the database, so every string is escaped and every number coerced.
import { LINE, sizeOf } from "./layout.js";
import { cropRect, normalize } from "./pages.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = n => Number(n) || 0;
const inch = n => `${num(n).toFixed(4)}in`;
const CLASS = { title: "title", date: "day", comment: "cap", text: "note" };
const SIZE = { title: 28, date: 11, comment: 10, text: 12 };

export const SERIF = `Fraunces,Georgia,"Times New Roman",serif`;

export const PAGE_CSS = `
.pg{position:relative;overflow:hidden;background:#fff;color:#2b2420;font-family:${SERIF};text-align:left}
.pg>*{position:absolute;box-sizing:border-box;margin:0}
.pg .frame{overflow:hidden}
.pg .frame img{position:absolute;display:block;max-width:none}
.pg .tx{overflow:hidden;text-align:center;overflow-wrap:anywhere;line-height:${(LINE * 72 / 10).toFixed(3)}}
.pg .tx b{font-weight:600}
.pg .day{font-style:italic;letter-spacing:.02em;color:#6d5f55}
.pg .title{line-height:1.2;font-weight:600;letter-spacing:-.01em}
.pg .tx.mine{cursor:pointer;background:#fdf0cf;outline:1px dashed #9a3f24}
`;

// Sizes text to its box, the same way on screen and in the PDF. Boxes the organizer has resized
// get the largest size that fits; the others keep their usual size and only shrink if they must.
// Returns how many boxes still don't fit. Self-contained: the worker runs it inside Chromium.
export function fitText(root) {
  let over = 0;
  for (const box of root.querySelectorAll(".tx")) {
    if (box.dataset.fit) {
      box.style.overflowWrap = "normal"; // so a word too wide for the box counts as not fitting, instead of breaking
      const fits = pt => { box.style.fontSize = `${pt}pt`; return box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1; };
      let low = 6, high = 96;
      while (high - low > 0.25) { const mid = (low + high) / 2; if (fits(mid)) low = mid; else high = mid; }
      if (!fits(low)) { // one very long word: let it break
        box.style.overflowWrap = "";
        if (box.scrollHeight > box.clientHeight + 2) over++;
      }
      continue;
    }
    for (let pt = parseFloat(box.style.fontSize), least = pt * 0.7; box.scrollHeight > box.clientHeight + 2; pt -= 0.5) {
      if (pt <= least) { over++; break; }
      box.style.fontSize = `${pt - 0.5}pt`;
      box.style.lineHeight = "1.3";
    }
  }
  return over;
}

export function renderPage(layout, page, src, { guides = false, mine = new Set(), missing = new Set() } = {}) {
  const b = num(layout.bleed), m = num(layout.margin), size = sizeOf(layout);
  const at = r => `left:${inch(b + r.x)};top:${inch(b + r.y)};width:${inch(r.w)};height:${inch(r.h)}`;
  let out = "";
  for (const e of page.elements) {
    if (e.type === "photo") {
      const c = cropRect(e);
      out += missing.has(e.photo)
        ? `<div class="tx" style="${at(e)};background:#eee">Removed photo</div>`
        : `<div class="frame" style="${at(e)}"><img loading="lazy" alt="" src="${esc(src(e.photo))}" style="left:${inch(c.x)};top:${inch(c.y)};width:${inch(c.w)};height:${inch(c.h)}"></div>`;
      continue;
    }
    const own = e.type === "comment" && mine.has(e.comment);
    const align = ["left", "right"].includes(e.align) ? e.align : "center";
    out += `<div class="tx ${CLASS[e.type] ?? "note"}${own ? " mine" : ""}"${own ? ` data-comment="${esc(e.comment)}" role="button" tabindex="0"` : ""}`
      + (e.fit ? ' data-fit="1"' : "") + ` style="${at(e)};font-size:${num(e.fontSize) || SIZE[e.type] || 10}pt;text-align:${align}">`
      + (e.type === "comment" && layout.names ? `<b>${esc(e.name)}</b> ${esc(e.text)}` : esc(e.text)) + "</div>";
  }
  if (guides) out += [[0, "#e11d48"], [m, "#2563eb"]].map(([inset, color]) =>
    `<div style="${at({ x: inset, y: inset, w: size.w - 2 * inset, h: size.h - 2 * inset })};border:1px dashed ${color};pointer-events:none"></div>`).join("");
  return `<div class="pg" style="width:${inch(size.w + 2 * b)};height:${inch(size.h + 2 * b)}">${out}</div>`;
}

export function renderDocument(saved, src, fontCss = "") {
  const layout = normalize(saved);
  const size = sizeOf(layout), b = 2 * num(layout.bleed);
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src file:; font-src file:; style-src 'unsafe-inline'">
<style>${fontCss}@page{size:${inch(size.w + b)} ${inch(size.h + b)};margin:0}html,body{margin:0;padding:0}.pg{break-after:page}${PAGE_CSS}</style></head>
<body>${layout.pages.map(p => renderPage(layout, p, src).replaceAll(' loading="lazy"', "")).join("")}</body></html>`;
}
