"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/forms/MoneyInput";
import type { PaymentMode } from "@/features/billing/api";
import { errorMessage } from "@/lib/api/errors";
import { formatPaise } from "@/lib/format/money";
import { usePaySupplier, type Supplier } from "./api";

const PAYMENT_MODES: PaymentMode[] = ["cash", "upi", "card", "bank"];

export interface PaySupplierSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplier: Supplier;
}

export function PaySupplierSheet({ open, onOpenChange, supplier }: PaySupplierSheetProps) {
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tKhata = useTranslations("khata");
  const tRoot = useTranslations();

  const payMutation = usePaySupplier(supplier.id);
  const [amountPaise, setAmountPaise] = useState(0);
  const [paidVia, setPaidVia] = useState<PaymentMode>("cash");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setAmountPaise(supplier.balance_paise > 0 ? supplier.balance_paise : 0);
      setPaidVia("cash");
      setNote("");
      setError(null);
    }
  }, [open, supplier.balance_paise]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (amountPaise <= 0) {
      setError(t("amountRequired"));
      return;
    }

    try {
      await payMutation.mutateAsync({
        amount_paise: amountPaise,
        paid_via: paidVia,
        note: note.trim(),
      });
      toast.success(t("supplierPaid"));
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(tRoot, err));
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[85vh] overflow-y-auto px-4 pb-6 pt-5">
        <SheetHeader className="text-left pb-3">
          <SheetTitle className="text-base font-bold">{t("paySupplier")}</SheetTitle>
          <SheetDescription className="text-xs text-neutral-500">
            {supplier.name} · {t("balanceOwed")}: {formatPaise(supplier.balance_paise)}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="pay-supplier-amount" className="text-xs font-semibold text-neutral-700">
              {t("amount")} *
            </Label>
            <MoneyInput
              id="pay-supplier-amount"
              value={amountPaise}
              onChange={setAmountPaise}
              className="h-12 rounded-xl"
            />
          </div>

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

          <div className="space-y-1.5">
            <Label htmlFor="pay-supplier-note" className="text-xs font-semibold text-neutral-700">
              {t("note")}
            </Label>
            <Input
              id="pay-supplier-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("payNotePlaceholder")}
              className="h-11 rounded-xl"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1 h-11 rounded-xl"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={payMutation.isPending}
              className="flex-1 h-11 rounded-xl font-bold"
            >
              {payMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {tCommon("submitting")}
                </>
              ) : (
                t("recordPayment")
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
