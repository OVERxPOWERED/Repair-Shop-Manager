import { describe, expect, it } from "vitest";
import {
  addOrIncrementCartLine,
  computeCartTotals,
  computeReturnLineValue,
  computeReturnRefundPreview,
  computeSplitPaymentSummary,
  mulQtyPaise,
  type PosCartLine,
} from "./cart-maths";

describe("POS cart maths", () => {
  it("scan increments existing item quantity or appends new item", () => {
    const glass = {
      id: "item-1",
      name: "Tempered glass",
      price_paise: 15_000,
      tax_rate_bp: 1800,
      hsn_sac: "7007",
      unit: "pcs",
      qty_on_hand: "10.000",
    };
    const cable = {
      id: "item-2",
      name: "USB Cable",
      price_paise: 8_000,
      tax_rate_bp: 1800,
      hsn_sac: "8544",
      unit: "m",
      qty_on_hand: "5.000",
    };

    let lines: PosCartLine[] = [];
    lines = addOrIncrementCartLine(lines, glass, "line-1");
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe("1");

    // Second scan of same item increments to 2
    lines = addOrIncrementCartLine(lines, glass, "line-2");
    expect(lines).toHaveLength(1);
    expect(lines[0].quantity).toBe("2");

    // Different item appends
    lines = addOrIncrementCartLine(lines, cable, "line-3");
    expect(lines).toHaveLength(2);
    expect(lines[1].quantity).toBe("1");

    // Decimal quantity increments by 1.000 cleanly
    lines[1] = { ...lines[1], quantity: "1.250" };
    lines = addOrIncrementCartLine(lines, cable, "line-4");
    expect(lines[1].quantity).toBe("2.25");
  });

  it("computes decimal quantities with ROUND_HALF_UP integer paise", () => {
    // 1.250 m @ ₹80/m = ₹100.00
    expect(mulQtyPaise(8_000, "1.250")).toBe(10_000);
    // 0.333 @ ₹100.00 = ₹33.30
    expect(mulQtyPaise(10_000, "0.333")).toBe(3_330);
    // Half-up: 1005p * 0.500 = 502.5p -> 503p
    expect(mulQtyPaise(1005, "0.5")).toBe(503);
  });

  it("computes discounts and non-GST vs GST totals accurately", () => {
    const lines: PosCartLine[] = [
      {
        id: "l1",
        itemId: "i1",
        description: "Tempered glass",
        quantity: "2",
        unitPricePaise: 15_000, // ₹150
        discountPaise: 2_000, // -₹20 -> ₹280 taxable
        taxRateBp: 1800,
        hsnSac: "7007",
      },
      {
        id: "l2",
        itemId: null,
        description: "Speaker cleaning",
        quantity: "1",
        unitPricePaise: 10_000, // ₹100
        discountPaise: 0,
        taxRateBp: 0,
        hsnSac: "",
      },
    ];

    const nonGst = computeCartTotals(lines, {
      gstEnabled: false,
      registrationType: "unregistered",
      roundOffEnabled: true,
    });
    expect(nonGst.chargeTax).toBe(false);
    expect(nonGst.subtotalPaise).toBe(40_000);
    expect(nonGst.discountPaise).toBe(2_000);
    expect(nonGst.cgstPaise).toBe(0);
    expect(nonGst.sgstPaise).toBe(0);
    expect(nonGst.totalPaise).toBe(38_000);

    const gstIntra = computeCartTotals(lines, {
      gstEnabled: true,
      registrationType: "regular",
      roundOffEnabled: false,
      stateCode: "23",
    });
    expect(gstIntra.chargeTax).toBe(true);
    expect(gstIntra.taxablePaise).toBe(38_000);
    // 18% of ₹280 = ₹50.40 -> CGST ₹25.20 (2520p) + SGST ₹25.20 (2520p)
    expect(gstIntra.cgstPaise).toBe(2_520);
    expect(gstIntra.sgstPaise).toBe(2_520);
    expect(gstIntra.igstPaise).toBe(0);
    expect(gstIntra.totalPaise).toBe(43_040);

    const composition = computeCartTotals(lines, {
      gstEnabled: true,
      registrationType: "composition",
      roundOffEnabled: true,
    });
    expect(composition.invoiceKind).toBe("bill_of_supply");
    expect(composition.chargeTax).toBe(false);
    expect(composition.totalPaise).toBe(38_000);
  });

  it("computes split payment remainder, short, and overpaid states", () => {
    const exact = computeSplitPaymentSummary(40_000, [
      { amountPaise: 30_000 },
      { amountPaise: 10_000 },
    ]);
    expect(exact).toEqual({
      paidPaise: 40_000,
      remainingPaise: 0,
      isOverpaid: false,
      isShort: false,
    });

    const short = computeSplitPaymentSummary(40_000, [{ amountPaise: 10_000 }]);
    expect(short).toEqual({
      paidPaise: 10_000,
      remainingPaise: 30_000,
      isOverpaid: false,
      isShort: true,
    });

    const overpaid = computeSplitPaymentSummary(40_000, [
      { amountPaise: 30_000 },
      { amountPaise: 15_000 },
    ]);
    expect(overpaid).toEqual({
      paidPaise: 45_000,
      remainingPaise: -5_000,
      isOverpaid: true,
      isShort: false,
    });
  });

  it("computes return value and udhaar-first refund preview", () => {
    const val = computeReturnLineValue(30_000, "2", "1");
    expect(val).toBe(15_000);

    // Fully paid ₹400 sale, return ₹150 -> refund ₹150
    expect(
      computeReturnRefundPreview({
        totalPaise: 40_000,
        priorReturnedPaise: 0,
        netPaidPaise: 40_000,
        thisReturnValuePaise: 15_000,
      }),
    ).toEqual({
      returnedValuePaise: 15_000,
      computedRefundPaise: 15_000,
      udhaarReductionPaise: 0,
    });

    // Udhaar ₹400 sale (paid ₹100), return ₹300 -> ₹0 refund, ₹300 udhaar reduced
    expect(
      computeReturnRefundPreview({
        totalPaise: 40_000,
        priorReturnedPaise: 0,
        netPaidPaise: 10_000,
        thisReturnValuePaise: 30_000,
      }),
    ).toEqual({
      returnedValuePaise: 30_000,
      computedRefundPaise: 0,
      udhaarReductionPaise: 30_000,
    });
  });
});
