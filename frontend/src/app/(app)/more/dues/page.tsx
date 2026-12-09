"use client";

import React, { useDeferredValue, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  MessageCircle,
  Search,
  Wallet,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { todayIst } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import { useCurrentShopDetails } from "@/features/billing/api";
import { useDues, type DuesCustomer } from "@/features/khata/api";
import { CollectDuesSheet } from "@/features/khata/CollectDuesSheet";
import { isPhoneMasked, sendDuesReminderWhatsApp } from "@/features/messages/whatsapp";

function ageDaysSince(ymd: string | null, todayYmd: string): number | null {
  if (!ymd) return null;
  const diff = Date.parse(`${todayYmd}T00:00:00Z`) - Date.parse(`${ymd}T00:00:00Z`);
  if (Number.isNaN(diff)) return null;
  return Math.max(0, Math.round(diff / 86_400_000));
}

export default function DuesPage() {
  const router = useRouter();
  const t = useTranslations("khata.dues");
  const { locale } = useLocaleStore();

  const canViewPayments = usePermission("payments.view");
  const canRecordPayments = usePermission("payments.record");

  const [sort, setSort] = useState<"balance" | "age">("balance");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearch = useDeferredValue(searchQuery);
  const [collectTarget, setCollectTarget] = useState<DuesCustomer | null>(null);

  const { data: currentShop } = useCurrentShopDetails();
  const duesQuery = useDues({
    sort,
    q: deferredSearch,
    enabled: canViewPayments,
  });

  if (!canViewPayments) {
    return (
      <div className="min-h-screen bg-neutral-50 dark:bg-background pb-24">
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-background/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-border px-4 py-3.5">
          <div className="max-w-xl mx-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label={t("back")}
              className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-muted flex items-center justify-center text-neutral-600 dark:text-foreground hover:bg-neutral-200"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-base font-bold">{t("title")}</h1>
          </div>
        </header>
        <PermissionDenied />
      </div>
    );
  }

  const items = duesQuery.data?.items ?? [];
  const totalPaise = duesQuery.data?.meta?.total_paise ?? 0;
  const todayYmd = todayIst();

  const handleWhatsAppReminder = async (row: DuesCustomer) => {
    if (!row.phone || isPhoneMasked(row.phone)) return;
    await sendDuesReminderWhatsApp(
      row.phone,
      {
        customerName: row.name,
        shopName: currentShop?.name || "Repair Shop",
        balancePaise: row.balance_paise,
        upiVpa: currentShop?.upi_id,
      },
      locale,
    );
  };

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-background pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-background/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-border px-4 py-3 space-y-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label={t("back")}
              className="w-9 h-9 rounded-full bg-neutral-100 dark:bg-muted flex items-center justify-center text-neutral-600 dark:text-foreground hover:bg-neutral-200 shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-neutral-950 dark:text-foreground truncate">
                {t("title")}
              </h1>
              <p className="text-[11px] text-neutral-500 dark:text-muted-foreground truncate">
                {t("subtitle")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 bg-neutral-100 dark:bg-muted p-1 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => setSort("balance")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                sort === "balance"
                  ? "bg-white dark:bg-background text-neutral-950 dark:text-foreground shadow-sm"
                  : "text-neutral-600 dark:text-muted-foreground"
              }`}
            >
              {t("sortAmount")}
            </button>
            <button
              type="button"
              onClick={() => setSort("age")}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all ${
                sort === "age"
                  ? "bg-white dark:bg-background text-neutral-950 dark:text-foreground shadow-sm"
                  : "text-neutral-600 dark:text-muted-foreground"
              }`}
            >
              {t("sortOldest")}
            </button>
          </div>
        </div>

        {/* Search */}
        <div className="max-w-xl mx-auto relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("searchPlaceholder")}
            className="pl-9 h-9 rounded-xl text-sm bg-neutral-100/70 dark:bg-muted/50 border-transparent focus-visible:bg-background"
          />
        </div>
      </header>

      <main className="max-w-xl mx-auto px-4 pt-4 space-y-3">
        {/* Header Total Card */}
        <div className="rounded-2xl bg-neutral-950 text-white p-4 shadow-sm flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
              {t("toCollectLabel")}
            </p>
            <p className="text-2xl font-black tabular-nums mt-0.5">
              {formatPaise(totalPaise)}
            </p>
          </div>
          <Badge variant="secondary" className="bg-neutral-800 text-neutral-200 border-neutral-700 text-xs font-semibold">
            {t("customersCount", { count: duesQuery.data?.meta?.count ?? items.length })}
          </Badge>
        </div>

        {/* Content */}
        {duesQuery.isLoading ? (
          <ListSkeleton rows={5} />
        ) : duesQuery.isError ? (
          <ErrorState error={duesQuery.error} onRetry={duesQuery.refetch} />
        ) : items.length === 0 ? (
          <div className="rounded-2xl border bg-card p-6">
            <EmptyState
              icon={CheckCircle2}
              title={searchQuery ? t("noSearchResultsTitle") : t("emptyTitle")}
              body={searchQuery ? t("noSearchResultsBody") : t("emptyBody")}
            />
          </div>
        ) : (
          <div className="space-y-2.5">
            {items.map((row) => {
              const ageDays = ageDaysSince(row.oldest_due_date, todayYmd);
              const canWhatsApp = Boolean(row.phone) && !isPhoneMasked(row.phone);

              return (
                <div
                  key={row.id}
                  className="rounded-2xl border bg-card p-3.5 shadow-sm space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => router.push(`/customers/detail/?id=${row.id}&tab=ledger`)}
                        className="text-left group"
                      >
                        <p className="text-sm font-bold text-foreground group-hover:underline truncate">
                          {row.name}
                        </p>
                      </button>

                      <div className="flex items-center gap-2 flex-wrap mt-1 text-xs text-muted-foreground">
                        {ageDays !== null && (
                          <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-300 bg-amber-500/10 px-2 py-0.5 rounded-full text-[11px]">
                            <Clock className="w-3 h-3" />
                            {ageDays === 0 ? t("ageToday") : t("ageDays", { count: ageDays })}
                          </span>
                        )}
                        {row.open_jobs_count > 0 && (
                          <span className="text-[11px] bg-muted px-2 py-0.5 rounded-full">
                            {t("openJobsCount", { count: row.open_jobs_count })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-base font-black tabular-nums text-rose-600 dark:text-rose-400">
                        {formatPaise(row.balance_paise)}
                      </p>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-2 pt-1 border-t border-border/60">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!canWhatsApp}
                      onClick={() => handleWhatsAppReminder(row)}
                      className="h-9 rounded-xl text-xs font-semibold gap-1.5 flex-1 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40"
                    >
                      <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{t("remindBtn")}</span>
                    </Button>

                    {canRecordPayments && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setCollectTarget(row)}
                        className="h-9 rounded-xl text-xs font-bold gap-1.5 flex-1 bg-neutral-900 text-white hover:bg-neutral-800 dark:bg-white dark:text-neutral-900"
                      >
                        <Wallet className="w-3.5 h-3.5 shrink-0" />
                        <span>{t("collectBtn")}</span>
                      </Button>
                    )}

                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => router.push(`/customers/detail/?id=${row.id}&tab=ledger`)}
                      className="h-9 rounded-xl text-xs font-semibold gap-1 px-2.5 shrink-0"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>{t("ledgerBtn")}</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {collectTarget && (
        <CollectDuesSheet
          open={Boolean(collectTarget)}
          onOpenChange={(open) => {
            if (!open) setCollectTarget(null);
          }}
          customerId={collectTarget.id}
          customerName={collectTarget.name}
          balancePaise={collectTarget.balance_paise}
        />
      )}
    </div>
  );
}
