"use client";

import React, { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Trash2 } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { MoneyInput } from "@/components/forms/MoneyInput";
import type { PaymentMode } from "@/features/billing/api";
import {
  useCreateRecurringExpense,
  useDeleteRecurringExpense,
  useUpdateRecurringExpense,
  type ExpenseCategory,
  type RecurringExpense,
} from "@/features/khata/api";
import { expenseCategoryLabel } from "@/features/khata/register-utils";
import { errorMessage } from "@/lib/api/errors";

const PAID_VIA_MODES: PaymentMode[] = ["cash", "upi", "card", "bank"];

export interface RecurringFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recurring: RecurringExpense | null;
  categories: ExpenseCategory[];
}

export function RecurringFormSheet({
  open,
  onOpenChange,
  recurring,
  categories,
}: RecurringFormSheetProps) {
  const t = useTranslations("khata");
  const tRoot = useTranslations();

  const createMutation = useCreateRecurringExpense();
  const updateMutation = useUpdateRecurringExpense();
  const deleteMutation = useDeleteRecurringExpense();

  const activeCategories = categories.filter((c) => c.is_active || c.id === recurring?.category_id);

  const [name, setName] = useState("");
  const [amountPaise, setAmountPaise] = useState(0);
  const [categoryId, setCategoryId] = useState("");
  const [paidVia, setPaidVia] = useState<PaymentMode>("cash");
  const [dayOfMonth, setDayOfMonth] = useState(1);
  const [isActive, setIsActive] = useState(true);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      if (recurring) {
        setName(recurring.name);
        setAmountPaise(recurring.amount_paise);
        setCategoryId(recurring.category_id);
        setPaidVia(recurring.paid_via);
        setDayOfMonth(recurring.day_of_month);
        setIsActive(recurring.is_active);
        setNote(recurring.note || "");
      } else {
        setName("");
        setAmountPaise(0);
        setCategoryId(activeCategories[0]?.id ?? "");
        setPaidVia("cash");
        setDayOfMonth(1);
        setIsActive(true);
        setNote("");
      }
      setError(null);
    }
  }, [open, recurring]); // eslint-disable-line react-hooks/exhaustive-deps

  const isBusy = createMutation.isPending || updateMutation.isPending || deleteMutation.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError(t("recurring.nameRequired"));
      return;
    }
    if (amountPaise <= 0) {
      setError(t("expenses.amountRequired"));
      return;
    }
    if (!categoryId) {
      setError(t("expenses.categoryRequired"));
      return;
    }
    if (dayOfMonth < 1 || dayOfMonth > 28) {
      setError(t("recurring.dayRangeError"));
      return;
    }

    try {
      if (recurring) {
        await updateMutation.mutateAsync({
          id: recurring.id,
          version: recurring.version,
          data: {
            name: name.trim(),
            category_id: categoryId,
            amount_paise: amountPaise,
            paid_via: paidVia,
            day_of_month: dayOfMonth,
            is_active: isActive,
            note: note.trim(),
          },
        });
        toast.success(t("recurring.updatedToast"));
      } else {
        await createMutation.mutateAsync({
          name: name.trim(),
          category_id: categoryId,
          amount_paise: amountPaise,
          paid_via: paidVia,
          day_of_month: dayOfMonth,
          is_active: isActive,
          note: note.trim(),
        });
        toast.success(t("recurring.createdToast"));
      }
      onOpenChange(false);
    } catch (err: unknown) {
      setError(errorMessage(tRoot, err));
    }
  };

  const handleDelete = async () => {
    if (!recurring) return;
    try {
      await deleteMutation.mutateAsync(recurring.id);
      toast.success(t("recurring.deletedToast"));
      onOpenChange(false);
    } catch (err: unknown) {
      setError(errorMessage(tRoot, err));
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[90vh] overflow-y-auto px-5 pb-8 pt-6">
        <SheetHeader className="text-left mb-4">
          <SheetTitle className="text-base font-bold">
            {recurring ? t("recurring.editTitle") : t("recurring.addTitle")}
          </SheetTitle>
          <SheetDescription className="text-xs">{t("recurring.sheetDesc")}</SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="rec-name-input" className="text-xs font-semibold text-neutral-700">
              {t("recurring.nameLabel")}
            </Label>
            <Input
              id="rec-name-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("recurring.namePlaceholder")}
              disabled={isBusy}
              className="h-12 rounded-xl"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-amount-input" className="text-xs font-semibold text-neutral-700">
              {t("expenses.amountLabel")}
            </Label>
            <MoneyInput
              id="rec-amount-input"
              value={amountPaise}
              onChange={setAmountPaise}
              disabled={isBusy}
            />
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold text-neutral-700">{t("expenses.categoryLabel")}</Label>
            <div className="flex flex-wrap gap-2">
              {activeCategories.map((cat) => {
                const selected = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => setCategoryId(cat.id)}
                    className={`min-h-10 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                      selected
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                    }`}
                  >
                    {expenseCategoryLabel(tRoot, cat)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-semibold text-neutral-700">{t("expenses.paidViaLabel")}</Label>
            <div className="grid grid-cols-4 gap-2">
              {PAID_VIA_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={isBusy}
                  onClick={() => setPaidVia(m)}
                  className={`min-h-11 rounded-xl text-xs font-bold border transition-colors ${
                    paidVia === m
                      ? "bg-neutral-900 text-white border-neutral-900"
                      : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                  }`}
                >
                  {t(`modes.${m}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 items-center">
            <div className="space-y-1.5">
              <Label htmlFor="rec-day-input" className="text-xs font-semibold text-neutral-700">
                {t("recurring.dayLabel")}
              </Label>
              <Input
                id="rec-day-input"
                type="number"
                min={1}
                max={28}
                value={dayOfMonth}
                onChange={(e) => setDayOfMonth(Math.min(28, Math.max(1, parseInt(e.target.value, 10) || 1)))}
                disabled={isBusy}
                className="h-12 rounded-xl"
              />
            </div>

            <div className="flex items-center justify-between pt-5 px-2">
              <Label htmlFor="rec-active-switch" className="text-xs font-semibold text-neutral-700">
                {t("recurring.activeLabel")}
              </Label>
              <Switch
                id="rec-active-switch"
                checked={isActive}
                onCheckedChange={setIsActive}
                disabled={isBusy}
              />
            </div>
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex gap-2 pt-2">
            {recurring && (
              <Button
                type="button"
                variant="outline"
                onClick={handleDelete}
                disabled={isBusy}
                className="h-12 px-4 rounded-xl text-rose-600 border-rose-200 hover:bg-rose-50"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            )}
            <Button
              type="submit"
              disabled={isBusy}
              className="flex-1 h-12 rounded-xl text-sm font-bold bg-neutral-900 text-white hover:bg-neutral-800"
            >
              {isBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : recurring ? (
                t("expenses.saveBtn")
              ) : (
                t("recurring.addBtn")
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
