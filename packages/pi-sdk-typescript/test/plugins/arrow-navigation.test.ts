import { describe, expect, it } from "vitest";
import { nextArrowIndex } from "../../src/plugins/index.js";

describe("nextArrowIndex", () => {
  it("wraps in both directions while skipping ineligible rows", () => {
    const eligible = (index: number) => index === 1 || index === 3;
    expect(nextArrowIndex("ArrowDown", 3, 5, eligible)).toBe(1);
    expect(nextArrowIndex("ArrowUp", 1, 5, eligible)).toBe(3);
  });

  it("starts at the appropriate end when no row is active", () => {
    expect(nextArrowIndex("ArrowDown", -1, 3)).toBe(0);
    expect(nextArrowIndex("ArrowUp", -1, 3)).toBe(2);
  });

  it("finds no next row for unrelated keys, empty lists or all-ineligible rows", () => {
    expect(nextArrowIndex("Tab", 0, 3)).toBeUndefined();
    expect(nextArrowIndex("ArrowDown", 0, 0)).toBeUndefined();
    expect(nextArrowIndex("ArrowUp", 0, 3, () => false)).toBeUndefined();
  });
});
