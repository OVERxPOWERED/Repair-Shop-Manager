import type { PaymentMode } from "@/features/billing/api";

export type PosSaleKind = "counter" | "quick";

export type PosCartLine = {
  id: string;
  itemId: string | null;
  itemUnit?: string | null;
  qtyOnHand?: string | null;
  isService?: boolean;
  description: string;
  quantity: string; // Decimal string up to 3 decimals
  unitPricePaise: number;
  discountPaise: number;
  taxRateBp: number;
  hsnSac: string;
};

export type PosTaxShopConfig = {
  gstEnabled: boolean;
  registrationType?: "regular" | "composition" | "unregistered";
  roundOffEnabled: boolean;
  stateCode?: string;
  customerGstin?: string;
  placeOfSupplyState?: string;
};

export type PosLineComputed = {
  grossPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  lineTotalPaise: number;
};

export type PosCartTotals = {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  chargeTax: boolean;
  invoiceKind: "simple_bill" | "bill_of_supply" | "tax_invoice";
};

export type SplitPaymentEntry = {
  id: string;
  mode: PaymentMode;
  amountPaise: number;
  reference: string;
};

/**
 * Integer division rounded half away from zero (matches backend/apps/core/money.py).
 */
export function roundHalfUpDiv(numerator: number, denominator: number): number {
  if (denominator <= 0) {
    throw new Error("denominator must be positive");
  }
  const absNum = Math.abs(numerator);
  const q = Math.floor(absNum / denominator);
  const r = absNum % denominator;
  const rounded = r * 2 >= denominator ? q + 1 : q;
  return numerator >= 0 ? rounded : -rounded;
}

/**
 * Parse a decimal string (up to 3 decimal places) into integer thousandths (millis).
 * Returns 0 for invalid or non-positive values.
 */
export function parseDecimalMillis(raw: string): number {
  const s = (raw || "").trim();
  const m = /^(\d{1,7})(?:\.(\d{0,3}))?$/.exec(s);
  if (!m) return 0;
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(3, "0"));
  return whole * 1000 + frac;
}

/**
 * Format integer thousandths back to a clean decimal string (e.g. 2000 -> "2", 1250 -> "1.25").
 */
export function formatDecimalMillis(millis: number): string {
  const clamped = Math.max(0, Math.round(millis));
  const whole = Math.floor(clamped / 1000);
  const frac = clamped % 1000;
  if (frac === 0) return String(whole);
  const fracStr = String(frac).padStart(3, "0").replace(/0+$/, "");
  return `${whole}.${fracStr}`;
}

/**
 * Multiply integer unit paise by a decimal quantity string (up to 3 decimals) with ROUND_HALF_UP.
 */
export function mulQtyPaise(unitPaise: number, qtyStr: string): number {
  const millis = parseDecimalMillis(qtyStr);
  if (millis <= 0 || unitPaise === 0) return 0;
  return roundHalfUpDiv(unitPaise * millis, 1000);
}

export function invoiceKindForShop(config: PosTaxShopConfig): "simple_bill" | "bill_of_supply" | "tax_invoice" {
  if (!config.gstEnabled || (config.registrationType ?? "unregistered") === "unregistered") {
    return "simple_bill";
  }
  if (config.registrationType === "composition") {
    return "bill_of_supply";
  }
  return "tax_invoice";
}

export function isIntraStateShop(config: PosTaxShopConfig): boolean {
  const shopState = config.stateCode || "";
  const gstin = (config.customerGstin || "").trim();
  const pos = gstin.length >= 2 ? gstin.slice(0, 2) : config.placeOfSupplyState || shopState;
  return Boolean(pos && shopState && pos === shopState);
}

export function computeCartLine(
  line: Pick<PosCartLine, "quantity" | "unitPricePaise" | "discountPaise" | "taxRateBp">,
  options: { chargeTax: boolean; intraState: boolean },
): PosLineComputed {
  const grossPaise = mulQtyPaise(line.unitPricePaise, line.quantity);
  const clampedDiscount = Math.min(Math.max(0, line.discountPaise), grossPaise);
  const taxablePaise = grossPaise - clampedDiscount;

  if (!options.chargeTax || line.taxRateBp <= 0) {
    return {
      grossPaise,
      taxablePaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      lineTotalPaise: taxablePaise,
    };
  }

  if (options.intraState) {
    const cgstPaise = roundHalfUpDiv(taxablePaise * line.taxRateBp, 20000);
    const sgstPaise = cgstPaise;
    return {
      grossPaise,
      taxablePaise,
      cgstPaise,
      sgstPaise,
      igstPaise: 0,
      lineTotalPaise: taxablePaise + cgstPaise + sgstPaise,
    };
  }

  const igstPaise = roundHalfUpDiv(taxablePaise * line.taxRateBp, 10000);
  return {
    grossPaise,
    taxablePaise,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise,
    lineTotalPaise: taxablePaise + igstPaise,
  };
}

export function computeCartTotals(lines: PosCartLine[], config: PosTaxShopConfig): PosCartTotals {
  const invoiceKind = invoiceKindForShop(config);
  const chargeTax = invoiceKind === "tax_invoice";
  const intraState = isIntraStateShop(config);

  let subtotalPaise = 0;
  let discountPaise = 0;
  let taxablePaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;
  let igstPaise = 0;

  for (const line of lines) {
    const computed = computeCartLine(line, { chargeTax, intraState });
    subtotalPaise += computed.grossPaise;
    discountPaise += Math.min(Math.max(0, line.discountPaise), computed.grossPaise);
    taxablePaise += computed.taxablePaise;
    cgstPaise += computed.cgstPaise;
    sgstPaise += computed.sgstPaise;
    igstPaise += computed.igstPaise;
  }

  const preRound = taxablePaise + cgstPaise + sgstPaise + igstPaise;
  const roundOffPaise = config.roundOffEnabled ? roundHalfUpDiv(preRound, 100) * 100 - preRound : 0;
  const totalPaise = preRound + roundOffPaise;

  return {
    subtotalPaise,
    discountPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    roundOffPaise,
    totalPaise,
    chargeTax,
    invoiceKind,
  };
}

export function computeSplitPaymentSummary(
  totalPaise: number,
  payments: ReadonlyArray<Pick<SplitPaymentEntry, "amountPaise">>,
) {
  const paidPaise = payments.reduce((sum, p) => sum + Math.max(0, p.amountPaise || 0), 0);
  const remainingPaise = totalPaise - paidPaise;
  return {
    paidPaise,
    remainingPaise,
    isOverpaid: paidPaise > totalPaise,
    isShort: paidPaise < totalPaise,
  };
}

export type ItemCandidate = {
  id: string;
  name: string;
  price_paise: number;
  tax_rate_bp: number;
  hsn_sac: string;
  unit: string;
  qty_on_hand: string;
  is_service?: boolean;
};

/**
 * Pure cart update helper: if itemId is already in cart, increments its quantity by 1;
 * otherwise appends a new line with quantity "1".
 */
export function addOrIncrementCartLine(
  lines: PosCartLine[],
  item: ItemCandidate,
  newLineId: string,
): PosCartLine[] {
  const idx = lines.findIndex((l) => l.itemId === item.id);
  if (idx >= 0) {
    return lines.map((line, i) => {
      if (i !== idx) return line;
      const currentMillis = parseDecimalMillis(line.quantity);
      const nextMillis = currentMillis + 1000;
      return {
        ...line,
        qtyOnHand: item.qty_on_hand,
        quantity: formatDecimalMillis(nextMillis),
      };
    });
  }

  return [
    ...lines,
    {
      id: newLineId,
      itemId: item.id,
      itemUnit: item.unit,
      qtyOnHand: item.qty_on_hand,
      isService: Boolean(item.is_service),
      description: item.name,
      quantity: "1",
      unitPricePaise: item.price_paise,
      discountPaise: 0,
      taxRateBp: item.tax_rate_bp,
      hsnSac: item.hsn_sac || "",
    },
  ];
}

export function computeReturnLineValue(
  lineTotalPaise: number,
  soldQtyStr: string,
  returnQtyStr: string,
): number {
  const soldMillis = parseDecimalMillis(soldQtyStr);
  const retMillis = parseDecimalMillis(returnQtyStr);
  if (soldMillis <= 0 || retMillis <= 0) return 0;
  if (retMillis >= soldMillis) return lineTotalPaise;
  return roundHalfUpDiv(lineTotalPaise * retMillis, soldMillis);
}

export function computeReturnRefundPreview(options: {
  totalPaise: number;
  priorReturnedPaise: number;
  netPaidPaise: number;
  thisReturnValuePaise: number;
}) {
  const totalReturnedAfter = options.priorReturnedPaise + options.thisReturnValuePaise;
  const remainingBillable = Math.max(0, options.totalPaise - totalReturnedAfter);
  const computedRefundPaise = Math.max(0, options.netPaidPaise - remainingBillable);
  const udhaarReductionPaise = Math.max(0, options.thisReturnValuePaise - computedRefundPaise);
  return {
    returnedValuePaise: options.thisReturnValuePaise,
    computedRefundPaise,
    udhaarReductionPaise,
  };
}
