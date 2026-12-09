"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Plus, Trash2 } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  useCreateExpenseCategory,
  useDeleteExpenseCategory,
  useUpdateExpenseCategory,
  type ExpenseCategory,
} from "@/features/khata/api";
import { expenseCategoryLabel } from "@/features/khata/register-utils";
import { errorMessage } from "@/lib/api/errors";

export interface CategoryManagerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  categories: ExpenseCategory[];
}

export function CategoryManagerSheet({
  open,
  onOpenChange,
  categories,
}: CategoryManagerSheetProps) {
  const t = useTranslations("khata");
  const tRoot = useTranslations();

  const createMutation = useCreateExpenseCategory();
  const updateMutation = useUpdateExpenseCategory();
  const deleteMutation = useDeleteExpenseCategory();

  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) return;
    setError(null);
    try {
      await createMutation.mutateAsync({ name: trimmed });
      setNewName("");
      toast.success(t("categories.addedToast"));
    } catch (err: unknown) {
      setError(errorMessage(tRoot, err));
    }
  };

  const handleToggle = async (cat: ExpenseCategory, checked: boolean) => {
    try {
      await updateMutation.mutateAsync({
        id: cat.id,
        version: cat.version,
        data: { is_active: checked },
      });
    } catch (err: unknown) {
      toast.error(errorMessage(tRoot, err));
    }
  };

  const handleDelete = async (cat: ExpenseCategory) => {
    try {
      await deleteMutation.mutateAsync(cat.id);
      toast.success(t("categories.deletedToast"));
    } catch (err: unknown) {
      toast.error(errorMessage(tRoot, err));
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[88vh] overflow-y-auto px-5 pb-8 pt-6">
        <SheetHeader className="text-left mb-4">
          <SheetTitle className="text-base font-bold">{t("categories.title")}</SheetTitle>
          <SheetDescription className="text-xs">{t("categories.subtitle")}</SheetDescription>
        </SheetHeader>

        <form onSubmit={handleAdd} className="flex gap-2 mb-4">
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t("categories.namePlaceholder")}
            aria-label={t("categories.namePlaceholder")}
            disabled={createMutation.isPending}
            className="h-12 rounded-xl flex-1"
          />
          <Button
            type="submit"
            disabled={createMutation.isPending || !newName.trim()}
            className="h-12 px-4 rounded-xl bg-neutral-900 text-white font-bold"
          >
            {createMutation.isPending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                <Plus className="w-4 h-4 mr-1" />
                {t("categories.addBtn")}
              </>
            )}
          </Button>
        </form>

        {error && (
          <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 mb-3">
            {error}
          </p>
        )}

        <div className="divide-y divide-neutral-100 border border-neutral-200 rounded-2xl bg-white">
          {categories.map((cat) => (
            <div key={cat.id} className="flex items-center justify-between px-3.5 py-3 gap-2 min-h-12">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-semibold text-neutral-900 truncate">
                  {expenseCategoryLabel(tRoot, cat)}
                </span>
                {cat.is_system && (
                  <Badge variant="outline" className="text-[10px] shrink-0">
                    {t("categories.systemBadge")}
                  </Badge>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {!cat.is_system && (
                  <button
                    type="button"
                    onClick={() => handleDelete(cat)}
                    disabled={deleteMutation.isPending}
                    aria-label={t("categories.deleteAria", { name: cat.name })}
                    className="p-2 rounded-lg text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <Switch
                  checked={cat.is_active}
                  onCheckedChange={(checked) => handleToggle(cat, checked)}
                  aria-label={t("categories.toggleAria", { name: expenseCategoryLabel(tRoot, cat) })}
                  disabled={updateMutation.isPending}
                />
              </div>
            </div>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
