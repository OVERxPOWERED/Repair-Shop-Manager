import { describe, expect, it } from "vitest";
import { createTranslator } from "next-intl";
import { Wrench, Wind, WashingMachine } from "lucide-react";
import enMessages from "@/i18n/messages/en.json";
import hiMessages from "@/i18n/messages/hi.json";
import { categoryLabel, chipLabel, categoryIcon } from "./categories";

const tEn = createTranslator({ locale: "en", messages: enMessages });
const tHi = createTranslator({ locale: "hi", messages: hiMessages });

describe("chipLabel", () => {
  it("returns translated label for known fault and condition keys", () => {
    expect(chipLabel(tEn, "intake.faultChips", "not_cooling")).toBe("Not Cooling");
    expect(chipLabel(tHi, "intake.faultChips", "not_cooling")).toBe("कूलिंग नहीं हो रही");
    expect(chipLabel(tEn, "intake.conditionTags", "screen_cracked")).toBe("Screen Cracked");
    expect(chipLabel(tHi, "intake.conditionTags", "screen_cracked")).toBe("स्क्रीन टूटी हुई");
  });

  it("returns unknown free text as typed, including Devanagari and dots", () => {
    expect(chipLabel(tEn, "intake.faultChips", "Compressor noise")).toBe("Compressor noise");
    expect(chipLabel(tEn, "intake.faultChips", "गैस भरवानी है")).toBe("गैस भरवानी है");
    expect(chipLabel(tHi, "intake.conditionTags", "जाली टूटी हुई है")).toBe("जाली टूटी हुई है");
    expect(chipLabel(tEn, "intake.faultChips", "AC 1.5 ton")).toBe("AC 1.5 ton");
  });
});

describe("categoryLabel", () => {
  it("returns translated name for system categories", () => {
    expect(
      categoryLabel(tEn, { code: "washing_machine", name: "Washing Machine", is_system: true }),
    ).toBe("Washing Machine");
    expect(
      categoryLabel(tHi, { code: "washing_machine", name: "Washing Machine", is_system: true }),
    ).toBe("वॉशिंग मशीन");
  });

  it("returns custom category name as typed, including Devanagari", () => {
    expect(
      categoryLabel(tEn, { code: "air_cooler", name: "Air Cooler", is_system: false }),
    ).toBe("Air Cooler");
    expect(
      categoryLabel(tEn, { code: "custom_1234abcd", name: "मिक्सर ग्राइंडर", is_system: false }),
    ).toBe("मिक्सर ग्राइंडर");
    expect(
      categoryLabel(tHi, { code: "custom_1234abcd", name: "मिक्सर ग्राइंडर", is_system: false }),
    ).toBe("मिक्सर ग्राइंडर");
  });

  it("handles raw string category codes and replaces underscores when unknown", () => {
    expect(categoryLabel(tEn, "water_purifier")).toBe("Water Purifier");
    expect(categoryLabel(tEn, "air_cooler")).toBe("air cooler");
    expect(categoryLabel(tHi, "मिक्सर ग्राइंडर")).toBe("मिक्सर ग्राइंडर");
  });
});

describe("categoryIcon", () => {
  it("maps known icon names and falls back to Wrench", () => {
    expect(categoryIcon("washing-machine")).toBe(WashingMachine);
    expect(categoryIcon("wind")).toBe(Wind);
    expect(categoryIcon("unknown-icon")).toBe(Wrench);
    expect(categoryIcon(undefined)).toBe(Wrench);
  });
});
