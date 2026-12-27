import test from "node:test";
import assert from "node:assert/strict";
import { sortPhotos } from "../lib/sort.js";

const photos = [
  { id: "a", taken_at: "2026-03-01T00:00:00+00:00", created_at: "2026-12-01T00:00:00+00:00" },
  { id: "b", taken_at: "2026-01-01T00:00:00+00:00", created_at: "2026-12-03T00:00:00+00:00" },
  { id: "c", taken_at: null, created_at: "2026-02-01T00:00:00+00:00" },
];
const ids = order => sortPhotos(photos, order).map(p => p.id).join("");

test("sorts by date taken, using the date added when there is none", () => {
  assert.equal(ids("taken-old"), "bca");
  assert.equal(ids("taken-new"), "acb");
});

test("sorts by date added", () => {
  assert.equal(ids("added-old"), "cab");
  assert.equal(ids("added-new"), "bac");
});
