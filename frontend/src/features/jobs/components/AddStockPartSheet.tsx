"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, Check, Loader2, Package, Search, X } from "lucide-react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { usePermission } from "@/lib/auth/store";
import { formatPaise } from "@/lib/format/money";
import { errorMessage } from "@/lib/api/errors";
import { useCreateLineItem } from "@/features/billing/api";
import {
  lookupItemByBarcode,
  useItems,
  type Item,
} from "@/features/inventory/api";
import { BarcodeScanButton } from "@/features/inventory/BarcodeScanButton";
import { formatQuantity } from "@/features/inventory/utils";

export interface AddStockPartSheetProps {
  jobId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AddStockPartSheet({
  jobId,
  open,
  onOpenChange,
}: AddStockPartSheetProps) {
  const t = useTranslations("billing");
  const tInv = useTranslations("inventory");
  const tRoot = useTranslations();
  const canSeeCost = usePermission("money.see_cost_profit");

  const [search, setSearch] = useState("");
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [quantity, setQuantity] = useState("1");
  const [unitPricePaise, setUnitPricePaise] = useState(0);
  const [unitCostPaise, setUnitCostPaise] = useState(0);
  const [discountPaise, setDiscountPaise] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const itemsQuery = useItems({
    q: search,
    isActive: true,
    pageSize: 20,
    enabled: open && !selectedItem,
  });
  const createMutation = useCreateLineItem(jobId);

  useEffect(() => {
    if (open) {
      setSearch("");
      setSelectedItem(null);
      setQuantity("1");
      setUnitPricePaise(0);
      setUnitCostPaise(0);
      setDiscountPaise(0);
      setError(null);
    }
  }, [open]);

  const selectItem = (item: Item) => {
    setSelectedItem(item);
    setQuantity("1");
    setUnitPricePaise(item.price_paise);
    setUnitCostPaise(item.cost_paise ?? 0);
    setDiscountPaise(0);
    setError(null);
  };

  const handleBarcodeScan = async (code: string) => {
    try {
      const match = await lookupItemByBarcode(code);
      if (match && match.is_active) {
        selectItem(match);
        toast.success(match.name);
        return;
      }
      setSearch(code);
      toast.info(tInv("barcodeNotFoundFiltered"));
    } catch {
      setSearch(code);
    }
  };

  const numQty = parseFloat(quantity) || 0;
  const lineGross = Math.round(numQty * unitPricePaise);
  const lineTotal = Math.max(0, lineGross - discountPaise);

  const availableNum = selectedItem ? parseFloat(selectedItem.available_qty) : 0;
  const showShortageWarning = Boolean(selectedItem && numQty > 0 && numQty > availableNum);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) {
      setError(t("lineItems.selectStockPartError"));
      return;
    }
    if (numQty <= 0) {
      setError(t("validation.qtyPositive"));
      return;
    }
    if (discountPaise > lineGross) {
      setError(t("validation.discountExceedsGross"));
      return;
    }

    try {
      const created = await createMutation.mutateAsync({
        kind: "part",
        item_id: selectedItem.id,
        description: selectedItem.name,
        quantity: quantity.trim(),
        unit_price_paise: unitPricePaise,
        ...(canSeeCost ? { unit_cost_paise: unitCostPaise } : {}),
        discount_paise: discountPaise,
      });
      if (created.negative_stock_warning) {
        toast.warning(
          t("lineItems.negativeStockToast", {
            name: selectedItem.name,
            qty: formatQuantity(created.item_qty_on_hand ?? "0", selectedItem.unit),
          }),
        );
      } else {
        toast.success(t("lineItems.addedSuccess"));
      }
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(errorMessage(tRoot, err));
    }
  };

  const items = itemsQuery.data?.items ?? [];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[90vh] overflow-y-auto p-6">
        <SheetHeader className="mb-4">
          <SheetTitle className="text-base font-bold">
            {t("lineItems.addFromStockTitle")}
          </SheetTitle>
        </SheetHeader>

        {!selectedItem ? (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  id="stock-part-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={tInv("searchPartToAdd")}
                  className="h-11 pl-9 pr-8 rounded-xl"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label={tInv("clearSearch")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <BarcodeScanButton
                onScan={handleBarcodeScan}
                className="h-11 px-3 rounded-xl"
              />
            </div>

            <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y divide-neutral-100 dark:divide-neutral-800 max-h-72 overflow-y-auto">
              {itemsQuery.isLoading ? (
                <div className="p-4 text-center text-xs text-neutral-500">
                  {t("common.loading")}
                </div>
              ) : itemsQuery.isError ? (
                <div className="p-4 text-center text-xs text-rose-600">
                  {errorMessage(tRoot, itemsQuery.error)}
                </div>
              ) : items.length === 0 ? (
                <div className="p-6 text-center space-y-1">
                  <Package className="w-6 h-6 text-neutral-400 mx-auto" />
                  <p className="text-xs font-medium text-neutral-500">
                    {tInv("noMatchingParts")}
                  </p>
                </div>
              ) : (
                items.map((item) => {
                  const avail = parseFloat(item.available_qty);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectItem(item)}
                      className="w-full p-3 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100 truncate">
                          {item.name}
                        </p>
                        <p className="text-xs text-neutral-500 truncate">
                          {[
                            item.brand,
                            item.sku,
                            `${t("lineItems.availablePrefix")}: ${formatQuantity(item.available_qty, item.unit)}`,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100 tabular-nums">
                          {formatPaise(item.price_paise)}
                        </p>
                        <p
                          className={`text-[11px] font-semibold tabular-nums ${
                            avail <= 0 ? "text-amber-700" : "text-emerald-700"
                          }`}
                        >
                          {formatQuantity(item.available_qty, item.unit)}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="w-full h-11 rounded-xl"
            >
              {t("common.cancel")}
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200/80 dark:border-neutral-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100 truncate">
                    {selectedItem.name}
                  </p>
                </div>
                <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                  {t("lineItems.availablePrefix")}: {formatQuantity(selectedItem.available_qty, selectedItem.unit)}
                  {" · "}
                  {tInv("currentStock")}: {formatQuantity(selectedItem.qty_on_hand, selectedItem.unit)}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setSelectedItem(null)}
                className="text-xs h-8 px-2.5 shrink-0"
              >
                {t("lineItems.changePart")}
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="stock-part-qty" className="text-xs text-neutral-500 font-medium mb-1.5 block">
                  {t("lineItems.qtyLabel")} ({selectedItem.unit})
                </Label>
                <Input
                  id="stock-part-qty"
                  type="number"
                  step="any"
                  min="0.001"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="h-11"
                  required
                />
              </div>

              <div>
                <Label className="text-xs text-neutral-500 font-medium mb-1.5 block">
                  {t("lineItems.priceLabel")}
                </Label>
                <MoneyInput
                  id="stock-part-price"
                  value={unitPricePaise}
                  onChange={setUnitPricePaise}
                  placeholder="0.00"
                  className="h-11"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {canSeeCost ? (
                <div>
                  <Label className="text-xs text-neutral-500 font-medium mb-1.5 block">
                    {t("lineItems.costLabel")}
                  </Label>
                  <MoneyInput
                    id="stock-part-cost"
                    value={unitCostPaise}
                    onChange={setUnitCostPaise}
                    placeholder="0.00"
                    className="h-11"
                  />
                </div>
              ) : (
                <div />
              )}

              <div>
                <Label className="text-xs text-neutral-500 font-medium mb-1.5 block">
                  {t("lineItems.discountLabel")}
                </Label>
                <MoneyInput
                  id="stock-part-discount"
                  value={discountPaise}
                  onChange={setDiscountPaise}
                  placeholder="0.00"
                  className="h-11"
                />
              </div>
            </div>

            {showShortageWarning && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  {t("lineItems.negativeStockHint", {
                    available: formatQuantity(selectedItem.available_qty, selectedItem.unit),
                  })}
                </span>
              </div>
            )}

            <div className="bg-neutral-50 dark:bg-neutral-800/60 p-3 rounded-xl flex items-center justify-between text-sm">
              <span className="text-neutral-500 font-medium">{t("lineItems.lineTotalLabel")}</span>
              <span className="text-base font-bold text-neutral-900 dark:text-neutral-100 tabular-nums">
                {formatPaise(lineTotal)}
              </span>
            </div>

            {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

            <div className="pt-2 flex gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="flex-1 h-12 rounded-xl"
                disabled={createMutation.isPending}
              >
                {t("common.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={createMutation.isPending}
                className="flex-1 h-12 rounded-xl bg-neutral-900 hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-100 text-white dark:text-neutral-900 font-semibold"
              >
                {createMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  t("lineItems.addPartSubmit")
                )}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
