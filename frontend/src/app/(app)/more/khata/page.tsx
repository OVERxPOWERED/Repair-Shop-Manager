"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Coins,
  Package,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
  Wrench,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { todayIst } from "@/lib/format/date";
import { useKhataSummary } from "@/features/khata/api";
import {
  canStepNextDay,
  canStepNextMonth,
  formatDayLabel,
  formatKhataPaise,
  formatMonthLabel,
  formatShortDay,
  stepDayYmd,
  stepMonthYmd,
} from "@/features/khata/khata-utils";
import { expenseCategoryLabel } from "@/features/khata/register-utils";

type PeriodMode = "day" | "month";

export default function KhataProfitPage() {
  const router = useRouter();
  const t = useTranslations("khata.profit");
  const tKhata = useTranslations("khata");
  const tRoot = useTranslations();
  const { locale } = useLocaleStore();

  const canViewBasic = usePermission("reports.view_basic");
  const canViewProfitPerm = usePermission("reports.view_profit");
  const canSeeCostPerm = usePermission("money.see_cost_profit");
  const canManageExpenses = usePermission("expenses.manage");
  const canViewPayments = usePermission("payments.view");

  const today = todayIst();
  const [period, setPeriod] = useState<PeriodMode>("day");
  const [selectedDate, setSelectedDate] = useState<string>(today);

  const summaryQuery = useKhataSummary({
    period,
    date: selectedDate,
    enabled: canViewBasic,
  });

  const canStepNext =
    period === "day" ? canStepNextDay(selectedDate, today) : canStepNextMonth(selectedDate, today);

  const isCurrentPeriod =
    period === "day" ? selectedDate === today : selectedDate.slice(0, 7) === today.slice(0, 7);

  const handleStep = (delta: number) => {
    if (period === "day") {
      const next = stepDayYmd(selectedDate, delta);
      if (next <= today) setSelectedDate(next);
    } else {
      const next = stepMonthYmd(selectedDate, delta);
      if (next.slice(0, 7) <= today.slice(0, 7)) setSelectedDate(next);
    }
  };

  const handleSelectPeriod = (nextPeriod: PeriodMode) => {
    setPeriod(nextPeriod);
    if (nextPeriod === "day" && selectedDate > today) {
      setSelectedDate(today);
    }
  };

  const activeDailyRows = useMemo(() => {
    const rows = summaryQuery.data?.daily ?? [];
    return rows.filter(
      (r) => r.earned !== 0 || r.money_in !== 0 || (r.profit !== null && r.profit !== 0),
    );
  }, [summaryQuery.data]);

  const maxDailyMagnitude = useMemo(() => {
    let maxVal = 1;
    for (const r of activeDailyRows) {
      maxVal = Math.max(maxVal, Math.abs(r.earned), Math.abs(r.money_in), Math.abs(r.profit ?? 0));
    }
    return maxVal;
  }, [activeDailyRows]);

  if (!canViewBasic) {
    return (
      <div className="min-h-screen bg-neutral-50 dark:bg-background pb-24">
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-background/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-border px-4 py-3.5">
          <div className="max-w-xl mx-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label={tKhata("back")}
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

  const data = summaryQuery.data;
  const canShowProfit = Boolean(
    canViewProfitPerm && canSeeCostPerm && data?.can_see_profit && data?.profit !== null,
  );

  const isEmptyPeriod = Boolean(
    data &&
      data.earned_total === 0 &&
      data.earned_jobs === 0 &&
      data.earned_sales === 0 &&
      data.returns === 0 &&
      data.money_in.total === 0 &&
      (data.expenses_total ?? 0) === 0 &&
      (data.parts_purchases_total ?? 0) === 0 &&
      data.jobs_received === 0 &&
      data.jobs_delivered === 0 &&
      data.sales_count === 0,
  );

  const periodLabel =
    period === "day" ? formatDayLabel(selectedDate, locale) : formatMonthLabel(selectedDate, locale);

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-background pb-24">
      {/* Header + Day/Month Toggle + Date Stepper */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-background/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-border px-4 py-3 space-y-2.5">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label={tKhata("back")}
              className="w-10 h-10 rounded-full bg-neutral-100 dark:bg-muted flex items-center justify-center text-neutral-600 dark:text-foreground hover:bg-neutral-200 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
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

          <div
            role="tablist"
            aria-label={t("title")}
            className="flex items-center gap-1 bg-neutral-100 dark:bg-muted p-1 rounded-xl shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={period === "day"}
              onClick={() => handleSelectPeriod("day")}
              className={`min-h-9 px-3 rounded-lg text-xs font-bold transition-colors ${
                period === "day"
                  ? "bg-white dark:bg-card text-neutral-950 dark:text-foreground shadow-sm"
                  : "text-neutral-600 dark:text-muted-foreground"
              }`}
            >
              {t("day")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={period === "month"}
              onClick={() => handleSelectPeriod("month")}
              className={`min-h-9 px-3 rounded-lg text-xs font-bold transition-colors ${
                period === "month"
                  ? "bg-white dark:bg-card text-neutral-950 dark:text-foreground shadow-sm"
                  : "text-neutral-600 dark:text-muted-foreground"
              }`}
            >
              {t("month")}
            </button>
          </div>
        </div>

        {/* Date Stepper */}
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2 bg-neutral-100/80 dark:bg-muted/60 rounded-xl p-1">
          <button
            type="button"
            onClick={() => handleStep(-1)}
            aria-label={t("prevPeriod")}
            className="w-10 h-10 rounded-lg bg-white dark:bg-card border border-neutral-200/80 dark:border-border flex items-center justify-center text-neutral-700 dark:text-foreground hover:bg-neutral-50 active:scale-95 transition-all shrink-0"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>

          <div className="flex items-center justify-center gap-2 min-w-0 flex-1 px-1">
            <span className="text-xs font-bold text-neutral-900 dark:text-foreground truncate">
              {periodLabel}
            </span>
            {!isCurrentPeriod && (
              <button
                type="button"
                onClick={() => setSelectedDate(today)}
                className="px-2 py-0.5 rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-[10px] font-bold shrink-0"
              >
                {period === "day" ? t("today") : t("thisMonth")}
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleStep(1)}
            disabled={!canStepNext}
            aria-label={t("nextPeriod")}
            className="w-10 h-10 rounded-lg bg-white dark:bg-card border border-neutral-200/80 dark:border-border flex items-center justify-center text-neutral-700 dark:text-foreground hover:bg-neutral-50 active:scale-95 transition-all disabled:opacity-40 disabled:pointer-events-none shrink-0"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        {summaryQuery.isPending ? (
          <div className="space-y-3" data-testid="khata-loading">
            <Skeleton className="h-32 w-full rounded-3xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        ) : summaryQuery.isError || !data ? (
          <ErrorState error={summaryQuery.error} onRetry={() => summaryQuery.refetch()} />
        ) : isEmptyPeriod ? (
          <EmptyState
            icon={Wallet}
            title={t("emptyTitle")}
            body={t("emptyBody")}
          />
        ) : (
          <>
            {/* 1. Hero Card: Profit (or Earned when profit hidden) */}
            {canShowProfit && data.profit !== null ? (
              <section
                aria-label={t("heroProfit")}
                className="rounded-3xl bg-neutral-950 text-white p-5 shadow-sm space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                    {t("heroProfit")}
                  </span>
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      data.profit >= 0
                        ? "bg-emerald-500/20 text-emerald-400"
                        : "bg-rose-500/20 text-rose-400"
                    }`}
                  >
                    {data.profit >= 0 ? (
                      <TrendingUp className="w-4 h-4" />
                    ) : (
                      <TrendingDown className="w-4 h-4" />
                    )}
                  </div>
                </div>
                <p
                  data-testid="khata-hero-profit"
                  className={`text-3xl font-black tracking-tight tabular-nums ${
                    data.profit >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {formatKhataPaise(data.profit)}
                </p>
                <p className="text-xs text-neutral-300 leading-relaxed">{t("profitHelp")}</p>
              </section>
            ) : (
              <section
                aria-label={t("heroEarned")}
                className="rounded-3xl bg-neutral-950 text-white p-5 shadow-sm space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-neutral-400">
                    {t("heroEarned")}
                  </span>
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                </div>
                <p
                  data-testid="khata-hero-earned"
                  className="text-3xl font-black tracking-tight tabular-nums text-white"
                >
                  {formatKhataPaise(data.earned_total)}
                </p>
                <p className="text-xs text-neutral-400">
                  {t("countsSummary", {
                    delivered: data.jobs_delivered,
                    received: data.jobs_received,
                    sales: data.sales_count,
                  })}
                </p>
              </section>
            )}

            {/* 2. Earned Card */}
            <section className="bg-white dark:bg-card rounded-2xl border border-neutral-200/90 dark:border-border shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <Wrench className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-bold text-neutral-950 dark:text-foreground">
                    {t("earnedTitle")}
                  </h2>
                </div>
                <span
                  data-testid="khata-earned-total"
                  className="text-base font-black tabular-nums text-neutral-950 dark:text-foreground"
                >
                  {formatKhataPaise(data.earned_total)}
                </span>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-neutral-100 dark:border-border text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-neutral-600 dark:text-muted-foreground">{t("earnedJobs")}</span>
                  <span className="font-semibold tabular-nums text-neutral-900 dark:text-foreground">
                    {formatKhataPaise(data.earned_jobs)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-neutral-600 dark:text-muted-foreground">{t("earnedSales")}</span>
                  <span className="font-semibold tabular-nums text-neutral-900 dark:text-foreground">
                    {formatKhataPaise(data.earned_sales)}
                  </span>
                </div>
                {data.returns > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-rose-700 dark:text-rose-400">{t("returns")}</span>
                    <span className="font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                      -{formatKhataPaise(data.returns)}
                    </span>
                  </div>
                )}
              </div>

              <p className="text-[11px] font-medium text-neutral-500 dark:text-muted-foreground pt-1 border-t border-neutral-100 dark:border-border">
                {t("countsSummary", {
                  delivered: data.jobs_delivered,
                  received: data.jobs_received,
                  sales: data.sales_count,
                })}
              </p>
            </section>

            {/* 3. Parts Cost Card (profit-gated) */}
            {canShowProfit && data.parts_cost_total !== null && (
              <section className="bg-white dark:bg-card rounded-2xl border border-neutral-200/90 dark:border-border shadow-sm p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Package className="w-4 h-4" />
                    </div>
                    <h2 className="text-sm font-bold text-neutral-950 dark:text-foreground">
                      {t("partsCostTitle")}
                    </h2>
                  </div>
                  <span className="text-base font-black tabular-nums text-neutral-950 dark:text-foreground">
                    {formatKhataPaise(data.parts_cost_total)}
                  </span>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-neutral-100 dark:border-border text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-600 dark:text-muted-foreground">
                      {t("partsCostJobs")}
                    </span>
                    <span className="font-semibold tabular-nums text-neutral-900 dark:text-foreground">
                      {formatKhataPaise(data.parts_cost_jobs ?? 0)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-600 dark:text-muted-foreground">
                      {t("partsCostSales")}
                    </span>
                    <span className="font-semibold tabular-nums text-neutral-900 dark:text-foreground">
                      {formatKhataPaise(data.parts_cost_sales ?? 0)}
                    </span>
                  </div>
                </div>
              </section>
            )}

            {/* 4. Expenses Card (profit-gated) */}
            {canShowProfit && data.expenses_total !== null && (
              <section className="bg-white dark:bg-card rounded-2xl border border-neutral-200/90 dark:border-border shadow-sm p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      <Receipt className="w-4 h-4" />
                    </div>
                    <h2 className="text-sm font-bold text-neutral-950 dark:text-foreground">
                      {t("expensesTitle")}
                    </h2>
                  </div>
                  <span className="text-base font-black tabular-nums text-neutral-950 dark:text-foreground">
                    {formatKhataPaise(data.expenses_total)}
                  </span>
                </div>

                {data.expenses_by_category && data.expenses_by_category.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-neutral-100 dark:border-border text-xs">
                    {data.expenses_by_category.slice(0, 4).map((cat) => (
                      <div key={cat.category_id} className="flex items-center justify-between gap-2">
                        <span className="text-neutral-600 dark:text-muted-foreground truncate">
                          {expenseCategoryLabel(tRoot, { code: cat.code, name: cat.name })}
                        </span>
                        <span className="font-semibold tabular-nums text-neutral-900 dark:text-foreground shrink-0">
                          {formatKhataPaise(cat.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-500 dark:text-muted-foreground pt-1 border-t border-neutral-100 dark:border-border">
                    {t("noExpenses")}
                  </p>
                )}

                {canManageExpenses && (
                  <Link
                    href="/more/expenses/"
                    className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline pt-1 min-h-9"
                  >
                    <span>{t("viewExpenses")}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </Link>
                )}
              </section>
            )}

            {/* 5. Money in by mode */}
            <section className="bg-white dark:bg-card rounded-2xl border border-neutral-200/90 dark:border-border shadow-sm p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <Coins className="w-4 h-4" />
                  </div>
                  <h2 className="text-sm font-bold text-neutral-950 dark:text-foreground">
                    {t("moneyInTitle")}
                  </h2>
                </div>
                <span
                  data-testid="khata-money-in-total"
                  className="text-base font-black tabular-nums text-emerald-700 dark:text-emerald-400"
                >
                  {formatKhataPaise(data.money_in.total)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="rounded-xl bg-neutral-50 dark:bg-muted/50 p-2.5 border border-neutral-100 dark:border-border">
                  <p className="text-[11px] font-semibold text-neutral-500 dark:text-muted-foreground">
                    {tKhata("modes.cash")}
                  </p>
                  <p className="text-xs font-bold tabular-nums text-neutral-950 dark:text-foreground mt-0.5">
                    {formatKhataPaise(data.money_in.cash)}
                  </p>
                </div>
                <div className="rounded-xl bg-neutral-50 dark:bg-muted/50 p-2.5 border border-neutral-100 dark:border-border">
                  <p className="text-[11px] font-semibold text-neutral-500 dark:text-muted-foreground">
                    {tKhata("modes.upi")}
                  </p>
                  <p className="text-xs font-bold tabular-nums text-neutral-950 dark:text-foreground mt-0.5">
                    {formatKhataPaise(data.money_in.upi)}
                  </p>
                </div>
                <div className="rounded-xl bg-neutral-50 dark:bg-muted/50 p-2.5 border border-neutral-100 dark:border-border">
                  <p className="text-[11px] font-semibold text-neutral-500 dark:text-muted-foreground">
                    {tKhata("modes.card")}
                  </p>
                  <p className="text-xs font-bold tabular-nums text-neutral-950 dark:text-foreground mt-0.5">
                    {formatKhataPaise(data.money_in.card)}
                  </p>
                </div>
              </div>

              {data.money_in.bank !== 0 && (
                <div className="flex items-center justify-between text-xs pt-1 border-t border-neutral-100 dark:border-border">
                  <span className="text-neutral-600 dark:text-muted-foreground">
                    {tKhata("modes.bank")}
                  </span>
                  <span className="font-semibold tabular-nums">{formatKhataPaise(data.money_in.bank)}</span>
                </div>
              )}
            </section>

            {/* 6. Udhaar given */}
            <section className="bg-white dark:bg-card rounded-2xl border border-neutral-200/90 dark:border-border shadow-sm p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-orange-50 dark:bg-orange-950/40 text-orange-600 dark:text-orange-400 flex items-center justify-center shrink-0">
                    <BookOpen className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-neutral-950 dark:text-foreground">
                      {t("udhaarGivenTitle")}
                    </h2>
                    <p className="text-[11px] text-neutral-500 dark:text-muted-foreground">
                      {t("udhaarGivenHint")}
                    </p>
                  </div>
                </div>
                <span className="text-base font-black tabular-nums text-neutral-950 dark:text-foreground shrink-0">
                  {formatKhataPaise(data.udhaar_given)}
                </span>
              </div>

              {canViewPayments && (
                <Link
                  href="/more/dues/"
                  className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 dark:text-sky-400 hover:underline min-h-9"
                >
                  <span>{t("viewDues")}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </section>

            {/* 7. Spent on parts (stock purchases) — clearly marked not counted in profit */}
            {canShowProfit && data.parts_purchases_total !== null && (
              <section className="bg-neutral-100/80 dark:bg-muted/40 rounded-2xl border border-dashed border-neutral-300 dark:border-border p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <p className="text-xs font-bold text-neutral-800 dark:text-foreground">
                    {t("partsPurchasesTitle")}
                  </p>
                  <Badge
                    variant="outline"
                    className="text-[10px] font-semibold bg-white dark:bg-card text-neutral-600 dark:text-muted-foreground border-neutral-300 dark:border-border"
                  >
                    {t("notCountedInProfit")}
                  </Badge>
                </div>
                <span className="text-sm font-extrabold tabular-nums text-neutral-900 dark:text-foreground shrink-0">
                  {formatKhataPaise(data.parts_purchases_total)}
                </span>
              </section>
            )}

            {/* 8. Month view daily bar list (pure CSS bars) */}
            {period === "month" && data.daily && activeDailyRows.length > 0 && (
              <section className="bg-white dark:bg-card rounded-2xl border border-neutral-200/90 dark:border-border shadow-sm p-4 space-y-3">
                <h2 className="text-sm font-bold text-neutral-950 dark:text-foreground">
                  {t("dailyBreakdownTitle")}
                </h2>
                <div className="space-y-3">
                  {activeDailyRows.map((day) => {
                    const earnedWidthPct = Math.min(
                      100,
                      Math.max(4, Math.round((Math.abs(day.earned) / maxDailyMagnitude) * 100)),
                    );
                    const moneyInWidthPct = Math.min(
                      100,
                      Math.max(4, Math.round((Math.abs(day.money_in) / maxDailyMagnitude) * 100)),
                    );
                    return (
                      <button
                        key={day.date}
                        type="button"
                        onClick={() => {
                          setSelectedDate(day.date);
                          setPeriod("day");
                        }}
                        className="w-full text-left p-2.5 rounded-xl hover:bg-neutral-50 dark:hover:bg-muted/50 border border-neutral-100 dark:border-border transition-colors space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-neutral-900 dark:text-foreground">
                            {formatShortDay(day.date, locale)}
                          </span>
                          <div className="flex items-center gap-2.5 tabular-nums text-[11px]">
                            <span className="text-neutral-600 dark:text-muted-foreground">
                              {t("dailyEarned")}:{" "}
                              <strong className="text-neutral-900 dark:text-foreground">
                                {formatKhataPaise(day.earned)}
                              </strong>
                            </span>
                            {canShowProfit && day.profit !== null && (
                              <span
                                className={
                                  day.profit >= 0
                                    ? "font-bold text-emerald-700 dark:text-emerald-400"
                                    : "font-bold text-rose-600 dark:text-rose-400"
                                }
                              >
                                {t("dailyProfit")}: {formatKhataPaise(day.profit)}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="h-2 w-full rounded-full bg-neutral-100 dark:bg-muted overflow-hidden">
                            <div
                              className="h-full rounded-full bg-neutral-900 dark:bg-sky-400"
                              style={{ width: `${day.earned === 0 ? 0 : earnedWidthPct}%` }}
                            />
                          </div>
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 flex-1 rounded-full bg-neutral-100 dark:bg-muted overflow-hidden">
                              <div
                                className="h-full rounded-full bg-emerald-500"
                                style={{ width: `${day.money_in === 0 ? 0 : moneyInWidthPct}%` }}
                              />
                            </div>
                            <span className="text-[10px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                              {t("dailyMoneyIn")}: {formatKhataPaise(day.money_in)}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
