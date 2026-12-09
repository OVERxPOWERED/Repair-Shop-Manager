import { describe, expect, it } from "vitest";

import type { LowStockItem } from "./api";
import { buildReorderListText, groupLowStockBySupplier } from "./reorder";

function makeLowStockItem(overrides: Partial<LowStockItem>): LowStockItem {
  return {
    id: "item-1",
    category_id: null,
    category_code: "battery",
    category_name: "Battery",
    sku: "BAT-1",
    name: "iPhone 13 Battery",
    brand: "Original",
    barcode: "",
    hsn_sac: "8507",
    unit: "pcs",
    cost_paise: 35000,
    price_paise: 80000,
    tax_rate_bp: 1800,
    reorder_level: "5.000",
    is_service: false,
    is_active: true,
    qty_on_hand: "2.000",
    reserved_qty: "0.000",
    available_qty: "2.000",
    is_low_stock: true,
    version: 1,
    created_at: "2026-12-09T10:00:00Z",
    updated_at: "2026-12-09T10:00:00Z",
    last_supplier_id: null,
    last_supplier_name: null,
    last_supplier_phone: "",
    suggested_order_qty: "8.000",
    ...overrides,
  };
}

describe("Low-stock reorder grouping & text builder", () => {
  it("groups items by last supplier with unassigned group last", () => {
    const items: LowStockItem[] = [
      makeLowStockItem({
        id: "1",
        name: "Glue B7000",
        last_supplier_id: null,
        last_supplier_name: null,
      }),
      makeLowStockItem({
        id: "2",
        name: "Samsung A54 Display",
        last_supplier_id: "sup-b",
        last_supplier_name: "Metro Spares",
        last_supplier_phone: "+919876500002",
        suggested_order_qty: "4.000",
      }),
      makeLowStockItem({
        id: "3",
        name: "iPhone 13 Battery",
        last_supplier_id: "sup-a",
        last_supplier_name: "Alpha Wholesale",
        last_supplier_phone: "+919876500001",
        suggested_order_qty: "8.000",
      }),
      makeLowStockItem({
        id: "4",
        name: "Charging Flex",
        last_supplier_id: "sup-a",
        last_supplier_name: "Alpha Wholesale",
        last_supplier_phone: "+919876500001",
        suggested_order_qty: "10.000",
      }),
    ];

    const groups = groupLowStockBySupplier(items);
    expect(groups.map((g) => g.supplierName)).toEqual([
      "Alpha Wholesale",
      "Metro Spares",
      null,
    ]);
    expect(groups[0].items.map((i) => i.id)).toEqual(["3", "4"]);
    expect(groups[1].items.map((i) => i.id)).toEqual(["2"]);
    expect(groups[2].items.map((i) => i.id)).toEqual(["1"]);
  });

  it("builds English reorder list text with supplier, shop, item and suggested qty", () => {
    const [group] = groupLowStockBySupplier([
      makeLowStockItem({
        id: "1",
        name: "iPhone 13 Battery",
        brand: "Original",
        sku: "BAT-IP13",
        unit: "pcs",
        suggested_order_qty: "8.000",
        last_supplier_id: "sup-1",
        last_supplier_name: "Surat Wholesale",
        last_supplier_phone: "+919876501234",
      }),
      makeLowStockItem({
        id: "2",
        name: "Shielded Cable",
        brand: "",
        sku: "",
        unit: "m",
        suggested_order_qty: "5.500",
        last_supplier_id: "sup-1",
        last_supplier_name: "Surat Wholesale",
        last_supplier_phone: "+919876501234",
      }),
    ]);

    const text = buildReorderListText(group, "Patel Mobile Care", "en");
    expect(text).toContain("Hello Surat Wholesale, please arrange the following reorder from Patel Mobile Care:");
    expect(text).toContain("1. iPhone 13 Battery (Original · BAT-IP13) — 8 pcs");
    expect(text).toContain("2. Shielded Cable — 5.5 m");
    expect(text).toContain("Please confirm availability and prices.");
  });

  it("builds Hindi and Hinglish reorder list texts", () => {
    const [group] = groupLowStockBySupplier([
      makeLowStockItem({
        name: "USB-C Port",
        brand: "",
        sku: "",
        unit: "pcs",
        suggested_order_qty: "12.000",
        last_supplier_id: "sup-1",
        last_supplier_name: "Raju Traders",
      }),
    ]);

    const hi = buildReorderListText(group, "स्टार केयर", "hi");
    expect(hi).toContain("नमस्ते Raju Traders");
    expect(hi).toContain("स्टार केयर");
    expect(hi).toContain("1. USB-C Port — 12 pcs");

    const hiLatn = buildReorderListText(group, "Star Care", "hi-Latn");
    expect(hiLatn).toContain("Namaste Raju Traders");
    expect(hiLatn).toContain("Star Care");
    expect(hiLatn).toContain("1. USB-C Port — 12 pcs");
  });
});
