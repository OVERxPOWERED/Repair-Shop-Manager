"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Loader2, Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { newIdempotencyKey } from "@/lib/api/client";
import { formatPaise } from "@/lib/format/money";
import { errorMessage } from "@/i18n/errorMessage";
import type { PaymentMode } from "@/features/billing/api";
import { useReturnSale, type SaleDetail } from "./api";
import {
  computeReturnLineValue,
  computeReturnRefundPreview,
  formatDecimalMillis,
  parseDecimalMillis,
} from "./cart-maths";

export interface ReturnSaleSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sale: SaleDetail;
}

const REFUND_MODES: PaymentMode[] = ["cash", "upi", "card", "bank"];

export function ReturnSaleSheet({ open, onOpenChange, sale }: ReturnSaleSheetProps) {
  const t = useTranslations("pos");
  const returnMutation = useReturnSale(sale.id);

  const returnableLines = sale.lines.filter(
    (ln) => parseDecimalMillis(ln.remaining_qty) > 0,
  );

  const [qtys, setQtys] = useState<Record<string, string>>({});
  const [refundMode, setRefundMode] = useState<PaymentMode>("cash");
  const [reason, setReason] = useState("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => newIdempotencyKey());

  useEffect(() => {
    if (open) {
      setIdempotencyKey(newIdempotencyKey());
    }
  }, [open]);

  useEffect(() => {
    if (open) {
      const init: Record<string, string> = {};
      for (const ln of sale.lines) {
        init[ln.id] = "0";
      }
      setQtys(init);
      setRefundMode("cash");
      setReason("");
      setErrorMsg(null);
    }
  }, [open, sale]);

  let thisReturnValue = 0;
  const selectedLines: Array<{ sale_line_id: string; quantity: string }> = [];
  let hasInvalidQty = false;

  for (const ln of returnableLines) {
    const raw = qtys[ln.id] ?? "0";
    const retMillis = parseDecimalMillis(raw);
    const remMillis = parseDecimalMillis(ln.remaining_qty);
    if (retMillis > remMillis) {
      hasInvalidQty = true;
    }
    if (retMillis > 0) {
      selectedLines.push({ sale_line_id: ln.id, quantity: formatDecimalMillis(retMillis) });
      thisReturnValue += computeReturnLineValue(ln.line_total_paise, ln.quantity, raw);
    }
  }

  const preview = computeReturnRefundPreview({
    totalPaise: sale.total_paise,
    priorReturnedPaise: sale.returned_value_paise,
    netPaidPaise: sale.paid_paise,
    thisReturnValuePaise: thisReturnValue,
  });

  const handleStep = (lineId: string, maxStr: string, deltaWhole: number) => {
    const cur = parseDecimalMillis(qtys[lineId] ?? "0");
    const maxMillis = parseDecimalMillis(maxStr);
    const next = Math.min(maxMillis, Math.max(0, cur + deltaWhole * 1000));
    setQtys((prev) => ({ ...prev, [lineId]: formatDecimalMillis(next) }));
    setErrorMsg(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (selectedLines.length === 0) {
      setErrorMsg(t("returnSelectLineError"));
      return;
    }
    if (hasInvalidQty) {
      setErrorMsg(t("returnExceedsError"));
      return;
    }
    if (!reason.trim()) {
      setErrorMsg(t("returnReasonRequired"));
      return;
    }

    try {
      await returnMutation.mutateAsync({
        lines: selectedLines,
        refund_mode: refundMode,
        reason: reason.trim(),
        idempotency_key: idempotencyKey,
      });
      toast.success(t("returnSuccessToast"));
      onOpenChange(false);
    } catch (err) {
      const msg = errorMessage(err);
      setErrorMsg(msg);
      toast.error(msg);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl max-h-[90vh] overflow-y-auto px-4 pb-6 pt-5"
      >
        <SheetHeader className="text-left space-y-1 pb-3">
          <SheetTitle className="text-base font-bold">
            {t("returnItemsTitle", { saleNo: sale.sale_no })}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {t("returnItemsDesc")}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            {returnableLines.map((ln) => {
              const cur = qtys[ln.id] ?? "0";
              const curMillis = parseDecimalMillis(cur);
              const remMillis = parseDecimalMillis(ln.remaining_qty);
              const exceeds = curMillis > remMillis;
              return (
                <div
                  key={ln.id}
                  className="p-3 rounded-2xl border border-neutral-200 bg-white space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-neutral-900 truncate">
                        {ln.description}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {t("returnableQtyHint", {
                          qty: ln.remaining_qty.replace(/\.?0+$/, ""),
                          total: formatPaise(ln.line_total_paise),
                        })}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => handleStep(ln.id, ln.remaining_qty, -1)}
                        aria-label={t("decreaseReturnQty")}
                        className="h-9 w-9 rounded-xl"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </Button>
                      <Input
                        id={`return-qty-${ln.id}`}
                        type="text"
                        inputMode="decimal"
                        value={cur}
                        onChange={(e) => {
                          setQtys((prev) => ({
                            ...prev,
                            [ln.id]: e.target.value.replace(/[^0-9.]/g, ""),
                          }));
                          setErrorMsg(null);
                        }}
                        className={`w-16 h-9 text-center text-sm font-bold rounded-xl ${
                          exceeds ? "border-rose-500" : ""
                        }`}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={() => handleStep(ln.id, ln.remaining_qty, 1)}
                        aria-label={t("increaseReturnQty")}
                        className="h-9 w-9 rounded-xl"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Computed Refund Preview */}
          <div className="rounded-2xl bg-neutral-950 text-white p-4 space-y-1.5">
            <div className="flex justify-between text-xs text-neutral-300">
              <span>{t("returnedValueLabel")}</span>
              <span className="font-semibold tabular-nums">
                {formatPaise(preview.returnedValuePaise)}
              </span>
            </div>
            {preview.udhaarReductionPaise > 0 && (
              <div className="flex justify-between text-xs text-amber-300">
                <span>{t("udhaarReducedLabel")}</span>
                <span className="font-semibold tabular-nums">
                  {formatPaise(preview.udhaarReductionPaise)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-sm pt-1 border-t border-neutral-800">
              <span className="font-bold">{t("computedRefundLabel")}</span>
              <span className="font-black tabular-nums text-emerald-400">
                {formatPaise(preview.computedRefundPaise)}
              </span>
            </div>
          </div>

          {/* Refund Mode */}
          {preview.computedRefundPaise > 0 && (
            <div className="space-y-1.5">
              <Label className="text-xs font-bold uppercase tracking-wider text-neutral-600">
                {t("refundModeLabel")}
              </Label>
              <div className="grid grid-cols-4 gap-1.5">
                {REFUND_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setRefundMode(m)}
                    className={`min-h-10 rounded-xl text-xs font-semibold border transition-colors ${
                      refundMode === m
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                    }`}
                  >
                    {t(
                      m === "cash"
                        ? "modeCash"
                        : m === "upi"
                        ? "modeUpi"
                        : m === "card"
                        ? "modeCard"
                        : "modeBank",
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Reason */}
          <div className="space-y-1.5">
            <Label htmlFor="pos-return-reason" className="text-xs font-semibold text-neutral-600">
              {t("returnReasonLabel")}
            </Label>
            <Input
              id="pos-return-reason"
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setErrorMsg(null);
              }}
              placeholder={t("returnReasonPlaceholder")}
              className="h-11 rounded-xl"
            />
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <Button
            type="submit"
            disabled={returnMutation.isPending || selectedLines.length === 0 || hasInvalidQty}
            className="w-full h-12 rounded-2xl text-sm font-bold bg-neutral-900 text-white hover:bg-neutral-800 gap-2"
          >
            {returnMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{t("confirmReturnBtn")}</span>
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
