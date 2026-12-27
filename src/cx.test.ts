import { describe, expect, it } from "vitest";
import { cx } from "./cx";

describe("cx", () => {
  it("joins the truthy parts with a space and skips the rest", () => {
    expect(cx("a", false, "b", null, undefined, "c")).toBe("a b c");
    expect(cx("only")).toBe("only");
    expect(cx(false)).toBe("");
  });
});
