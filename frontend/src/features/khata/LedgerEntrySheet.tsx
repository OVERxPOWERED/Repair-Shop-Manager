"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { todayIst } from "@/lib/format/date";
import { errorMessage } from "@/i18n/errorMessage";
import { useAddLedgerEntry, type LedgerEntryKind } from "@/features/khata/api";

export interface LedgerEntrySheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
}

export function LedgerEntrySheet({
  open,
  onOpenChange,
  customerId,
  customerName,
}: LedgerEntrySheetProps) {
  const t = useTranslations("khata.dues");

  const [kind, setKind] = useState<LedgerEntryKind>("opening_balance");
  const [direction, setDirection] = useState<"add" | "subtract">("add");
  const [amountPaise, setAmountPaise] = useState(0);
  const [reason, setReason] = useState("");
  const [entryDate, setEntryDate] = useState(todayIst());
  const [error, setError] = useState<string | null>(null);

  const addEntryMutation = useAddLedgerEntry(customerId);

  useEffect(() => {
    if (open) {
      setKind("opening_balance");
      setDirection("add");
      setAmountPaise(0);
      setReason("");
      setEntryDate(todayIst());
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amountPaise <= 0) {
      setError(t("amountRequired"));
      return;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) {
      setError(t("reasonRequired"));
      return;
    }

    const signedAmount = kind === "adjustment" && direction === "subtract" ? -amountPaise : amountPaise;
    setError(null);

    try {
      await addEntryMutation.mutateAsync({
        kind,
        amount_paise: signedAmount,
        reason: cleanReason,
        entry_date: entryDate,
      });
      toast.success(t("entryAddedToast"));
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[90vh] overflow-y-auto p-6">
        <SheetHeader className="mb-4 text-left">
          <SheetTitle className="text-base font-bold">{t("entrySheetTitle")}</SheetTitle>
          <SheetDescription className="text-xs text-neutral-500">
            {t("entrySheetDesc", { name: customerName })}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Kind Selector */}
          <div>
            <Label className="text-xs text-neutral-500 font-medium mb-1.5 block">
              {t("entryKindLabel")}
            </Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKind("opening_balance")}
                className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all ${
                  kind === "opening_balance"
                    ? "bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white shadow-sm"
                    : "bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                }`}
              >
                {t("kindOpeningBalance")}
              </button>
              <button
                type="button"
                onClick={() => setKind("adjustment")}
                className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all ${
                  kind === "adjustment"
                    ? "bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white shadow-sm"
                    : "bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                }`}
              >
                {t("kindAdjustment")}
              </button>
            </div>
          </div>

          {/* Adjustment direction */}
          {kind === "adjustment" && (
            <div>
              <Label className="text-xs text-neutral-500 font-medium mb-1.5 block">
                {t("adjustmentDirectionLabel")}
              </Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setDirection("add")}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all ${
                    direction === "add"
                      ? "bg-rose-600 text-white border-rose-600 shadow-sm"
                      : "bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                  }`}
                >
                  {t("directionAddDue")}
                </button>
                <button
                  type="button"
                  onClick={() => setDirection("subtract")}
                  className={`py-2 px-3 rounded-xl text-xs font-semibold border transition-all ${
                    direction === "subtract"
                      ? "bg-emerald-600 text-white border-emerald-600 shadow-sm"
                      : "bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                  }`}
                >
                  {t("directionWriteOff")}
                </button>
              </div>
            </div>
          )}

          {/* Amount */}
          <div>
            <Label htmlFor="ledger-entry-amount" className="text-xs text-neutral-500 font-medium mb-1.5 block">
              {t("amountLabel")}
            </Label>
            <MoneyInput
              id="ledger-entry-amount"
              value={amountPaise}
              onChange={setAmountPaise}
              placeholder="0.00"
              className="h-12 text-lg"
            />
          </div>

          {/* Reason */}
          <div>
            <Label htmlFor="ledger-entry-reason" className="text-xs text-neutral-500 font-medium mb-1.5 block">
              {t("reasonLabel")}
            </Label>
            <Input
              id="ledger-entry-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                kind === "opening_balance" ? t("openingReasonPlaceholder") : t("adjustmentReasonPlaceholder")
              }
              className="h-11"
            />
          </div>

          {/* Entry Date */}
          <div>
            <Label htmlFor="ledger-entry-date" className="text-xs text-neutral-500 font-medium mb-1.5 block">
              {t("entryDateLabel")}
            </Label>
            <Input
              id="ledger-entry-date"
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="h-11"
            />
          </div>

          {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

          <div className="pt-2 flex gap-2.5">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={addEntryMutation.isPending}
              className="h-11 rounded-xl flex-1"
            >
              {t("cancelBtn")}
            </Button>
            <Button
              type="submit"
              disabled={addEntryMutation.isPending}
              className="h-11 rounded-xl flex-1 bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 font-semibold"
            >
              {addEntryMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                t("saveEntryBtn")
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
