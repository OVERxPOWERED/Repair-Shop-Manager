"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ChevronLeft,
  ExternalLink,
  FileText,
  MessageCircle,
  Printer,
  RotateCcw,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { formatPaise } from "@/lib/format/money";
import { shareText } from "@/native/share";
import { useCurrentShopDetails } from "@/features/billing/api";
import {
  buildSaleReceiptMessage,
  isPhoneMasked,
  sendSaleWhatsApp,
} from "@/features/messages/whatsapp";
import { useSale } from "@/features/pos/api";
import { parseDecimalMillis } from "@/features/pos/cart-maths";
import { ReturnSaleSheet } from "@/features/pos/ReturnSaleSheet";

function SaleDetailContent() {
  const t = useTranslations("pos");
  const router = useRouter();
  const searchParams = useSearchParams();
  const saleId = searchParams.get("id");
  const { locale } = useLocaleStore();

  const canSell = usePermission("pos.sell");
  const canRefund = usePermission("pos.refund");
  const { data: currentShop } = useCurrentShopDetails();

  const saleQuery = useSale(saleId, canSell);
  const [returnOpen, setReturnOpen] = useState(false);

  if (!canSell) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  if (saleQuery.isLoading) {
    return (
      <div className="flex-1 px-4 py-4">
        <ListSkeleton rows={5} />
      </div>
    );
  }

  if (saleQuery.isError || !saleQuery.data) {
    return (
      <div className="flex-1 px-4 py-4">
        <ErrorState error={saleQuery.error} onRetry={() => saleQuery.refetch()} />
      </div>
    );
  }

  const sale = saleQuery.data;
  const hasReturnableLines = sale.lines.some(
    (ln) => parseDecimalMillis(ln.remaining_qty) > 0,
  );

  const formattedDateTime = new Intl.DateTimeFormat(locale === "hi" ? "hi-IN" : "en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(sale.sold_at));

  const handleWhatsAppShare = async () => {
    const msgData = {
      customerName: sale.customer_name,
      shopName: currentShop?.name || "Repair Shop",
      saleNo: sale.sale_no,
      invoiceNo: sale.invoice_number_display,
      totalPaise: sale.total_paise,
      paidPaise: sale.paid_paise,
      balancePaise: sale.balance_paise,
      upiVpa: currentShop?.upi_id,
    };
    const canWhatsApp = Boolean(
      sale.customer_phone && !sale.customer_phone_masked && !isPhoneMasked(sale.customer_phone),
    );
    try {
      if (canWhatsApp && sale.customer_phone) {
        await sendSaleWhatsApp(sale.customer_phone, msgData, locale);
      } else {
        const text = buildSaleReceiptMessage(msgData, locale);
        await shareText({ title: `Sale #${sale.sale_no}`, text });
      }
    } catch {
      toast.error(t("shareFailed"));
    }
  };

  return (
    <div className="flex-1 px-4 py-4 pb-16 space-y-4">
      {/* Back Header */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => router.push("/pos/sales/")}
          className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-600 hover:text-neutral-900"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>{t("backToSales")}</span>
        </button>

        <Badge
          variant="secondary"
          className={`text-[11px] font-bold ${
            sale.status === "returned"
              ? "bg-rose-100 text-rose-700"
              : "bg-emerald-100 text-emerald-700"
          }`}
        >
          {sale.status === "returned" ? t("statusReturned") : t("statusCompleted")}
        </Badge>
      </div>

      {/* Hero Summary Card */}
      <div className="rounded-2xl bg-neutral-950 text-white p-4 space-y-3">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-[11px] uppercase tracking-wider text-neutral-400 font-semibold">
              {sale.kind === "quick" ? t("modeQuickTab") : t("modeCounterTab")} · #{sale.sale_no}
            </p>
            <p className="text-2xl font-black tabular-nums mt-0.5">
              {formatPaise(sale.total_paise)}
            </p>
          </div>
          <div className="text-right text-xs text-neutral-300">
            <p>{formattedDateTime}</p>
            <p className="text-neutral-400">{sale.sold_by_name}</p>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-neutral-800 text-xs">
          <div>
            <p className="text-neutral-400">{t("paidLabel")}</p>
            <p className="font-bold tabular-nums text-emerald-400">
              {formatPaise(sale.paid_paise)}
            </p>
          </div>
          <div>
            <p className="text-neutral-400">{t("returnedValueLabel")}</p>
            <p className="font-bold tabular-nums">
              {formatPaise(sale.returned_value_paise)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-neutral-400">{t("balanceLabel")}</p>
            <p
              className={`font-bold tabular-nums ${
                sale.balance_paise > 0 ? "text-rose-400" : "text-white"
              }`}
            >
              {formatPaise(sale.balance_paise)}
            </p>
          </div>
        </div>
      </div>

      {/* Negative Stock Warning */}
      {sale.negative_stock_warning && sale.negative_stock_items.length > 0 && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2.5 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">{t("negativeStockWarningTitle")}</p>
            <p className="text-amber-800">
              {sale.negative_stock_items
                .map((i) => `${i.item_name} (${i.qty_on_hand})`)
                .join(", ")}
            </p>
          </div>
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-wrap gap-2">
        <Link href={`/print/receipt/?type=sale&id=${sale.id}`} className="flex-1 min-w-[130px]">
          <Button
            type="button"
            variant="outline"
            className="w-full h-11 rounded-xl font-semibold gap-1.5"
          >
            <Printer className="w-4 h-4" />
            <span>{t("printReceiptBtn")}</span>
          </Button>
        </Link>

        <Button
          type="button"
          variant="outline"
          onClick={handleWhatsAppShare}
          className="flex-1 min-w-[130px] h-11 rounded-xl font-semibold gap-1.5 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
        >
          <MessageCircle className="w-4 h-4" />
          <span>{t("shareWhatsAppBtn")}</span>
        </Button>

        {canRefund && hasReturnableLines && (
          <Button
            type="button"
            onClick={() => setReturnOpen(true)}
            className="w-full h-11 rounded-xl font-bold bg-neutral-900 text-white hover:bg-neutral-800 gap-1.5"
          >
            <RotateCcw className="w-4 h-4" />
            <span>{t("returnItemsBtn")}</span>
          </Button>
        )}
      </div>

      {/* Customer & Invoice Links */}
      {(sale.customer_id || sale.invoice_id) && (
        <div className="rounded-2xl border bg-white p-3.5 space-y-2.5">
          {sale.customer_id && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-neutral-500 text-xs font-semibold">
                {t("customerLabel")}
              </span>
              <Link
                href={`/customers/detail/?id=${sale.customer_id}`}
                className="font-bold text-sky-600 hover:underline inline-flex items-center gap-1"
              >
                <span>{sale.customer_name}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
          {sale.invoice_id && (
            <div className="flex items-center justify-between text-sm">
              <span className="text-neutral-500 text-xs font-semibold">
                {t("invoiceLabel")}
              </span>
              <Link
                href={`/invoices/detail/?id=${sale.invoice_id}`}
                className="font-bold text-sky-600 hover:underline inline-flex items-center gap-1"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{sale.invoice_number_display}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      )}

      {/* Line Items */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 px-1">
          {t("itemsSectionTitle", { count: sale.lines.length })}
        </h2>
        <div className="rounded-2xl border bg-white divide-y divide-neutral-100 overflow-hidden">
          {sale.lines.map((ln) => {
            const retMillis = parseDecimalMillis(ln.returned_qty);
            return (
              <div key={ln.id} className="p-3.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-neutral-900 break-words">
                    {ln.description}
                  </p>
                  <p className="text-xs text-neutral-500 tabular-nums mt-0.5">
                    {ln.quantity.replace(/\.?0+$/, "")} × {formatPaise(ln.unit_price_paise)}
                    {ln.discount_paise > 0
                      ? ` (-${formatPaise(ln.discount_paise)})`
                      : ""}
                  </p>
                  {retMillis > 0 && (
                    <Badge
                      variant="secondary"
                      className="mt-1 bg-amber-100 text-amber-800 text-[10px] font-semibold px-1.5 py-0"
                    >
                      {t("returnedQtyBadge", {
                        qty: ln.returned_qty.replace(/\.?0+$/, ""),
                      })}
                    </Badge>
                  )}
                </div>
                <p className="text-sm font-extrabold tabular-nums text-neutral-950 shrink-0">
                  {formatPaise(ln.line_total_paise)}
                </p>
              </div>
            );
          })}

          {/* Tax & Totals Summary */}
          <div className="p-3.5 bg-neutral-50/70 space-y-1 text-xs">
            <div className="flex justify-between text-neutral-600">
              <span>{t("subtotalLabel")}</span>
              <span className="tabular-nums">{formatPaise(sale.subtotal_paise)}</span>
            </div>
            {sale.discount_paise > 0 && (
              <div className="flex justify-between text-neutral-600">
                <span>{t("discountLabel")}</span>
                <span className="tabular-nums">-{formatPaise(sale.discount_paise)}</span>
              </div>
            )}
            {sale.cgst_paise > 0 && (
              <>
                <div className="flex justify-between text-neutral-600">
                  <span>CGST</span>
                  <span className="tabular-nums">{formatPaise(sale.cgst_paise)}</span>
                </div>
                <div className="flex justify-between text-neutral-600">
                  <span>SGST</span>
                  <span className="tabular-nums">{formatPaise(sale.sgst_paise)}</span>
                </div>
              </>
            )}
            {sale.igst_paise > 0 && (
              <div className="flex justify-between text-neutral-600">
                <span>IGST</span>
                <span className="tabular-nums">{formatPaise(sale.igst_paise)}</span>
              </div>
            )}
            {sale.round_off_paise !== 0 && (
              <div className="flex justify-between text-neutral-600">
                <span>{t("roundOffLabel")}</span>
                <span className="tabular-nums">{formatPaise(sale.round_off_paise)}</span>
              </div>
            )}
            <div className="flex justify-between font-extrabold text-sm text-neutral-950 pt-1 border-t border-neutral-200">
              <span>{t("totalLabel")}</span>
              <span className="tabular-nums">{formatPaise(sale.total_paise)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Payments */}
      {sale.payments.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 px-1">
            {t("paymentsSection")} ({sale.payments.length})
          </h2>
          <div className="rounded-2xl border bg-white divide-y divide-neutral-100 overflow-hidden">
            {sale.payments.map((p) => (
              <div key={p.id} className="p-3.5 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-neutral-900">
                    {p.direction === "out" ? t("refundPrefix") : t("paidPrefix")} ·{" "}
                    {p.mode.toUpperCase()}
                  </p>
                  {p.reference && (
                    <p className="text-neutral-500 font-mono">Ref: {p.reference}</p>
                  )}
                </div>
                <p
                  className={`text-sm font-bold tabular-nums ${
                    p.direction === "out" ? "text-rose-600" : "text-emerald-700"
                  }`}
                >
                  {p.direction === "out" ? "-" : "+"}
                  {formatPaise(p.amount_paise)}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Returns History */}
      {sale.returns.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 px-1">
            {t("returnsSectionTitle")} ({sale.returns.length})
          </h2>
          <div className="rounded-2xl border bg-white divide-y divide-neutral-100 overflow-hidden">
            {sale.returns.map((ret) => (
              <div key={ret.id} className="p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-neutral-900">{ret.reason}</span>
                  <span className="font-extrabold text-rose-600 tabular-nums">
                    -{formatPaise(ret.returned_value_paise)}
                  </span>
                </div>
                <p className="text-neutral-500">
                  {t("returnLinesSummary", {
                    items: ret.lines
                      .map((l) => `${l.description} × ${l.quantity.replace(/\.?0+$/, "")}`)
                      .join(", "),
                  })}
                </p>
                {ret.refund_paise > 0 && (
                  <p className="text-neutral-600 font-semibold">
                    {t("refundIssuedLabel", {
                      amount: formatPaise(ret.refund_paise),
                      mode: ret.refund_mode.toUpperCase(),
                    })}
                  </p>
                )}
                {ret.credit_note_id && (
                  <Link
                    href={`/invoices/detail/?id=${ret.credit_note_id}`}
                    className="inline-flex items-center gap-1 text-sky-600 font-semibold hover:underline"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{ret.credit_note_number_display}</span>
                    <ExternalLink className="w-3 h-3" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {canRefund && (
        <ReturnSaleSheet open={returnOpen} onOpenChange={setReturnOpen} sale={sale} />
      )}
    </div>
  );
}

export default function SaleDetailPage() {
  return (
    <React.Suspense fallback={<div className="flex-1 p-4" />}>
      <SaleDetailContent />
    </React.Suspense>
  );
}
