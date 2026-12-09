"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Loader2,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { PermissionDenied } from "@/components/states";
import type { PaymentMode } from "@/features/billing/api";
import { usePermission } from "@/lib/auth/store";
import { todayIst } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import { errorMessage } from "@/lib/api/errors";
import {
  lookupItemByBarcode,
  useCreateStockPurchase,
  useItems,
  useSuppliers,
  type Item,
  type Supplier,
} from "@/features/inventory/api";
import { BarcodeScanButton } from "@/features/inventory/BarcodeScanButton";
import { SupplierFormSheet } from "@/features/inventory/SupplierFormSheet";
import {
  computeLineTotalPaise,
  computePurchaseTotalPaise,
  formatQuantity,
} from "@/features/inventory/utils";

const PAYMENT_MODES: PaymentMode[] = ["cash", "upi", "card", "bank"];

type DraftLine = {
  item: Item;
  quantity: string;
  unitCostPaise: number;
};

export default function StockInPage() {
  const router = useRouter();
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tKhata = useTranslations("khata");
  const tRoot = useTranslations();

  const canEdit = usePermission("inventory.edit");

  const [supplierSearch, setSupplierSearch] = useState("");
  const [selectedSupplierId, setSelectedSupplierId] = useState<string>("");
  const [supplierSheetOpen, setSupplierSheetOpen] = useState(false);

  const [billNo, setBillNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayIst());
  const [note, setNote] = useState("");

  const [itemSearch, setItemSearch] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);

  const [amountPaidPaise, setAmountPaidPaise] = useState(0);
  const [paidEditedManually, setPaidEditedManually] = useState(false);
  const [paidVia, setPaidVia] = useState<PaymentMode>("cash");
  const [error, setError] = useState<string | null>(null);

  const suppliersQuery = useSuppliers({ q: supplierSearch, enabled: canEdit });
  const itemsQuery = useItems({
    q: itemSearch,
    isActive: true,
    pageSize: 20,
    enabled: canEdit && itemSearch.trim().length > 0,
  });
  const createPurchaseMutation = useCreateStockPurchase();

  const totalPaise = useMemo(() => computePurchaseTotalPaise(lines), [lines]);
  const isOverpaid = lines.length > 0 && amountPaidPaise > totalPaise;

  // Default paid amount = full total unless user manually changed it
  useEffect(() => {
    if (!paidEditedManually) {
      setAmountPaidPaise(totalPaise);
    }
  }, [totalPaise, paidEditedManually]);

  if (!canEdit) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  const suppliers = suppliersQuery.data?.items ?? [];
  const searchResults = itemsQuery.data?.items ?? [];

  const addItemLine = (item: Item) => {
    setLines((prev) => {
      const existingIdx = prev.findIndex((l) => l.item.id === item.id);
      if (existingIdx >= 0) {
        return prev.map((l, idx) =>
          idx === existingIdx
            ? { ...l, quantity: String(Number(l.quantity || 0) + 1) }
            : l,
        );
      }
      return [
        ...prev,
        {
          item,
          quantity: "1",
          unitCostPaise: item.cost_paise ?? 0,
        },
      ];
    });
    setItemSearch("");
  };

  const handleBarcodeScan = async (code: string) => {
    try {
      const match = await lookupItemByBarcode(code);
      if (match) {
        addItemLine(match);
        toast.success(match.name);
        return;
      }
      setItemSearch(code);
      toast.info(t("barcodeNotFoundFiltered"));
    } catch {
      setItemSearch(code);
    }
  };

  const handleSupplierCreated = (supplier: Supplier) => {
    setSelectedSupplierId(supplier.id);
    setSupplierSearch("");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (lines.length === 0) {
      setError(t("addAtLeastOnePart"));
      return;
    }

    const payloadLines: Array<{ item_id: string; quantity: string; unit_cost_paise: number }> = [];
    for (const line of lines) {
      const lineTotal = computeLineTotalPaise(line.quantity, line.unitCostPaise);
      if (lineTotal === null) {
        setError(t("invalidLineQuantity", { name: line.item.name }));
        return;
      }
      payloadLines.push({
        item_id: line.item.id,
        quantity: line.quantity.trim(),
        unit_cost_paise: line.unitCostPaise,
      });
    }

    if (amountPaidPaise > totalPaise) {
      setError(t("paidExceedsTotal"));
      return;
    }

    try {
      await createPurchaseMutation.mutateAsync({
        supplier_id: selectedSupplierId || null,
        bill_no: billNo.trim(),
        purchase_date: purchaseDate,
        amount_paid_paise: amountPaidPaise,
        paid_via: paidVia,
        note: note.trim(),
        lines: payloadLines,
      });
      toast.success(t("stockInSaved"));
      router.push("/inventory/");
    } catch (err) {
      setError(errorMessage(tRoot, err));
    }
  };

  return (
    <div className="flex-1 px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => router.push("/inventory/")}
          aria-label={tCommon("back")}
          className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-700 hover:bg-neutral-200 shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-neutral-950 truncate">{t("stockIn")}</h1>
          <p className="text-xs text-neutral-500 truncate">{t("stockInSubtitle")}</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}

        {/* Supplier & Bill Details */}
        <div className="bg-white rounded-2xl p-4 border border-neutral-200/80 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="stockin-supplier" className="text-xs font-semibold text-neutral-700">
              {t("supplier")}
            </Label>
            <button
              type="button"
              onClick={() => setSupplierSheetOpen(true)}
              className="text-xs font-bold text-sky-700 hover:text-sky-800 flex items-center gap-1"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {t("newSupplier")}
            </button>
          </div>

          <Input
            value={supplierSearch}
            onChange={(e) => setSupplierSearch(e.target.value)}
            placeholder={t("searchSupplierPlaceholder")}
            className="h-10 rounded-xl text-xs"
          />

          <select
            id="stockin-supplier"
            value={selectedSupplierId}
            onChange={(e) => setSelectedSupplierId(e.target.value)}
            className="w-full h-11 rounded-xl border border-neutral-200 bg-white px-3 text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-900"
          >
            <option value="">{t("noSupplierWalkin")}</option>
            {suppliers.map((sup) => (
              <option key={sup.id} value={sup.id}>
                {sup.name}
                {sup.phone ? ` (${sup.phone})` : ""}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="stockin-billno" className="text-xs font-semibold text-neutral-700">
                {t("billNo")}
              </Label>
              <Input
                id="stockin-billno"
                value={billNo}
                onChange={(e) => setBillNo(e.target.value)}
                placeholder="INV-001"
                className="h-10 rounded-xl text-sm"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="stockin-date" className="text-xs font-semibold text-neutral-700">
                {t("purchaseDate")}
              </Label>
              <Input
                id="stockin-date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                className="h-10 rounded-xl text-sm"
              />
            </div>
          </div>
        </div>

        {/* Add Parts Search / Scan */}
        <div className="bg-white rounded-2xl p-4 border border-neutral-200/80 shadow-sm space-y-3">
          <Label htmlFor="stockin-item-search" className="text-xs font-semibold text-neutral-700">
            {t("addPartsToPurchase")}
          </Label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                id="stockin-item-search"
                value={itemSearch}
                onChange={(e) => setItemSearch(e.target.value)}
                placeholder={t("searchPartToAdd")}
                className="h-11 pl-9 rounded-xl"
              />
            </div>
            <BarcodeScanButton
              onScan={handleBarcodeScan}
              className="h-11 px-3 rounded-xl"
            />
          </div>

          {itemSearch.trim().length > 0 && (
            <div className="border border-neutral-200 rounded-xl divide-y divide-neutral-100 max-h-48 overflow-y-auto">
              {itemsQuery.isLoading ? (
                <div className="p-3 text-xs text-neutral-500">{tCommon("loading")}</div>
              ) : searchResults.length === 0 ? (
                <div className="p-3 text-xs text-neutral-500">{t("noMatchingParts")}</div>
              ) : (
                searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => addItemLine(item)}
                    className="w-full flex items-center justify-between p-2.5 text-left hover:bg-neutral-50"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="text-xs font-bold text-neutral-900 truncate">{item.name}</p>
                      <p className="text-[11px] text-neutral-500 truncate">
                        {formatQuantity(item.qty_on_hand, item.unit)}
                        {item.brand ? ` · ${item.brand}` : ""}
                      </p>
                    </div>
                    <Plus className="w-4 h-4 text-neutral-700 shrink-0" />
                  </button>
                ))
              )}
            </div>
          )}

          {/* Purchase Lines */}
          {lines.length > 0 && (
            <div className="space-y-3 pt-2">
              {lines.map((line, index) => {
                const lineTotal = computeLineTotalPaise(line.quantity, line.unitCostPaise);
                return (
                  <div
                    key={line.item.id}
                    className="p-3 rounded-xl bg-neutral-50 border border-neutral-200/80 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-neutral-900 truncate">
                        {line.item.name}
                      </p>
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== index))}
                        aria-label={tCommon("delete")}
                        className="text-neutral-400 hover:text-rose-600 shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="space-y-1">
                        <Label
                          htmlFor={`line-qty-${index}`}
                          className="text-[11px] font-semibold text-neutral-600"
                        >
                          {t("qty")} ({line.item.unit})
                        </Label>
                        <Input
                          id={`line-qty-${index}`}
                          type="text"
                          inputMode="decimal"
                          value={line.quantity}
                          onChange={(e) => {
                            const val = e.target.value.replace(/[^0-9.]/g, "");
                            setLines((prev) =>
                              prev.map((l, i) => (i === index ? { ...l, quantity: val } : l)),
                            );
                          }}
                          className="h-10 rounded-xl bg-white text-sm font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label
                          htmlFor={`line-cost-${index}`}
                          className="text-[11px] font-semibold text-neutral-600"
                        >
                          {t("unitCost")}
                        </Label>
                        <MoneyInput
                          id={`line-cost-${index}`}
                          value={line.unitCostPaise}
                          onChange={(val) => {
                            setLines((prev) =>
                              prev.map((l, i) =>
                                i === index ? { ...l, unitCostPaise: val } : l,
                              ),
                            );
                          }}
                          className="h-10 rounded-xl bg-white text-sm"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs pt-1 border-t border-neutral-200/70">
                      <span className="text-neutral-500">{t("lineTotal")}</span>
                      <span className="font-bold text-neutral-900 tabular-nums">
                        {lineTotal !== null ? formatPaise(lineTotal) : "—"}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Totals & Payment */}
        <div className="bg-white rounded-2xl p-4 border border-neutral-200/80 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-neutral-500">
              {t("totalPurchase")}
            </span>
            <span className="text-lg font-extrabold text-neutral-950 tabular-nums">
              {formatPaise(totalPaise)}
            </span>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-neutral-100">
            <div className="flex items-center justify-between">
              <Label htmlFor="stockin-paid" className="text-xs font-semibold text-neutral-700">
                {t("paidNow")}
              </Label>
              <button
                type="button"
                onClick={() => {
                  setPaidEditedManually(true);
                  setAmountPaidPaise(0);
                }}
                className="text-[11px] font-semibold text-sky-700 hover:text-sky-800"
              >
                {t("onCreditZero")}
              </button>
            </div>
            <MoneyInput
              id="stockin-paid"
              value={amountPaidPaise}
              onChange={(val) => {
                setPaidEditedManually(true);
                setAmountPaidPaise(val);
              }}
              error={isOverpaid ? t("paidExceedsTotal") : undefined}
              className="h-11 rounded-xl"
            />
          </div>

          {amountPaidPaise > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-neutral-700">{t("paymentMode")}</Label>
              <div className="grid grid-cols-4 gap-2">
                {PAYMENT_MODES.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPaidVia(mode)}
                    className={`h-10 rounded-xl border text-xs font-bold transition-colors ${
                      paidVia === mode
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                    }`}
                  >
                    {tKhata(`modes.${mode}`)}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="stockin-note" className="text-xs font-semibold text-neutral-700">
              {t("note")}
            </Label>
            <Input
              id="stockin-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("purchaseNotePlaceholder")}
              className="h-10 rounded-xl"
            />
          </div>
        </div>

        <Button
          type="submit"
          disabled={createPurchaseMutation.isPending || lines.length === 0 || isOverpaid}
          className="w-full h-12 rounded-2xl font-bold text-sm"
        >
          {createPurchaseMutation.isPending ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              {tCommon("submitting")}
            </>
          ) : (
            t("saveStockIn")
          )}
        </Button>
      </form>

      <SupplierFormSheet
        open={supplierSheetOpen}
        onOpenChange={setSupplierSheetOpen}
        onSaved={handleSupplierCreated}
      />
    </div>
  );
}
