import assert from "node:assert/strict";
import test from "node:test";
import { SvgTreeStore } from "./svgTreeStore";

test("stores an SVG temporarily and removes it after expiry", () => {
  let now = 1_000;
  const store = new SvgTreeStore({ ttlMs: 500, now: () => now });
  const id = store.save("<svg></svg>");

  assert.equal(store.get(id), "<svg></svg>");
  now = 1_500;
  assert.equal(store.get(id), null);
});
