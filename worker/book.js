import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import puppeteer from "puppeteer";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { decode, LENIENT } from "../lib/image.js";
import { sizeOf } from "../lib/layout.js";
import { fitText, renderDocument } from "../lib/render.js";
import { cropRect, normalize } from "../lib/pages.js";

export const PRINT_DPI = 300;
// The same serif the editor uses, so captions wrap the same way in print. Fixed weights, not the
// variable font: Chromium embeds variable fonts as Type 3, which many printers reject.
const FONT = dirname(createRequire(import.meta.url).resolve("@fontsource/fraunces/400.css"));
const FONT_CSS = ["400.css", "400-italic.css", "600.css"];
const problem = (code, message) => Object.assign(new Error(message), { code });

// load(id) returns the original file. Writes print-sized copies (no metadata, so no location) and prints them.
export async function renderPdf(saved, load) {
  const layout = normalize(saved);
  const dir = await mkdtemp(join(tmpdir(), "photobook-"));
  let browser;
  try {
    // One copy of each photo, sized for its largest use.
    const sizes = new Map();
    for (const el of layout.pages.flatMap(p => p.elements).filter(e => e.type === "photo")) {
      const { w, h } = cropRect(el), had = sizes.get(el.photo);
      if (!had || w > had.w) sizes.set(el.photo, { w, h });
    }
    const files = new Map();
    for (const [id, { w, h }] of sizes) {
      const name = `${files.size}.jpg`;
      await sharp(await decode(await load(id)), LENIENT).rotate()
        .resize(Math.ceil(w * PRINT_DPI), Math.ceil(h * PRINT_DPI), { fit: "inside", withoutEnlargement: true })
        .flatten({ background: "#fff" }).jpeg({ quality: 90 }).toFile(join(dir, name));
      files.set(id, name);
    }
    const html = join(dir, "book.html");
    await cp(join(FONT, "files"), join(dir, "files"), { recursive: true });
    await writeFile(html, renderDocument(layout, id => files.get(id), (await Promise.all(FONT_CSS.map(f => readFile(join(FONT, f), "utf8")))).join("\n")));

    browser = await puppeteer.launch({ protocolTimeout: 0 });
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setRequestInterception(true);
    page.on("request", r => r.url().startsWith("file:") ? r.continue() : r.abort());
    await page.goto(pathToFileURL(html).href, { waitUntil: "load", timeout: 0 });
    await page.evaluate(async () => { await document.fonts.ready; });
    if (await page.evaluate(() => [...document.images].some(i => !i.naturalWidth))) throw problem("other", "an image didn't load");
    // Refuse to print text that would be cut off.
    if (await page.evaluate(`(${fitText})(document)`)) throw problem("overflow", "text doesn't fit its box");
    const printed = await page.pdf({ preferCSSPageSize: true, printBackground: true, timeout: 0 });

    // Tell the printer where to cut.
    const pdf = await PDFDocument.load(printed);
    if (pdf.getPageCount() !== layout.pages.length) throw problem("other", `expected ${layout.pages.length} pages, got ${pdf.getPageCount()}`);
    const bleed = layout.bleed * 72, size = sizeOf(layout), w = size.w * 72, h = size.h * 72;
    for (const p of pdf.getPages()) {
      const { height } = p.getSize();
      p.setBleedBox(0, height - h - 2 * bleed, w + 2 * bleed, h + 2 * bleed);
      p.setTrimBox(bleed, height - h - bleed, w, h);
    }
    return Buffer.from(await pdf.save());
  } finally {
    await browser?.close();
    await rm(dir, { recursive: true, force: true });
  }
}
