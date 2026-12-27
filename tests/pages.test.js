import { renderPage } from "../lib/render.js";
import { test } from "node:test";
import assert from "node:assert/strict";
import { captionHeight, makeLayout, TRIM } from "../lib/layout.js";
import { resizeBook, cropSide, panPicture, pictureOf, resizeCorner, zoomPicture, syncCaptions, trackHidden, removePhoto, appendPhotos, arrange, cropRect, keepOnPage, LAYOUTS, lowDpi, normalize, photoIds, snap, spreadOf, spreads, takeText, templateOptions, addPhotoDate, followPhoto } from "../lib/pages.js";

const photo = (id, width = 4000, height = 3000, captions = []) => ({ id, width, height, captions, taken_at: "2024-05-06T12:00:00", created_at: "2024-06-01" });
const comment = (id, text = "hello") => ({ id, name: "Fran", text });
const auto = () => makeLayout({ title: "Trip", photos: [photo("a", 4000, 3000, [comment("c1"), comment("c2")]), photo("b")] }, {});
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test("each photo, date, title and comment becomes its own object, in the same place", () => {
  const old = auto(), l = normalize(old);
  assert.deepEqual(l.pages[0].elements.map(e => e.type), ["title"]);
  assert.deepEqual(l.pages[1].elements.map(e => e.type), ["date", "photo", "comment", "comment", "photo"]);
  const [, first, c1, c2] = l.pages[1].elements;
  near(first.x, old.pages[1].items[0].box.x); near(first.w, old.pages[1].items[0].box.w);
  near(c2.y, c1.y + c1.h);
  assert.equal(new Set(l.pages.flatMap(p => p.elements.map(e => e.id))).size, 6);
  assert.strictEqual(normalize(l), l);
  assert.deepEqual(photoIds(l), photoIds(old));
});

test("cropping always covers the frame", () => {
  for (const [w, h] of [[2, 6], [6, 2], [3, 3]])
    for (const crop of [undefined, { zoom: 2, fx: 0, fy: 1 }, { zoom: 99, fx: 7, fy: -3 }, { zoom: 0 }]) {
      const c = cropRect({ w, h, size: { w: 4000, h: 3000 }, crop });
      assert.ok(c.x <= 1e-9 && c.y <= 1e-9 && c.x + c.w >= w - 1e-9 && c.y + c.h >= h - 1e-9);
      near(c.w / c.h, 4 / 3);
    }
});

test("zooming lowers the printed resolution", () => {
  const l = normalize(auto());
  assert.equal(lowDpi(l, 200).length, 0);
  l.pages[1].elements[1].size = { w: 1200, h: 900 };
  l.pages[1].elements[1].crop = { zoom: 3 };
  assert.equal(lowDpi(l, 200)[0].element, l.pages[1].elements[1].id);
});

test("every arrangement fits 1 to 4 photos inside the margins without overlap", () => {
  for (const n of [1, 2, 3, 4])
    for (const name of LAYOUTS[n]) {
      const elements = [{ id: "d", type: "date" }, ...[...Array(n)].map((_, i) => ({ id: `p${i}`, type: "photo" })), { id: "c", type: "comment", name: "Fran", text: "x".repeat(300) }];
      const boxes = arrange({ elements }, name, 0.375).elements.slice(1);
      for (const r of boxes) assert.ok(r.w > 0.5 && r.h > 0 && r.x >= 0.375 - 1e-9 && r.y >= 0.725 - 1e-9 && r.x + r.w <= TRIM - 0.375 + 1e-9 && r.y + r.h <= TRIM - 0.375 + 1e-9, `${n} ${name}`);
      boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9, `${n} ${name} overlaps`)));
      assert.ok(boxes.at(-1).h >= captionHeight([elements.at(-1)], boxes.at(-1).w) - 1e-9);
    }
});

test("arranging puts a moved date back where photos can't cover it", () => {
  const [date, photo] = arrange({ elements: [{ id: "d", type: "date", x: 1, y: 4, w: 2, h: 0.25 }, { id: "p", type: "photo" }] }, "Full", 0.375).elements;
  assert.equal(date.y, 0.375);
  assert.ok(photo.y >= date.y + date.h);
});

test("arranging leaves locked objects alone", () => {
  const locked = { id: "l", type: "photo", locked: true, x: 1, y: 1, w: 1, h: 1 };
  const page = arrange({ elements: [locked, { id: "p", type: "photo" }] }, "Full", 0.375);
  assert.strictEqual(page.elements[0], locked);
});

test("dragging stays on the page and snaps to margins and centre", () => {
  assert.deepEqual(keepOnPage({ x: -5, y: 99, w: 2, h: 2 }, 0.125), { x: -0.125, y: TRIM + 0.125 - 2, w: 2, h: 2 });
  assert.equal(snap({ x: 0.4, y: 2, w: 2, h: 2 }, 0.375).x, 0.375);
  assert.equal(snap({ x: 3.03, y: 2.5, w: 2, h: 2 }, 0.375).x, 3);
  assert.equal(snap({ x: 1.5, y: 1.5, w: 2, h: 2 }, 0.375).x, 1.5);
});

test("new wording is taken without moving anything", () => {
  const mine = normalize(auto()), fresh = structuredClone(mine);
  mine.pages[1].elements[2].x = 2;
  fresh.pages[1].elements[2].text = "changed";
  const merged = takeText(mine, fresh).pages[1].elements[2];
  assert.equal(merged.text, "changed");
  assert.equal(merged.x, 2);
});

test("layout choices use the person's own photos, unused ones first", () => {
  const photos = ["a", "b", "c", "d"].map(id => ({ id, width: 4, height: 3 }));
  const page = { elements: [{ id: "x", type: "photo", photo: "a" }] };
  const options = templateOptions(page, photos, new Set(["a", "b"]), 0.375);
  assert.deepEqual([...new Set(options.map(o => o.count))], [1, 2, 3, 4]);
  const two = options.find(o => o.count === 2).page.elements.map(e => e.photo);
  assert.deepEqual(two, ["a", "c"]);
  for (const o of options) assert.equal(new Set(o.page.elements.map(e => e.id)).size, o.count);
  assert.deepEqual(templateOptions({ elements: [] }, photos.slice(0, 1), new Set(), 0.375).map(o => o.count), [1]);
});

test("spreads put the first page alone and pair the rest", () => {
  assert.deepEqual(spreads(1), [[null, 0]]);
  assert.deepEqual(spreads(4), [[null, 0], [1, 2], [3, null]]);
  for (let p = 0; p < 9; p++) assert.ok(spreads(9)[spreadOf(p)].includes(p));
});

test("photos added after the book was made go on new pages, leaving the others alone", () => {
  const book = normalize(auto());
  assert.strictEqual(appendPhotos(book, [photo("a"), photo("b")]), book);
  const next = appendPhotos(book, [photo("a"), photo("b"), photo("new", 4000, 3000, [comment("c1"), comment("c3")])]);
  assert.deepEqual(next.pages.slice(0, book.pages.length), book.pages);
  const added = next.pages.slice(book.pages.length).flatMap(p => p.elements);
  assert.deepEqual(added.filter(e => e.type === "photo").map(e => e.photo), ["new"]);
  assert.deepEqual(added.filter(e => e.type === "comment").map(e => e.comment), ["c3"]); // c1 is already on a page
  const ids = next.pages.flatMap(p => p.elements.map(e => e.id));
  assert.equal(new Set(ids).size, ids.length);
});

test("removing a photo from the book takes its captions, and drops a page left empty", () => {
  const book = normalize(auto());
  const one = removePhoto(book, "a", ["c1", "c2"]);
  assert.deepEqual(one.pages[1].elements.map(e => e.type), ["date", "photo"]);
  assert.deepEqual(photoIds(one), ["b"]);
  const none = removePhoto(one, "b");
  assert.equal(none.pages.length, 1); // only the title page
  assert.deepEqual(removePhoto(book, "zzz"), book);
});

test("new comments join their photo's page, deleted ones leave, removed ones stay off", () => {
  const book = normalize(auto());
  const photos = list => [photo("a", 4000, 3000, list), photo("b")];
  const same = syncCaptions(book, photos([comment("c1"), comment("c2")]));
  assert.strictEqual(same, book);
  const added = syncCaptions(book, photos([comment("c1"), comment("c2"), comment("c3", "new one")]));
  const els = added.pages[1].elements, c3 = els.find(e => e.comment === "c3");
  assert.equal(c3.text, "new one");
  for (const p of els.filter(e => e.type === "photo")) assert.ok(p.y + p.h <= c3.y + 1e-6, "photo doesn't cover the caption");
  assert.ok(c3.y + c3.h <= TRIM - added.margin + 1e-6);
  assert.strictEqual(syncCaptions(added, photos([comment("c1"), comment("c2"), comment("c3", "new one")])), added);
  const gone = syncCaptions(book, photos([comment("c2")]));
  assert.deepEqual(gone.pages[1].elements.filter(e => e.type === "comment").map(e => e.comment), ["c2"]);
  const removed = trackHidden(book, { ...book, pages: book.pages.map(p => ({ ...p, elements: p.elements.filter(e => e.comment !== "c1") })) });
  assert.deepEqual(removed.hidden, ["c1"]);
  assert.strictEqual(syncCaptions(removed, photos([comment("c1"), comment("c2")])), removed);
  assert.deepEqual(trackHidden(removed, book).hidden ?? [], []);
});

test("captions that don't fit on the page go on the next one", () => {
  const long = [...Array(12)].map((_, i) => comment(`l${i}`, "We walked until the sun went down. ".repeat(10)));
  const book = syncCaptions(normalize(auto()), [photo("a", 4000, 3000, [comment("c1"), comment("c2"), ...long]), photo("b")]);
  assert.ok(book.pages.length > 2);
  const all = book.pages.flatMap(p => p.elements);
  assert.equal(all.filter(e => e.type === "comment").length, 14);
  for (const e of all.filter(e => e.type === "comment")) assert.ok(e.y + e.h <= TRIM - book.margin + 1e-6);
});

const framed = { type: "photo", x: 2, y: 2, w: 4, h: 3, size: { w: 4000, h: 3000 } };
const after = change => ({ ...framed, ...change });
const same = (a, b) => ["x", "y", "w", "h"].forEach(k => near(a[k], b[k]));
const filled = el => { const p = pictureOf(el); assert.ok(p.x <= el.x + 1e-6 && p.y <= el.y + 1e-6 && p.x + p.w >= el.x + el.w - 1e-6 && p.y + p.h >= el.y + el.h - 1e-6); };

test("a side handle crops from that side without moving the picture", () => {
  for (const [side, dx, dy] of [["e", -1, 0], ["w", 1, 0], ["n", 0, 1], ["s", 0, -1]]) {
    const el = after(cropSide(framed, side, dx, dy));
    near(el.w, 4 - Math.abs(dx)); near(el.h, 3 - Math.abs(dy));
    same(pictureOf(el), pictureOf(framed));
    filled(el);
    same(pictureOf(after(cropSide(el, side, -dx, -dy))), pictureOf(framed)); // and back again
  }
  const wider = after(cropSide(framed, "e", 1, 0)); // past the picture, so it grows
  filled(wider); assert.ok(pictureOf(wider).w > 4.9);
  assert.equal(cropSide({ ...framed, type: "text" }, "e", 1, 0).crop, undefined);
});

test("every corner resizes, keeping the shape and the opposite corner", () => {
  for (const corner of ["nw", "ne", "sw", "se"]) {
    const box = resizeCorner(framed, corner, corner.includes("w") ? 1 : -1, 0);
    near(box.w, 3); near(box.w / box.h, 4 / 3);
    near(corner.includes("w") ? box.x + box.w : box.x, corner.includes("w") ? 6 : 2);
    near(corner.includes("n") ? box.y + box.h : box.y, corner.includes("n") ? 5 : 2);
  }
  const huge = resizeCorner(framed, "se", 50, 50);
  assert.ok(huge.x + huge.w <= TRIM + 1e-6 && huge.y + huge.h <= TRIM + 1e-6);
  near(huge.w / huge.h, 4 / 3);
});

test("the picture can be moved and enlarged but always fills its frame", () => {
  const zoomed = after(zoomPicture(framed, 2));
  near(pictureOf(zoomed).w, 8);
  const moved = after({ ...zoomed, ...panPicture(zoomed, 1, 0.5) });
  near(pictureOf(moved).x, pictureOf(zoomed).x + 1); near(pictureOf(moved).y, pictureOf(zoomed).y + 0.5);
  for (const el of [zoomed, moved, after(panPicture(zoomed, 99, -99)), after(zoomPicture(zoomed, 0.01))]) filled(el);
  near(pictureOf(after(zoomPicture(zoomed, 0.01))).w, 4);
});

test("a book can change size, keeping photo shapes and everything on the page", () => {
  const book = normalize(auto());
  for (const [w, h] of [[10, 10], [6, 6], [8, 10], [11, 8.5]]) {
    const next = resizeBook(book, w, h);
    assert.deepEqual([next.width, next.height], [w, h]);
    next.pages.forEach((page, n) => page.elements.forEach((e, i) => {
      const was = book.pages[n].elements[i];
      if (e.type === "photo") near(e.w / e.h, was.w / was.h);
      assert.ok(e.x >= -1e-9 && e.y >= -1e-9 && e.x + e.w <= w + 1e-9 && e.y + e.h <= h + 1e-9, `${e.type} on a ${w}x${h} page`);
    }));
  }
  assert.strictEqual(resizeBook(book, 8, 8), book);
  const bled = { ...book, pages: [{ elements: [{ id: "f", type: "photo", x: -0.125, y: -0.125, w: 8.25, h: 8.25 }] }] };
  const [full] = resizeBook(bled, 11, 8.5).pages[0].elements;
  assert.ok(full.x <= 0 && full.y <= 0 && full.x + full.w >= 11 && full.y + full.h >= 8.5, "full page photos still fill the page");
});

test("new layouts use the chosen size", () => {
  const l = normalize(makeLayout({ title: "T", photos: [photo("a"), photo("b")] }, { width: 11, height: 8.5 }));
  assert.deepEqual([l.width, l.height], [11, 8.5]);
  for (const e of l.pages.flatMap(p => p.elements)) assert.ok(e.x + e.w <= 11 - 0.375 + 1e-9 && e.y + e.h <= 8.5 - 0.375 + 1e-9);
  assert.throws(() => makeLayout({ title: "T", photos: [] }, { width: 99 }), RangeError);
});

test("captions show only their words unless the book asks for names", () => {
  const book = normalize(auto()), page = book.pages[1];
  const html = layout => renderPage(layout, page, () => "");
  assert.ok(html(book).includes("hello") && !html(book).includes("Fran"));
  assert.ok(html({ ...book, names: true }).includes("<b>Fran</b> hello"));
});

test("a photo's own date sits under it, follows it and leaves with it", () => {
  const book = normalize(auto()), before = book.pages[1];
  const photoEl = before.elements.find(e => e.type === "photo");
  const page = addPhotoDate(before, photoEl.id, "March 1, 2026", "d1");
  const shorter = page.elements.find(e => e.id === photoEl.id), date = page.elements.find(e => e.id === "d1");
  assert.ok(Math.abs(date.y - (shorter.y + shorter.h)) < 1e-9 && date.x === shorter.x);
  const moved = followPhoto(page.elements, shorter, { ...shorter, x: shorter.x + 1 }).find(e => e.id === "d1");
  assert.equal(moved.x, date.x + 1);
  const arranged = arrange(page, "Full", book.margin), at = arranged.elements.find(e => e.id === photoEl.id);
  assert.ok(Math.abs(arranged.elements.find(e => e.id === "d1").y - (at.y + at.h)) < 1e-9);
  const gone = removePhoto({ ...book, pages: [book.pages[0], page] }, photoEl.photo);
  assert.ok(!gone.pages.some(p => p.elements.some(e => e.id === "d1")));
});
