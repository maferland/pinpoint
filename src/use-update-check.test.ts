import { describe, expect, it } from "bun:test";
import { isNewer } from "./release-version.js";

describe("isNewer", () => {
  it.each([
    ["0.3.1", "0.4.0", true],
    ["0.3.1", "v0.4.0", true],
    ["v0.3.1", "v0.3.2", true],
    ["0.3.1", "0.3.1", false],
    ["0.3.1", "0.3.0", false],
    ["0.10.0", "0.9.0", false],
    ["0.9.0", "0.10.0", true],
    ["1.0.0", "0.99.99", false],
    ["1.0.0", "v2.0.0-beta.1", false],
    ["1.0.0", "v2.invalid.0", false],
    ["1.0.0", "v02.1.0", false],
    ["0.0.0", "0.3.1", true],
  ])("isNewer(%s, %s) === %s", (current, latest, expected) => {
    expect(isNewer(current, latest)).toBe(expected);
  });
});
