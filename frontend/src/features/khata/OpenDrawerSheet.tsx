"use client";

import React, { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Loader2, Vault } from "lucide-react";
import { toast } from "sonner";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { useOpenRegister } from "@/features/khata/api";
import { errorMessage } from "@/lib/api/errors";

export interface OpenDrawerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpened?: () => void;
}

export function OpenDrawerSheet({ open, onOpenChange, onOpened }: OpenDrawerSheetProps) {
  const t = useTranslations("khata");
  const tRoot = useTranslations();
  const openMutation = useOpenRegister();

  const [openingCashPaise, setOpeningCashPaise] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setOpeningCashPaise(0);
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await openMutation.mutateAsync(openingCashPaise);
      toast.success(t("register.openedToast"));
      onOpenChange(false);
      onOpened?.();
    } catch (err: unknown) {
      setError(errorMessage(tRoot, err));
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[85vh] overflow-y-auto px-5 pb-8 pt-6">
        <SheetHeader className="text-left mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
              <Vault className="w-5 h-5" />
            </div>
            <div>
              <SheetTitle className="text-base font-bold">{t("register.openDrawerTitle")}</SheetTitle>
              <SheetDescription className="text-xs">{t("register.openDrawerDesc")}</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="opening-cash-input" className="text-xs font-semibold text-neutral-700">
              {t("register.openingCashLabel")}
            </Label>
            <MoneyInput
              id="opening-cash-input"
              value={openingCashPaise}
              onChange={setOpeningCashPaise}
              placeholder="0.00"
              disabled={openMutation.isPending}
            />
          </div>

          {error && (
            <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {error}
            </p>
          )}

          <Button
            type="submit"
            disabled={openMutation.isPending}
            className="w-full h-12 rounded-xl text-sm font-bold bg-neutral-900 text-white hover:bg-neutral-800"
          >
            {openMutation.isPending ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                {t("register.opening")}
              </>
            ) : (
              t("register.confirmOpen")
            )}
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}
