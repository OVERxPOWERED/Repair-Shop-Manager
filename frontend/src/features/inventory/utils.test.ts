import { describe, expect, it } from "vitest";
import {
  computeLineTotalPaise,
  computePurchaseTotalPaise,
  formatQuantity,
} from "./utils";

describe("inventory purchase calculations (paise + decimal quantities)", () => {
  it("computes fractional quantity 2.5m @ ₹40 -> ₹100", () => {
    expect(computeLineTotalPaise("2.5", 4000)).toBe(10000);
    expect(computeLineTotalPaise("2.500", 4000)).toBe(10000);
  });

  it("computes multi-line purchase 10 x ₹350 + 2 x ₹1,250.50 -> ₹6,001", () => {
    const total = computePurchaseTotalPaise([
      { quantity: "10", unitCostPaise: 35000 },
      { quantity: "2", unitCostPaise: 125050 },
    ]);
    expect(total).toBe(600100);
  });

  it("rounds half-up at the 3rd decimal place without floats", () => {
    expect(computeLineTotalPaise("0.5", 1)).toBe(1);
    expect(computeLineTotalPaise("1.255", 100)).toBe(126);
    expect(computeLineTotalPaise("1.254", 100)).toBe(125);
    expect(computeLineTotalPaise("0.333", 1000)).toBe(333);
    expect(computeLineTotalPaise("0.335", 10)).toBe(3);
  });

  it("rejects zero, negative, or malformed quantities", () => {
    expect(computeLineTotalPaise("0", 1000)).toBeNull();
    expect(computeLineTotalPaise("0.000", 1000)).toBeNull();
    expect(computeLineTotalPaise("-2", 1000)).toBeNull();
    expect(computeLineTotalPaise("1.2345", 1000)).toBeNull();
    expect(computeLineTotalPaise("", 1000)).toBeNull();
    expect(computeLineTotalPaise("2", -10)).toBeNull();
  });

  it("formats quantities by trimming trailing zeroes", () => {
    expect(formatQuantity("15.000", "pcs")).toBe("15 pcs");
    expect(formatQuantity("2.500", "m")).toBe("2.5 m");
    expect(formatQuantity("0.125", "ml")).toBe("0.125 ml");
    expect(formatQuantity("-3.000", "pcs")).toBe("-3 pcs");
  });
});
