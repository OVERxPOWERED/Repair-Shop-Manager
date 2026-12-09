"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  History,
  Minus,
  Pencil,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  User,
  X,
  Zap,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { EmptyState, PermissionDenied } from "@/components/states";
import { useAuthStore, usePermission } from "@/lib/auth/store";
import { formatPaise } from "@/lib/format/money";
import { useCurrentShopDetails } from "@/features/billing/api";
import { lookupItemByBarcode, useItems, type Item } from "@/features/inventory/api";
import { BarcodeScanButton } from "@/features/inventory/BarcodeScanButton";
import { formatQuantity } from "@/features/inventory/utils";
import type { SaleDetail } from "@/features/pos/api";
import {
  computeCartLine,
  computeCartTotals,
  parseDecimalMillis,
  type PosSaleKind,
} from "@/features/pos/cart-maths";
import { usePosCartStore } from "@/features/pos/cart-store";
import { CustomerPickerSheet } from "@/features/pos/CustomerPickerSheet";
import { ChargeSheet } from "@/features/pos/ChargeSheet";
import { SaleSuccessSheet } from "@/features/pos/SaleSuccessSheet";

function PosPageContent() {
  const t = useTranslations("pos");
  const searchParams = useSearchParams();
  const initialModeParam = searchParams.get("mode");

  const shopId = useAuthStore((s) => s.shopId);
  const canSell = usePermission("pos.sell");
  const { data: currentShop } = useCurrentShopDetails();

  const {
    mode,
    lines,
    customer,
    note,
    ensureShop,
    setMode,
    addOrIncrementItem,
    addFreeTextLine,
    updateLine,
    stepLineQuantity,
    removeLine,
    setCustomer,
    clearCart,
  } = usePosCartStore();

  const [itemSearch, setItemSearch] = useState("");
  const [showFreeTextForm, setShowFreeTextForm] = useState(false);
  const [quickDesc, setQuickDesc] = useState("");
  const [quickAmountPaise, setQuickAmountPaise] = useState(0);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [chargeOpen, setChargeOpen] = useState(false);
  const [completedSale, setCompletedSale] = useState<SaleDetail | null>(null);

  useEffect(() => {
    ensureShop(shopId);
  }, [shopId, ensureShop]);

  useEffect(() => {
    if (initialModeParam === "quick") {
      setMode("quick");
    } else if (initialModeParam === "counter") {
      setMode("counter");
    }
  }, [initialModeParam, setMode]);

  const trackInventory = currentShop?.track_inventory ?? true;
  const effectiveMode: PosSaleKind = trackInventory ? mode : "quick";
  const checkoutKind: PosSaleKind = lines.some((ln) => Boolean(ln.itemId))
    ? "counter"
    : effectiveMode;

  const itemsQuery = useItems({
    q: itemSearch,
    isActive: true,
    pageSize: 20,
    enabled: canSell && Boolean(currentShop?.track_inventory) && effectiveMode === "counter",
  });
  const searchItems = itemsQuery.data?.items ?? [];

  if (!canSell) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  const taxConfig = {
    gstEnabled: Boolean(currentShop?.gst_enabled),
    registrationType: currentShop?.registration_type ?? "unregistered",
    roundOffEnabled: currentShop?.round_off_enabled ?? true,
    stateCode: currentShop?.state_code ?? "",
  };
  const totals = computeCartTotals(lines, taxConfig);

  const handleBarcodeScan = async (code: string) => {
    try {
      const match = await lookupItemByBarcode(code);
      if (match) {
        addOrIncrementItem(match);
        setItemSearch("");
        toast.success(t("addedItemToast", { name: match.name }));
        return;
      }
      setItemSearch(code);
      toast.info(t("barcodeNotFound"));
    } catch {
      setItemSearch(code);
    }
  };

  const handleSearchKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && itemSearch.trim()) {
      e.preventDefault();
      const exact = searchItems.find(
        (it) =>
          it.barcode.toLowerCase() === itemSearch.trim().toLowerCase() ||
          it.sku.toLowerCase() === itemSearch.trim().toLowerCase(),
      );
      if (exact) {
        addOrIncrementItem(exact);
        setItemSearch("");
        toast.success(t("addedItemToast", { name: exact.name }));
        return;
      }
      await handleBarcodeScan(itemSearch.trim());
    }
  };

  const handleAddQuickLine = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!quickDesc.trim()) {
      toast.error(t("descriptionRequiredError"));
      return;
    }
    if (quickAmountPaise <= 0) {
      toast.error(t("amountRequiredError"));
      return;
    }
    addFreeTextLine({
      description: quickDesc.trim(),
      unitPricePaise: quickAmountPaise,
      quantity: "1",
    });
    setQuickDesc("");
    setQuickAmountPaise(0);
    if (effectiveMode === "counter") {
      setShowFreeTextForm(false);
    }
  };

  const handleOpenCharge = () => {
    // If Quick Bill has pending draft values and cart is empty, add it automatically
    if (lines.length === 0 && quickDesc.trim() && quickAmountPaise > 0) {
      addFreeTextLine({
        description: quickDesc.trim(),
        unitPricePaise: quickAmountPaise,
        quantity: "1",
      });
      setQuickDesc("");
      setQuickAmountPaise(0);
    }
    setChargeOpen(true);
  };

  const canTapCharge =
    lines.length > 0 || (quickDesc.trim().length > 0 && quickAmountPaise > 0);

  const handleModeSwitch = (nextMode: PosSaleKind) => {
    setMode(nextMode);
    setShowFreeTextForm(false);
  };

  return (
    <div className="flex-1 px-4 pt-4 pb-36 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-neutral-950 truncate">
            {effectiveMode === "quick" ? t("quickBillTitle") : t("counterSaleTitle")}
          </h1>
          <p className="text-xs text-neutral-500 truncate">
            {effectiveMode === "quick" ? t("quickBillSubtitle") : t("counterSaleSubtitle")}
          </p>
        </div>
        <Link href="/pos/sales/" className="shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 px-3 rounded-xl text-xs font-semibold gap-1.5"
          >
            <History className="w-4 h-4" />
            <span>{t("salesBtn")}</span>
          </Button>
        </Link>
      </div>

      {/* Mode Switcher */}
      {trackInventory && (
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-neutral-100 border border-neutral-200/80">
          <button
            type="button"
            onClick={() => handleModeSwitch("counter")}
            className={`min-h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              effectiveMode === "counter"
                ? "bg-white text-neutral-950 shadow-sm"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>{t("modeCounterTab")}</span>
          </button>
          <button
            type="button"
            onClick={() => handleModeSwitch("quick")}
            className={`min-h-10 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
              effectiveMode === "quick"
                ? "bg-white text-neutral-950 shadow-sm"
                : "text-neutral-600 hover:text-neutral-900"
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{t("modeQuickTab")}</span>
          </button>
        </div>
      )}

      {/* Counter Sale: Barcode + Item Search */}
      {trackInventory && effectiveMode === "counter" && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                id="pos-item-search"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder={t("searchItemPlaceholder")}
                className="h-11 pl-9 pr-8 rounded-xl bg-white"
              />
              {itemSearch && (
                <button
                  type="button"
                  onClick={() => setItemSearch("")}
                  aria-label={t("clearSearch")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <BarcodeScanButton
              onScan={handleBarcodeScan}
              className="h-11 px-3 rounded-xl bg-white"
            />
          </div>

          {/* Search Picker Results */}
          {itemSearch.trim().length > 0 && (
            <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm divide-y divide-neutral-100 overflow-hidden max-h-60 overflow-y-auto">
              {itemsQuery.isLoading ? (
                <p className="p-3 text-xs text-neutral-500">{t("searchingItems")}</p>
              ) : searchItems.length === 0 ? (
                <p className="p-3 text-xs text-neutral-500">{t("noItemsMatch")}</p>
              ) : (
                searchItems.map((item: Item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      addOrIncrementItem(item);
                      setItemSearch("");
                      toast.success(t("addedItemToast", { name: item.name }));
                    }}
                    className="w-full min-h-12 px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-neutral-900 truncate">
                        {item.name}
                      </p>
                      <p className="text-[11px] text-neutral-500 truncate">
                        {t("stockOnHandHint", {
                          qty: formatQuantity(item.qty_on_hand, item.unit),
                        })}
                        {item.barcode ? ` · ${item.barcode}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-sm font-bold tabular-nums text-neutral-900">
                        {formatPaise(item.price_paise)}
                      </span>
                      <span className="w-7 h-7 rounded-lg bg-neutral-900 text-white flex items-center justify-center">
                        <Plus className="w-4 h-4" />
                      </span>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {/* Optional free-text add inside Counter Sale */}
          {!showFreeTextForm ? (
            <button
              type="button"
              onClick={() => setShowFreeTextForm(true)}
              className="text-xs font-semibold text-sky-600 hover:underline flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t("addFreeTextInCounter")}</span>
            </button>
          ) : null}
        </div>
      )}

      {/* Free-Text Line Form (always visible in Quick Bill, toggled in Counter) */}
      {(effectiveMode === "quick" || showFreeTextForm) && (
        <form
          onSubmit={handleAddQuickLine}
          className="p-3.5 rounded-2xl border border-neutral-200 bg-white shadow-sm space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold uppercase tracking-wider text-neutral-600">
              {t("addServiceOrItemHeading")}
            </p>
            {effectiveMode === "counter" && (
              <button
                type="button"
                onClick={() => setShowFreeTextForm(false)}
                className="text-xs text-neutral-400 hover:text-neutral-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <Input
            id="quick-desc"
            value={quickDesc}
            onChange={(e) => setQuickDesc(e.target.value)}
            placeholder={t("quickDescPlaceholder")}
            className="h-11 rounded-xl"
          />
          <div className="flex items-center gap-2">
            <div className="flex-1">
              <MoneyInput
                id="quick-amount"
                value={quickAmountPaise}
                onChange={setQuickAmountPaise}
                placeholder={t("quickAmountPlaceholder")}
                className="h-11"
              />
            </div>
            <Button
              id="quick-add-btn"
              type="submit"
              className="h-11 px-4 rounded-xl font-bold bg-neutral-900 text-white hover:bg-neutral-800 gap-1 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>{t("addLineBtn")}</span>
            </Button>
          </div>
        </form>
      )}

      {/* Customer Selector Bar */}
      <button
        type="button"
        onClick={() => setCustomerPickerOpen(true)}
        className="w-full min-h-12 px-3.5 py-2.5 rounded-2xl border border-neutral-200 bg-white shadow-sm flex items-center justify-between gap-2 text-left hover:bg-neutral-50 transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-neutral-100 text-neutral-700 flex items-center justify-center shrink-0">
            <User className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-neutral-500">
              {t("customerLabel")}
            </p>
            <p className="text-sm font-bold text-neutral-900 truncate">
              {customer ? customer.name : t("walkInCustomer")}
            </p>
          </div>
        </div>
        <span className="text-xs font-semibold text-sky-600 shrink-0">
          {customer ? t("changeCustomerBtn") : t("addCustomerOptionalBtn")}
        </span>
      </button>

      {/* Cart Lines */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
            {t("cartHeading", { count: lines.length })}
          </h2>
          {lines.length > 0 && (
            <button
              type="button"
              onClick={clearCart}
              className="text-xs font-semibold text-rose-600 hover:underline"
            >
              {t("clearCartBtn")}
            </button>
          )}
        </div>

        {lines.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-neutral-200 bg-white/70 p-6">
            <EmptyState
              icon={effectiveMode === "quick" ? Zap : ShoppingBag}
              title={effectiveMode === "quick" ? t("emptyQuickTitle") : t("emptyCounterTitle")}
              body={effectiveMode === "quick" ? t("emptyQuickBody") : t("emptyCounterBody")}
            />
          </div>
        ) : (
          <div className="rounded-2xl border border-neutral-200 bg-white shadow-sm divide-y divide-neutral-100 overflow-hidden">
            {lines.map((line) => {
              const computed = computeCartLine(line, {
                chargeTax: totals.chargeTax,
                intraState: true,
              });
              const isEditing = editingLineId === line.id;
              const willBeNegative =
                Boolean(line.itemId) &&
                !line.isService &&
                line.qtyOnHand !== undefined &&
                line.qtyOnHand !== null &&
                parseDecimalMillis(line.quantity) > parseDecimalMillis(line.qtyOnHand);

              return (
                <div key={line.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-bold text-neutral-900 break-words">
                          {line.description}
                        </p>
                        {willBeNegative && (
                          <Badge
                            variant="secondary"
                            className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-bold gap-0.5 px-1.5 py-0"
                          >
                            <AlertTriangle className="w-3 h-3" />
                            <span>{t("lowNegativeStockBadge")}</span>
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-neutral-500 tabular-nums mt-0.5">
                        {formatPaise(line.unitPricePaise)}
                        {line.itemUnit ? ` / ${line.itemUnit}` : ""}
                        {line.discountPaise > 0
                          ? ` · ${t("discountShort", { amount: formatPaise(line.discountPaise) })}`
                          : ""}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-sm font-extrabold tabular-nums text-neutral-950">
                        {formatPaise(computed.lineTotalPaise)}
                      </p>
                      <button
                        type="button"
                        onClick={() => setEditingLineId(isEditing ? null : line.id)}
                        className="text-[11px] font-semibold text-sky-600 inline-flex items-center gap-0.5 mt-0.5"
                      >
                        <Pencil className="w-3 h-3" />
                        <span>{isEditing ? t("doneEditBtn") : t("editPriceDiscBtn")}</span>
                      </button>
                    </div>
                  </div>

                  {/* Stepper + Delete */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => stepLineQuantity(line.id, -1)}
                        aria-label={t("decreaseQty")}
                        className="h-9 w-9 rounded-xl"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </Button>
                      <Input
                        type="text"
                        inputMode="decimal"
                        value={line.quantity}
                        onChange={(e) => {
                          const v = e.target.value.replace(/[^0-9.]/g, "");
                          updateLine(line.id, { quantity: v });
                        }}
                        onBlur={() => {
                          if (parseDecimalMillis(line.quantity) <= 0) {
                            updateLine(line.id, { quantity: "1" });
                          }
                        }}
                        aria-label={t("quantityInputLabel")}
                        className="w-16 h-9 text-center text-sm font-bold rounded-xl"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => stepLineQuantity(line.id, 1)}
                        aria-label={t("increaseQty")}
                        className="h-9 w-9 rounded-xl"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <button
                      type="button"
                      onClick={() => removeLine(line.id)}
                      aria-label={t("removeLineBtn")}
                      className="p-2 rounded-xl text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Inline Price & Discount Editor */}
                  {isEditing && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-neutral-100">
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-neutral-500">
                          {t("unitPriceLabel")}
                        </span>
                        <MoneyInput
                          value={line.unitPricePaise}
                          onChange={(val) => updateLine(line.id, { unitPricePaise: val })}
                          className="h-10 text-sm"
                        />
                      </div>
                      <div className="space-y-1">
                        <span className="text-[11px] font-semibold text-neutral-500">
                          {t("discountLabel")}
                        </span>
                        <MoneyInput
                          value={line.discountPaise}
                          onChange={(val) => updateLine(line.id, { discountPaise: val })}
                          className="h-10 text-sm"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Sticky Bottom Charge Bar */}
      <div className="fixed bottom-16 left-0 right-0 z-20 px-4 pb-2 pointer-events-none">
        <div className="max-w-lg mx-auto bg-neutral-950 text-white rounded-2xl p-3 shadow-lg flex items-center justify-between gap-3 pointer-events-auto">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] text-neutral-400">
              <span>{t("itemsCountShort", { count: lines.length })}</span>
              {totals.chargeTax && totals.cgstPaise + totals.sgstPaise + totals.igstPaise > 0 && (
                <span>
                  · {t("taxShort", { amount: formatPaise(totals.cgstPaise + totals.sgstPaise + totals.igstPaise) })}
                </span>
              )}
            </div>
            <p className="text-lg font-black tabular-nums truncate">
              {formatPaise(totals.totalPaise)}
            </p>
          </div>
          <Button
            id="pos-charge-btn"
            type="button"
            disabled={!canTapCharge}
            onClick={handleOpenCharge}
            className="h-12 px-5 rounded-xl font-bold bg-white text-neutral-950 hover:bg-neutral-100 shrink-0"
          >
            {t("chargeBtn")}
          </Button>
        </div>
      </div>

      <CustomerPickerSheet
        open={customerPickerOpen}
        onOpenChange={setCustomerPickerOpen}
        selectedCustomerId={customer?.id ?? null}
        onSelect={setCustomer}
      />

      <ChargeSheet
        open={chargeOpen}
        onOpenChange={setChargeOpen}
        kind={checkoutKind}
        lines={lines}
        totalPaise={totals.totalPaise}
        customer={customer}
        note={note}
        shop={currentShop}
        onPickCustomer={() => setCustomerPickerOpen(true)}
        onCompleted={(sale) => {
          clearCart();
          setCompletedSale(sale);
        }}
      />

      <SaleSuccessSheet
        sale={completedSale}
        shop={currentShop}
        onClose={() => setCompletedSale(null)}
      />
    </div>
  );
}

export default function PosPage() {
  return (
    <React.Suspense fallback={<div className="flex-1 p-4" />}>
      <PosPageContent />
    </React.Suspense>
  );
}
