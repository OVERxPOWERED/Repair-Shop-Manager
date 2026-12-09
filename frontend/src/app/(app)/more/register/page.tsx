"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Share2,
  Vault,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { formatDateTime } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import { errorMessage } from "@/lib/api/errors";
import { useCurrentShopDetails } from "@/features/billing/api";
import {
  useCloseRegister,
  useCurrentRegister,
  useRegisterSessions,
  useReopenRegister,
  type CashRegisterSession,
} from "@/features/khata/api";
import {
  computeDenominationSumPaise,
  emptyDenominations,
  formatRegisterCloseShareText,
  getDifferenceColorClass,
  getDifferenceTone,
  NOTE_DENOMINATIONS,
  type DenominationCounts,
  type NoteDenomination,
} from "@/features/khata/register-utils";
import { OpenDrawerSheet } from "@/features/khata/OpenDrawerSheet";
import { registerCloseReceiptModel } from "@/lib/printer/receipt";
import { printReceipt } from "@/lib/printer/render-canvas";
import { getPrinterService, getStoredPrinterConfig } from "@/native/printer";
import { isNative } from "@/native/platform";
import { shareText } from "@/native/share";

export default function RegisterClosePage() {
  const router = useRouter();
  const t = useTranslations("khata");
  const tRoot = useTranslations();
  const tPrinter = useTranslations("printer");
  const { locale } = useLocaleStore();

  const canClose = usePermission("register.close");
  const canReopen = usePermission("register.reopen");

  const { data: currentShop } = useCurrentShopDetails();
  const currentQuery = useCurrentRegister(canClose);
  const sessionsQuery = useRegisterSessions(canClose);
  const closeMutation = useCloseRegister();
  const reopenMutation = useReopenRegister();

  const [openDrawerSheetOpen, setOpenDrawerSheetOpen] = useState(false);
  const [denominations, setDenominations] = useState<DenominationCounts>(() => emptyDenominations());
  const [notes, setNotes] = useState("");
  const [closeError, setCloseError] = useState<string | null>(null);
  const [justClosedSession, setJustClosedSession] = useState<CashRegisterSession | null>(null);

  const [reopenTarget, setReopenTarget] = useState<CashRegisterSession | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const [reopenError, setReopenError] = useState<string | null>(null);

  const countedCashPaise = useMemo(
    () => computeDenominationSumPaise(denominations),
    [denominations],
  );

  if (!canClose) {
    return (
      <div className="min-h-screen bg-neutral-50 pb-24">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-4 py-3.5">
          <div className="max-w-xl mx-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              aria-label={t("back")}
              className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="text-base font-bold text-neutral-900">{t("register.title")}</h1>
          </div>
        </header>
        <PermissionDenied />
      </div>
    );
  }

  const openSession = currentQuery.data ?? null;
  const expectedCashPaise = openSession?.totals?.expected_cash_paise ?? 0;
  const differencePaise = countedCashPaise - expectedCashPaise;
  const differenceTone = getDifferenceTone(differencePaise);

  const setNoteCount = (note: NoteDenomination, value: number) => {
    const key = String(note) as `${NoteDenomination}`;
    const safe = Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    setDenominations((prev) => ({ ...prev, [key]: safe }));
  };

  const handleCloseDay = async () => {
    if (!openSession) return;
    setCloseError(null);
    try {
      const closed = await closeMutation.mutateAsync({
        counted_cash_paise: countedCashPaise,
        denominations,
        notes: notes.trim(),
      });
      setJustClosedSession(closed);
      setDenominations(emptyDenominations());
      setNotes("");
      toast.success(t("register.closedToast"));
    } catch (err: unknown) {
      setCloseError(errorMessage(tRoot, err));
    }
  };

  const handlePrintSession = async (session: CashRegisterSession) => {
    const cfg = await getStoredPrinterConfig();
    const model = registerCloseReceiptModel(session, currentShop);
    if (isNative() || getPrinterService().isConnected()) {
      try {
        await printReceipt(model, { paperWidth: cfg.paperWidth, autoCut: cfg.autoCut });
        toast.success(tPrinter("printSuccess"));
        return;
      } catch {
        // Fallback to web print page
      }
    }
    router.push(`/print/receipt/?type=register&id=${session.id}&size=${cfg.paperWidth}`);
  };

  const handleShareSession = async (session: CashRegisterSession) => {
    const text = formatRegisterCloseShareText(session, currentShop?.name || "Repair Shop");
    const result = await shareText({
      title: t("register.shareTitle"),
      text,
    });
    if (result === "copied") {
      toast.success(t("register.copiedToast"));
    }
  };

  const handleConfirmReopen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTarget) return;
    const trimmed = reopenReason.trim();
    if (trimmed.length < 2) {
      setReopenError(t("register.reopenReasonRequired"));
      return;
    }
    setReopenError(null);
    try {
      await reopenMutation.mutateAsync({ id: reopenTarget.id, reason: trimmed });
      toast.success(t("register.reopenedToast"));
      setReopenTarget(null);
      setReopenReason("");
      setJustClosedSession(null);
    } catch (err: unknown) {
      setReopenError(errorMessage(tRoot, err));
    }
  };

  const historySessions = sessionsQuery.data ?? [];

  return (
    <div className="min-h-screen bg-neutral-50 pb-24">
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-4 py-3">
        <div className="max-w-xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => router.push("/home/")}
              aria-label={t("back")}
              className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600 hover:bg-neutral-200"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-neutral-900">{t("register.title")}</h1>
              <p className="text-[11px] text-neutral-500">{t("register.subtitle")}</p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-5">
        {currentQuery.isPending ? (
          <ListSkeleton rows={3} />
        ) : currentQuery.isError ? (
          <ErrorState error={currentQuery.error} onRetry={() => currentQuery.refetch()} />
        ) : justClosedSession ? (
          /* Post-close summary card */
          <section className="rounded-3xl bg-white border border-neutral-200 shadow-sm p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-neutral-900">{t("register.closedSummaryTitle")}</h2>
                <p className="text-xs text-neutral-500">
                  {formatDateTime(justClosedSession.closed_at || justClosedSession.opened_at, locale)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-2xl bg-neutral-50 p-3">
                <p className="text-neutral-500">{t("register.expectedCash")}</p>
                <p className="text-base font-extrabold text-neutral-900 tabular-nums mt-0.5">
                  {formatPaise(justClosedSession.expected_cash_paise)}
                </p>
              </div>
              <div className="rounded-2xl bg-neutral-50 p-3">
                <p className="text-neutral-500">{t("register.countedCash")}</p>
                <p className="text-base font-extrabold text-neutral-900 tabular-nums mt-0.5">
                  {formatPaise(justClosedSession.counted_cash_paise ?? 0)}
                </p>
              </div>
            </div>

            <div
              className={`rounded-2xl border p-3 flex items-center justify-between ${getDifferenceColorClass(
                justClosedSession.difference_paise ?? 0,
              )}`}
            >
              <span className="text-xs font-bold">{t("register.difference")}</span>
              <span className="text-base font-extrabold tabular-nums">
                {(justClosedSession.difference_paise ?? 0) > 0 ? "+" : ""}
                {formatPaise(justClosedSession.difference_paise ?? 0)}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-neutral-50 p-2.5">
                <p className="text-neutral-500">{t("modes.upi")}</p>
                <p className="font-bold tabular-nums">{formatPaise(justClosedSession.expected_upi_paise)}</p>
              </div>
              <div className="rounded-xl bg-neutral-50 p-2.5">
                <p className="text-neutral-500">{t("modes.card")}</p>
                <p className="font-bold tabular-nums">{formatPaise(justClosedSession.expected_card_paise)}</p>
              </div>
              <div className="rounded-xl bg-neutral-50 p-2.5">
                <p className="text-neutral-500">{t("modes.bank")}</p>
                <p className="font-bold tabular-nums">{formatPaise(justClosedSession.expected_bank_paise)}</p>
              </div>
            </div>

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => handlePrintSession(justClosedSession)}
                className="flex-1 h-12 rounded-xl font-bold gap-1.5"
              >
                <Printer className="w-4 h-4" />
                <span>{t("register.printBtn")}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => handleShareSession(justClosedSession)}
                className="flex-1 h-12 rounded-xl font-bold gap-1.5"
              >
                <Share2 className="w-4 h-4" />
                <span>{t("register.shareBtn")}</span>
              </Button>
            </div>

            <Button
              type="button"
              onClick={() => setJustClosedSession(null)}
              className="w-full h-11 rounded-xl bg-neutral-900 text-white font-bold"
            >
              {t("register.doneBtn")}
            </Button>
          </section>
        ) : !openSession ? (
          /* No open session */
          <section className="rounded-3xl bg-white border border-neutral-200 shadow-sm p-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-neutral-100 text-neutral-600 flex items-center justify-center shrink-0">
                <Vault className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-neutral-900">{t("register.drawerClosedTitle")}</h2>
                <p className="text-xs text-neutral-500">{t("register.drawerClosedDesc")}</p>
              </div>
            </div>
            <Button
              type="button"
              onClick={() => setOpenDrawerSheetOpen(true)}
              className="h-11 px-4 rounded-xl bg-neutral-900 text-white font-bold shrink-0"
            >
              {t("register.openDrawerBtn")}
            </Button>
          </section>
        ) : (
          /* Open session -> Expected totals + Denomination Counter */
          <>
            <section className="rounded-3xl bg-white border border-neutral-200 shadow-sm p-5 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-bold text-neutral-900">{t("register.expectedTotalsTitle")}</h2>
                  <p className="text-[11px] text-neutral-500">
                    {t("register.openedAtHint", {
                      time: formatDateTime(openSession.opened_at, locale),
                      name: openSession.opened_by_name,
                    })}
                  </p>
                </div>
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                  {t("register.openBadge")}
                </Badge>
              </div>

              <div className="space-y-2 text-xs border-t border-neutral-100 pt-3">
                <div className="flex justify-between">
                  <span className="text-neutral-600">{t("register.openingCashLabel")}</span>
                  <span className="font-semibold tabular-nums">
                    {formatPaise(openSession.totals.opening_cash_paise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">{t("register.cashIn")}</span>
                  <span className="font-semibold text-emerald-700 tabular-nums">
                    +{formatPaise(openSession.totals.cash_in_paise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">{t("register.cashRefunds")}</span>
                  <span className="font-semibold text-rose-600 tabular-nums">
                    -{formatPaise(openSession.totals.cash_out_paise)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-600">{t("register.cashExpenses")}</span>
                  <span className="font-semibold text-rose-600 tabular-nums">
                    -{formatPaise(openSession.totals.cash_expenses_paise)}
                  </span>
                </div>
                <div className="flex justify-between items-center border-t border-dashed border-neutral-200 pt-2.5 text-sm">
                  <span className="font-bold text-neutral-900">{t("register.expectedCash")}</span>
                  <span className="font-extrabold text-neutral-950 tabular-nums">
                    {formatPaise(expectedCashPaise)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-1 text-center text-xs">
                <div className="rounded-xl bg-neutral-50 p-2.5">
                  <p className="text-neutral-500">{t("modes.upi")}</p>
                  <p className="font-bold tabular-nums mt-0.5">
                    {formatPaise(openSession.totals.expected_upi_paise)}
                  </p>
                </div>
                <div className="rounded-xl bg-neutral-50 p-2.5">
                  <p className="text-neutral-500">{t("modes.card")}</p>
                  <p className="font-bold tabular-nums mt-0.5">
                    {formatPaise(openSession.totals.expected_card_paise)}
                  </p>
                </div>
                <div className="rounded-xl bg-neutral-50 p-2.5">
                  <p className="text-neutral-500">{t("modes.bank")}</p>
                  <p className="font-bold tabular-nums mt-0.5">
                    {formatPaise(openSession.totals.expected_bank_paise)}
                  </p>
                </div>
              </div>

              {openSession.totals.upi_expenses_paise > 0 && (
                <p className="text-[11px] text-neutral-500">
                  {t("register.upiExpensesNote", {
                    amount: formatPaise(openSession.totals.upi_expenses_paise),
                  })}
                </p>
              )}

              {openSession.totals.outside_session_count > 0 && (
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 flex items-start gap-2 text-xs text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {t("register.outsideSessionNotice", {
                      count: openSession.totals.outside_session_count,
                      amount: formatPaise(openSession.totals.outside_session_paise),
                    })}
                  </span>
                </div>
              )}
            </section>

            {/* Denomination Counter */}
            <section className="rounded-3xl bg-white border border-neutral-200 shadow-sm p-5 space-y-4">
              <h2 className="text-sm font-bold text-neutral-900">{t("register.countDrawerTitle")}</h2>

              <div className="space-y-2.5">
                {NOTE_DENOMINATIONS.map((note) => {
                  const key = String(note) as `${NoteDenomination}`;
                  const qty = denominations[key];
                  return (
                    <div key={note} className="flex items-center justify-between gap-2">
                      <span className="text-sm font-bold text-neutral-800 w-14 tabular-nums">₹{note}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setNoteCount(note, qty - 1)}
                          aria-label={t("register.decreaseNoteAria", { note })}
                          className="w-10 h-10 rounded-xl border border-neutral-200 flex items-center justify-center text-neutral-700 hover:bg-neutral-50"
                        >
                          <Minus className="w-4 h-4" />
                        </button>
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          value={qty === 0 ? "" : String(qty)}
                          placeholder="0"
                          aria-label={t("register.noteCountAria", { note })}
                          onChange={(e) => setNoteCount(note, parseInt(e.target.value, 10) || 0)}
                          className="w-16 h-10 text-center font-bold tabular-nums rounded-xl"
                        />
                        <button
                          type="button"
                          onClick={() => setNoteCount(note, qty + 1)}
                          aria-label={t("register.increaseNoteAria", { note })}
                          className="w-10 h-10 rounded-xl border border-neutral-200 flex items-center justify-center text-neutral-700 hover:bg-neutral-50"
                        >
                          <Plus className="w-4 h-4" />
                        </button>
                      </div>
                      <span className="text-xs font-semibold text-neutral-600 w-20 text-right tabular-nums">
                        {formatPaise(qty * note * 100)}
                      </span>
                    </div>
                  );
                })}

                {/* Coins amount */}
                <div className="pt-2 border-t border-neutral-100 flex items-center justify-between gap-3">
                  <Label htmlFor="coins-amount-input" className="text-sm font-bold text-neutral-800 shrink-0">
                    {t("register.coinsLabel")}
                  </Label>
                  <div className="w-36">
                    <MoneyInput
                      id="coins-amount-input"
                      value={denominations.coins_paise}
                      onChange={(coinsPaise) =>
                        setDenominations((prev) => ({ ...prev, coins_paise: coinsPaise }))
                      }
                      className="h-10 text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Counted & Difference */}
              <div className="rounded-2xl bg-neutral-50 border border-neutral-200 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-neutral-700">{t("register.countedCash")}</span>
                  <span className="font-extrabold text-neutral-950 tabular-nums">
                    {formatPaise(countedCashPaise)}
                  </span>
                </div>
                <div
                  className={`rounded-xl border px-3 py-2 flex items-center justify-between text-xs font-bold ${getDifferenceColorClass(
                    differencePaise,
                  )}`}
                >
                  <span>{t(`register.diffTone.${differenceTone}`)}</span>
                  <span className="text-sm font-extrabold tabular-nums">
                    {differencePaise > 0 ? "+" : ""}
                    {formatPaise(differencePaise)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="close-notes-input" className="text-xs font-semibold text-neutral-700">
                  {t("register.notesLabel")}
                </Label>
                <Textarea
                  id="close-notes-input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t("register.notesPlaceholder")}
                  rows={2}
                  className="rounded-xl resize-none"
                />
              </div>

              {closeError && (
                <p className="text-xs font-medium text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  {closeError}
                </p>
              )}

              <Button
                type="button"
                onClick={handleCloseDay}
                disabled={closeMutation.isPending}
                className="w-full h-12 rounded-xl text-sm font-bold bg-neutral-900 text-white hover:bg-neutral-800"
              >
                {closeMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    {t("register.closing")}
                  </>
                ) : (
                  t("register.confirmCloseBtn")
                )}
              </Button>
            </section>
          </>
        )}

        {/* History List */}
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 px-1">
            {t("register.historyTitle")}
          </h2>

          {sessionsQuery.isPending ? (
            <ListSkeleton rows={3} />
          ) : sessionsQuery.isError ? (
            <ErrorState error={sessionsQuery.error} onRetry={() => sessionsQuery.refetch()} />
          ) : historySessions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 bg-white p-6 text-center text-xs text-neutral-500">
              {t("register.historyEmpty")}
            </div>
          ) : (
            <div className="space-y-2.5">
              {historySessions.map((sess) => {
                const diff = sess.difference_paise ?? 0;
                return (
                  <div
                    key={sess.id}
                    className="rounded-2xl bg-white border border-neutral-200/80 shadow-sm p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-neutral-900">
                          {formatDateTime(sess.closed_at || sess.opened_at, locale)}
                        </p>
                        <p className="text-[11px] text-neutral-500">
                          {t("register.openedBy", { name: sess.opened_by_name })}
                          {sess.closed_by_name ? ` · ${t("register.closedBy", { name: sess.closed_by_name })}` : ""}
                        </p>
                      </div>
                      {sess.is_open ? (
                        <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                          {t("register.openBadge")}
                        </Badge>
                      ) : (
                        <Badge className={`border ${getDifferenceColorClass(diff)}`}>
                          {diff > 0 ? "+" : ""}
                          {formatPaise(diff)}
                        </Badge>
                      )}
                    </div>

                    {!sess.is_open && (
                      <div className="flex items-center justify-between text-xs text-neutral-600 border-t border-neutral-100 pt-2">
                        <span>
                          {t("register.expectedShort")}: <strong className="tabular-nums">{formatPaise(sess.expected_cash_paise)}</strong>
                        </span>
                        <span>
                          {t("register.countedShort")}: <strong className="tabular-nums">{formatPaise(sess.counted_cash_paise ?? 0)}</strong>
                        </span>
                      </div>
                    )}

                    {sess.reopen_reason && (
                      <p className="text-[11px] text-amber-700 bg-amber-50 rounded-xl px-2.5 py-1.5">
                        {t("register.reopenedReasonNote", { reason: sess.reopen_reason })}
                      </p>
                    )}

                    {!sess.is_open && (
                      <div className="flex items-center gap-2 pt-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handlePrintSession(sess)}
                          className="h-9 rounded-xl text-xs gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          <span>{t("register.printBtn")}</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleShareSession(sess)}
                          className="h-9 rounded-xl text-xs gap-1"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          <span>{t("register.shareBtn")}</span>
                        </Button>
                        {canReopen && !openSession && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setReopenTarget(sess);
                              setReopenReason("");
                              setReopenError(null);
                            }}
                            className="h-9 rounded-xl text-xs gap-1 ml-auto text-amber-700 border-amber-200 hover:bg-amber-50"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{t("register.reopenBtn")}</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      <OpenDrawerSheet
        open={openDrawerSheetOpen}
        onOpenChange={setOpenDrawerSheetOpen}
        onOpened={() => setJustClosedSession(null)}
      />

      {/* Reopen Dialog */}
      <Dialog open={Boolean(reopenTarget)} onOpenChange={(v) => !v && setReopenTarget(null)}>
        <DialogContent className="sm:max-w-md rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">{t("register.reopenDialogTitle")}</DialogTitle>
            <DialogDescription className="text-xs">{t("register.reopenDialogDesc")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmReopen} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="reopen-reason-input" className="text-xs font-semibold">
                {t("register.reopenReasonLabel")}
              </Label>
              <Input
                id="reopen-reason-input"
                value={reopenReason}
                onChange={(e) => setReopenReason(e.target.value)}
                placeholder={t("register.reopenReasonPlaceholder")}
                disabled={reopenMutation.isPending}
                className="h-11 rounded-xl"
              />
            </div>
            {reopenError && <p className="text-xs font-medium text-rose-600">{reopenError}</p>}
            <DialogFooter className="gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setReopenTarget(null)}
                className="h-11 rounded-xl"
              >
                {t("register.cancelBtn")}
              </Button>
              <Button
                type="submit"
                disabled={reopenMutation.isPending}
                className="h-11 rounded-xl bg-neutral-900 text-white font-bold"
              >
                {reopenMutation.isPending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  t("register.confirmReopenBtn")
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
