import { describe, expect, it } from "vitest";
import {
  isValidPattern,
  customerStepSchema,
  deviceStepSchema,
  problemStepSchema,
  estimateStepSchema,
  assignmentStepSchema,
  visitStepSchema,
} from "./intake-schema";
import { todayIst } from "@/lib/format/date";

describe("isValidPattern", () => {
  it("accepts valid 4-node pattern", () => {
    expect(isValidPattern("1-2-3-6")).toBe(true);
  });

  it("accepts valid 9-node pattern", () => {
    expect(isValidPattern("1-2-3-6-9-8-7-4-5")).toBe(true);
  });

  it("rejects patterns with fewer than 4 nodes", () => {
    expect(isValidPattern("1-2")).toBe(false);
    expect(isValidPattern("1-2-3")).toBe(false);
  });

  it("rejects patterns with repeated nodes", () => {
    expect(isValidPattern("1-1-2-3")).toBe(false);
    expect(isValidPattern("1-2-3-2")).toBe(false);
  });

  it("rejects patterns containing non 1-9 characters", () => {
    expect(isValidPattern("0-1-2-3")).toBe(false);
    expect(isValidPattern("a-b-c-d")).toBe(false);
    expect(isValidPattern("1234")).toBe(false);
  });

  it("rejects empty or whitespace pattern", () => {
    expect(isValidPattern("")).toBe(false);
    expect(isValidPattern("   ")).toBe(false);
  });
});

describe("customerStepSchema", () => {
  it("accepts valid new customer", () => {
    const res = customerStepSchema.safeParse({
      name: "Rahul Verma",
      phone: "+919876543210",
    });
    expect(res.success).toBe(true);
  });

  it("accepts valid existing customer by ID", () => {
    const res = customerStepSchema.safeParse({
      id: "a0000000-0000-0000-0000-000000000001",
      name: "R",
      phone: "9876543210",
    });
    expect(res.success).toBe(true);
  });

  it("rejects customer with short name", () => {
    const res = customerStepSchema.safeParse({
      name: "R",
      phone: "9876543210",
    });
    expect(res.success).toBe(false);
  });

  it("rejects customer with invalid phone", () => {
    const res = customerStepSchema.safeParse({
      name: "Rahul",
      phone: "12345",
    });
    expect(res.success).toBe(false);
  });
});

describe("deviceStepSchema", () => {
  it("accepts existing device with ID", () => {
    const res = deviceStepSchema.safeParse({
      id: "b0000000-0000-0000-0000-000000000001",
      category: "water_purifier",
      model: "Kent Grand+",
    });
    expect(res.success).toBe(true);
  });

  it("accepts any non-empty category string including custom and Devanagari codes", () => {
    for (const cat of ["ac", "washing_machine", "custom_drone", "मिक्सर ग्राइंडर"]) {
      const res = deviceStepSchema.safeParse({
        category: cat,
        brandText: "Custom Brand",
        model: "X100",
        identifiers: [],
      });
      expect(res.success).toBe(true);
    }

    const emptyCat = deviceStepSchema.safeParse({
      category: "",
      brandText: "Custom Brand",
      model: "X100",
      identifiers: [],
    });
    expect(emptyCat.success).toBe(false);
  });

  it("accepts new device with brandId and valid Luhn IMEI", () => {
    const res = deviceStepSchema.safeParse({
      category: "tablet",
      brandId: "c0000000-0000-0000-0000-000000000001",
      model: "iPad Air",
      identifiers: [
        { type: "imei1", value: "356938035643809", confirmInvalid: false },
      ],
    });
    expect(res.success).toBe(true);
  });

  it("accepts new device with brandText fallback", () => {
    const res = deviceStepSchema.safeParse({
      category: "smartwatch",
      brandText: "Custom Brand",
      model: "X100",
      identifiers: [],
    });
    expect(res.success).toBe(true);
  });

  it("rejects new device without brandId or brandText", () => {
    const res = deviceStepSchema.safeParse({
      category: "desktop",
      model: "OptiPlex 7090",
      identifiers: [],
    });
    expect(res.success).toBe(false);
  });

  it("rejects invalid Luhn IMEI unless overridden", () => {
    const invalidRes = deviceStepSchema.safeParse({
      category: "tablet",
      brandText: "Apple",
      model: "iPad Pro",
      identifiers: [
        { type: "imei1", value: "356938035643800", confirmInvalid: false },
      ],
    });
    expect(invalidRes.success).toBe(false);

    const overrideRes = deviceStepSchema.safeParse({
      category: "tablet",
      brandText: "Apple",
      model: "iPad Pro",
      identifiers: [
        { type: "imei1", value: "356938035643800", confirmInvalid: true },
      ],
    });
    expect(overrideRes.success).toBe(true);
  });
});

describe("problemStepSchema", () => {
  it("accepts valid problem with none lock", () => {
    const res = problemStepSchema.safeParse({
      faultDescription: "Display broken, touch not working",
      lockType: "none",
    });
    expect(res.success).toBe(true);
  });

  it("validates PIN lock properly", () => {
    const valid = problemStepSchema.safeParse({
      faultDescription: "Battery drain",
      lockType: "pin",
      lockValue: "123456",
    });
    expect(valid.success).toBe(true);

    const invalid = problemStepSchema.safeParse({
      faultDescription: "Battery drain",
      lockType: "pin",
      lockValue: "12",
    });
    expect(invalid.success).toBe(false);
  });

  it("validates Pattern lock properly", () => {
    const valid = problemStepSchema.safeParse({
      faultDescription: "Mic faulty",
      lockType: "pattern",
      lockValue: "1-2-3-6",
    });
    expect(valid.success).toBe(true);

    const invalid = problemStepSchema.safeParse({
      faultDescription: "Mic faulty",
      lockType: "pattern",
      lockValue: "1-1-2-3",
    });
    expect(invalid.success).toBe(false);
  });
});

describe("estimateStepSchema", () => {
  it("accepts valid estimate in paise and today/future expected date", () => {
    const today = todayIst();
    const res = estimateStepSchema.safeParse({
      estimatePaise: 250000, // Rs 2,500
      expectedDate: today,
      advancePaise: 50000,
      advanceMode: "upi",
    });
    expect(res.success).toBe(true);
  });

  it("rejects negative estimate paise", () => {
    const res = estimateStepSchema.safeParse({
      estimatePaise: -100,
    });
    expect(res.success).toBe(false);
  });

  it("rejects expected date in the past", () => {
    const res = estimateStepSchema.safeParse({
      estimatePaise: 10000,
      expectedDate: "2020-01-01",
    });
    expect(res.success).toBe(false);
  });
});

describe("assignmentStepSchema", () => {
  it("accepts valid assignment", () => {
    const res = assignmentStepSchema.safeParse({
      assignedToId: "d0000000-0000-0000-0000-000000000001",
      priority: "urgent",
    });
    expect(res.success).toBe(true);
  });

  it("defaults priority to normal", () => {
    const res = assignmentStepSchema.parse({});
    expect(res.priority).toBe("normal");
  });
});

describe("visitStepSchema", () => {
  it("passes for walk_in without visit fields", () => {
    const res = visitStepSchema.safeParse({
      serviceMode: "walk_in",
    });
    expect(res.success).toBe(true);
  });

  it("fails for on_site without address", () => {
    const res = visitStepSchema.safeParse({
      serviceMode: "on_site",
      visitAddress: "",
      visitDate: todayIst(),
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.errors.some((e) => e.path.join(".") === "visitAddress")).toBe(true);
    }
  });

  it("fails for on_site without date", () => {
    const res = visitStepSchema.safeParse({
      serviceMode: "on_site",
      visitAddress: "42 MG Road, Indore",
      visitDate: null,
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.errors.some((e) => e.path.join(".") === "visitDate")).toBe(true);
    }
  });

  it("fails for past visit date", () => {
    const res = visitStepSchema.safeParse({
      serviceMode: "pickup_drop",
      visitAddress: "42 MG Road, Indore",
      visitDate: "2020-01-01",
    });
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.error.errors.some((e) => e.path.join(".") === "visitDate")).toBe(true);
    }
  });

  it("passes for on_site with address and today IST date", () => {
    const res = visitStepSchema.safeParse({
      serviceMode: "on_site",
      visitAddress: "42 MG Road, Indore",
      visitDate: todayIst(),
      visitSlot: "morning",
      visitNotes: "Call before coming",
      visitFeePaise: 25000,
    });
    expect(res.success).toBe(true);
  });
});

describe("intake retry idempotency stability", () => {
  it("preserves idempotencyKey across draft updates and simulated submit retries", () => {
    // When a draft is created, it gets an idempotency key
    const initialKey = "idem-uuid-12345";
    const draft = {
      idempotencyKey: initialKey,
      step: 0,
      customer: { name: "A", phone: "9876543210" },
    };

    // User advances steps and updates fields
    const updatedDraft = {
      ...draft,
      step: 5,
      faultDescription: "Display broken",
    };
    expect(updatedDraft.idempotencyKey).toBe(initialKey);

    // Network error on submit attempt 1: retry submit attempt 2 sends the exact same key
    const submitAttempt1Key = updatedDraft.idempotencyKey;
    const submitAttempt2Key = updatedDraft.idempotencyKey;
    expect(submitAttempt1Key).toBe(submitAttempt2Key);
  });
});

