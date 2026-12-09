"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, Banknote, CreditCard, Landmark, Loader2, Plus, QrCode, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { newIdempotencyKey } from "@/lib/api/client";
import { formatPaise } from "@/lib/format/money";
import { errorMessage } from "@/i18n/errorMessage";
import type { CurrentShopDetails, PaymentMode } from "@/features/billing/api";
import { useCheckoutSale, type SaleDetail } from "./api";
import {
  computeSplitPaymentSummary,
  type PosCartLine,
  type PosSaleKind,
  type SplitPaymentEntry,
} from "./cart-maths";
import type { PosCustomerRef } from "./cart-store";

const MODE_OPTIONS: Array<{ mode: PaymentMode; labelKey: string; icon: React.ComponentType<{ className?: string }> }> = [
  { mode: "cash", labelKey: "modeCash", icon: Banknote },
  { mode: "upi", labelKey: "modeUpi", icon: QrCode },
  { mode: "card", labelKey: "modeCard", icon: CreditCard },
  { mode: "bank", labelKey: "modeBank", icon: Landmark },
];

export interface ChargeSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: PosSaleKind;
  lines: PosCartLine[];
  totalPaise: number;
  customer: PosCustomerRef | null;
  note: string;
  shop?: CurrentShopDetails | null;
  onPickCustomer: () => void;
  onCompleted: (sale: SaleDetail) => void;
}

function makePayRowId() {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function ChargeSheet({
  open,
  onOpenChange,
  kind,
  lines,
  totalPaise,
  customer,
  note,
  shop,
  onPickCustomer,
  onCompleted,
}: ChargeSheetProps) {
  const t = useTranslations("pos");
  const checkoutMutation = useCheckoutSale();

  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => newIdempotencyKey());
  const [payments, setPayments] = useState<SplitPaymentEntry[]>([]);
  const [leaveAsUdhaar, setLeaveAsUdhaar] = useState(false);
  const [issueGstInvoice, setIssueGstInvoice] = useState(false);
  const [saleNote, setSaleNote] = useState(note);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isGstShop = Boolean(shop?.gst_enabled && shop?.registration_type !== "unregistered");

  useEffect(() => {
    if (open) {
      setIdempotencyKey(newIdempotencyKey());
      setPayments([
        {
          id: makePayRowId(),
          mode: "cash",
          amountPaise: totalPaise,
          reference: "",
        },
      ]);
      setLeaveAsUdhaar(false);
      setIssueGstInvoice(false);
      setSaleNote(note);
      setErrorMsg(null);
    }
  }, [open, totalPaise, note]);

  // If customer is cleared while leaveAsUdhaar was active, turn off udhaar
  useEffect(() => {
    if (!customer && leaveAsUdhaar) {
      setLeaveAsUdhaar(false);
    }
  }, [customer, leaveAsUdhaar]);

  const activePayments = payments.filter((p) => p.amountPaise > 0);
  const summary = computeSplitPaymentSummary(totalPaise, activePayments);

  const handleToggleUdhaar = (checked: boolean) => {
    setLeaveAsUdhaar(checked);
    if (checked && payments.length === 1 && payments[0].amountPaise === totalPaise) {
      // Clear full prefill so cashier can type partial paid amount or leave ₹0
      setPayments([{ ...payments[0], amountPaise: 0 }]);
    } else if (!checked && summary.paidPaise === 0 && payments.length === 1) {
      setPayments([{ ...payments[0], amountPaise: totalPaise }]);
    }
  };

  const handleUpdatePayment = (id: string, patch: Partial<SplitPaymentEntry>) => {
    setPayments((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    setErrorMsg(null);
  };

  const handleAddSplitRow = () => {
    const remaining = Math.max(0, summary.remainingPaise);
    const usedModes = new Set(payments.map((p) => p.mode));
    const nextMode =
      MODE_OPTIONS.find((m) => !usedModes.has(m.mode))?.mode ?? "upi";
    setPayments((prev) => [
      ...prev,
      {
        id: makePayRowId(),
        mode: nextMode,
        amountPaise: remaining,
        reference: "",
      },
    ]);
  };

  const handleRemoveRow = (id: string) => {
    setPayments((prev) => prev.filter((p) => p.id !== id));
  };

  const canConfirm =
    lines.length > 0 &&
    !summary.isOverpaid &&
    (!summary.isShort || (Boolean(customer) && leaveAsUdhaar)) &&
    !checkoutMutation.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (summary.isOverpaid) {
      setErrorMsg(t("overpaidError"));
      return;
    }
    if (summary.isShort && !customer) {
      setErrorMsg(t("customerRequiredForUdhaar"));
      return;
    }

    try {
      const result = await checkoutMutation.mutateAsync({
        kind,
        customer_id: customer?.id ?? null,
        lines: lines.map((ln) => ({
          item_id: ln.itemId,
          description: ln.description,
          quantity: ln.quantity,
          unit_price_paise: ln.unitPricePaise,
          discount_paise: ln.discountPaise,
          tax_rate_bp: ln.taxRateBp,
          hsn_sac: ln.hsnSac,
        })),
        payments: activePayments.map((p) => ({
          mode: p.mode,
          amount_paise: p.amountPaise,
          reference: p.reference.trim(),
        })),
        issue_invoice: isGstShop ? issueGstInvoice : false,
        note: saleNote.trim(),
        idempotency_key: idempotencyKey,
      });
      toast.success(t("saleCompletedToast", { saleNo: result.sale_no }));
      onOpenChange(false);
      onCompleted(result);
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
          <SheetTitle className="text-base font-bold">{t("chargeTitle")}</SheetTitle>
          <SheetDescription className="text-xs">
            {t("chargeDesc", { count: lines.length })}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Total Summary */}
          <div className="rounded-2xl bg-neutral-950 text-white p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
                {t("totalDueLabel")}
              </p>
              <p className="text-2xl font-black tabular-nums">
                {formatPaise(totalPaise)}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-neutral-400">{t("remainingLabel")}</p>
              <p
                className={`text-sm font-bold tabular-nums ${
                  summary.isOverpaid
                    ? "text-rose-400"
                    : summary.remainingPaise > 0
                    ? "text-amber-400"
                    : "text-emerald-400"
                }`}
              >
                {formatPaise(summary.remainingPaise)}
              </p>
            </div>
          </div>

          {/* Payment Split Rows */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-bold uppercase tracking-wider text-neutral-600">
                {t("paymentsSection")}
              </Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddSplitRow}
                className="h-8 px-2.5 rounded-xl text-xs font-semibold gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("addSplitPayment")}</span>
              </Button>
            </div>

            {payments.map((row, idx) => (
              <div
                key={row.id}
                className="p-3 rounded-2xl border border-neutral-200 bg-neutral-50/70 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="grid grid-cols-4 gap-1.5 flex-1">
                    {MODE_OPTIONS.map(({ mode, labelKey, icon: Icon }) => {
                      const active = row.mode === mode;
                      return (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => handleUpdatePayment(row.id, { mode })}
                          className={`min-h-10 rounded-xl px-2 py-1.5 text-xs font-semibold flex items-center justify-center gap-1 border transition-colors ${
                            active
                              ? "bg-neutral-900 text-white border-neutral-900"
                              : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{t(labelKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveRow(row.id)}
                      aria-label={t("removePaymentRow")}
                      className="p-2 text-neutral-400 hover:text-rose-600 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <MoneyInput
                    id={`charge-pay-amount-${idx}`}
                    value={row.amountPaise}
                    onChange={(val) => handleUpdatePayment(row.id, { amountPaise: val })}
                    className="bg-white h-11"
                  />
                  {row.mode !== "cash" && (
                    <Input
                      id={`charge-pay-ref-${idx}`}
                      value={row.reference}
                      onChange={(e) => handleUpdatePayment(row.id, { reference: e.target.value })}
                      placeholder={t("referencePlaceholder")}
                      className="h-11 rounded-xl bg-white"
                    />
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Udhaar toggle (only when customer selected) or prompt to pick customer */}
          {customer ? (
            <div className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-neutral-200 bg-white">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-neutral-900">
                  {t("leaveAsUdhaar")}
                </p>
                <p className="text-xs text-neutral-500 truncate">
                  {t("leaveAsUdhaarHint", { name: customer.name })}
                </p>
              </div>
              <Switch
                id="pos-leave-udhaar"
                checked={leaveAsUdhaar}
                onCheckedChange={handleToggleUdhaar}
              />
            </div>
          ) : (
            summary.isShort && (
              <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900">
                <p className="text-xs font-medium">{t("customerRequiredForUdhaar")}</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    onOpenChange(false);
                    onPickCustomer();
                  }}
                  className="h-8 rounded-xl text-xs font-bold shrink-0"
                >
                  {t("pickCustomerBtn")}
                </Button>
              </div>
            )
          )}

          {/* GST Invoice toggle on GST shops */}
          {isGstShop && (
            <div className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-neutral-200 bg-white">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-neutral-900">
                  {t("issueGstInvoice")}
                </p>
                <p className="text-xs text-neutral-500">
                  {t("issueGstInvoiceHint")}
                </p>
              </div>
              <Switch
                id="pos-issue-invoice"
                checked={issueGstInvoice}
                onCheckedChange={setIssueGstInvoice}
              />
            </div>
          )}

          {/* Optional Note */}
          <div className="space-y-1.5">
            <Label htmlFor="pos-charge-note" className="text-xs font-semibold text-neutral-600">
              {t("noteLabel")}
            </Label>
            <Input
              id="pos-charge-note"
              value={saleNote}
              onChange={(e) => setSaleNote(e.target.value)}
              placeholder={t("notePlaceholder")}
              className="h-11 rounded-xl"
            />
          </div>

          {summary.isOverpaid && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{t("overpaidError")}</span>
            </div>
          )}

          {errorMsg && !summary.isOverpaid && (
            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <Button
            type="submit"
            disabled={!canConfirm}
            className="w-full h-12 rounded-2xl text-sm font-bold bg-neutral-900 text-white hover:bg-neutral-800 gap-2"
          >
            {checkoutMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>
              {leaveAsUdhaar && summary.remainingPaise > 0
                ? t("confirmChargeWithUdhaar", {
                    paid: formatPaise(summary.paidPaise),
                    due: formatPaise(summary.remainingPaise),
                  })
                : t("confirmCharge", { amount: formatPaise(summary.paidPaise) })}
            </span>
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
