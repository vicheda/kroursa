import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import exifr from "exifr";
import { processImage, Unreadable } from "../lib/image.js";

const exif = { IFD2: { DateTimeOriginal: "2024:05:06 07:08:09" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" } };
const photo = (width = 40, height = 20) => sharp({ create: { width, height, channels: 3, background: "#369" } });

for (const format of ["jpeg", "png", "webp"])
  test(`${format}: keeps date and size, strips location`, async () => {
    const original = await photo().withExif(exif)[format]().toBuffer();
    assert.ok((await sharp(original).metadata()).exif, "test input has metadata");
    const r = await processImage(original);
    assert.equal(r.width, 40);
    assert.equal(r.height, 20);
    assert.equal(r.taken_at?.getFullYear(), 2024);
    assert.equal((await sharp(r.thumb).metadata()).exif, undefined);
    assert.equal(await exifr.gps(r.thumb).catch(() => undefined), undefined);
  });

test("transparent PNG gets a white background", async () => {
  const png = await sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  const { data } = await sharp((await processImage(png)).thumb).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 250);
});

test("rotated photo reports upright size", async () => {
  const r = await processImage(await photo().withMetadata({ orientation: 6 }).jpeg().toBuffer());
  assert.deepEqual([r.width, r.height], [20, 40]);
});

test("HEIC is converted", { skip: process.platform !== "darwin" && "needs macOS sips" }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "heic-"));
  writeFileSync(join(dir, "a.jpg"), await photo(64, 32).jpeg().toBuffer());
  execFileSync("sips", ["-s", "format", "heic", join(dir, "a.jpg"), "--out", join(dir, "a.heic")], { stdio: "ignore" });
  const r = await processImage(readFileSync(join(dir, "a.heic")));
  assert.deepEqual([r.width, r.height], [64, 32]);
});

test("junk and other formats are unreadable", async () => {
  await assert.rejects(processImage(Buffer.from("not a photo")), Unreadable);
  await assert.rejects(processImage(await photo().gif().toBuffer()), Unreadable);
});

test("a JPEG missing its last bytes still processes", async () => {
  const jpg = await photo().jpeg().toBuffer();
  const r = await processImage(jpg.subarray(0, jpg.length - 2));
  assert.deepEqual([r.width, r.height], [40, 20]);
});
