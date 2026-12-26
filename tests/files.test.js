import { test } from "node:test";
import assert from "node:assert/strict";
import { S3Client } from "@aws-sdk/client-s3";
import { fileProblem, MAX_BYTES, PART_BYTES, partSizes } from "../lib/files.js";
import { partUrl, viewUrl } from "../lib/signing.js";
import { missingEnv } from "../lib/config.js";
import { uploadFile } from "../lib/upload.js";

const r2 = new S3Client({ region: "auto", endpoint: "https://x.invalid", requestChecksumCalculation: "WHEN_REQUIRED",
  credentials: { accessKeyId: "a", secretAccessKey: "b" } });

test("accepted types and size limit", () => {
  for (const name of ["a.JPG", "a.jpeg", "a.png", "a.webp", "a.HEIC", "a.heif"]) assert.equal(fileProblem({ name, size: 1 }), null);
  assert.match(fileProblem({ name: "a.gif", size: 1 }), /JPG/);
  assert.match(fileProblem({ name: "a.jpg", size: 0 }), /empty/);
  assert.equal(fileProblem({ name: "a.jpg", size: MAX_BYTES }), null);
  assert.match(fileProblem({ name: "a.jpg", size: MAX_BYTES + 1 }), /larger/);
});

test("parts cover the file exactly", () => {
  assert.deepEqual(partSizes(10), [10]);
  assert.deepEqual(partSizes(PART_BYTES), [PART_BYTES]);
  assert.deepEqual(partSizes(PART_BYTES * 2 + 3), [PART_BYTES, PART_BYTES, 3]);
});

test("view links stay the same within an hour", async () => {
  const at = Date.parse("2026-01-01T10:00:00Z");
  const url = t => viewUrl(r2, "b", "k.jpg", t);
  assert.equal(await url(at + 1000), await url(at + 3599e3));
  assert.notEqual(await url(at + 1000), await url(at + 3600e3));
});

test("part links sign the length", async () => {
  const url = new URL(await partUrl(r2, "b", "k", "u", 1, 123));
  assert.match(url.searchParams.get("X-Amz-SignedHeaders"), /content-length/);
});

test("missing settings are named, blank counts as missing", () => {
  assert.deepEqual(missingEnv(["A", "B", "C"], { A: "x", B: "  " }), ["B", "C"]);
});

test("resume sends only the missing parts, then confirms", async t => {
  const file = new File([new Uint8Array(PART_BYTES + 7)], "a.jpg");
  const calls = [], sent = [];
  t.mock.method(globalThis, "fetch", async (url, o) => (sent.push([url, o.body.size]), new Response()));
  await uploadFile(async (action, body) => { calls.push(action); return action === "start" ? { photo: "p", total: 2, parts: [{ number: 2, url: "u2" }] } : body; }, file);
  assert.deepEqual(sent, [["u2", 7]]);
  assert.deepEqual(calls, ["start", "complete"]);
});

test("a failing part is retried, then reported without confirming", async t => {
  const calls = [];
  let tries = 0;
  t.mock.method(globalThis, "fetch", async () => { tries++; return new Response(null, { status: 403 }); });
  await assert.rejects(uploadFile(async a => { calls.push(a); return { photo: "p", total: 1, parts: [{ number: 1, url: "u" }] }; },
    new File(["x"], "a.jpg")), /HTTP 403/);
  assert.equal(tries, 3);
  assert.deepEqual(calls, ["start"]);
});

test("every part upload can time out", async t => {
  let signal;
  t.mock.method(globalThis, "fetch", async (url, o) => (signal = o.signal, new Response()));
  await uploadFile(async () => ({ photo: "p", total: 1, parts: [{ number: 1, url: "u" }] }), new File(["x"], "a.jpg"));
  assert.ok(signal instanceof AbortSignal);
});
