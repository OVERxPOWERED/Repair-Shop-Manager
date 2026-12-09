"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { ArrowLeft, Plus, Search, Truck, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { formatPaise } from "@/lib/format/money";
import { useSuppliers } from "@/features/inventory/api";
import { SupplierFormSheet } from "@/features/inventory/SupplierFormSheet";

export default function SuppliersPage() {
  const router = useRouter();
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");

  const canView = usePermission("inventory.view");
  const canEdit = usePermission("inventory.edit");

  const [search, setSearch] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  const suppliersQuery = useSuppliers({ q: search, enabled: canView });

  if (!canView) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  const suppliers = suppliersQuery.data?.items ?? [];

  return (
    <div className="flex-1 px-4 py-4 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventory/")}
            aria-label={tCommon("back")}
            className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-700 hover:bg-neutral-200 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-neutral-950 truncate">{t("suppliers")}</h1>
            <p className="text-xs text-neutral-500 truncate">{t("suppliersSubtitle")}</p>
          </div>
        </div>

        {canEdit && (
          <Button
            type="button"
            size="sm"
            onClick={() => setAddOpen(true)}
            className="h-10 px-3 rounded-xl font-bold shrink-0 gap-1"
          >
            <Plus className="w-4 h-4" />
            <span>{t("addSupplier")}</span>
          </Button>
        )}
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("searchSuppliersPlaceholder")}
          className="h-11 pl-9 pr-8 rounded-xl bg-white"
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

      {suppliersQuery.isLoading ? (
        <ListSkeleton rows={4} />
      ) : suppliersQuery.isError ? (
        <ErrorState error={suppliersQuery.error} onRetry={() => suppliersQuery.refetch()} />
      ) : suppliers.length === 0 ? (
        <EmptyState
          icon={Truck}
          title={t("noSuppliersTitle")}
          body={t("noSuppliersBody")}
          action={
            canEdit ? (
              <Button
                type="button"
                onClick={() => setAddOpen(true)}
                className="rounded-xl font-bold gap-1.5"
              >
                <Plus className="w-4 h-4" />
                {t("addSupplier")}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
          {suppliers.map((sup) => (
            <Link
              key={sup.id}
              href={`/inventory/suppliers/detail/?id=${sup.id}`}
              className="flex items-center justify-between gap-3 p-3.5 hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
            >
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-neutral-900 truncate">{sup.name}</p>
                <p className="text-xs text-neutral-500 truncate mt-0.5">
                  {sup.phone || sup.gstin || t("supplierFallback")}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p
                  className={`text-sm font-bold tabular-nums ${
                    sup.balance_paise > 0 ? "text-rose-700" : "text-emerald-700"
                  }`}
                >
                  {formatPaise(sup.balance_paise)}
                </p>
                <p className="text-[11px] text-neutral-500">
                  {sup.balance_paise > 0 ? t("toPay") : t("settled")}
                </p>
              </div>
            </Link>
          ))}
        </div>
      )}

      <SupplierFormSheet open={addOpen} onOpenChange={setAddOpen} />
    </div>
  );
}
