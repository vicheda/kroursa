// Template 1. Pure functions: every position is in inches, measured from the trimmed page's top left.
export const TRIM = 8; // the default page: 8 × 8 in
export const SIZES = [[8, 8, "Square"], [6, 6, "Small square"], [10, 10, "Large square"], [12, 12, "Extra large square"],
  [8, 10, "Portrait"], [8.5, 11, "Letter portrait"], [10, 8, "Landscape"], [11, 8.5, "Letter landscape"]];
// The page size of a layout. Books made before sizes could be chosen only record `trim`.
export const sizeOf = layout => ({ w: Number(layout?.width || layout?.trim) || TRIM, h: Number(layout?.height || layout?.trim) || TRIM });
export const MIN_DPI = 200;
export const DEFAULTS = { bleed: 0.125, margin: 0.375, width: TRIM, height: TRIM };
export const LIMITS = { bleed: [0, 0.5], margin: [0.125, 1.25], width: [5, 14], height: [5, 14] };
export const LINE = 0.19; // caption line height, matches render.js
const GAP = 0.2, HEAD = 0.35, PAD = 0.08, BETWEEN = 0.04, CHARS_PER_INCH = 13, CAPTION_SHARE = 0.4, CAPTION_MAX = 0.65;

export function checkSettings(s = {}) {
  const out = {};
  for (const [k, [min, max]] of Object.entries(LIMITS)) {
    const v = s[k] === undefined || s[k] === "" ? DEFAULTS[k] : Number(s[k]);
    if (!(v >= min && v <= max)) throw new RangeError(`${k} must be between ${min} and ${max} inches`);
    out[k] = v;
  }
  return out;
}

// Emoji and CJK take about two Latin characters of width.
const units = s => [...s].reduce((n, c) => n + (c.codePointAt(0) > 0x2e7f ? 2 : 1), 0);

export function captionHeight(captions, width) {
  if (!captions.length) return 0;
  const per = Math.floor(width * CHARS_PER_INCH);
  return captions.reduce((h, c) => h + Math.ceil(units(`${c.name} ${c.text}`) / per) * LINE + BETWEEN, PAD);
}

export function dayOf(taken) {
  if (!taken) return null; // never present an upload date as the day a photo was taken
  const d = new Date(taken), two = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

// Fits the whole photo (no cropping) into a cell, with its captions directly underneath.
// `reserve` keeps room for a neighbour's longer caption so side-by-side photos line up.
function place(photo, captions, cell, reserve = 0) {
  // Edited captions can outgrow their share. The photo shrinks, but only so far.
  const wanted = captionHeight(captions, cell.w), most = cell.h * CAPTION_MAX;
  const capH = Math.min(wanted, most), held = Math.min(Math.max(capH, reserve), most), room = cell.h - held - (held ? PAD : 0);
  const scale = Math.min(cell.w / photo.width, room / photo.height);
  const w = photo.width * scale, h = photo.height * scale;
  const top = cell.y + (cell.h - h - (held ? PAD + held : 0)) / 2;
  return { photo: photo.id, size: { w: photo.width, h: photo.height }, ...(wanted > most && { tight: true }), box: { x: cell.x + (cell.w - w) / 2, y: top, w, h }, captions,
    captionBox: capH ? { x: cell.x, y: top + h + PAD, w: cell.w, h: capH } : null };
}

const wide = p => p.width >= p.height;

function fullArea(day, margin, size) {
  const head = day ? HEAD : 0;
  return { x: margin, y: margin + head, w: size.w - 2 * margin, h: size.h - 2 * margin - head };
}

// Two landscapes stack, two portraits sit side by side.
const pairCells = (full, landscape) => [0, 1].map(n => landscape
  ? { ...full, y: full.y + n * (full.h + GAP) / 2, h: (full.h - GAP) / 2 }
  : { ...full, x: full.x + n * (full.w + GAP) / 2, w: (full.w - GAP) / 2 });

function placeAll(entries, full) {
  if (entries.length === 1) return [place(entries[0].photo, entries[0].captions, full)];
  const landscape = wide(entries[0].photo), cells = pairCells(full, landscape);
  const reserve = landscape ? 0 : Math.max(...entries.map((e, n) => captionHeight(e.captions, cells[n].w)));
  return entries.map((e, n) => place(e.photo, e.captions, cells[n], reserve));
}

export function makeLayout({ title, photos }, settings) {
  const { bleed, margin, width, height } = checkSettings(settings);
  const size = { w: width, h: height };
  const time = p => Date.parse(p.taken_at ?? p.created_at);
  const sorted = photos.filter(p => p.width > 0 && p.height > 0)
    .sort((a, b) => time(a) - time(b) || Date.parse(a.created_at) - Date.parse(b.created_at) || (a.id < b.id ? -1 : 1));
  const pages = [{ title, day: null, items: [] }];
  const entry = p => ({ photo: p, captions: p.captions.map(c => ({ ...c })) });

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i], b = sorted[i + 1], day = dayOf(a.taken_at), full = fullArea(day, margin, size);
    if (b && dayOf(b.taken_at) === day && wide(a) === wide(b)) {
      const cells = pairCells(full, wide(a));
      if ([a, b].every((p, n) => captionHeight(p.captions, cells[n].w) <= CAPTION_SHARE * cells[n].h)) {
        pages.push({ day, items: placeAll([entry(a), entry(b)], full) });
        i++;
        continue;
      }
    }
    // One photo to a page. Comments that don't fit carry on to text pages.
    const { captions: rest } = entry(a), here = [];
    while (rest.length && captionHeight([...here, rest[0]], full.w) <= CAPTION_SHARE * full.h) here.push(rest.shift());
    pages.push({ day, items: placeAll([{ photo: a, captions: here }], full) });
    while (rest.length) {
      const text = [rest.shift()];
      while (rest.length && captionHeight([...text, rest[0]], full.w) <= full.h) text.push(rest.shift());
      pages.push({ day, items: [], text, textBox: full });
    }
  }
  return { v: 1, trim: width, width, height, bleed, margin, pages };
}

// Recomputes positions from the captions as they are now, without moving anything between pages.
export function refit(layout) {
  return { ...layout, pages: layout.pages.map(page => {
    if (page.text) return { ...page, tight: captionHeight(page.text, page.textBox.w) > page.textBox.h };
    if (!page.items.length || page.items.some(it => !it.size)) return page; // title page, or a layout saved before sizes were kept
    const items = placeAll(page.items.map(it => ({ photo: { id: it.photo, width: it.size.w, height: it.size.h }, captions: it.captions })), fullArea(page.day, layout.margin, sizeOf(layout)));
    return { ...page, items, tight: items.some(it => it.tight) };
  }) };
}

// The new order of page numbers after moving the block at `from` to where `to` is.
// A block is a page plus the text pages that continue it; the title page stays first.
export function movedOrder(pages, from, to) {
  const blocks = [];
  pages.forEach((p, i) => p.text && blocks.length ? blocks.at(-1).push(i) : blocks.push([i]));
  const a = blocks.findIndex(b => b.includes(from)), b = blocks.findIndex(b => b.includes(to));
  if (a < 1 || b < 1 || a === b) return null;
  blocks.splice(b, 0, ...blocks.splice(a, 1));
  return blocks.flat();
}

export function lowResolution(layout, photos, min = MIN_DPI) {
  const width = new Map(photos.map(p => [p.id, p.width]));
  return layout.pages.flatMap((page, n) => page.items
    .filter(it => width.has(it.photo))
    .map(it => ({ photo: it.photo, page: n + 1, dpi: Math.round(width.get(it.photo) / it.box.w) }))
    .filter(w => w.dpi < min));
}
