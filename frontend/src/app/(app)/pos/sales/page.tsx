"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Plus, Receipt, Search, X } from "lucide-react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { todayIst } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import { useSales } from "@/features/pos/api";
import type { PosSaleKind } from "@/features/pos/cart-maths";

export default function SalesHistoryPage() {
  const t = useTranslations("pos");
  const { locale } = useLocaleStore();
  const canSell = usePermission("pos.sell");

  const [selectedDate, setSelectedDate] = useState<string>(todayIst());
  const [kindFilter, setKindFilter] = useState<PosSaleKind | "">("");
  const [search, setSearch] = useState("");

  const salesQuery = useSales({
    date: selectedDate || undefined,
    kind: kindFilter,
    q: search,
    enabled: canSell,
  });

  if (!canSell) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  const sales = salesQuery.data?.items ?? [];
  const totalPaise = salesQuery.data?.meta?.total_paise ?? 0;

  const formatTime = (iso: string) =>
    new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "Asia/Kolkata",
    }).format(new Date(iso));

  const formatDayLabel = (iso: string) =>
    new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
      day: "numeric",
      month: "short",
      timeZone: "Asia/Kolkata",
    }).format(new Date(iso));

  return (
    <div className="flex-1 px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-bold text-neutral-950 truncate">{t("salesTitle")}</h1>
          <p className="text-xs text-neutral-500 truncate">{t("salesSubtitle")}</p>
        </div>
        <Link href="/pos/" className="shrink-0">
          <Button
            type="button"
            size="sm"
            className="h-10 px-3 rounded-xl font-bold bg-neutral-900 text-white hover:bg-neutral-800 gap-1"
          >
            <Plus className="w-4 h-4" />
            <span>{t("newSaleShortBtn")}</span>
          </Button>
        </Link>
      </div>

      {/* Search + Date */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            id="sales-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("salesSearchPlaceholder")}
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
        <Input
          id="sales-date"
          type="date"
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="h-11 w-36 rounded-xl bg-white text-xs font-semibold shrink-0"
        />
      </div>

      {/* Date & Kind Chips */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        <button
          type="button"
          onClick={() => setSelectedDate(selectedDate ? "" : todayIst())}
          className={`h-8 px-3 rounded-full text-xs font-semibold border shrink-0 transition-colors ${
            selectedDate === ""
              ? "bg-neutral-900 text-white border-neutral-900"
              : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
          }`}
        >
          {t("allDatesChip")}
        </button>
        {(["", "counter", "quick"] as const).map((k) => (
          <button
            key={k || "all"}
            type="button"
            onClick={() => setKindFilter(k)}
            className={`h-8 px-3 rounded-full text-xs font-semibold border shrink-0 transition-colors ${
              kindFilter === k
                ? "bg-neutral-900 text-white border-neutral-900"
                : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-50"
            }`}
          >
            {k === ""
              ? t("allKindsChip")
              : k === "counter"
              ? t("modeCounterTab")
              : t("modeQuickTab")}
          </button>
        ))}
      </div>

      {/* Period Summary */}
      {!salesQuery.isLoading && !salesQuery.isError && (
        <div className="rounded-2xl bg-neutral-950 text-white p-4 flex items-center justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
              {selectedDate ? t("dayTotalLabel") : t("totalSalesLabel")}
            </p>
            <p className="text-xl font-black tabular-nums">{formatPaise(totalPaise)}</p>
          </div>
          <Badge variant="secondary" className="bg-neutral-800 text-neutral-200 text-xs font-bold">
            {t("salesCountBadge", { count: sales.length })}
          </Badge>
        </div>
      )}

      {/* List */}
      {salesQuery.isLoading ? (
        <ListSkeleton rows={5} />
      ) : salesQuery.isError ? (
        <ErrorState error={salesQuery.error} onRetry={() => salesQuery.refetch()} />
      ) : sales.length === 0 ? (
        <EmptyState
          icon={Receipt}
          title={t("emptySalesTitle")}
          body={t("emptySalesBody")}
          action={
            <Link href="/pos/">
              <Button className="rounded-xl font-bold gap-1.5">
                <Plus className="w-4 h-4" />
                <span>{t("newSaleShortBtn")}</span>
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
          {sales.map((sale) => (
            <Link
              key={sale.id}
              href={`/pos/sales/detail/?id=${sale.id}`}
              className="flex items-center justify-between gap-3 p-3.5 hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-sm font-extrabold text-neutral-950 tabular-nums">
                    #{sale.sale_no}
                  </span>
                  <Badge
                    variant="secondary"
                    className="text-[10px] font-semibold px-1.5 py-0"
                  >
                    {sale.kind === "quick" ? t("modeQuickTab") : t("modeCounterTab")}
                  </Badge>
                  {sale.status === "returned" ? (
                    <Badge
                      variant="secondary"
                      className="bg-rose-100 text-rose-700 text-[10px] font-bold px-1.5 py-0"
                    >
                      {t("statusReturned")}
                    </Badge>
                  ) : sale.returned_value_paise > 0 ? (
                    <Badge
                      variant="secondary"
                      className="bg-amber-100 text-amber-800 text-[10px] font-bold px-1.5 py-0"
                    >
                      {t("statusPartlyReturned")}
                    </Badge>
                  ) : null}
                </div>
                <p className="text-xs text-neutral-600 truncate">
                  {sale.customer_name || t("walkInCustomer")} · {formatDayLabel(sale.sold_at)}{" "}
                  {formatTime(sale.sold_at)}
                </p>
              </div>

              <div className="text-right shrink-0">
                <p className="text-sm font-extrabold tabular-nums text-neutral-950">
                  {formatPaise(sale.total_paise)}
                </p>
                {sale.balance_paise > 0 ? (
                  <p className="text-[11px] font-bold text-rose-600 tabular-nums">
                    {t("dueShort", { amount: formatPaise(sale.balance_paise) })}
                  </p>
                ) : (
                  <p className="text-[11px] font-semibold text-emerald-700">
                    {t("paidShort")}
                  </p>
                )}
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
