import { test } from "node:test";
import assert from "node:assert/strict";
import { afterFailure, tick, MAX_ATTEMPTS } from "../worker/jobs.js";
import { Unreadable } from "../lib/image.js";

const named = name => Object.assign(new Error("x"), { name });

test("setup problems never use up attempts", () => {
  for (const e of [named("AccessDenied"), named("NoSuchBucket"), new Error("getaddrinfo ENOTFOUND h")]) {
    const r = afterFailure(e, MAX_ATTEMPTS - 1);
    assert.equal(r.problem, "setup");
    assert.equal(r.failed, undefined);
    assert.equal(r.attempts, undefined);
  }
});

test("photo problems back off, then fail", () => {
  assert.equal(afterFailure(new Unreadable("bad"), 0, 0).next_try_at, new Date(30e3).toISOString());
  assert.equal(afterFailure(new Unreadable("bad"), MAX_ATTEMPTS - 1).failed, true);
  assert.equal(afterFailure(named("NoSuchKey"), 0).failed, true);
});

test("database errors are not ignored", async () => {
  const query = new Proxy({}, { get: (_, k) => k === "then" ? done => done({ data: null, error: { message: "permission denied", code: "42501" } }) : () => query });
  await assert.rejects(tick({ db: { from: () => query }, log() {} }), /permission denied \(42501\)/);
});
