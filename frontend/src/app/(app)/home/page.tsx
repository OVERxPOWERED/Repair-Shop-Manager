"use client";

import React from "react";
import Link from "next/link";
import {
  Wrench,
  ClipboardList,
  Calendar,
  Plus,
  ShieldCheck,
  ChevronRight,
  Mail,
  RefreshCw,
  Coins,
  Users,
  MapPin,
  Vault,
  BookOpen,
  AlertTriangle,
  Zap,
  ShoppingBag,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useAuthStore, usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { intlLocale } from "@/i18n/config";
import { todayIst } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import { useDashboardSummary, useJobs } from "@/features/jobs/api";
import { useCurrentShopDetails } from "@/features/billing/api";
import { useCurrentRegister, useDues, useKhataSummary } from "@/features/khata/api";
import { formatKhataPaise } from "@/features/khata/khata-utils";
import { useLowStockItems } from "@/features/inventory/api";
import { OpenDrawerSheet } from "@/features/khata/OpenDrawerSheet";
import { usePendingJoinRequests } from "@/features/staff/api";
import { JobCard } from "@/features/jobs/components/JobCard";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { CheckImeiSheet } from "@/features/devices/CheckImeiSheet";

export default function HomePage() {
  const t = useTranslations("home");
  const tKhata = useTranslations("khata");
  const locale = useLocaleStore((s) => s.locale);
  const { user, pendingInvites } = useAuthStore();
  const canViewReports = usePermission("reports.view_basic");
  const canViewProfit = usePermission("reports.view_profit");
  const canSeeCostProfit = usePermission("money.see_cost_profit");
  const canManageStaff = usePermission("staff.manage");
  const canCloseRegister = usePermission("register.close");
  const canViewPayments = usePermission("payments.view");
  const canViewInventory = usePermission("inventory.view");
  const canSellPos = usePermission("pos.sell");
  const { data: currentShop } = useCurrentShopDetails();
  const trackInventory = currentShop?.track_inventory === true;
  const { data: pendingStaffRequests = [] } = usePendingJoinRequests();
  const [stolenCheckOpen, setStolenCheckOpen] = React.useState(false);
  const [openDrawerSheetOpen, setOpenDrawerSheetOpen] = React.useState(false);

  const {
    data: currentRegister,
    isLoading: isLoadingRegister,
    refetch: refetchRegister,
  } = useCurrentRegister(canCloseRegister);

  const { data: duesSummary, refetch: refetchDues } = useDues({
    pageSize: 1,
    enabled: canViewPayments,
  });
  const totalDuePaise = duesSummary?.meta?.total_paise ?? 0;

  const { data: lowStockItems = [], refetch: refetchLowStock } = useLowStockItems(
    canViewInventory && trackInventory,
  );

  const today = todayIst();
  const {
    data: summary,
    isLoading: isLoadingSummary,
    isRefetching: isRefetchingSummary,
    refetch: refetchSummary,
  } = useDashboardSummary(today);

  const {
    data: khataToday,
    isLoading: isLoadingKhataToday,
    isRefetching: isRefetchingKhataToday,
    refetch: refetchKhataToday,
  } = useKhataSummary({ period: "day", date: today, enabled: canViewReports });

  const {
    data: recentJobsData,
    isLoading: isLoadingRecent,
    isRefetching: isRefetchingRecent,
    refetch: refetchRecent,
  } = useJobs({ ordering: "-created_at", page_size: 5 });

  const {
    data: visitsTodayData,
    isRefetching: isRefetchingVisitsToday,
    refetch: refetchVisitsToday,
  } = useJobs({ visits_today: true, page_size: 1 });

  const isRefreshing =
    isRefetchingSummary || isRefetchingRecent || isRefetchingVisitsToday || isRefetchingKhataToday;

  const handleRefresh = async () => {
    await Promise.all([
      refetchSummary(),
      refetchRecent(),
      refetchVisitsToday(),
      ...(canViewReports ? [refetchKhataToday()] : []),
      ...(canCloseRegister ? [refetchRegister()] : []),
      ...(canViewPayments ? [refetchDues()] : []),
      ...(canViewInventory && trackInventory ? [refetchLowStock()] : []),
    ]);
  };

  const now = new Date();
  const istHourStr = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    hour12: false,
    timeZone: "Asia/Kolkata",
  }).format(now);
  const hour = parseInt(istHourStr, 10);

  let greeting = t("greetingMorning");
  if (hour >= 12 && hour < 17) {
    greeting = t("greetingAfternoon");
  } else if (hour >= 17) {
    greeting = t("greetingEvening");
  }

  const firstName = user?.name ? user.name.split(" ")[0] : t("greetingFallbackName");

  const dateStr = new Intl.DateTimeFormat(intlLocale[locale] ?? "en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(now);

  const recentJobs = recentJobsData?.items ?? [];
  const visitsTodayCount = visitsTodayData?.meta?.count;
  const hasVisitsToday =
    typeof visitsTodayCount === "number"
      ? visitsTodayCount > 0
      : (visitsTodayData?.items?.length ?? 0) > 0;

  return (
    <div className="flex-1 px-4 pt-4 pb-6 space-y-4 animate-in fade-in duration-300">
      {/* 1. Greeting, Date Pill & Refresh Button */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-neutral-950 dark:text-neutral-50 truncate">
            {greeting}, {firstName}
          </h1>
          <p className="text-xs font-medium text-neutral-600 dark:text-neutral-300 mt-0.5">
            {t("greetingSubtitle")}
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleRefresh}
            aria-label={t("refreshDashboard")}
            className="p-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-500 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin text-sky-500" : ""}`} />
          </button>
          <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-neutral-100 dark:bg-neutral-800 text-xs font-semibold text-neutral-700 dark:text-neutral-300 shadow-sm border border-neutral-200/60 dark:border-neutral-700">
            <Calendar className="w-3.5 h-3.5 text-neutral-500" />
            <span>{dateStr}</span>
          </div>
        </div>
      </div>

      {/* Pending Invites Alert Banner */}
      {pendingInvites > 0 && (
        <Link
          href="/invites/"
          className="flex items-center justify-between p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-950 dark:text-amber-200 transition-colors hover:bg-amber-500/15"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white shrink-0">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold leading-tight">
                {t("pendingInvitesBannerTitle", { count: pendingInvites })}
              </p>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                {t("pendingInvitesBannerSubtitle")}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-amber-700 dark:text-amber-400 shrink-0" />
        </Link>
      )}

      {/* Pending Staff Join Requests Banner */}
      {canManageStaff && pendingStaffRequests.length > 0 && (
        <Link
          href="/more/staff/"
          className="flex items-center justify-between p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-950 dark:text-blue-200 transition-colors hover:bg-blue-500/15"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shrink-0">
              <Users className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold leading-tight">
                {t("pendingJoinRequestsTitle", { count: pendingStaffRequests.length })}
              </p>
              <p className="text-[11px] text-blue-800/80 dark:text-blue-300/80">
                {t("joinRequestsHint")}
              </p>
            </div>
          </div>
          <ChevronRight className="h-4 w-4 text-blue-700 dark:text-blue-400 shrink-0" />
        </Link>
      )}

      {/* 2. Dark Hero Metric Card */}
      <div className="bg-neutral-950 text-white rounded-3xl p-5 shadow-sm space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium text-neutral-400">{t("todaysJobs")}</p>
            <div className="flex items-baseline gap-2 mt-1">
              {isLoadingSummary ? (
                <Skeleton className="h-9 w-16 bg-neutral-800 rounded-lg" />
              ) : (
                <span className="text-3xl font-extrabold tracking-tight tabular-nums">
                  {summary?.received_today ?? 0}
                </span>
              )}
            </div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-neutral-900 border border-neutral-800 flex items-center justify-center">
            <Wrench className="w-6 h-6 text-neutral-300" />
          </div>
        </div>

        {/* Sub Counters (clickable pills navigating to filter groups) */}
        <div className="grid grid-cols-4 gap-2 pt-3 border-t border-neutral-800/80 text-center">
          <Link
            href="/jobs/?group=in_progress"
            className="group p-1.5 rounded-xl hover:bg-neutral-900/80 transition-colors"
          >
            <div className="text-base font-bold tabular-nums text-white group-hover:text-amber-400 transition-colors">
              {isLoadingSummary ? "-" : (summary?.in_progress ?? 0)}
            </div>
            <div className="text-[10px] text-neutral-400 font-medium">{t("inProgress")}</div>
          </Link>
          <Link
            href="/jobs/?group=pending"
            className="group p-1.5 rounded-xl hover:bg-neutral-900/80 transition-colors"
          >
            <div className="text-base font-bold tabular-nums text-amber-400">
              {isLoadingSummary ? "-" : (summary?.pending ?? 0)}
            </div>
            <div className="text-[10px] text-neutral-400 font-medium">{t("pending")}</div>
          </Link>
          <Link
            href="/jobs/?group=repaired"
            className="group p-1.5 rounded-xl hover:bg-neutral-900/80 transition-colors"
          >
            <div className="text-base font-bold tabular-nums text-emerald-400">
              {isLoadingSummary ? "-" : (summary?.repaired ?? 0)}
            </div>
            <div className="text-[10px] text-neutral-400 font-medium">{t("repaired")}</div>
          </Link>
          <Link
            href="/jobs/?group=delivered"
            className="group p-1.5 rounded-xl hover:bg-neutral-900/80 transition-colors"
          >
            <div className="text-base font-bold tabular-nums text-purple-400">
              {isLoadingSummary ? "-" : (summary?.delivered_today ?? 0)}
            </div>
            <div className="text-[10px] text-neutral-400 font-medium">{t("deliveredToday")}</div>
          </Link>
        </div>
      </div>

      {/* Today's Visits Compact Row */}
      {hasVisitsToday && (
        <Link
          href="/jobs/?visits_today=true"
          className="flex items-center justify-between px-4 py-3 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/70 text-sky-950 dark:text-sky-100 hover:bg-sky-100/70 dark:hover:bg-sky-950/50 transition-colors"
        >
          <div className="flex items-center gap-2.5">
            <MapPin className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span className="text-xs font-bold">
              {typeof visitsTodayCount === "number"
                ? t("todaysVisitsWithCount", { count: visitsTodayCount })
                : t("todaysVisits")}
            </span>
          </div>
          <ChevronRight className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
        </Link>
      )}

      {/* Today's Money Card (gated to reports.view_basic) */}
      {canViewReports && (
        <Link
          href="/more/khata/"
          data-testid="home-today-money-card"
          className="block p-4 rounded-2xl bg-white dark:bg-card border border-neutral-200/90 dark:border-border shadow-sm hover:border-emerald-500/50 transition-colors space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Coins className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                {t("todayMoneyTitle")}
              </span>
            </div>
            <div className="flex items-center gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300">
              <span>{t("openKhata")}</span>
              <ChevronRight className="w-4 h-4" />
            </div>
          </div>

          {isLoadingKhataToday ? (
            <div className="grid grid-cols-3 gap-2">
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
              <Skeleton className="h-10 rounded-xl" />
            </div>
          ) : khataToday ? (
            <div
              className={`grid gap-2 ${
                canViewProfit && canSeeCostProfit && khataToday.profit !== null
                  ? "grid-cols-3"
                  : "grid-cols-2"
              }`}
            >
              <div>
                <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  {t("todayEarned")}
                </p>
                <p className="text-sm font-black text-neutral-950 dark:text-white tabular-nums">
                  {formatKhataPaise(khataToday.earned_total)}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                  {t("todayMoneyIn")}
                </p>
                <p className="text-sm font-black text-neutral-950 dark:text-white tabular-nums">
                  {formatKhataPaise(khataToday.money_in.total)}
                </p>
              </div>
              {canViewProfit && canSeeCostProfit && khataToday.profit !== null && (
                <div>
                  <p className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
                    {t("todayProfit")}
                  </p>
                  <p
                    className={`text-sm font-black tabular-nums ${
                      khataToday.profit >= 0
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-rose-700 dark:text-rose-400"
                    }`}
                  >
                    {formatKhataPaise(khataToday.profit)}
                  </p>
                </div>
              )}
            </div>
          ) : null}
        </Link>
      )}

      {/* To collect (Udhaar) compact tile (gated to payments.view, hidden when 0) */}
      {canViewPayments && totalDuePaise > 0 && (
        <Link
          href="/more/dues/"
          className="flex items-center justify-between px-4 py-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/60 text-rose-950 dark:text-rose-100 hover:bg-rose-100/70 dark:hover:bg-rose-950/40 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                {tKhata("dues.toCollectLabel")}
              </p>
              <p className="text-base font-black tabular-nums">
                {formatPaise(totalDuePaise)}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
        </Link>
      )}

      {/* Low Stock (N) compact card (gated to inventory.view and track_inventory, hidden when N = 0) */}
      {canViewInventory && trackInventory && lowStockItems.length > 0 && (
        <Link
          href="/inventory/low-stock/"
          className="flex items-center justify-between px-4 py-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/60 text-amber-950 dark:text-amber-100 hover:bg-amber-100/70 dark:hover:bg-amber-950/40 transition-colors"
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-bold">
                {t("lowStockTitle", { count: lowStockItems.length })}
              </p>
              <p className="text-[11px] text-amber-800/80 dark:text-amber-300/80">
                {t("lowStockSubtitle")}
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
        </Link>
      )}

      {/* Today's Drawer Card (gated to register.close) */}
      {canCloseRegister && (
        <div className="p-4 rounded-2xl bg-white dark:bg-card border border-neutral-200/90 dark:border-border shadow-sm">
          {isLoadingRegister ? (
            <div className="flex items-center justify-between gap-3">
              <div className="space-y-1.5">
                <Skeleton className="h-3.5 w-28" />
                <Skeleton className="h-5 w-36" />
              </div>
              <Skeleton className="h-10 w-24 rounded-xl" />
            </div>
          ) : currentRegister ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Vault className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 uppercase tracking-wider">
                    {tKhata("home.todaysDrawer")}
                  </p>
                  <p className="text-sm font-extrabold text-neutral-900 dark:text-white tabular-nums truncate">
                    {tKhata("home.cashAndUpi", {
                      cash: formatPaise(currentRegister.totals.expected_cash_paise),
                      upi: formatPaise(currentRegister.totals.expected_upi_paise),
                    })}
                  </p>
                </div>
              </div>
              <Link href="/more/register/" className="shrink-0">
                <Button size="sm" className="bg-neutral-900 text-white hover:bg-neutral-800">
                  {tKhata("home.closeDayBtn")}
                </Button>
              </Link>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 flex items-center justify-center shrink-0">
                  <Vault className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300 uppercase tracking-wider">
                    {tKhata("home.todaysDrawer")}
                  </p>
                  <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-300">
                    {tKhata("home.drawerClosed")}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setOpenDrawerSheetOpen(true)}
                className="bg-neutral-900 text-white hover:bg-neutral-800 shrink-0"
              >
                {tKhata("home.openDrawerBtn")}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* 3. Quick actions: only features that work today (audit M6) */}
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-300 mb-2.5">
          {t("quickActions")}
        </h2>
        <div className="grid grid-cols-4 gap-2.5">
          {/* Tile 1: Add Job */}
          <Link
            href="/jobs/new/"
            className="relative col-span-1 aspect-square rounded-2xl bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 flex flex-col items-center justify-center p-2 text-center shadow-sm active:scale-95 transition-transform"
          >
            <Plus className="w-5 h-5 mb-1 text-white dark:text-neutral-900" />
            <span className="text-[11px] font-bold leading-tight">{t("addJob")}</span>
          </Link>

          {/* Tile 2: All jobs */}
          <Link
            href="/jobs/"
            className="relative col-span-1 aspect-square rounded-2xl bg-white dark:bg-card border border-neutral-200/90 dark:border-border text-neutral-800 dark:text-neutral-200 hover:border-sky-500 flex flex-col items-center justify-center p-2 text-center shadow-sm active:scale-95 transition-all"
          >
            <ClipboardList className="w-5 h-5 mb-1 text-sky-600 dark:text-sky-400" />
            <span className="text-[11px] font-bold leading-tight">{t("allJobs")}</span>
          </Link>
          {/* Tile 3: Customers */}
          <Link
            href="/customers/"
            className="relative col-span-1 aspect-square rounded-2xl bg-white dark:bg-card border border-neutral-200/90 dark:border-border text-neutral-800 dark:text-neutral-200 hover:border-sky-500 flex flex-col items-center justify-center p-2 text-center shadow-sm active:scale-95 transition-all"
          >
            <Users className="w-5 h-5 mb-1 text-sky-600 dark:text-sky-400" />
            <span className="text-[11px] font-bold leading-tight">{t("customers")}</span>
          </Link>

          {/* Tile 4: Check IMEI (opens the government KYM / CEIR shortcut) */}
          <button
            type="button"
            onClick={() => setStolenCheckOpen(true)}
            className="relative col-span-1 aspect-square rounded-2xl bg-white dark:bg-card border border-neutral-200/90 dark:border-border text-neutral-800 dark:text-neutral-200 hover:border-sky-500 hover:bg-sky-50/30 dark:hover:bg-sky-950/20 flex flex-col items-center justify-center p-2 text-center shadow-sm active:scale-95 transition-all"
          >
            <ShieldCheck className="w-5 h-5 mb-1 text-sky-600 dark:text-sky-400" />
            <span className="text-[11px] font-bold leading-tight">{t("checkImei")}</span>
          </button>
        </div>

        {canSellPos && (
          <div className="grid grid-cols-2 gap-2.5 mt-2.5">
            <Link
              href="/pos/?mode=quick"
              className="min-h-12 px-3.5 py-2.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-800/60 text-amber-950 dark:text-amber-100 hover:bg-amber-100/80 flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all"
            >
              <Zap className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span className="text-xs font-bold">{t("quickBill")}</span>
            </Link>
            <Link
              href="/pos/"
              className="min-h-12 px-3.5 py-2.5 rounded-2xl bg-white dark:bg-card border border-neutral-200/90 dark:border-border text-neutral-800 dark:text-neutral-200 hover:border-sky-500 flex items-center justify-center gap-2 shadow-sm active:scale-95 transition-all"
            >
              <ShoppingBag className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="text-xs font-bold">{t("counterSale")}</span>
            </Link>
          </div>
        )}
      </div>

      {/* 4. Recent Job Sheets Section */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">
            {t("recentJobs")}
          </h2>
          {recentJobs.length > 0 && (
            <Link
              href="/jobs/"
              className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-0.5"
            >
              <span>{t("viewAll")}</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>

        {isLoadingRecent ? (
          <div className="space-y-2.5">
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
          </div>
        ) : recentJobs.length === 0 ? (
          <div className="p-6 rounded-2xl border border-dashed border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-900/20 flex flex-col items-center justify-center text-center">
            <Wrench className="h-8 w-8 text-neutral-400 dark:text-neutral-500 stroke-[1.5] mb-2" />
            <p className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              {t("noRecentJobs")}
            </p>
            <p className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400 mt-0.5 max-w-xs">
              {t("noRecentJobsDesc")}
            </p>
            <Link href="/jobs/new/" className="mt-3">
              <Button size="sm" variant="outline" className="gap-1.5">
                <Plus className="w-3.5 h-3.5" />
                <span>{t("addJob")}</span>
              </Button>
            </Link>
          </div>
        ) : (
          <div className="space-y-2.5">
            {recentJobs.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        )}
      </div>

      <CheckImeiSheet
        open={stolenCheckOpen}
        onOpenChange={setStolenCheckOpen}
      />

      {canCloseRegister && (
        <OpenDrawerSheet
          open={openDrawerSheetOpen}
          onOpenChange={setOpenDrawerSheetOpen}
        />
      )}
    </div>
  );
}
