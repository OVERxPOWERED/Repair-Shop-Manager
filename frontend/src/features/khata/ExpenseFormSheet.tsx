"use client";

import React, { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Camera, Loader2, Lock, Trash2, X } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { MoneyInput } from "@/components/forms/MoneyInput";
import type { PaymentMode } from "@/features/billing/api";
import {
  useCreateExpense,
  useDeleteExpense,
  useDeleteExpensePhoto,
  useUpdateExpense,
  useUploadExpensePhoto,
  type Expense,
  type ExpenseCategory,
} from "@/features/khata/api";
import { expenseCategoryLabel } from "@/features/khata/register-utils";
import { todayIst } from "@/lib/format/date";
import { errorMessage } from "@/lib/api/errors";

const PAID_VIA_MODES: PaymentMode[] = ["cash", "upi", "card", "bank"];

export interface ExpenseFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  expense: Expense | null;
  categories: ExpenseCategory[];
}

export function ExpenseFormSheet({
  open,
  onOpenChange,
  expense,
  categories,
}: ExpenseFormSheetProps) {
  const t = useTranslations("khata");
  const tRoot = useTranslations();

  const createMutation = useCreateExpense();
  const updateMutation = useUpdateExpense();
  const deleteMutation = useDeleteExpense();
  const uploadPhotoMutation = useUploadExpensePhoto();
  const deletePhotoMutation = useDeleteExpensePhoto();

  const activeCategories = categories.filter((c) => c.is_active || c.id === expense?.category_id);

  const [amountPaise, setAmountPaise] = useState(0);
  const [categoryId, setCategoryId] = useState("");
  const [paidVia, setPaidVia] = useState<PaymentMode>("cash");
  const [expenseDate, setExpenseDate] = useState(todayIst());
  const [note, setNote] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [removeExistingPhoto, setRemoveExistingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditing = Boolean(expense);
  const isLocked = Boolean(expense?.is_register_closed);

  useEffect(() => {
    if (open) {
      if (expense) {
        setAmountPaise(expense.amount_paise);
        setCategoryId(expense.category_id);
        setPaidVia(expense.paid_via);
        setExpenseDate(expense.expense_date);
        setNote(expense.note || "");
        setPreviewUrl(expense.photo_url);
      } else {
        setAmountPaise(0);
        setCategoryId(activeCategories[0]?.id ?? "");
        setPaidVia("cash");
        setExpenseDate(todayIst());
        setNote("");
        setPreviewUrl(null);
      }
      setSelectedFile(null);
      setRemoveExistingPhoto(false);
      setError(null);
    }
  }, [open, expense]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || categoryId || activeCategories.length === 0) return;
    setCategoryId(activeCategories[0].id);
  }, [open, categoryId, activeCategories]);

  const isBusy =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    uploadPhotoMutation.isPending ||
    deletePhotoMutation.isPending;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSelectedFile(file);
    setRemoveExistingPhoto(false);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleClearPhoto = () => {
    setSelectedFile(null);
    setPreviewUrl(null);
    if (expense?.photo_url) {
      setRemoveExistingPhoto(true);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLocked) return;
    setError(null);

    if (amountPaise <= 0) {
      setError(t("expenses.amountRequired"));
      return;
    }
    if (!categoryId) {
      setError(t("expenses.categoryRequired"));
      return;
    }

    try {
      let saved: Expense;
      if (expense) {
        saved = await updateMutation.mutateAsync({
          id: expense.id,
          version: expense.version,
          data: {
            category_id: categoryId,
            amount_paise: amountPaise,
            expense_date: expenseDate,
            paid_via: paidVia,
            note: note.trim(),
          },
        });
        if (removeExistingPhoto && !selectedFile) {
          await deletePhotoMutation.mutateAsync(saved.id);
        }
      } else {
        saved = await createMutation.mutateAsync({
          category_id: categoryId,
          amount_paise: amountPaise,
          expense_date: expenseDate,
          paid_via: paidVia,
          note: note.trim(),
        });
      }

      if (selectedFile) {
        await uploadPhotoMutation.mutateAsync({ id: saved.id, file: selectedFile });
      }

      toast.success(isEditing ? t("expenses.updatedToast") : t("expenses.createdToast"));
      onOpenChange(false);
    } catch (err: unknown) {
      setError(errorMessage(tRoot, err));
    }
  };

  const handleDelete = async () => {
    if (!expense || isLocked) return;
    setError(null);
    try {
      await deleteMutation.mutateAsync(expense.id);
      toast.success(t("expenses.deletedToast"));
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
            {isEditing ? t("expenses.editTitle") : t("expenses.addTitle")}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {isLocked ? t("expenses.lockedDesc") : t("expenses.sheetDesc")}
          </SheetDescription>
        </SheetHeader>

        {isLocked && (
          <div className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 p-3 flex items-center gap-2 text-xs text-amber-800">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{t("expenses.lockedNotice")}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Amount */}
          <div className="space-y-1.5">
            <Label htmlFor="expense-amount-input" className="text-xs font-semibold text-neutral-700">
              {t("expenses.amountLabel")}
            </Label>
            <MoneyInput
              id="expense-amount-input"
              value={amountPaise}
              onChange={setAmountPaise}
              disabled={isBusy || isLocked}
            />
          </div>

          {/* Category chips */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-neutral-700">{t("expenses.categoryLabel")}</Label>
            <div className="flex flex-wrap gap-2">
              {activeCategories.map((cat) => {
                const selected = cat.id === categoryId;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    disabled={isBusy || isLocked}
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

          {/* Paid via */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-neutral-700">{t("expenses.paidViaLabel")}</Label>
            <div className="grid grid-cols-4 gap-2">
              {PAID_VIA_MODES.map((m) => {
                const selected = paidVia === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={isBusy || isLocked}
                    onClick={() => setPaidVia(m)}
                    className={`min-h-11 rounded-xl text-xs font-bold border transition-colors ${
                      selected
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
                    }`}
                  >
                    {t(`modes.${m}`)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Date */}
          <div className="space-y-1.5">
            <Label htmlFor="expense-date-input" className="text-xs font-semibold text-neutral-700">
              {t("expenses.dateLabel")}
            </Label>
            <Input
              id="expense-date-input"
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              disabled={isBusy || isLocked}
              className="h-12 rounded-xl"
            />
          </div>

          {/* Note */}
          <div className="space-y-1.5">
            <Label htmlFor="expense-note-input" className="text-xs font-semibold text-neutral-700">
              {t("expenses.noteLabel")}
            </Label>
            <Textarea
              id="expense-note-input"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t("expenses.notePlaceholder")}
              disabled={isBusy || isLocked}
              rows={2}
              className="rounded-xl resize-none"
            />
          </div>

          {/* Optional Bill Photo */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold text-neutral-700">{t("expenses.photoLabel")}</Label>
            {previewUrl ? (
              <div className="relative inline-block">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt={t("expenses.photoLabel")}
                  className="h-24 w-24 object-cover rounded-xl border border-neutral-200"
                />
                {!isLocked && (
                  <button
                    type="button"
                    onClick={handleClearPhoto}
                    aria-label={t("expenses.removePhoto")}
                    className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-neutral-900 text-white flex items-center justify-center shadow"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ) : !isLocked ? (
              <label className="inline-flex items-center gap-2 min-h-11 px-4 rounded-xl border border-dashed border-neutral-300 bg-neutral-50 text-xs font-semibold text-neutral-700 cursor-pointer hover:bg-neutral-100">
                <Camera className="w-4 h-4 text-neutral-500" />
                <span>{t("expenses.addPhoto")}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                  disabled={isBusy}
                />
              </label>
            ) : null}
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          {!isLocked && (
            <div className="flex gap-2 pt-2">
              {isEditing && (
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
                ) : isEditing ? (
                  t("expenses.saveBtn")
                ) : (
                  t("expenses.addBtn")
                )}
              </Button>
            </div>
          )}
        </form>
      </SheetContent>
    </Sheet>
  );
}
