import type { LowStockItem } from "./api";
import { formatQuantity } from "./utils";
import { normalizeLocale } from "@/features/messages/whatsapp";

export type ReorderSupplierGroup = {
  key: string;
  supplierId: string | null;
  supplierName: string | null;
  supplierPhone: string;
  items: LowStockItem[];
};

/**
 * Group low-stock items by their last supplier (from latest `in` movement).
 * Items without a last supplier are placed in a final unassigned group.
 */
export function groupLowStockBySupplier(items: ReadonlyArray<LowStockItem>): ReorderSupplierGroup[] {
  const byKey = new Map<string, ReorderSupplierGroup>();
  const groups: ReorderSupplierGroup[] = [];

  for (const item of items) {
    const key = item.last_supplier_id ?? "__unassigned__";
    let group = byKey.get(key);
    if (!group) {
      group = {
        key,
        supplierId: item.last_supplier_id,
        supplierName: item.last_supplier_name,
        supplierPhone: item.last_supplier_phone || "",
        items: [],
      };
      byKey.set(key, group);
      groups.push(group);
    }
    group.items.push(item);
  }

  groups.sort((a, b) => {
    if (a.supplierId === null && b.supplierId !== null) return 1;
    if (a.supplierId !== null && b.supplierId === null) return -1;
    return (a.supplierName || "").localeCompare(b.supplierName || "");
  });

  return groups;
}

/**
 * Build a WhatsApp/shareable reorder message for a supplier group.
 * Lists each part with its suggested order quantity and unit.
 */
export function buildReorderListText(
  group: ReorderSupplierGroup,
  shopName?: string | null,
  localeInput?: string | null,
): string {
  const locale = normalizeLocale(localeInput);
  const shop = (shopName || "").trim();
  const supplier = (group.supplierName || "").trim();

  let header: string;
  if (locale === "hi") {
    const greeting = supplier ? `नमस्ते ${supplier},` : "नमस्ते,";
    const fromPart = shop ? `${shop} के लिए ` : "";
    header = `${greeting} कृपया ${fromPart}इन पार्ट्स का ऑर्डर नोट करें:`;
  } else if (locale === "hi-Latn") {
    const greeting = supplier ? `Namaste ${supplier},` : "Namaste,";
    const fromPart = shop ? `${shop} ke liye ` : "";
    header = `${greeting} kripya ${fromPart}in parts ka reorder note karein:`;
  } else {
    const greeting = supplier ? `Hello ${supplier},` : "Hello,";
    const fromPart = shop ? ` from ${shop}` : "";
    header = `${greeting} please arrange the following reorder${fromPart}:`;
  }

  const lines = group.items.map((item, idx) => {
    const qtyText = formatQuantity(item.suggested_order_qty, item.unit);
    const meta = [item.brand, item.sku].filter(Boolean).join(" · ");
    const label = meta ? `${item.name} (${meta})` : item.name;
    return `${idx + 1}. ${label} — ${qtyText}`;
  });

  const footer =
    locale === "hi"
      ? "कृपया उपलब्धता और रेट कन्फर्म करें।"
      : locale === "hi-Latn"
      ? "Kripya availability aur rate confirm karein."
      : "Please confirm availability and prices.";

  return [header, "", ...lines, "", footer].join("\n");
}
