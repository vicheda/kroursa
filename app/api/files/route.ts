import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { CompleteMultipartUploadCommand, CreateMultipartUploadCommand, HeadObjectCommand, ListPartsCommand } from "@aws-sdk/client-s3";
import { r2, Bucket } from "../../../lib/r2.js";
import { fileProblem, partSizes } from "../../../lib/files.js";
import { downloadUrl, partUrl, viewUrl } from "../../../lib/signing.js";
import { missingEnv, OUTDATED_DB, R2_VARS } from "../../../lib/config.js";
import { makeLayout } from "../../../lib/layout.js";
import { syncCaptions } from "../../../lib/pages.js";

const fail = (error: string, status: number) => Response.json({ error }, { status });
const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif" };

export async function POST(req: Request) {
  const missing = missingEnv(R2_VARS);
  if (missing.length) {
    console.error(`Missing in .env.local: ${missing.join(", ")}`);
    return fail(`The server isn’t set up: ${missing.join(", ")} is missing.`, 500);
  }
  try {
    return await handle(req);
  } catch (e: any) {
    console.error("/api/files", e.name, e.message);
    if (e.code === "PGRST202") return fail(OUTDATED_DB, 500); // a database function doesn't exist
    return fail(`File storage or database error (${e.name}). The server log has details.`, 502);
  }
}

async function handle(req: Request) {
  const body = await req.json();
  const auth = req.headers.get("authorization");
  // Runs as the caller, so the database rules decide what is allowed.
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    auth ? { global: { headers: { Authorization: auth } } } : {});
  const rpc = async (name: string, args: object) => {
    const { data, error } = await db.rpc(name, args);
    if (error) throw Object.assign(new Error(`${name}: ${error.message}`), { name: "DatabaseError", reason: error.message, code: error.code });
    return data;
  };
  const size = async (Key: string) => {
    try { return (await r2.send(new HeadObjectCommand({ Bucket, Key }))).ContentLength; }
    catch (e: any) { if (e.$metadata?.httpStatusCode === 404) return null; throw e; }
  };
  const listParts = async (Key: string, UploadId: string) => {
    try { return (await r2.send(new ListPartsCommand({ Bucket, Key, UploadId }))).Parts ?? []; }
    catch (e: any) { if (e.name === "NoSuchUpload") return null; throw e; }
  };

  if (body.action === "feed") {
    const { data, error } = await db.rpc("album_feed", { p_album: body.album, p_token: body.token });
    if (error) {
      if (error.message === "not allowed") return fail("This link doesn’t work. Ask the organizer for a new one.", 403);
      console.error("album_feed:", error.message);
      return fail("Couldn’t load the album. The server log has details.", 502);
    }
    // The feed has no dates or uploaders; members may read them from the table, for sorting and filtering.
    if (data.member) {
      const { data: dates, error: problem } = await db.from("photos").select("id,taken_at,created_at,uploader").eq("album_id", body.album);
      if (problem) console.error("photo details:", problem.message); // the album still loads, in its usual order
      const byId = new Map(dates?.map(d => [d.id, d]));
      for (const p of data.photos) Object.assign(p, byId.get(p.id));
      const { data: members, error: unnamed } = await db.rpc("album_members", { p_album: body.album });
      if (unnamed) console.error("album_members (has supabase/009_member_names.sql been run?):", unnamed.message);
      data.members = members ?? [];
    }
    for (const p of data.photos) if (p.thumb) p.thumb = await viewUrl(r2, Bucket, p.thumb);
    return Response.json(data);
  }

  if (body.action === "book" || body.action === "layout") {
    let book;
    try { book = await rpc("book_data", { p_album: body.album }); }
    catch (e: any) {
      if (e.reason === "not allowed") return fail("Join the album to see its book. If you have joined, sign in with that account.", 403);
      throw e;
    }
    if (book.owner === undefined) return fail(OUTDATED_DB, 500);
    if (body.action === "layout") {
      if (!book.photos.length) return fail("There are no processed photos to lay out yet.", 409);
      let layout;
      try { layout = makeLayout(book, body.settings); }
      catch (e) { if (e instanceof RangeError) return fail(e.message, 400); throw e; }
      await rpc("save_layout", { p_album: body.album, p_layout: layout });
      return Response.json({ ok: true });
    }
    // Comments posted or deleted since the layout was saved.
    if (book.layout && book.all_captions) book.layout = syncCaptions(book.layout, book.photos);
    for (const p of book.photos) p.thumb = await viewUrl(r2, Bucket, p.thumb);
    const { pdf_key, ...out } = book;
    if (book.pdf_status === "ready" && pdf_key) out.pdf = await downloadUrl(r2, Bucket, pdf_key, "photo-book.pdf");
    return Response.json(out);
  }

  if (body.action === "start") {
    const file = { name: String(body.name), size: Number(body.size) };
    const problem = fileProblem(file);
    if (problem) return fail(`${file.name} ${problem}.`, 400);
    const fingerprint = createHash("sha256").update(JSON.stringify([file.name, file.size, body.modified])).digest("hex");
    let photo;
    try { photo = await rpc("add_photo", { p_album: body.album, p_size: file.size, p_fingerprint: fingerprint }); }
    catch (e: any) {
      if (e.reason === "album is full") return fail("This album is full (500 photos).", 409);
      if (e.reason === "not allowed") return fail("Join the album before adding photos.", 403);
      throw e;
    }
    const Key = photo.original_key;
    let uploadId = photo.upload_id, done = uploadId ? await listParts(Key, uploadId) : null;
    if (!done) {
      // A finished file whose confirmation got lost only needs recording.
      if (await size(Key) === file.size) { await rpc("finish_upload", { p_photo: photo.id }); return Response.json({ photo: photo.id, parts: [] , finished: true }); }
      try {
        uploadId = (await r2.send(new CreateMultipartUploadCommand({ Bucket, Key, ContentType: TYPES[file.name.split(".").pop()!.toLowerCase()] }))).UploadId;
        await rpc("set_upload_id", { p_photo: photo.id, p_upload_id: uploadId });
      } catch (e) {
        // Nothing was sent, so don't leave an empty photo behind.
        await db.rpc("discard_upload", { p_photo: photo.id });
        throw e;
      }
      done = [];
    }
    const sizes = partSizes(file.size);
    const parts = await Promise.all(sizes.map(async (length, i) =>
      done!.some(d => d.PartNumber === i + 1 && d.Size === length) ? null
        : { number: i + 1, url: await partUrl(r2, Bucket, Key, uploadId, i + 1, length) }));
    return Response.json({ photo: photo.id, parts: parts.filter(Boolean), total: sizes.length });
  }

  if (body.action === "complete") {
    const photo = await rpc("my_upload", { p_photo: body.photo });
    if (photo.uploaded_at) return Response.json({ ok: true });
    const parts = photo.upload_id ? await listParts(photo.original_key, photo.upload_id) : null;
    if (parts) {
      const expected = partSizes(photo.size);
      if (parts.length !== expected.length || parts.some((p, i) => p.Size !== expected[i]))
        return fail("Part of the file is missing. Choose it again to resume.", 409);
      await r2.send(new CompleteMultipartUploadCommand({ Bucket, Key: photo.original_key, UploadId: photo.upload_id,
        MultipartUpload: { Parts: parts.map(p => ({ PartNumber: p.PartNumber, ETag: p.ETag })) } }));
    }
    if (await size(photo.original_key) !== photo.size) return fail("The file didn’t arrive. Choose it again.", 409);
    await rpc("finish_upload", { p_photo: photo.id });
    return Response.json({ ok: true });
  }

  return fail("Unknown request.", 400);
}
