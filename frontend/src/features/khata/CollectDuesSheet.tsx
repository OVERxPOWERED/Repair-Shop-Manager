"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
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
import { formatPaise } from "@/lib/format/money";
import { newIdempotencyKey } from "@/lib/api/client";
import { errorMessage } from "@/i18n/errorMessage";
import type { PaymentMode } from "@/features/billing/api";
import { useCollectDues } from "@/features/khata/api";

export interface CollectDuesSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  customerName: string;
  balancePaise: number;
  onCollected?: (newBalancePaise: number) => void;
}

export function CollectDuesSheet({
  open,
  onOpenChange,
  customerId,
  customerName,
  balancePaise,
  onCollected,
}: CollectDuesSheetProps) {
  const t = useTranslations("khata.dues");
  const tModes = useTranslations("khata.modes");

  const [amountPaise, setAmountPaise] = useState(0);
  const [mode, setMode] = useState<PaymentMode>("cash");
  const [reference, setReference] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<{
    collectedPaise: number;
    newBalancePaise: number;
  } | null>(null);

  const collectMutation = useCollectDues(customerId);

  useEffect(() => {
    if (open) {
      setAmountPaise(Math.max(0, balancePaise));
      setMode("cash");
      setReference("");
      setIdempotencyKey(newIdempotencyKey());
      setError(null);
      setSuccessResult(null);
    }
  }, [open, balancePaise]);

  const positiveDue = Math.max(0, balancePaise);
  const excessPaise = amountPaise > positiveDue ? amountPaise - positiveDue : 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (amountPaise <= 0) {
      setError(t("amountRequired"));
      return;
    }
    setError(null);

    try {
      const res = await collectMutation.mutateAsync({
        amount_paise: amountPaise,
        mode,
        reference: reference.trim(),
        idempotencyKey,
      });
      setSuccessResult({
        collectedPaise: amountPaise,
        newBalancePaise: res.balance_paise,
      });
      toast.success(
        t("collectedToast", {
          amount: formatPaise(amountPaise),
          balance: formatPaise(res.balance_paise),
        }),
      );
      onCollected?.(res.balance_paise);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[90vh] overflow-y-auto p-6">
        <SheetHeader className="mb-4 text-left">
          <SheetTitle className="text-base font-bold">{t("collectTitle")}</SheetTitle>
          <SheetDescription className="text-xs text-neutral-500">
            {t("collectDesc", {
              name: customerName,
              balance: formatPaise(balancePaise),
            })}
          </SheetDescription>
        </SheetHeader>

        {successResult ? (
          <div className="space-y-4 py-2">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-center space-y-2 dark:bg-emerald-950/30 dark:border-emerald-800">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                {t("collectSuccessTitle", { amount: formatPaise(successResult.collectedPaise) })}
              </p>
              <div className="pt-1">
                <p className="text-[11px] uppercase tracking-wider font-semibold text-emerald-700 dark:text-emerald-400">
                  {t("newBalanceLabel")}
                </p>
                <p className="text-2xl font-black tabular-nums text-neutral-900 dark:text-white">
                  {formatPaise(successResult.newBalancePaise)}
                </p>
                {successResult.newBalancePaise < 0 && (
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300 mt-1">
                    {t("creditBalanceNote", { amount: formatPaise(Math.abs(successResult.newBalancePaise)) })}
                  </p>
                )}
              </div>
            </div>

            <Button
              type="button"
              onClick={() => onOpenChange(false)}
              className="w-full h-11 rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 font-semibold"
            >
              {t("doneBtn")}
            </Button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Mode Selector */}
            <div>
              <Label className="text-xs text-neutral-500 font-medium mb-1.5 block">
                {t("modeLabel")}
              </Label>
              <div className="grid grid-cols-4 gap-2">
                {(["cash", "upi", "card", "bank"] as const).map((m) => (
                  <button
                    type="button"
                    key={m}
                    onClick={() => setMode(m)}
                    className={`py-2 rounded-xl text-xs font-semibold border transition-all ${
                      mode === m
                        ? "bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 border-neutral-900 dark:border-white shadow-sm"
                        : "bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700"
                    }`}
                  >
                    {tModes(m)}
                  </button>
                ))}
              </div>
            </div>

            {/* Amount */}
            <div>
              <Label htmlFor="collect-amount-input" className="text-xs text-neutral-500 font-medium mb-1.5 block">
                {t("amountLabel")}
              </Label>
              <MoneyInput
                id="collect-amount-input"
                value={amountPaise}
                onChange={setAmountPaise}
                placeholder="0.00"
                className="h-12 text-lg"
              />
            </div>

            {/* Over-collection warning */}
            {excessPaise > 0 && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-200"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  {t("overCollectWarning", { excess: formatPaise(excessPaise) })}
                </span>
              </div>
            )}

            {/* Reference (for UPI, Card, Bank) */}
            {mode !== "cash" && (
              <div>
                <Label htmlFor="collect-ref-input" className="text-xs text-neutral-500 font-medium mb-1.5 block">
                  {t("referenceLabel")}
                </Label>
                <Input
                  id="collect-ref-input"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder={t("referencePlaceholder")}
                  className="h-11"
                />
              </div>
            )}

            {error && <p className="text-xs text-red-500 font-medium">{error}</p>}

            <div className="pt-2 flex gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={collectMutation.isPending}
                className="h-11 rounded-xl flex-1"
              >
                {t("cancelBtn")}
              </Button>
              <Button
                type="submit"
                disabled={collectMutation.isPending}
                className="h-11 rounded-xl flex-1 bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 font-semibold"
              >
                {collectMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  t("confirmCollectBtn")
                )}
              </Button>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
