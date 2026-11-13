import assert from "node:assert/strict";
import test from "node:test";
import { isAdminKeyValid } from "./adminAuth";

test("accepts only an exact admin API key", () => {
  assert.equal(isAdminKeyValid("correct-key", "correct-key"), true);
  assert.equal(isAdminKeyValid("wrong-key", "correct-key"), false);
  assert.equal(isAdminKeyValid("correct-key-extra", "correct-key"), false);
  assert.equal(isAdminKeyValid(undefined, "correct-key"), false);
  assert.equal(isAdminKeyValid("correct-key", undefined), false);
});
