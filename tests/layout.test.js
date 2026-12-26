import { test } from "node:test";
import assert from "node:assert/strict";
import { checkSettings, captionHeight, lowResolution, makeLayout, movedOrder, refit, TRIM } from "../lib/layout.js";
import { renderDocument, renderPage } from "../lib/render.js";
import { normalize } from "../lib/pages.js";

let n = 0;
const photo = (width, height, day = "2024-05-06", captions = []) => ({ id: `p${String(++n).padStart(4, "0")}`, width, height, captions,
  taken_at: day && `${day}T12:00:00`, created_at: "2024-06-01T00:00:00Z" });
const wide = (...a) => photo(4000, 3000, ...a), tall = (...a) => photo(3000, 4000, ...a);
const say = text => ({ name: "Fran", text });
const ids = l => l.pages.flatMap(p => p.items.map(i => i.photo));
const make = (photos, s) => makeLayout({ title: "Trip", photos }, s);

function assertInsideAndApart(l) {
  for (const page of l.pages) {
    const boxes = [...page.items.flatMap(i => [i.box, i.captionBox]), page.textBox].filter(Boolean);
    for (const r of boxes) {
      assert.ok(r.w > 0 && r.h > 0, "has a size");
      assert.ok(r.x >= l.margin - 1e-9 && r.y >= l.margin - 1e-9, "inside top and left margin");
      assert.ok(r.x + r.w <= TRIM - l.margin + 1e-9 && r.y + r.h <= TRIM - l.margin + 1e-9, "inside bottom and right margin");
    }
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(
      a.x + a.w <= b.x + 1e-9 || b.x + b.w <= a.x + 1e-9 || a.y + a.h <= b.y + 1e-9 || b.y + b.h <= a.y + 1e-9, "no overlap")));
  }
}

test("orders by date taken, falling back to upload date", () => {
  const late = wide("2024-07-01"), undated = wide(null), early = wide("2024-05-01");
  assert.deepEqual(ids(make([late, undated, early])), [early.id, undated.id, late.id]);
});

test("pairs matching orientations from the same day", () => {
  const l = make([wide(), wide(), tall(), tall(), wide(), tall(), wide("2024-05-07")]);
  assert.deepEqual(l.pages.map(p => p.items.length), [0, 2, 2, 1, 1, 1]);
  const [stacked, sideBySide] = [l.pages[1].items, l.pages[2].items];
  assert.ok(stacked[1].box.y > stacked[0].box.y + stacked[0].box.h);
  assert.ok(sideBySide[1].box.x > sideBySide[0].box.x + sideBySide[0].box.w);
  assertInsideAndApart(l);
});

test("keeps the whole photo, never stretched", () => {
  for (const it of make([wide(), tall(), photo(100, 1000), photo(5000, 500)]).pages.flatMap(p => p.items)) {
    const src = it.box.w / it.box.h;
    assert.ok([4 / 3, 3 / 4, 0.1, 10].some(r => Math.abs(src - r) < 1e-6));
  }
});

test("500 photos with mixed shapes and comments: each appears once, nothing overlaps", () => {
  const shapes = [[4000, 3000], [3000, 4000], [2000, 2000], [6000, 2000]];
  const photos = Array.from({ length: 500 }, (_, i) => photo(...shapes[(i * 7) % 4], i % 11 ? `2024-05-0${1 + (i % 9)}` : null,
    Array.from({ length: i % 5 }, (_, j) => say("memory ".repeat(1 + (i * j) % 60)))));
  for (const margin of [0.125, 0.375, 1.25]) {
    const l = make(photos, { margin });
    assert.deepEqual(ids(l).sort(), photos.map(p => p.id).sort());
    assert.equal(l.pages.flatMap(p => [...p.items.flatMap(i => i.captions), ...(p.text ?? [])]).length, photos.reduce((s, p) => s + p.captions.length, 0));
    assertInsideAndApart(l);
  }
});

test("long comments move to more pages instead of being cut", () => {
  const long = Array.from({ length: 12 }, (_, i) => say(`${i} ${"x".repeat(990)}`));
  const l = make([wide("2024-05-06", long), wide()]);
  assert.ok(l.pages.some(p => p.text));
  assert.deepEqual(l.pages.flatMap(p => [...p.items.flatMap(i => i.captions), ...(p.text ?? [])]), long);
  for (const p of l.pages) if (p.text) assert.ok(captionHeight(p.text, p.textBox.w) <= p.textBox.h);
  assertInsideAndApart(l);
});

test("copies the text, so later edits don't change a saved layout", () => {
  const p = wide("2024-05-06", [say("first")]);
  const saved = JSON.stringify(make([p]));
  p.captions[0].text = "edited";
  assert.match(saved, /first/);
  assert.doesNotMatch(saved, /edited/);
});

test("low resolution is judged at the printed size", () => {
  const small = photo(800, 600), big = wide();
  const l = make([small, big]);
  assert.deepEqual(lowResolution(l, [small, big]).map(w => w.photo), [small.id]);
  assert.ok(lowResolution(l, [small, big])[0].dpi < 200);
});

test("settings are limited, and change the page size", () => {
  assert.deepEqual(checkSettings({ bleed: "0.25", margin: "" }), { bleed: 0.25, margin: 0.375, width: 8, height: 8 });
  for (const bad of [{ bleed: -1 }, { bleed: 2 }, { margin: 0 }, { margin: "wide" }]) assert.throws(() => checkSettings(bad), RangeError);
  assert.match(renderDocument(make([wide()], { bleed: 0.25 }), x => x), /size:8\.5000in 8\.5000in/);
});

test("undated photos get no date heading", () => {
  assert.equal(make([wide(null)]).pages[1].day, null);
});

test("page HTML escapes text and ignores non-numbers", () => {
  const l = normalize(make([wide("2024-05-06", [say(`<img src=x onerror=alert(1)>`)])]));
  l.pages[0].elements[0].text = "</style><script>";
  Object.assign(l.pages[1].elements[1], { x: `0;background:url(http://evil)`, fontSize: "9pt;color:red", align: "evil", crop: { zoom: "evil", fx: "evil" } });
  const html = l.pages.map(p => renderPage(l, p, () => `a"><script>`)).join("");
  assert.doesNotMatch(html, /<script|<img src=x|evil|color:red|NaN/);
});

test("refit changes nothing until a caption changes, then makes room without moving pages", () => {
  const l = make([wide("2024-05-06", [say("short")]), wide(), tall("2024-05-07", [say("hi")]), tall("2024-05-07")]);
  const same = refit(l);
  assert.deepEqual(same.pages.map(p => p.items), l.pages.map(p => p.items));
  const longer = structuredClone(l);
  longer.pages[1].items[0].captions[0].text = "word ".repeat(150);
  const r = refit(longer);
  assert.ok(r.pages[1].items[0].box.h < l.pages[1].items[0].box.h, "photo shrinks");
  assert.equal(r.pages.length, l.pages.length);
  assertInsideAndApart(r);
  longer.pages[1].items[0].captions = Array(5).fill(say("x".repeat(1000)));
  assert.equal(refit(longer).pages[1].tight, true);
});

test("moving pages keeps the title first and continuation pages with their photo", () => {
  const pages = [{}, {}, { text: [] }, {}, {}];
  assert.deepEqual(movedOrder(pages, 1, 3), [0, 3, 1, 2, 4]);
  assert.deepEqual(movedOrder(pages, 4, 1), [0, 4, 1, 2, 3]);
  for (const [a, b] of [[0, 1], [1, 0], [1, 2], [3, 3]]) assert.equal(movedOrder(pages, a, b), null);
});

test("only the viewer's own captions are marked editable", () => {
  const l = normalize(make([wide("2024-05-06", [{ id: "c1", ...say("a") }, { id: "c2", ...say("b") }])]));
  const html = renderPage(l, l.pages[1], x => x, { mine: new Set(["c2"]) });
  assert.match(html, /data-comment="c2"/);
  assert.doesNotMatch(html, /data-comment="c1"/);
});
