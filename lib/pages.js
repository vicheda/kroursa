// A page is a list of objects (photos and text boxes) the organizer can arrange.
// Positions are in inches from the trimmed page's top left. Pure functions throughout.
import { captionHeight, makeLayout, refit, sizeOf, TRIM } from "./layout.js";

const SQUARE = { w: TRIM, h: TRIM };
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const MIN_SIZE = 0.4;
const MAX_ZOOM = 20; // cropping far in from the sides needs room; the DPI warning covers quality

// Converts the automatic layout into editable objects. Already converted pages pass through.
export function normalize(layout) {
  if (layout.pages.every(p => p.elements)) return layout;
  const m = layout.margin, size = sizeOf(layout), width = size.w - 2 * m;
  const pages = refit(layout).pages.map((page, n) => {
    if (page.elements) return page;
    const elements = [];
    const add = e => elements.push({ id: `p${n}e${elements.length}`, ...e });
    const captions = (list, box) => list.reduce((y, c) => {
      const h = captionHeight([c], box.w);
      add({ type: "comment", comment: c.id, name: c.name, text: c.text, x: box.x, y, w: box.w, h });
      return y + h;
    }, box.y);
    if (page.title !== undefined) add({ type: "title", text: page.title, x: m, y: size.h * 0.4, w: width, h: 1.5, fontSize: 28 });
    if (page.day) add({ type: "date", text: dayLabel(page.day), x: m, y: m, w: width, h: 0.25, fontSize: 11 });
    for (const it of page.items) {
      add({ type: "photo", photo: it.photo, size: it.size, ...it.box });
      if (it.captionBox) captions(it.captions, it.captionBox);
    }
    if (page.text) captions(page.text, page.textBox);
    return { day: page.day, elements };
  });
  return { ...layout, v: 2, pages };
}

export const dayLabel = day => new Date(`${day}T12:00`).toLocaleDateString("en-US", { dateStyle: "long" });
export const photoIds = layout => [...new Set(layout.pages.flatMap(p => p.elements
  ? p.elements.filter(e => e.type === "photo").map(e => e.photo) : p.items.map(i => i.photo)))];

// Where the whole photo sits relative to its frame: it always covers the frame, and the rest is cropped.
export function cropRect(el) {
  const { zoom = 1, fx = 0.5, fy = 0.5 } = el.crop ?? {};
  const pw = el.size?.w || el.w, ph = el.size?.h || el.h;
  const scale = Math.max(el.w / pw, el.h / ph) * clamp(Number(zoom) || 1, 1, MAX_ZOOM);
  const w = pw * scale, h = ph * scale;
  return { x: (el.w - w) * clamp(Number(fx), 0, 1), y: (el.h - h) * clamp(Number(fy), 0, 1), w, h };
}

// Where the whole picture lies on the page, including the parts cropped away.
export function pictureOf(el) {
  const r = cropRect(el);
  return { x: el.x + r.x, y: el.y + r.y, w: r.w, h: r.h };
}

// The crop that shows `picture` through the frame `box`. The picture is nudged so the frame stays filled.
function cropFor(el, box, picture) {
  const pw = el.size?.w || el.w, ph = el.size?.h || el.h;
  const cover = Math.max(box.w / pw, box.h / ph);
  const zoom = clamp(picture.w / pw / cover, 1, MAX_ZOOM), w = pw * cover * zoom, h = ph * cover * zoom;
  const f = (start, size, pos, length) => length - size > 1e-9 ? clamp((start - pos) / (length - size), 0, 1) : 0.5;
  return { zoom, fx: f(box.x, box.w, picture.x, w), fy: f(box.y, box.h, picture.y, h) };
}

// A side handle: that edge moves and the picture stays where it is. Dragged past the picture, it grows to fill.
export function cropSide(el, side, dx, dy, bleed = 0, size = SQUARE) {
  const low = -bleed, right = size.w + bleed, bottom = size.h + bleed;
  let { x, y, w, h } = el;
  if (side === "e") w = clamp(w + dx, MIN_SIZE, right - x);
  if (side === "s") h = clamp(h + dy, MIN_SIZE, bottom - y);
  if (side === "w") { x = clamp(x + dx, low, el.x + el.w - MIN_SIZE); w = el.x + el.w - x; }
  if (side === "n") { y = clamp(y + dy, low, el.y + el.h - MIN_SIZE); h = el.y + el.h - y; }
  const box = { x, y, w, h };
  if (el.type !== "photo") return box;
  const p = pictureOf(el), k = Math.max(1, w / p.w, h / p.h);
  // Grow from the edge that isn't moving.
  const ax = side === "e" ? x : side === "w" ? x + w : x + w / 2, ay = side === "s" ? y : side === "n" ? y + h : y + h / 2;
  return { ...box, crop: cropFor(el, box, { x: ax + (p.x - ax) * k, y: ay + (p.y - ay) * k, w: p.w * k, h: p.h * k }) };
}

// A corner handle: the frame and picture grow or shrink together, the opposite corner staying put.
export function resizeCorner(el, corner, dx, dy, bleed = 0, size = SQUARE) {
  const left = corner.includes("w"), top = corner.includes("n"), low = -bleed;
  const kx = 1 + (left ? -dx : dx) / el.w, ky = 1 + (top ? -dy : dy) / el.h;
  const most = Math.min((left ? el.x + el.w - low : size.w + bleed - el.x) / el.w, (top ? el.y + el.h - low : size.h + bleed - el.y) / el.h);
  const k = clamp(Math.abs(kx - 1) > Math.abs(ky - 1) ? kx : ky, Math.min(1, Math.max(MIN_SIZE / el.w, 0.2 / el.h)), Math.max(most, 0.1));
  const w = el.w * k, h = el.h * k;
  return { x: left ? el.x + el.w - w : el.x, y: top ? el.y + el.h - h : el.y, w, h };
}

// Moving or enlarging the picture inside a frame that stays still.
export const panPicture = (el, dx, dy) => {
  const p = pictureOf(el);
  return { crop: cropFor(el, el, { ...p, x: p.x + dx, y: p.y + dy }) };
};
export const zoomPicture = (el, factor) => {
  const p = pictureOf(el), cx = el.x + el.w / 2, cy = el.y + el.h / 2;
  return { crop: cropFor(el, el, { x: cx + (p.x - cx) * factor, y: cy + (p.y - cy) * factor, w: p.w * factor, h: p.h * factor }) };
};

export function lowDpi(layout, min) {
  return layout.pages.flatMap((page, n) => page.elements.filter(e => e.type === "photo" && e.size)
    .map(e => ({ element: e.id, photo: e.photo, page: n + 1, dpi: Math.round(e.size.w / cropRect(e).w) }))
    .filter(w => w.dpi < min));
}

// Keeps a box on the page. Full-page objects may reach into the bleed.
export function keepOnPage(box, bleed = 0, size = SQUARE) {
  const w = clamp(box.w, MIN_SIZE, size.w + 2 * bleed), h = clamp(box.h, 0.2, size.h + 2 * bleed);
  return { ...box, w, h, x: clamp(box.x, -bleed, size.w + bleed - w), y: clamp(box.y, -bleed, size.h + bleed - h) };
}

// Pulls a dragged box onto the page edges, margins or centre lines when close.
export function snap(box, margin, near = 0.08, page = SQUARE) {
  const axis = (pos, size, side) => {
    for (const [target, offset] of [[side / 2, size / 2], [margin, 0], [side - margin, size], [0, 0], [side, size]])
      if (Math.abs(pos + offset - target) <= near) return target - offset;
    return pos;
  };
  return { ...box, x: axis(box.x, box.w, page.w), y: axis(box.y, box.h, page.h) };
}

export const LAYOUTS = { 1: ["Full"], 2: ["Side by side", "Stacked"], 3: ["One large, two small", "Row", "Column"], 4: ["Grid"] };

// Cells as fractions of the photo area.
function cells(n, name, gx, gy) {
  const col = (i, k) => ({ x: i * (1 + gx) / k, w: (1 - (k - 1) * gx) / k });
  const row = (i, k) => ({ y: i * (1 + gy) / k, h: (1 - (k - 1) * gy) / k });
  const all = { x: 0, y: 0, w: 1, h: 1 };
  if (n === 1) return [all];
  if (name === "Side by side" || name === "Row") return [...Array(n)].map((_, i) => ({ ...all, ...col(i, n) }));
  if (name === "Stacked" || name === "Column") return [...Array(n)].map((_, i) => ({ ...all, ...row(i, n) }));
  if (name === "One large, two small") {
    const big = (1 - gy) * 0.62, small = 1 - gy - big;
    return [{ ...all, h: big }, ...[0, 1].map(i => ({ ...col(i, 2), y: big + gy, h: small }))];
  }
  const cols = Math.ceil(Math.sqrt(n)), rows = Math.ceil(n / cols);
  return [...Array(n)].map((_, i) => ({ ...col(i % cols, cols), ...row(Math.floor(i / cols), rows) }));
}

// A date belonging to one photo sits under it; `of` is that photo object's id.
const DATE_H = 0.25;
const roomForDate = h => h >= 0.8; // smaller photos aren't shortened to fit one

export function addPhotoDate(page, photo, text, id, bleed = 0, size = SQUARE) {
  const el = page.elements.find(e => e.id === photo), shorter = roomForDate(el.h);
  const box = shorter ? { ...el, ...cropSide(el, "s", 0, -DATE_H, bleed, size) } : el;
  const date = { id, type: "date", of: photo, text, x: el.x, y: shorter ? box.y + box.h : Math.min(el.y + el.h, size.h - DATE_H), w: el.w, h: DATE_H, fontSize: 9 };
  return { ...page, elements: [...page.elements.map(e => e === el ? box : e), date] };
}

// Moves a photo's date along with its bottom left corner.
export function followPhoto(elements, before, after) {
  const dx = after.x - before.x, dy = after.y + after.h - (before.y + before.h);
  return dx || dy ? elements.map(e => e.of === before.id ? { ...e, x: e.x + dx, y: e.y + dy } : e) : elements;
}

// Lays the page's photos out in a named arrangement with the comments underneath. Locked objects stay put.
export function arrange(page, name, margin, size = SQUARE) {
  const free = type => page.elements.filter(e => e.type === type && !e.locked);
  const photos = free("photo"), comments = free("comment");
  if (!photos.length) return page;
  const width = size.w - 2 * margin, top = margin + (page.elements.some(e => e.type === "date" && !e.of) ? 0.35 : 0);
  const heights = comments.map(c => captionHeight([c], width));
  const wanted = heights.reduce((a, b) => a + b, 0), room = size.h - margin - top;
  const text = Math.min(wanted, room * 0.4), area = { x: margin, y: top, w: width, h: room - text - (text ? 0.1 : 0) };
  const grid = cells(photos.length, name, 0.15 / area.w, 0.15 / area.h);
  const moved = new Map(photos.map((e, i) => [e.id, { x: area.x + grid[i].x * area.w, y: area.y + grid[i].y * area.h,
    w: grid[i].w * area.w, h: grid[i].h * area.h, crop: undefined }]));
  let y = size.h - margin - text;
  comments.forEach((c, i) => { const h = heights[i] * (wanted ? text / wanted : 1); moved.set(c.id, { x: margin, y, w: width, h }); y += h; });
  // The date goes back to its place so a photo can't end up covering it.
  for (const d of free("date")) {
    if (!d.of) { moved.set(d.id, { x: margin, y: margin, w: width, h: DATE_H }); continue; }
    const box = moved.get(d.of);
    if (!box) continue; // its photo is locked and stays put
    if (roomForDate(box.h)) box.h -= DATE_H;
    moved.set(d.id, { x: box.x, y: box.y + box.h, w: box.w, h: DATE_H });
  }
  return { ...page, elements: page.elements.map(e => moved.has(e.id) ? { ...e, ...moved.get(e.id) } : e) };
}

export const defaultLayout = n => LAYOUTS[Math.min(n, 4)]?.[0];

// Puts the latest comment wording from `fresh` into `mine` without touching positions.
export function takeText(mine, fresh) {
  const text = new Map(fresh.pages.flatMap(p => p.elements).filter(e => e.type === "comment").map(e => [e.comment, e.text]));
  return { ...mine, pages: mine.pages.map(p => ({ ...p, elements: p.elements.map(e =>
    e.type === "comment" && text.has(e.comment) ? { ...e, text: text.get(e.comment) } : e) })) };
}

// Every arrangement that can hold the page's photos, each filled with the user's own photos so it can be previewed.
export function templateOptions(page, photos, used, margin, size = SQUARE) {
  const here = page.elements.filter(e => e.type === "photo").length;
  // Photos not yet in the book first.
  const spare = [...photos.filter(p => !used.has(p.id)), ...photos.filter(p => used.has(p.id) && !page.elements.some(e => e.photo === p.id))];
  const options = [];
  for (const [count, names] of Object.entries(LAYOUTS)) {
    const n = here > 4 ? here : Number(count);
    if (n < here || n - here > spare.length || (here > 4 && count !== "4")) continue;
    for (const name of names) {
      const added = spare.slice(0, n - here).map((p, i) => ({ id: `${name}-${here + i}-${p.id}`, type: "photo", photo: p.id,
        size: { w: p.width, h: p.height }, x: margin, y: margin, w: 1, h: 1 }));
      options.push({ name, count: n, page: arrange({ ...page, elements: [...page.elements, ...added] }, name, margin, size) });
    }
  }
  return options;
}

// Puts photos that aren't in the book yet on new pages at the end. Existing pages stay as they are.
export function appendPhotos(layout, photos) {
  const used = new Set(photoIds(layout));
  const placed = new Set(layout.pages.flatMap(p => p.elements.map(e => e.comment)).filter(Boolean));
  const spare = photos.filter(p => !used.has(p.id))
    .map(p => ({ ...p, captions: p.captions.filter(c => !placed.has(c.id)) }));
  if (!spare.length) return layout;
  const added = normalize(makeLayout({ title: "", photos: spare }, { bleed: layout.bleed, margin: layout.margin, width: sizeOf(layout).w, height: sizeOf(layout).h }))
    .pages.slice(1); // without the title page
  const stamp = spare[0].id; // keeps object ids apart from those already in the book
  return { ...layout, pages: [...layout.pages, ...added.map((page, n) =>
    ({ ...page, elements: page.elements.map((e, i) => ({ ...e, id: `${stamp}-${n}-${i}` })) }))] };
}

// Takes a photo and its captions off the pages. A page left with nothing but its date goes too.
export function removePhoto(layout, photo, comments = []) {
  const gone = e => e.type === "photo" ? e.photo === photo : e.type === "comment" && comments.includes(e.comment);
  const pages = layout.pages.map((page, n) => {
    const dropped = new Set(page.elements.filter(gone).map(e => e.id));
    const elements = page.elements.filter(e => !gone(e) && !dropped.has(e.of));
    if (elements.length === page.elements.length) return page;
    return n > 0 && elements.every(e => e.type === "date") ? null : { ...page, elements };
  });
  return { ...layout, pages: pages.filter(Boolean) };
}

// Every comment on a photo in the book is one of its captions. Puts new ones on their photo's page
// and takes deleted ones off. Captions the organizer removed (layout.hidden) stay off.
export function syncCaptions(layout, photos) {
  const book = normalize(layout);
  // Layouts made before captions recorded which comment they are can't be matched up.
  if (book.pages.some(p => p.elements.some(e => e.type === "comment" && !e.comment))) return book;
  const captions = new Map(photos.map(p => [p.id, p.captions]));
  const exists = new Set(photos.flatMap(p => p.captions.map(c => c.id)));
  let changed = false;
  const kept = book.pages.map(page => {
    const elements = page.elements.filter(e => e.type !== "comment" || exists.has(e.comment));
    if (elements.length === page.elements.length) return page;
    changed = true;
    return { ...page, elements };
  });
  const placed = new Set([...(book.hidden ?? []), ...kept.flatMap(p => p.elements.map(e => e.comment))]);
  const pages = kept.flatMap(page => {
    const fresh = page.elements.filter(e => e.type === "photo").flatMap(e => captions.get(e.photo) ?? []).filter(c => !placed.has(c.id));
    if (!fresh.length) return [page];
    changed = true;
    fresh.forEach(c => placed.add(c.id));
    return addCaptions(page, fresh, book.margin, sizeOf(book));
  });
  return changed ? { ...book, pages } : book;
}

// Adds captions to the bottom of a page, shortening photos to make room. Ones that don't fit get a page after it.
function addCaptions(page, list, margin, size) {
  const width = size.w - 2 * margin, height = size.h - 2 * margin, floor = size.h - margin, sum = a => a.reduce((n, e) => n + e.h, 0);
  const boxes = list.map(c => ({ id: `c-${c.id}`, type: "comment", comment: c.id, name: c.name, text: c.text, x: margin, y: margin, w: width, h: captionHeight([c], width) }));
  const old = page.elements.filter(e => e.type === "comment" && !e.locked);
  const take = [];
  while (boxes.length && (sum(old) + sum(take) + boxes[0].h <= 0.4 * height || (!old.length && !take.length))) take.push(boxes.shift());
  const out = [];
  if (!take.length) out.push(page);
  else {
    // Under the captions already there if they fit, otherwise all of them move to the bottom together.
    const below = old.length ? Math.max(...old.map(e => e.y + e.h)) : Infinity;
    const stack = below + sum(take) <= floor + 1e-6 ? take : [...old, ...take];
    let y = stack === take ? below : floor - sum(stack);
    const top = y, moved = new Map(stack.map(e => { const at = { ...e, y }; y += e.h; return [e.id, at]; }));
    const photos = page.elements.filter(e => e.type === "photo" && !e.locked);
    const first = Math.min(...photos.map(e => e.y)), last = Math.max(...photos.map(e => e.y + e.h));
    const k = photos.length && last > top - 0.1 ? Math.max(top - 0.1 - first, MIN_SIZE) / (last - first) : 1;
    let elements = [
      ...page.elements.map(e => moved.get(e.id) ?? (k < 1 && e.type === "photo" && !e.locked ? { ...e, y: first + (e.y - first) * k, h: e.h * k } : e)),
      ...take.filter(e => !page.elements.some(x => x.id === e.id)).map(e => moved.get(e.id))];
    for (const before of photos) elements = followPhoto(elements, before, elements.find(e => e.id === before.id));
    out.push({ ...page, elements });
  }
  while (boxes.length) {
    const rest = [boxes.shift()];
    while (boxes.length && sum(rest) + boxes[0].h <= height) rest.push(boxes.shift());
    let y = margin;
    out.push({ day: page.day, elements: rest.map(e => { const at = { ...e, y }; y += e.h; return at; }) });
  }
  return out;
}

// Fits an arranged book to a new page size. Photos keep their shape; text boxes and full-width
// or full-height objects stretch with the page. Type shrinks or grows to match.
export function resizeBook(layout, width, height) {
  const book = normalize(layout), from = sizeOf(book), sx = width / from.w, sy = height / from.h, k = Math.min(sx, sy);
  if (sx === 1 && sy === 1) return book;
  const fonts = { title: 28, date: 11, comment: 10, text: 12 };
  const resize = e => {
    const across = e.x <= 0.01 && e.x + e.w >= from.w - 0.01, down = e.y <= 0.01 && e.y + e.h >= from.h - 0.01;
    const w = e.w * (e.type !== "photo" || across ? sx : k), h = e.h * (e.type !== "photo" || down ? sy : k);
    const out = { ...e, w, h, x: (e.x + e.w / 2) * sx - w / 2, y: (e.y + e.h / 2) * sy - h / 2 };
    if (e.type !== "photo") out.fontSize = Math.round(clamp((e.fontSize || fonts[e.type] || 10) * k, 7, 72) * 2) / 2;
    return out;
  };
  return { ...book, trim: width, width, height, pages: book.pages.map(p => ({ ...p, elements: p.elements.map(resize) })) };
}

// Remembers which captions the organizer has taken off, so they aren't put back.
export function trackHidden(before, after) {
  const ids = l => new Set(l.pages.flatMap(p => p.elements.map(e => e.comment)).filter(Boolean));
  const was = ids(before), now = ids(after);
  const hidden = [...new Set([...(before.hidden ?? []), ...[...was].filter(id => !now.has(id))])].filter(id => !now.has(id));
  return hidden.length || after.hidden ? { ...after, hidden } : after;
}

// Book spreads: the first page stands alone on the right, then pages face each other.
export function spreads(count) {
  const out = count ? [[null, 0]] : [];
  for (let i = 1; i < count; i += 2) out.push([i, i + 1 < count ? i + 1 : null]);
  return out;
}
export const spreadOf = page => Math.ceil(page / 2);
