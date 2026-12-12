"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowDownToLine,
  Package,
  Plus,
  Search,
  Truck,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { formatPaise } from "@/lib/format/money";
import {
  lookupItemByBarcode,
  useItemCategories,
  useItems,
} from "@/features/inventory/api";
import { BarcodeScanButton } from "@/features/inventory/BarcodeScanButton";
import { ItemFormSheet } from "@/features/inventory/ItemFormSheet";
import { formatQuantity, itemCategoryLabel } from "@/features/inventory/utils";

export default function InventoryPage() {
  const router = useRouter();
  const t = useTranslations("inventory");
  const canView = usePermission("inventory.view");
  const canEdit = usePermission("inventory.edit");

  const [search, setSearch] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [addSheetOpen, setAddSheetOpen] = useState(false);

  const { data: categories = [] } = useItemCategories({ activeOnly: true, enabled: canView });
  const itemsQuery = useItems({
    q: search,
    category: selectedCategory,
    lowStock: lowStockOnly,
    enabled: canView,
  });

  if (!canView) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  const handleBarcodeScan = async (code: string) => {
    try {
      const match = await lookupItemByBarcode(code);
      if (match) {
        router.push(`/inventory/detail/?id=${match.id}`);
        return;
      }
      setSearch(code);
      toast.info(t("barcodeNotFoundFiltered"));
    } catch {
      setSearch(code);
    }
  };

  const items = itemsQuery.data?.items ?? [];

  return (
    <div className="flex-1 px-4 py-4 space-y-4">
      {/* Header & Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-neutral-950 truncate">{t("title")}</h1>
          <p className="text-xs text-neutral-500 truncate">{t("subtitle")}</p>
        </div>
        {canEdit && (
          <Button
            type="button"
            size="sm"
            onClick={() => setAddSheetOpen(true)}
            className="gap-1.5 shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>{t("addPart")}</span>
          </Button>
        )}
      </div>

      {/* Quick Nav Links: Stock in & Suppliers */}
      <div className="grid grid-cols-2 gap-2">
        {canEdit ? (
          <Link
            href="/inventory/stock-in/"
            className="flex items-center gap-2.5 p-3 rounded-2xl bg-white border border-neutral-200/80 shadow-sm hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
          >
            <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <ArrowDownToLine className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-bold text-neutral-900 truncate">{t("stockIn")}</p>
              <p className="text-[11px] text-neutral-500 truncate">{t("stockInShort")}</p>
            </div>
          </Link>
        ) : (
          <div className="p-3 rounded-2xl bg-neutral-100/70 border border-neutral-200/60 text-xs text-neutral-500 flex items-center">
            {t("viewOnlyHint")}
          </div>
        )}
        <Link
          href="/inventory/suppliers/"
          className="flex items-center gap-2.5 p-3 rounded-2xl bg-white border border-neutral-200/80 shadow-sm hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
        >
          <div className="w-8 h-8 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
            <Truck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-neutral-900 truncate">{t("suppliers")}</p>
            <p className="text-[11px] text-neutral-500 truncate">{t("suppliersShort")}</p>
          </div>
        </Link>
      </div>

      {/* Search + Scan Barcode */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="h-10 pl-9 pr-8 rounded-xl bg-white"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch("")}
              aria-label={t("clearSearch")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <BarcodeScanButton
          onScan={handleBarcodeScan}
          size="icon"
          className="h-10 w-10 rounded-xl bg-white"
        />
      </div>

      {/* Category & Low Stock Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        <button
          type="button"
          onClick={() => setLowStockOnly((v) => !v)}
          className={`h-8 px-3 rounded-full text-xs font-semibold border shrink-0 flex items-center gap-1 transition-colors ${
            lowStockOnly
              ? "bg-amber-600 text-white border-amber-600"
              : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
          }`}
        >
          <AlertTriangle className="w-3.5 h-3.5" />
          <span>{t("lowStock")}</span>
        </button>

        <button
          type="button"
          onClick={() => setSelectedCategory("")}
          className={`h-8 px-3 rounded-full text-xs font-semibold border shrink-0 transition-colors ${
            selectedCategory === ""
              ? "bg-neutral-900 text-white border-neutral-900"
              : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
          }`}
        >
          {t("allCategories")}
        </button>

        {categories.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setSelectedCategory(selectedCategory === cat.id ? "" : cat.id)}
            className={`h-8 px-3 rounded-full text-xs font-semibold border shrink-0 transition-colors ${
              selectedCategory === cat.id
                ? "bg-neutral-900 text-white border-neutral-900"
                : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
            }`}
          >
            {itemCategoryLabel(cat, t)}
          </button>
        ))}
      </div>

      {/* List */}
      {itemsQuery.isLoading ? (
        <ListSkeleton rows={5} />
      ) : itemsQuery.isError ? (
        <ErrorState error={itemsQuery.error} onRetry={() => itemsQuery.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={Package}
          title={t("emptyTitle")}
          body={t("emptyBody")}
          action={
            canEdit ? (
              <Button
                type="button"
                onClick={() => setAddSheetOpen(true)}
                className="rounded-xl font-bold gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {t("addFirstPart")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
          {items.map((item) => (
            <Link
              key={item.id}
              href={`/inventory/detail/?id=${item.id}`}
              className="flex items-center justify-between gap-3 p-3.5 hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <p className="text-sm font-bold text-neutral-900 truncate">{item.name}</p>
                  {item.is_low_stock && (
                    <Badge
                      variant="secondary"
                      className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-bold px-1.5 py-0"
                    >
                      {t("lowStockBadge")}
                    </Badge>
                  )}
                  {!item.is_active && (
                    <Badge
                      variant="outline"
                      className="text-neutral-500 border-neutral-300 text-[10px] font-semibold px-1.5 py-0"
                    >
                      {t("inactiveBadge")}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-neutral-500 truncate mt-0.5">
                  {[
                    item.brand,
                    item.category_code
                      ? itemCategoryLabel(
                          { code: item.category_code, name: item.category_name || item.category_code },
                          t,
                        )
                      : item.category_name,
                  ]
                    .filter(Boolean)
                    .join(" · ") || item.sku || t("partFallback")}
                </p>
              </div>

              <div className="text-right shrink-0">
                <p
                  className={`text-sm font-bold tabular-nums ${
                    item.is_low_stock ? "text-amber-700" : "text-neutral-900"
                  }`}
                >
                  {formatQuantity(item.qty_on_hand, item.unit)}
                </p>
                <p className="text-xs text-neutral-500 font-medium tabular-nums">
                  {formatPaise(item.price_paise)}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}

      <ItemFormSheet open={addSheetOpen} onOpenChange={setAddSheetOpen} />
    </div>
  );
}
