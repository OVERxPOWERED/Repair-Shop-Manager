"use client";

import React, { useState } from "react";
import { Plus, Search, User, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { EmptyState, ListSkeleton } from "@/components/states";
import { useCustomers, type Customer } from "@/features/customers/api";
import { CustomerFormSheet } from "@/features/customers/CustomerFormSheet";
import type { PosCustomerRef } from "./cart-store";

export interface CustomerPickerSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedCustomerId?: string | null;
  onSelect: (customer: PosCustomerRef | null) => void;
}

export function CustomerPickerSheet({
  open,
  onOpenChange,
  selectedCustomerId,
  onSelect,
}: CustomerPickerSheetProps) {
  const t = useTranslations("pos");
  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  const customersQuery = useCustomers({ q: search });
  const customers: Customer[] =
    customersQuery.data?.pages.flatMap((p) => p.items) ?? [];

  const handlePick = (cust: Customer) => {
    onSelect({
      id: cust.id,
      name: cust.name,
      phone: cust.phone,
      phone_masked: cust.phone_masked,
      preferred_locale: cust.preferred_locale,
    });
    onOpenChange(false);
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="bottom"
          className="rounded-t-3xl max-h-[85vh] overflow-y-auto px-4 pb-6 pt-5"
        >
          <SheetHeader className="text-left space-y-1 pb-3">
            <SheetTitle className="text-base font-bold">
              {t("pickCustomerTitle")}
            </SheetTitle>
            <SheetDescription className="text-xs">
              {t("pickCustomerDesc")}
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  id="pos-customer-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("customerSearchPlaceholder")}
                  className="h-11 pl-9 pr-8 rounded-xl"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label={t("clearSearch")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddOpen(true)}
                className="h-11 px-3 rounded-xl font-semibold gap-1 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>{t("newCustomerBtn")}</span>
              </Button>
            </div>

            {selectedCustomerId && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  onSelect(null);
                  onOpenChange(false);
                }}
                className="w-full h-11 rounded-xl text-xs font-semibold text-neutral-600 border border-dashed"
              >
                {t("clearCustomerWalkIn")}
              </Button>
            )}

            {customersQuery.isLoading ? (
              <ListSkeleton rows={4} />
            ) : customers.length === 0 ? (
              <EmptyState
                icon={User}
                title={t("noCustomersFound")}
                body={t("noCustomersFoundBody")}
              />
            ) : (
              <div className="divide-y divide-neutral-100 rounded-2xl border bg-white overflow-hidden">
                {customers.map((cust) => {
                  const isSelected = cust.id === selectedCustomerId;
                  return (
                    <button
                      key={cust.id}
                      type="button"
                      onClick={() => handlePick(cust)}
                      className={`w-full min-h-12 px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                        isSelected
                          ? "bg-sky-50 text-sky-950"
                          : "hover:bg-neutral-50 active:bg-neutral-100"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold truncate">{cust.name}</p>
                        {cust.phone && (
                          <p className="text-xs text-neutral-500 tabular-nums">
                            {cust.phone}
                          </p>
                        )}
                      </div>
                      {isSelected && (
                        <span className="text-[11px] font-bold text-sky-600 shrink-0">
                          {t("selectedBadge")}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>

      <CustomerFormSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        onSaved={(created) => {
          handlePick(created);
        }}
      />
    </>
  );
}
