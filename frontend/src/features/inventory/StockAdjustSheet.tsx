"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Minus, Plus } from "lucide-react";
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
import { errorMessage } from "@/lib/api/errors";
import { useAdjustStock, type Item } from "./api";
import { formatQuantity } from "./utils";

export interface StockAdjustSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: Item;
}

export function StockAdjustSheet({ open, onOpenChange, item }: StockAdjustSheetProps) {
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tRoot = useTranslations();

  const adjustMutation = useAdjustStock(item.id);
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [quantity, setQuantity] = useState("1");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDirection("add");
      setQuantity("1");
      setReason("");
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const qtyTrimmed = quantity.trim();
    if (!/^\d+(?:\.\d{1,3})?$/.test(qtyTrimmed) || Number(qtyTrimmed) <= 0) {
      setError(t("invalidQuantity"));
      return;
    }
    const reasonTrimmed = reason.trim();
    if (!reasonTrimmed) {
      setError(t("adjustReasonRequired"));
      return;
    }

    const signedQty = direction === "remove" ? `-${qtyTrimmed}` : qtyTrimmed;

    try {
      await adjustMutation.mutateAsync({ quantity: signedQty, reason: reasonTrimmed });
      toast.success(t("adjustSuccess"));
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(tRoot, err));
    }
  };

  const quickReasons = [t("reasonCount"), t("reasonDamaged"), t("reasonReturned")];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[85vh] overflow-y-auto px-4 pb-6 pt-5">
        <SheetHeader className="text-left pb-3">
          <SheetTitle className="text-base font-bold">{t("adjustStock")}</SheetTitle>
          <SheetDescription className="text-xs text-neutral-500">
            {item.name} · {t("currentStock")}: {formatQuantity(item.qty_on_hand, item.unit)}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          {/* + Add / - Remove toggle */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setDirection("add")}
              className={`h-11 rounded-xl border text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
                direction === "add"
                  ? "bg-emerald-600 text-white border-emerald-600"
                  : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
              }`}
            >
              <Plus className="w-4 h-4" />
              {t("addStock")}
            </button>
            <button
              type="button"
              onClick={() => setDirection("remove")}
              className={`h-11 rounded-xl border text-sm font-bold flex items-center justify-center gap-1.5 transition-colors ${
                direction === "remove"
                  ? "bg-rose-600 text-white border-rose-600"
                  : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
              }`}
            >
              <Minus className="w-4 h-4" />
              {t("removeStock")}
            </button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adjust-qty" className="text-xs font-semibold text-neutral-700">
              {t("quantity")} ({item.unit}) *
            </Label>
            <Input
              id="adjust-qty"
              type="text"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value.replace(/[^0-9.]/g, ""))}
              className="h-11 rounded-xl text-base font-bold"
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="adjust-reason" className="text-xs font-semibold text-neutral-700">
              {t("reason")} *
            </Label>
            <div className="flex flex-wrap gap-1.5 pb-1">
              {quickReasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className="px-2.5 py-1 rounded-full bg-neutral-100 hover:bg-neutral-200 text-[11px] font-semibold text-neutral-700"
                >
                  {r}
                </button>
              ))}
            </div>
            <Input
              id="adjust-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={t("adjustReasonPlaceholder")}
              className="h-11 rounded-xl"
              required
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
              disabled={adjustMutation.isPending}
              className="flex-1 h-11 rounded-xl font-bold"
            >
              {adjustMutation.isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {tCommon("submitting")}
                </>
              ) : (
                t("saveAdjustment")
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
