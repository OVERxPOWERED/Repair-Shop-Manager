"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  ExternalLink,
  FileDown,
  Loader2,
  Plus,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { formatDate } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import { sharePdf } from "@/native/share";
import { useCustomerLedger, type CustomerLedgerItem } from "@/features/khata/api";
import { CollectDuesSheet } from "@/features/khata/CollectDuesSheet";
import { LedgerEntrySheet } from "@/features/khata/LedgerEntrySheet";

export interface CustomerLedgerSectionProps {
  customerId: string;
  customerName: string;
}

export function CustomerLedgerSection({
  customerId,
  customerName,
}: CustomerLedgerSectionProps) {
  const t = useTranslations("khata.dues");
  const { locale } = useLocaleStore();

  const canViewPayments = usePermission("payments.view");
  const canRecordPayments = usePermission("payments.record");
  const canRefundPayments = usePermission("payments.refund");

  const [collectOpen, setCollectOpen] = useState(false);
  const [entryOpen, setEntryOpen] = useState(false);
  const [isSharingPdf, setIsSharingPdf] = useState(false);

  const { data: ledger, isLoading, isError, error, refetch } = useCustomerLedger(
    customerId,
    canViewPayments,
  );

  if (!canViewPayments) {
    return <PermissionDenied />;
  }

  if (isLoading) {
    return <ListSkeleton rows={5} />;
  }

  if (isError || !ledger) {
    return <ErrorState error={error} onRetry={refetch} />;
  }

  const balancePaise = ledger.balance_paise;
  const items = ledger.items;

  const handleSharePdf = async () => {
    setIsSharingPdf(true);
    try {
      const safeName = customerName.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "") || "customer";
      await sharePdf({
        url: `/customers/${customerId}/ledger/statement.pdf`,
        filename: `statement-${safeName}.pdf`,
        dialogTitle: t("shareStatementBtn"),
      });
    } catch {
      toast.error(t("shareStatementFailed"));
    } finally {
      setIsSharingPdf(false);
    }
  };

  const kindLabel = (item: CustomerLedgerItem) => {
    switch (item.kind) {
      case "job_delivered":
        return t("kindJobDelivered");
      case "sale_completed":
        return t("kindSaleCompleted");
      case "sale_return":
        return t("kindSaleReturn");
      case "payment":
        return item.mode ? `${t("kindPayment")} · ${item.mode.toUpperCase()}` : t("kindPayment");
      case "refund":
        return item.mode ? `${t("kindRefund")} · ${item.mode.toUpperCase()}` : t("kindRefund");
      case "opening_balance":
        return t("kindOpeningBalance");
      case "adjustment":
        return t("kindAdjustment");
      default:
        return item.kind;
    }
  };

  return (
    <div className="space-y-4">
      {/* Balance Summary Card */}
      <div className="rounded-2xl border bg-card p-4 space-y-3 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t("currentBalanceLabel")}
            </p>
            <p
              className={`text-2xl font-black tabular-nums mt-0.5 ${
                balancePaise > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : balancePaise < 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-foreground"
              }`}
            >
              {formatPaise(balancePaise)}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {balancePaise > 0
                ? t("balanceStatusDue")
                : balancePaise < 0
                ? t("balanceStatusCredit", { amount: formatPaise(Math.abs(balancePaise)) })
                : t("balanceStatusSettled")}
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleSharePdf}
            disabled={isSharingPdf}
            className="h-9 rounded-xl text-xs font-semibold gap-1.5 shrink-0"
          >
            {isSharingPdf ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileDown className="w-3.5 h-3.5" />
            )}
            <span>{t("shareStatementBtn")}</span>
          </Button>
        </div>

        {/* Action Buttons */}
        {(canRecordPayments || canRefundPayments) && (
          <div className="flex flex-wrap gap-2 pt-1">
            {canRecordPayments && (
              <Button
                type="button"
                size="sm"
                onClick={() => setCollectOpen(true)}
                className="flex-1 min-w-[130px] h-10 rounded-xl bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900 text-xs font-bold gap-1.5"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>{t("collectBtn")}</span>
              </Button>
            )}
            {canRefundPayments && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEntryOpen(true)}
                className="flex-1 min-w-[150px] h-10 rounded-xl text-xs font-semibold gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t("addEntryBtn")}</span>
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Statement Lines */}
      <div className="space-y-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground px-1">
          {t("statementTitle")} ({items.length})
        </h3>

        {items.length === 0 ? (
          <div className="rounded-2xl border bg-card p-6">
            <EmptyState
              icon={BookOpen}
              title={t("ledgerEmptyTitle")}
              body={t("ledgerEmptyBody")}
            />
          </div>
        ) : (
          <div className="rounded-2xl border bg-card divide-y divide-border overflow-hidden shadow-sm">
            {items.map((item) => {
              const isDebit = item.amount_paise > 0;
              return (
                <div key={item.id} className="p-3.5 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                        isDebit
                          ? "bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400"
                          : "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400"
                      }`}
                    >
                      {isDebit ? (
                        <ArrowUpRight className="w-4 h-4" />
                      ) : (
                        <ArrowDownLeft className="w-4 h-4" />
                      )}
                    </div>

                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge variant="secondary" className="text-[10px] font-semibold px-1.5 py-0">
                          {kindLabel(item)}
                        </Badge>
                        <span className="text-[11px] text-muted-foreground">
                          {formatDate(`${item.date}T00:00:00Z`, locale)}
                        </span>
                      </div>

                      <p className="text-sm font-semibold text-foreground break-words">
                        {item.description}
                      </p>

                      {item.reference && (
                        <p className="text-[11px] font-mono text-muted-foreground">
                          Ref: {item.reference}
                        </p>
                      )}
                      {item.reason && item.reason !== item.description && (
                        <p className="text-[11px] text-muted-foreground">{item.reason}</p>
                      )}

                      {item.job_id && (
                        <Link
                          href={`/jobs/detail/?id=${item.job_id}`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          <span>{t("openJobLink", { jobNo: item.job_no ?? "" })}</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      )}
                      {item.sale_id && (
                        <Link
                          href={`/pos/sales/detail/?id=${item.sale_id}`}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                        >
                          <span>{t("openSaleLink", { saleNo: item.sale_no ?? "" })}</span>
                          <ExternalLink className="w-3 h-3" />
                        </Link>
                      )}
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-bold tabular-nums ${
                        isDebit
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {isDebit ? "+" : "-"}
                      {formatPaise(Math.abs(item.amount_paise))}
                    </p>
                    <p className="text-[11px] text-muted-foreground tabular-nums mt-0.5">
                      {t("runningBalShort", { amount: formatPaise(item.running_balance_paise) })}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {canRecordPayments && (
        <CollectDuesSheet
          open={collectOpen}
          onOpenChange={setCollectOpen}
          customerId={customerId}
          customerName={customerName}
          balancePaise={balancePaise}
        />
      )}

      {canRefundPayments && (
        <LedgerEntrySheet
          open={entryOpen}
          onOpenChange={setEntryOpen}
          customerId={customerId}
          customerName={customerName}
        />
      )}
    </div>
  );
}
