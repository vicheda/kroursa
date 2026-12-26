import sharp from "sharp";
import convert from "heic-convert";
import exifr from "exifr";

export class Unreadable extends Error {}
// Phones and cameras often write slightly damaged JPEGs that every viewer opens. Only give up on real errors.
export const LENIENT = { failOn: "none" };

const isHeic = buf => /ftyp(hei|hev|mif)/.test(buf.subarray(4, 12).toString("latin1"));
// sharp can't read HEIC photos itself.
export const decode = async buf => isHeic(buf) ? Buffer.from(await convert({ buffer: buf, format: "JPEG", quality: 0.95 })) : buf;

// Returns the shared copy (no metadata, so no location) plus the details we keep.
export async function processImage(original) {
  try {
    let taken = (await exifr.parse(original).catch(() => null))?.DateTimeOriginal;
    const buf = await decode(original);
    const meta = await sharp(buf, LENIENT).metadata();
    if (!["jpeg", "png", "webp"].includes(meta.format)) throw new Error(`unsupported format ${meta.format}`);
    // exifr can't open WebP itself, but it can read the EXIF block sharp extracts.
    if (!taken && meta.exif)
      taken = (await exifr.parse(meta.exif.subarray(meta.exif.toString("latin1", 0, 4) === "Exif" ? 6 : 0)).catch(() => null))?.DateTimeOriginal;
    // sharp drops all metadata unless told to keep it. Transparency becomes white.
    const thumb = await sharp(buf, LENIENT).rotate().resize(1200, 1200, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#fff" }).jpeg().toBuffer();
    const flip = (meta.orientation ?? 1) > 4;
    return { thumb, width: flip ? meta.height : meta.width, height: flip ? meta.width : meta.height,
      taken_at: taken instanceof Date && !isNaN(+taken) ? taken : null };
  } catch (e) {
    throw new Unreadable(e.message);
  }
}
