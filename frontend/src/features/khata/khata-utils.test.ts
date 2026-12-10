import { describe, expect, it } from "vitest";
import {
  canStepNextDay,
  canStepNextMonth,
  formatKhataPaise,
  stepDayYmd,
  stepMonthYmd,
} from "./khata-utils";

describe("formatKhataPaise (Indian numbering)", () => {
  it("formats whole rupees in Indian style without .00", () => {
    expect(formatKhataPaise(0)).toBe("₹0");
    expect(formatKhataPaise(45000)).toBe("₹450");
    expect(formatKhataPaise(12345600)).toBe("₹1,23,456");
    expect(formatKhataPaise(1234567800)).toBe("₹1,23,45,678");
  });

  it("formats negative amounts and fractional paise cleanly", () => {
    expect(formatKhataPaise(-590000)).toBe("-₹5,900");
    expect(formatKhataPaise(12345650)).toBe("₹1,23,456.50");
    expect(formatKhataPaise(-125)).toBe("-₹1.25");
  });

  it("throws on non-integer paise", () => {
    expect(() => formatKhataPaise(12.5)).toThrow(/expects integer paise/);
  });
});

describe("Khata day and month date stepping", () => {
  it("steps days across month, year, and leap boundaries", () => {
    expect(stepDayYmd("2026-12-10", -1)).toBe("2026-12-09");
    expect(stepDayYmd("2026-12-10", 1)).toBe("2026-12-11");
    expect(stepDayYmd("2026-12-01", -1)).toBe("2026-11-30");
    expect(stepDayYmd("2026-12-31", 1)).toBe("2027-01-01");
    expect(stepDayYmd("2024-02-28", 1)).toBe("2024-02-29");
    expect(stepDayYmd("2024-02-29", 1)).toBe("2024-03-01");
    expect(stepDayYmd("2026-03-01", -1)).toBe("2026-02-28");
  });

  it("steps months across year boundaries", () => {
    expect(stepMonthYmd("2026-12-10", -1)).toBe("2026-11-01");
    expect(stepMonthYmd("2026-12-10", 1)).toBe("2027-01-01");
    expect(stepMonthYmd("2026-01-31", -1)).toBe("2025-12-01");
    expect(stepMonthYmd("2026-03-31", -1)).toBe("2026-02-01");
  });

  it("guards forward stepping past today / current month", () => {
    expect(canStepNextDay("2026-12-09", "2026-12-10")).toBe(true);
    expect(canStepNextDay("2026-12-10", "2026-12-10")).toBe(false);
    expect(canStepNextMonth("2026-11-25", "2026-12-10")).toBe(true);
    expect(canStepNextMonth("2026-12-01", "2026-12-10")).toBe(false);
  });
});
