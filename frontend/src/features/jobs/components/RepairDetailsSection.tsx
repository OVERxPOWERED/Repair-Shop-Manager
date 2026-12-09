"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, MoreVertical, Trash2, Edit2, QrCode, CreditCard, Package, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatPaise } from "@/lib/format/money";
import { usePermission } from "@/lib/auth/store";
import {
  useJobLineItems,
  useDeleteLineItem,
  type JobLineItem,
} from "@/features/billing/api";
import type { Job } from "../api";

export interface RepairDetailsSectionProps {
  job: Job;
  canEdit: boolean;
  onOpenAddLineItem: () => void;
  onOpenAddStockPart: () => void;
  onEditLineItem: (item: JobLineItem) => void;
  onOpenPayment: () => void;
  onOpenUpiQr: () => void;
  shopUpiId?: string | null;
  trackInventory?: boolean;
}

export function RepairDetailsSection({
  job,
  canEdit,
  onOpenAddLineItem,
  onOpenAddStockPart,
  onEditLineItem,
  onOpenPayment,
  onOpenUpiQr,
  shopUpiId,
  trackInventory = true,
}: RepairDetailsSectionProps) {
  const t = useTranslations("billing");
  const canSeeCost = usePermission("money.see_cost_profit");
  const canRecordPayment = usePermission("payments.record");
  const canViewInventory = usePermission("inventory.view");
  const showAddStockPart = canViewInventory && trackInventory;

  const { data: lineItems = [], isLoading } = useJobLineItems(job.id);
  const deleteMutation = useDeleteLineItem(job.id);

  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  const isLockedOrInvoiced = job.is_locked; // In Phase 1, delivery/cancellation locks job
  const canModifyItems = canEdit && !isLockedOrInvoiced;

  const totalPaise = job.total_paise ?? 0;
  const displayTotal = totalPaise > 0 ? totalPaise : job.estimate_paise;
  const paidPaise = job.paid_paise ?? 0;
  const balancePaise = job.balance_paise ?? Math.max(0, displayTotal - paidPaise);
  const costPaise = job.cost_paise ?? 0;
  const marginPaise = totalPaise - costPaise;
  const hasNegativeStock =
    Boolean(job.negative_stock_warning) || lineItems.some((li) => Boolean(li.negative_stock_warning));

  const handleDelete = async (item: JobLineItem) => {
    setActiveMenuId(null);
    if (!window.confirm(t("lineItems.deleteConfirm", { description: item.description }))) {
      return;
    }
    try {
      await deleteMutation.mutateAsync(item.id);
      toast.success(t("lineItems.deletedSuccess"));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t("lineItems.deleteFailed");
      toast.error(msg);
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-5 shadow-sm space-y-4">
      {/* Header */}
      <div className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
              {t("repairDetails.title")}
            </h3>
            <p className="text-xs text-neutral-500 font-medium">
              {t("repairDetails.subtitle")}
            </p>
          </div>

          {!canModifyItems && isLockedOrInvoiced ? (
            <Badge variant="outline" className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 shrink-0">
              {t("lineItems.jobLocked")}
            </Badge>
          ) : null}
        </div>

        {canModifyItems && (
          <div className="flex items-center gap-2 flex-wrap">
            {showAddStockPart && (
              <Button
                type="button"
                size="sm"
                onClick={onOpenAddStockPart}
                className="h-9 rounded-xl gap-1.5 font-semibold text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-100"
              >
                <Package className="w-3.5 h-3.5" />
                {t("lineItems.addFromStockButton")}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant={showAddStockPart ? "outline" : "default"}
              onClick={onOpenAddLineItem}
              className={`h-9 rounded-xl gap-1.5 font-semibold text-xs ${
                showAddStockPart
                  ? ""
                  : "bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-100"
              }`}
            >
              <Plus className="w-3.5 h-3.5" />
              {t("lineItems.addButton")}
            </Button>
          </div>
        )}
      </div>

      {hasNegativeStock && (
        <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{t("lineItems.negativeStockBanner")}</span>
        </div>
      )}

      {/* Line Items List */}
      <div className="divide-y divide-neutral-100 dark:divide-neutral-800/80">
        {isLoading ? (
          <div className="py-6 text-center text-xs text-neutral-400">
            {t("common.loading")}
          </div>
        ) : lineItems.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-xs text-neutral-400 font-medium">
              {t("lineItems.emptyState")}
            </p>
          </div>
        ) : (
          lineItems.map((item) => (
            <div
              key={item.id}
              className="py-3 flex items-start justify-between gap-3 text-sm relative group"
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap mb-0.5">
                  <span className="text-[10px] uppercase font-bold tracking-wider px-1.5 py-0.5 rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                    {t(`lineItems.kinds.${item.kind}`)}
                  </span>
                  {item.item_id && item.stock_status && (
                    <Badge
                      variant="outline"
                      className={`text-[10px] font-bold px-1.5 py-0 ${
                        item.stock_status === "used"
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                          : "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800"
                      }`}
                    >
                      {t(`lineItems.stockStatus.${item.stock_status}`)}
                    </Badge>
                  )}
                  {item.negative_stock_warning && (
                    <Badge
                      variant="outline"
                      className="text-[10px] font-bold px-1.5 py-0 bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 gap-0.5"
                    >
                      <AlertTriangle className="w-2.5 h-2.5" />
                      {t("lineItems.negativeStockBadge")}
                    </Badge>
                  )}
                  <span className="font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                    {item.description}
                  </span>
                </div>

                <div className="text-xs text-neutral-500 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span>
                    {item.quantity} × {formatPaise(item.unit_price_paise)}
                  </span>
                  {item.discount_paise > 0 && (
                    <span className="text-emerald-600 font-medium">
                      -{formatPaise(item.discount_paise)}
                    </span>
                  )}
                  {canSeeCost && item.unit_cost_paise !== undefined && item.unit_cost_paise > 0 && (
                    <span className="text-neutral-400 text-[11px]">
                      ({t("lineItems.costPrefix")}: {formatPaise(item.unit_cost_paise)})
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="font-bold text-neutral-900 dark:text-white">
                  {formatPaise(item.line_total_paise)}
                </div>

                {canModifyItems && (
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveMenuId(activeMenuId === item.id ? null : item.id)
                      }
                      className="p-1 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-400"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </button>

                    {activeMenuId === item.id && (
                      <div className="absolute right-0 top-7 w-32 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl shadow-lg p-1 z-20 flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveMenuId(null);
                            onEditLineItem(item);
                          }}
                          className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg text-left"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          {t("common.edit")}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(item)}
                          className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg text-left"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          {t("common.delete")}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Totals & Dues Card */}
      <div className="bg-neutral-50 dark:bg-neutral-800/60 rounded-2xl p-4 space-y-2 border border-neutral-100 dark:border-neutral-800">
        <div className="flex justify-between items-center text-xs text-neutral-500 font-medium">
          <span>{totalPaise > 0 ? t("repairDetails.subtotal") : t("repairDetails.estimatedTotal")}</span>
          <span className="font-semibold text-neutral-800 dark:text-neutral-200">
            {formatPaise(displayTotal)}
          </span>
        </div>

        <div className="flex justify-between items-center text-xs text-neutral-500 font-medium">
          <span>{t("repairDetails.amountPaid")}</span>
          <span className="font-semibold text-neutral-800 dark:text-neutral-200">
            {formatPaise(paidPaise)}
          </span>
        </div>

        <div className="pt-2 border-t border-neutral-200/80 dark:border-neutral-700 flex justify-between items-center">
          <span className="text-sm font-bold text-neutral-900 dark:text-white">
            {t("repairDetails.balanceDue")}
          </span>
          <span
            className={`text-base font-extrabold ${
              balancePaise > 0
                ? "text-rose-600 dark:text-rose-400"
                : "text-emerald-600 dark:text-emerald-400"
            }`}
          >
            {formatPaise(balancePaise)}
          </span>
        </div>

        {canSeeCost && job.cost_paise !== undefined && (lineItems.length > 0 || costPaise > 0) && (
          <div className="pt-2 border-t border-neutral-200/80 dark:border-neutral-700 grid grid-cols-2 gap-2 text-xs">
            <div className="flex flex-col">
              <span className="text-neutral-500">{t("repairDetails.partsCost")}</span>
              <span className="font-bold text-neutral-800 dark:text-neutral-200 tabular-nums">
                {formatPaise(costPaise)}
              </span>
            </div>
            <div className="flex flex-col text-right">
              <span className="text-neutral-500">{t("repairDetails.margin")}</span>
              <span
                className={`font-bold tabular-nums ${
                  marginPaise >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-rose-600 dark:text-rose-400"
                }`}
              >
                {formatPaise(marginPaise)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Payment & UPI Quick Actions */}
      <div className="flex gap-2 pt-1">
        {canRecordPayment && (
          <Button
            type="button"
            onClick={onOpenPayment}
            className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs gap-1.5 shadow-sm"
          >
            <CreditCard className="w-4 h-4" />
            {t("payment.recordButton")}
          </Button>
        )}

        {Boolean(shopUpiId) && balancePaise > 0 && (
          <Button
            type="button"
            variant="outline"
            onClick={onOpenUpiQr}
            className="h-11 px-4 rounded-xl border-neutral-200 dark:border-neutral-700 font-semibold text-xs gap-1.5"
          >
            <QrCode className="w-4 h-4 text-emerald-600" />
            {t("upiQr.buttonLabel")}
          </Button>
        )}
      </div>
    </div>
  );
}
