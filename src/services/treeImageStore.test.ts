import assert from "node:assert/strict";
import test from "node:test";
import { TreeImageStore } from "./treeImageStore";

test("stores a PNG temporarily and removes it after expiry", () => {
  let now = 1_000;
  const store = new TreeImageStore({ ttlMs: 500, now: () => now });
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
  const id = store.save(png);

  const stored = store.get(id);
  assert.ok(stored);
  assert.deepEqual(stored, png);
  now = 1_500;
  assert.equal(store.get(id), null);
});

test("does not expose the stored PNG buffer for mutation", () => {
  const store = new TreeImageStore();
  const id = store.save(Buffer.from([1, 2, 3]));
  const image = store.get(id);

  assert.ok(image);
  image[0] = 9;
  assert.deepEqual(store.get(id), Buffer.from([1, 2, 3]));
});

test("bounds newly configured image storage by count and size", () => {
  const store = new TreeImageStore({ maxEntries: 1, maxBytes: 4 });
  const first = store.save(Buffer.from([1]));
  const second = store.save(Buffer.from([2]));
  assert.equal(store.get(first), null);
  assert.deepEqual(store.get(second), Buffer.from([2]));
  assert.throws(() => store.save(Buffer.alloc(5)), /size limit/);
});
