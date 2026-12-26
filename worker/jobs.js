import { AbortMultipartUploadCommand, DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { processImage, Unreadable } from "../lib/image.js";
import { photoIds, syncCaptions } from "../lib/pages.js";

export const MAX_ATTEMPTS = 5;
const WEEK = 7 * 24 * 3600e3;
// Errors that mean the setup or network is wrong, not the photo.
const SETUP = /AccessDenied|NoSuchBucket|InvalidAccessKeyId|SignatureDoesNotMatch|Unauthorized|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|TimeoutError/;

// supabase-js reports failures in `error` instead of throwing.
async function must(query, what) {
  const { data, error, status } = await query;
  if (error) throw new Error(`${what}: ${error.message || `no response from the database (HTTP ${status})`}${error.code ? ` (${error.code})` : ""}`);
  return data;
}

export function afterFailure(e, attempts, now = Date.now()) {
  const later = ms => new Date(now + ms).toISOString();
  if (SETUP.test(`${e.name} ${e.code ?? ""} ${e.message}`)) return { problem: "setup", next_try_at: later(60e3) };
  if (e.name === "NoSuchKey") return { problem: "missing", failed: true, attempts: attempts + 1 };
  const problem = e instanceof Unreadable ? "unreadable" : "other";
  attempts += 1;
  return attempts >= MAX_ATTEMPTS ? { problem, attempts, failed: true }
    : { problem, attempts, next_try_at: later(15e3 * 2 ** attempts) };
}

async function processPhoto({ db, r2, Bucket, log }, p) {
  const key = `${p.album_id}/thumb/${p.id}.jpg`;
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket, Key: p.original_key }));
    const { thumb, ...details } = await processImage(Buffer.from(await obj.Body.transformToByteArray()));
    await r2.send(new PutObjectCommand({ Bucket, Key: key, Body: thumb, ContentType: "image/jpeg" }));
    const saved = await must(db.from("photos").update({ ...details, thumb_key: key, problem: null, failed: false }).eq("id", p.id).select("id"), "save photo");
    // Removed while we were working on it.
    if (!saved.length) await r2.send(new DeleteObjectCommand({ Bucket, Key: key }));
    else log(`photo ${p.id}: ready`);
  } catch (e) {
    const change = afterFailure(e, p.attempts);
    log(`photo ${p.id}: ${change.failed ? "failed" : "will retry"} (${change.problem}): ${e.name}: ${e.message}`);
    await must(db.from("photos").update(change).eq("id", p.id), "record failure");
  }
}

async function deleteFiles({ db, r2, Bucket, log }) {
  const rows = await must(db.from("deleted_files").select("*").limit(50), "read deletions");
  for (const d of rows) {
    try {
      if (d.upload_id) await r2.send(new AbortMultipartUploadCommand({ Bucket, Key: d.original_key, UploadId: d.upload_id }))
        .catch(e => { if (e.name !== "NoSuchUpload") throw e; });
      for (const Key of [d.original_key, d.thumb_key]) await r2.send(new DeleteObjectCommand({ Bucket, Key }));
      await must(db.from("deleted_files").delete().eq("id", d.id), "clear deletion");
    } catch (e) {
      log(`delete ${d.original_key}: ${e.name}: ${e.message}`); // stays queued
    }
  }
}

// The album's comments as captions, photo by photo. Read in batches: the database returns 1000 rows at most.
async function captionsFor(db, album) {
  const comments = [];
  for (let from = 0; ; from += 1000) {
    const rows = await must(db.from("comments").select("id,photo_id,author,body,book_text,photos!inner(album_id)")
      .eq("photos.album_id", album).order("created_at").order("id").range(from, from + 999), "read comments");
    comments.push(...rows);
    if (rows.length < 1000) break;
  }
  const members = await must(db.from("members").select("user_id,name").eq("album_id", album), "read members");
  const names = new Map(members.map(m => [m.user_id, m.name]));
  const byPhoto = new Map();
  for (const c of comments.filter(c => names.has(c.author)))
    byPhoto.set(c.photo_id, [...(byPhoto.get(c.photo_id) ?? []), { id: c.id, name: names.get(c.author), text: c.book_text ?? c.body }]);
  return byPhoto;
}

// Exports one queued book. `render` is renderPdf from book.js.
export async function exportBook({ db, r2, Bucket, log, render }) {
  const [next] = await must(db.from("books").select("*").eq("pdf_status", "queued").limit(1), "read books (has supabase/003.sql been run?)");
  if (!next) return false;
  // Only touch the book if its layout is still the one we read.
  const update = change => must(db.from("books").update(change).eq("album_id", next.album_id).eq("made_at", next.made_at)
    .eq("pdf_status", change.pdf_status === "working" ? "queued" : "working").select("album_id"), "update book");
  if (!(await update({ pdf_status: "working" })).length) return true;
  const remove = Key => r2.send(new DeleteObjectCommand({ Bucket, Key }));
  try {
    // The layout only names photo ids; files are looked up here, within this album.
    const photos = await must(db.from("photos").select("id,original_key").eq("album_id", next.album_id), "read photos");
    const keys = new Map(photos.map(p => [p.id, p.original_key]));
    if (photoIds(next.layout).some(id => !keys.has(id)))
      throw Object.assign(new Error("a photo in the layout was removed"), { code: "removed" });
    const captions = await captionsFor(db, next.album_id);
    const layout = syncCaptions(next.layout, photos.map(p => ({ id: p.id, captions: captions.get(p.id) ?? [] })));
    log(`book ${next.album_id}: exporting ${layout.pages.length} pages`);
    const pdf = await render(layout, async id =>
      Buffer.from(await (await r2.send(new GetObjectCommand({ Bucket, Key: keys.get(id) }))).Body.transformToByteArray()));
    const key = `${next.album_id}/book/${randomUUID()}.pdf`;
    await r2.send(new PutObjectCommand({ Bucket, Key: key, Body: pdf, ContentType: "application/pdf" }));
    if (!(await update({ pdf_status: "ready", pdf_key: key, pdf_problem: null })).length) await remove(key); // layout changed meanwhile
    else {
      if (next.pdf_key) await remove(next.pdf_key);
      log(`book ${next.album_id}: ready, ${(pdf.length / 1e6).toFixed(1)} MB`);
    }
  } catch (e) {
    const code = ["removed", "overflow"].includes(e.code) ? e.code : SETUP.test(`${e.name} ${e.message}`) ? "setup" : "other";
    log(`book ${next.album_id}: failed (${code}): ${e.name}: ${e.message}`);
    await update({ pdf_status: "failed", pdf_problem: code });
  }
  return true;
}

export async function tick(ctx) {
  const now = new Date(ctx.now ?? Date.now());
  // Unfinished uploads can be resumed for a week; storage drops the parts after that.
  await must(ctx.db.from("photos").delete().is("uploaded_at", null).lt("created_at", new Date(now - WEEK).toISOString()), "expire uploads");
  const photos = await must(ctx.db.from("photos").select("*")
    .is("thumb_key", null).eq("failed", false).not("uploaded_at", "is", null)
    .or(`next_try_at.is.null,next_try_at.lte.${now.toISOString()}`)
    .order("uploaded_at").limit(5), "read photos (has supabase/002.sql been run?)");
  for (const p of photos) await processPhoto(ctx, p);
  await deleteFiles(ctx);
  const exported = ctx.render ? await exportBook(ctx) : false;
  return photos.length + (exported ? 1 : 0);
}
