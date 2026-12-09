"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Banknote,
  Edit2,
  Package,
  Receipt,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CardSkeleton, EmptyState, ErrorState, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { formatDate } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import {
  useStockPurchases,
  useSupplier,
  useSupplierPayments,
} from "@/features/inventory/api";
import { PaySupplierSheet } from "@/features/inventory/PaySupplierSheet";
import { SupplierFormSheet } from "@/features/inventory/SupplierFormSheet";

function SupplierDetailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supplierId = searchParams.get("id");
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tKhata = useTranslations("khata");
  const { locale } = useLocaleStore();

  const canView = usePermission("inventory.view");
  const canEdit = usePermission("inventory.edit");
  const canManageExpenses = usePermission("expenses.manage");
  const canSeeCost = usePermission("money.see_cost_profit");

  const [editOpen, setEditOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);

  const supplierQuery = useSupplier(canView ? supplierId : null);
  const purchasesQuery = useStockPurchases({
    supplierId: canView ? supplierId : null,
    enabled: canView && Boolean(supplierId),
  });
  const paymentsQuery = useSupplierPayments(canView ? supplierId : null);

  if (!canView) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  if (supplierQuery.isLoading) {
    return (
      <div className="flex-1 px-4 py-4 space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  if (supplierQuery.isError || !supplierQuery.data) {
    return (
      <div className="flex-1 px-4 py-4">
        <ErrorState error={supplierQuery.error} onRetry={() => supplierQuery.refetch()} />
      </div>
    );
  }

  const supplier = supplierQuery.data;
  const purchases = purchasesQuery.data?.items ?? [];
  const payments = paymentsQuery.data?.items ?? [];

  return (
    <div className="flex-1 px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventory/suppliers/")}
            aria-label={tCommon("back")}
            className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-700 hover:bg-neutral-200 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-base font-bold text-neutral-950 truncate">{supplier.name}</h1>
            <p className="text-xs text-neutral-500 truncate">
              {[supplier.phone, supplier.gstin].filter(Boolean).join(" · ") || t("supplierFallback")}
            </p>
          </div>
        </div>

        {canEdit && (
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={() => setEditOpen(true)}
            aria-label={tCommon("edit")}
            className="h-10 w-10 rounded-xl shrink-0"
          >
            <Edit2 className="w-4 h-4" />
          </Button>
        )}
      </div>

      {/* Balance Card */}
      <div className="bg-white rounded-2xl p-4 border border-neutral-200/80 shadow-sm flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
            {t("balanceOwed")}
          </p>
          <p
            className={`text-2xl font-extrabold tabular-nums mt-0.5 ${
              supplier.balance_paise > 0 ? "text-rose-700" : "text-emerald-700"
            }`}
          >
            {formatPaise(supplier.balance_paise)}
          </p>
        </div>

        {canManageExpenses && (
          <Button
            type="button"
            onClick={() => setPayOpen(true)}
            className="h-10 px-3.5 rounded-xl font-bold gap-1.5 shrink-0"
          >
            <Banknote className="w-4 h-4" />
            {t("paySupplier")}
          </Button>
        )}
      </div>

      {(supplier.address || supplier.notes) && (
        <div className="bg-white rounded-2xl p-3.5 border border-neutral-200/80 shadow-sm text-xs text-neutral-600 space-y-1">
          {supplier.address && <p>{supplier.address}</p>}
          {supplier.notes && <p className="text-neutral-500">{supplier.notes}</p>}
        </div>
      )}

      {/* Purchases & Payments Tabs */}
      <Tabs defaultValue="purchases" className="w-full">
        <TabsList className="grid w-full grid-cols-2 rounded-xl">
          <TabsTrigger value="purchases" className="rounded-lg text-xs font-bold">
            {t("purchasesTab")} ({purchases.length})
          </TabsTrigger>
          <TabsTrigger value="payments" className="rounded-lg text-xs font-bold">
            {t("paymentsTab")} ({payments.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="purchases" className="mt-3">
          {purchasesQuery.isLoading ? (
            <CardSkeleton />
          ) : purchasesQuery.isError ? (
            <ErrorState error={purchasesQuery.error} onRetry={() => purchasesQuery.refetch()} />
          ) : purchases.length === 0 ? (
            <EmptyState
              icon={Package}
              title={t("noPurchasesTitle")}
              body={t("noPurchasesBody")}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
              {purchases.map((p) => (
                <div key={p.id} className="p-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-neutral-900 truncate">
                        {p.bill_no || t("stockPurchaseLabel")}
                      </p>
                      <p className="text-[11px] text-neutral-500">
                        {formatDate(p.purchase_date, locale)} · {p.lines.length} {t("itemsCount")}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      {canSeeCost && p.total_paise !== null && (
                        <p className="text-sm font-bold text-neutral-900 tabular-nums">
                          {formatPaise(p.total_paise)}
                        </p>
                      )}
                      <p className="text-[11px] text-neutral-500 tabular-nums">
                        {t("paidLabel")}: {formatPaise(p.amount_paid_paise)}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="payments" className="mt-3">
          {paymentsQuery.isLoading ? (
            <CardSkeleton />
          ) : paymentsQuery.isError ? (
            <ErrorState error={paymentsQuery.error} onRetry={() => paymentsQuery.refetch()} />
          ) : payments.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title={t("noPaymentsTitle")}
              body={t("noPaymentsBody")}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
              {payments.map((exp) => (
                <div key={exp.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-neutral-900">
                      {tKhata(`modes.${exp.paid_via}`)}
                    </p>
                    <p className="text-[11px] text-neutral-500 truncate">
                      {formatDate(exp.expense_date, locale)}
                      {exp.note ? ` · ${exp.note}` : ""}
                    </p>
                  </div>
                  <p className="text-sm font-bold text-emerald-700 tabular-nums shrink-0">
                    {formatPaise(exp.amount_paise)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      <SupplierFormSheet open={editOpen} onOpenChange={setEditOpen} supplier={supplier} />
      <PaySupplierSheet open={payOpen} onOpenChange={setPayOpen} supplier={supplier} />
    </div>
  );
}

export default function SupplierDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 px-4 py-4">
          <CardSkeleton />
        </div>
      }
    >
      <SupplierDetailContent />
    </Suspense>
  );
}
