import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeLabel } from "../src/strings.js";

describe("normalizeLabel", () => {
  it("trims and collapses whitespace", () => {
    assert.equal(normalizeLabel("  hello   world  "), "hello world");
  });
});
