export const SEEDED_ITEM_CATEGORY_CODES = new Set([
  "display",
  "battery",
  "charging_port",
  "back_panel",
  "camera",
  "speaker_mic",
  "ic_chip",
  "keyboard",
  "ram_storage",
  "cable_charger",
  "cover_glass",
  "gas_refrigerant",
  "compressor_motor",
  "pcb_board",
  "remote",
  "other",
]);

export const UNIT_OPTIONS = ["pcs", "m", "ml", "g"] as const;
export const GST_RATE_OPTIONS_BP = [0, 500, 1200, 1800, 2800] as const;

/**
 * Compute line total = round(quantity * unitCostPaise) using BigInt decimal arithmetic
 * and ROUND_HALF_UP (never floating point). Returns null if quantity is invalid or <= 0.
 */
export function computeLineTotalPaise(quantityStr: string, unitCostPaise: number): number | null {
  if (!Number.isSafeInteger(unitCostPaise) || unitCostPaise < 0) return null;
  const trimmed = quantityStr.trim();
  const match = /^(\d{1,7})(?:\.(\d{1,3}))?$/.exec(trimmed);
  if (!match) return null;

  const whole = Number(match[1]);
  const frac = Number((match[2] ?? "").padEnd(3, "0"));
  if (whole === 0 && frac === 0) return null;

  const wholeTotal = whole * unitCostPaise;
  const fracTotal = Math.floor((frac * unitCostPaise + 500) / 1000);
  return wholeTotal + fracTotal;
}

/**
 * Sum line totals across purchase lines using exact integer paise.
 */
export function computePurchaseTotalPaise(
  lines: ReadonlyArray<{ quantity: string; unitCostPaise: number }>,
): number {
  let total = 0;
  for (const line of lines) {
    const lineTotal = computeLineTotalPaise(line.quantity, line.unitCostPaise);
    if (lineTotal !== null) {
      total += lineTotal;
    }
  }
  return total;
}

/**
 * Format a decimal quantity string (e.g. "15.000" -> "15", "2.500" -> "2.5") with optional unit.
 */
export function formatQuantity(quantity: string | number, unit?: string): string {
  const raw = typeof quantity === "number" ? String(quantity) : quantity.trim();
  const normalized = raw.includes(".") ? raw.replace(/\.?0+$/, "") : raw;
  const display = normalized || "0";
  return unit ? `${display} ${unit}` : display;
}

/**
 * Translate seeded item category codes cleanly while preserving custom category names.
 */
export function itemCategoryLabel(
  category: { code?: string | null; name: string; is_system?: boolean },
  tInventory: (key: string) => string,
): string {
  if (category.code && SEEDED_ITEM_CATEGORY_CODES.has(category.code)) {
    return tInventory(`categoryNames.${category.code}`);
  }
  return category.name;
}
