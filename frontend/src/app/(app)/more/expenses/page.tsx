"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Calendar,
  Camera,
  Lock,
  Plus,
  Receipt,
  Repeat,
  SlidersHorizontal,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { formatDate, todayIst } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import {
  useExpenseCategories,
  useExpenses,
  useRecurringExpenses,
  type Expense,
  type RecurringExpense,
} from "@/features/khata/api";
import { expenseCategoryLabel } from "@/features/khata/register-utils";
import { ExpenseFormSheet } from "@/features/khata/ExpenseFormSheet";
import { CategoryManagerSheet } from "@/features/khata/CategoryManagerSheet";
import { RecurringFormSheet } from "@/features/khata/RecurringFormSheet";

type DatePreset = "today" | "month" | "all";
type ActiveTab = "expenses" | "recurring";

export default function ExpensesPage() {
  const router = useRouter();
  const t = useTranslations("khata");
  const tRoot = useTranslations();
  const { locale } = useLocaleStore();
  const canManage = usePermission("expenses.manage");

  const [tab, setTab] = useState<ActiveTab>("expenses");
  const [datePreset, setDatePreset] = useState<DatePreset>("month");
  const [selectedCategory, setSelectedCategory] = useState<string>("");

  const [expenseSheetOpen, setExpenseSheetOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [recurringSheetOpen, setRecurringSheetOpen] = useState(false);
  const [editingRecurring, setEditingRecurring] = useState<RecurringExpense | null>(null);

  const today = todayIst();
  const monthStart = `${today.slice(0, 7)}-01`;

  const dateParams = useMemo(() => {
    if (datePreset === "today") return { date_from: today, date_to: today };
    if (datePreset === "month") return { date_from: monthStart, date_to: today };
    return {};
  }, [datePreset, today, monthStart]);

  const { data: categories = [] } = useExpenseCategories({ enabled: canManage });

  const expensesQuery = useExpenses({
    ...dateParams,
    category: selectedCategory || undefined,
    enabled: canManage,
  });

  const recurringQuery = useRecurringExpenses(canManage && tab === "recurring");

  const groupedByDay = useMemo(() => {
    const items = expensesQuery.data?.items ?? [];
    const groups: Array<{ date: string; totalPaise: number; items: Expense[] }> = [];
    const byDate = new Map<string, { date: string; totalPaise: number; items: Expense[] }>();

    for (const exp of items) {
      let group = byDate.get(exp.expense_date);
      if (!group) {
        group = { date: exp.expense_date, totalPaise: 0, items: [] };
        byDate.set(exp.expense_date, group);
        groups.push(group);
      }
      group.items.push(exp);
      group.totalPaise += exp.amount_paise;
    }
    return groups;
  }, [expensesQuery.data]);

  if (!canManage) {
    return (
      <div className="min-h-screen bg-neutral-50 pb-24">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-4 py-3.5">
          <div className="max-w-xl mx-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label={t("back")}
              className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600 hover:bg-neutral-200"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-base font-bold text-neutral-900">{t("expenses.title")}</h1>
          </div>
        </header>
        <PermissionDenied />
      </div>
    );
  }

  const periodTotalPaise = expensesQuery.data?.meta?.total_paise ?? 0;
  const activeFilterCategories = categories.filter((c) => c.is_active);

  return (
    <div className="min-h-screen bg-neutral-50 pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => router.push("/more/")}
              aria-label={t("back")}
              className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600 hover:bg-neutral-200 shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-neutral-900 truncate">{t("expenses.title")}</h1>
              <p className="text-[11px] text-neutral-500 truncate">{t("expenses.subtitle")}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCategoriesOpen(true)}
              aria-label={t("categories.manageBtn")}
              className="h-10 px-3 rounded-xl text-xs font-semibold gap-1.5"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{t("categories.manageBtn")}</span>
            </Button>

            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (tab === "recurring") {
                  setEditingRecurring(null);
                  setRecurringSheetOpen(true);
                } else {
                  setEditingExpense(null);
                  setExpenseSheetOpen(true);
                }
              }}
              className="h-10 px-3 rounded-xl text-xs font-bold bg-neutral-900 text-white hover:bg-neutral-800 gap-1"
            >
              <Plus className="w-4 h-4" />
              <span>{tab === "recurring" ? t("recurring.addShort") : t("expenses.addShort")}</span>
            </Button>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-4">
        {/* Segmented Tabs: Expenses / Recurring */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-neutral-200/70">
          <button
            type="button"
            onClick={() => setTab("expenses")}
            className={`min-h-11 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              tab === "expenses" ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-600"
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>{t("expenses.tabExpenses")}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("recurring")}
            className={`min-h-11 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
              tab === "recurring" ? "bg-white text-neutral-900 shadow-sm" : "text-neutral-600"
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
            <span>{t("expenses.tabRecurring")}</span>
          </button>
        </div>

        {tab === "expenses" ? (
          <>
            {/* Period Total Banner */}
            <div className="rounded-2xl bg-neutral-950 text-white p-4 flex items-center justify-between shadow-sm">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
                  {t("expenses.periodTotal")}
                </p>
                <p className="text-2xl font-extrabold tabular-nums mt-0.5">
                  {formatPaise(periodTotalPaise)}
                </p>
              </div>
              <Badge variant="secondary" className="bg-neutral-800 text-neutral-200 border-0 text-xs">
                {t("expenses.countLabel", { count: expensesQuery.data?.meta?.count ?? 0 })}
              </Badge>
            </div>

            {/* Date Filter Chips */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {(["today", "month", "all"] as DatePreset[]).map((preset) => {
                const active = datePreset === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDatePreset(preset)}
                    className={`min-h-10 px-3.5 rounded-full text-xs font-bold shrink-0 border transition-colors ${
                      active
                        ? "bg-neutral-900 text-white border-neutral-900"
                        : "bg-white text-neutral-700 border-neutral-200 hover:bg-neutral-100"
                    }`}
                  >
                    {t(`expenses.preset.${preset}`)}
                  </button>
                );
              })}
            </div>

            {/* Category Filter Chips */}
            {activeFilterCategories.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory("")}
                  className={`min-h-9 px-3 rounded-full text-xs font-semibold shrink-0 border transition-colors ${
                    selectedCategory === ""
                      ? "bg-sky-600 text-white border-sky-600"
                      : "bg-white text-neutral-600 border-neutral-200"
                  }`}
                >
                  {t("expenses.allCategories")}
                </button>
                {activeFilterCategories.map((cat) => {
                  const active = selectedCategory === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(active ? "" : cat.id)}
                      className={`min-h-9 px-3 rounded-full text-xs font-semibold shrink-0 border transition-colors ${
                        active
                          ? "bg-sky-600 text-white border-sky-600"
                          : "bg-white text-neutral-600 border-neutral-200"
                      }`}
                    >
                      {expenseCategoryLabel(tRoot, cat)}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Expenses List */}
            {expensesQuery.isPending ? (
              <ListSkeleton rows={5} />
            ) : expensesQuery.isError ? (
              <ErrorState error={expensesQuery.error} onRetry={() => expensesQuery.refetch()} />
            ) : groupedByDay.length === 0 ? (
              <EmptyState
                icon={Receipt}
                title={t("expenses.emptyTitle")}
                body={t("expenses.emptyBody")}
                action={
                  <Button
                    type="button"
                    onClick={() => {
                      setEditingExpense(null);
                      setExpenseSheetOpen(true);
                    }}
                    className="h-11 rounded-xl bg-neutral-900 text-white font-bold"
                  >
                    <Plus className="w-4 h-4 mr-1.5" />
                    {t("expenses.addTitle")}
                  </Button>
                }
              />
            ) : (
              <div className="space-y-4">
                {groupedByDay.map((group) => (
                  <div key={group.date} className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <span className="text-xs font-bold text-neutral-600 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                        {group.date === today
                          ? `${t("expenses.preset.today")} · ${formatDate(`${group.date}T12:00:00Z`, locale)}`
                          : formatDate(`${group.date}T12:00:00Z`, locale)}
                      </span>
                      <span className="text-xs font-extrabold text-neutral-900 tabular-nums">
                        {formatPaise(group.totalPaise)}
                      </span>
                    </div>

                    <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
                      {group.items.map((exp) => (
                        <button
                          key={exp.id}
                          type="button"
                          onClick={() => {
                            setEditingExpense(exp);
                            setExpenseSheetOpen(true);
                          }}
                          className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-neutral-50 active:bg-neutral-100 transition-colors min-h-14"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-bold text-neutral-900">
                                {expenseCategoryLabel(tRoot, {
                                  code: exp.category_code,
                                  name: exp.category_name,
                                })}
                              </span>
                              <Badge variant="outline" className="text-[10px] font-semibold uppercase">
                                {t(`modes.${exp.paid_via}`)}
                              </Badge>
                              {exp.is_register_closed && (
                                <Lock
                                  className="w-3.5 h-3.5 text-amber-600 shrink-0"
                                  aria-label={t("expenses.lockedBadge")}
                                />
                              )}
                              {exp.photo_url && (
                                <Camera className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                              )}
                            </div>
                            {exp.note && (
                              <p className="text-xs text-neutral-500 truncate">{exp.note}</p>
                            )}
                          </div>
                          <span className="text-sm font-extrabold text-neutral-900 tabular-nums shrink-0">
                            {formatPaise(exp.amount_paise)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          /* Recurring Expenses Tab */
          <>
            {recurringQuery.isPending ? (
              <ListSkeleton rows={4} />
            ) : recurringQuery.isError ? (
              <ErrorState error={recurringQuery.error} onRetry={() => recurringQuery.refetch()} />
            ) : (recurringQuery.data ?? []).length === 0 ? (
              <EmptyState
                icon={Repeat}
                title={t("recurring.emptyTitle")}
                body={t("recurring.emptyBody")}
                action={
                  <Button
                    type="button"
                    onClick={() => {
                      setEditingRecurring(null);
                      setRecurringSheetOpen(true);
                    }}
                    className="h-11 rounded-xl bg-neutral-900 text-white font-bold"
                  >
                    <Plus className="w-4 h-4 mr-1.5" />
                    {t("recurring.addTitle")}
                  </Button>
                }
              />
            ) : (
              <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
                {(recurringQuery.data ?? []).map((rec) => (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      setEditingRecurring(rec);
                      setRecurringSheetOpen(true);
                    }}
                    className="w-full flex items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-neutral-50 min-h-14"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-neutral-900 truncate">{rec.name}</span>
                        {!rec.is_active && (
                          <Badge variant="secondary" className="text-[10px]">
                            {t("recurring.pausedBadge")}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-neutral-500">
                        {expenseCategoryLabel(tRoot, { code: rec.category_code, name: rec.category_name })} ·{" "}
                        {t(`modes.${rec.paid_via}`)} · {t("recurring.dayHint", { day: rec.day_of_month })}
                      </p>
                    </div>
                    <span className="text-sm font-extrabold text-neutral-900 tabular-nums shrink-0">
                      {formatPaise(rec.amount_paise)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      <ExpenseFormSheet
        open={expenseSheetOpen}
        onOpenChange={setExpenseSheetOpen}
        expense={editingExpense}
        categories={categories}
      />

      <CategoryManagerSheet
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
        categories={categories}
      />

      <RecurringFormSheet
        open={recurringSheetOpen}
        onOpenChange={setRecurringSheetOpen}
        recurring={editingRecurring}
        categories={categories}
      />
    </div>
  );
}
