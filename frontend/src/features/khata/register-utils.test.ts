import { describe, expect, it } from "vitest";
import {
  computeDenominationSumPaise,
  emptyDenominations,
  getDifferenceColorClass,
  getDifferenceTone,
} from "./register-utils";

describe("computeDenominationSumPaise", () => {
  it("returns 0 for empty denominations", () => {
    expect(computeDenominationSumPaise(emptyDenominations())).toBe(0);
  });

  it("sums all note denominations and coins in integer paise", () => {
    const sum = computeDenominationSumPaise({
      "500": 2, // 100000
      "200": 1, //  20000
      "100": 1, //  10000
      "50": 3, //   15000
      "20": 2, //    4000
      "10": 4, //    4000
      coins_paise: 550, // ₹5.50
    });
    expect(sum).toBe(153550);
  });

  it("sanitizes negative or fractional counts safely", () => {
    const sum = computeDenominationSumPaise({
      "500": -3,
      "200": 1.8,
      coins_paise: -100,
    });
    expect(sum).toBe(20000);
  });
});

describe("difference tone and colour logic", () => {
  it("returns exact and green classes when difference is 0", () => {
    expect(getDifferenceTone(0)).toBe("exact");
    expect(getDifferenceColorClass(0)).toContain("emerald");
  });

  it("returns short and amber classes when counted cash is short (< 0)", () => {
    expect(getDifferenceTone(-5000)).toBe("short");
    expect(getDifferenceColorClass(-5000)).toContain("amber");
  });

  it("returns excess and amber classes when counted cash is over (> 0)", () => {
    expect(getDifferenceTone(2500)).toBe("excess");
    expect(getDifferenceColorClass(2500)).toContain("amber");
  });
});
