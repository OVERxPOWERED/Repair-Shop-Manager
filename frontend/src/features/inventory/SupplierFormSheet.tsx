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
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/api/errors";
import { useCreateSupplier, useUpdateSupplier, type Supplier } from "./api";

export interface SupplierFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  supplier?: Supplier | null;
  onSaved?: (supplier: Supplier) => void;
}

export function SupplierFormSheet({
  open,
  onOpenChange,
  supplier = null,
  onSaved,
}: SupplierFormSheetProps) {
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tRoot = useTranslations();

  const createMutation = useCreateSupplier();
  const updateMutation = useUpdateSupplier();
  const isEditing = Boolean(supplier);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (supplier) {
      setName(supplier.name);
      setPhone(supplier.phone || "");
      setGstin(supplier.gstin || "");
      setAddress(supplier.address || "");
      setNotes(supplier.notes || "");
    } else {
      setName("");
      setPhone("");
      setGstin("");
      setAddress("");
      setNotes("");
    }
  }, [open, supplier]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError(t("supplierNameRequired"));
      return;
    }

    try {
      let saved: Supplier;
      const payload = {
        name: trimmedName,
        phone: phone.trim(),
        gstin: gstin.trim() ? gstin.trim().toUpperCase() : null,
        address: address.trim(),
        notes: notes.trim(),
      };
      if (isEditing && supplier) {
        saved = await updateMutation.mutateAsync({
          id: supplier.id,
          version: supplier.version,
          data: payload,
        });
        toast.success(t("supplierUpdated"));
      } else {
        saved = await createMutation.mutateAsync(payload);
        toast.success(t("supplierCreated"));
      }
      onOpenChange(false);
      onSaved?.(saved);
    } catch (err) {
      setError(errorMessage(tRoot, err));
    }
  };

  const isPending = createMutation.isPending || updateMutation.isPending;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[88vh] overflow-y-auto px-4 pb-6 pt-5">
        <SheetHeader className="text-left pb-3">
          <SheetTitle className="text-base font-bold">
            {isEditing ? t("editSupplierTitle") : t("addSupplierTitle")}
          </SheetTitle>
          <SheetDescription className="text-xs text-neutral-500">
            {t("supplierFormDesc")}
          </SheetDescription>
        </SheetHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="supplier-name" className="text-xs font-semibold text-neutral-700">
              {t("supplierName")} *
            </Label>
            <Input
              id="supplier-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("supplierNamePlaceholder")}
              className="h-11 rounded-xl"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="supplier-phone" className="text-xs font-semibold text-neutral-700">
                {t("supplierPhone")}
              </Label>
              <Input
                id="supplier-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="9876543210"
                className="h-11 rounded-xl"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="supplier-gstin" className="text-xs font-semibold text-neutral-700">
                {t("supplierGstin")}
              </Label>
              <Input
                id="supplier-gstin"
                value={gstin}
                onChange={(e) => setGstin(e.target.value.toUpperCase())}
                placeholder="27AAPFU0939F1ZV"
                maxLength={15}
                className="h-11 rounded-xl font-mono text-xs uppercase"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="supplier-address" className="text-xs font-semibold text-neutral-700">
              {t("supplierAddress")}
            </Label>
            <Textarea
              id="supplier-address"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={2}
              className="rounded-xl"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="supplier-notes" className="text-xs font-semibold text-neutral-700">
              {t("notes")}
            </Label>
            <Input
              id="supplier-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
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
            <Button type="submit" disabled={isPending} className="flex-1 h-11 rounded-xl font-bold">
              {isPending ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {tCommon("submitting")}
                </>
              ) : (
                tCommon("save")
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
