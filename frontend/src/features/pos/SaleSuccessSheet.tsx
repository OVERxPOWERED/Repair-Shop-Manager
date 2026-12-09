"use client";

import React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, MessageCircle, Plus, Printer, Receipt } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatPaise } from "@/lib/format/money";
import { useLocaleStore } from "@/i18n/store";
import { shareText } from "@/native/share";
import type { CurrentShopDetails } from "@/features/billing/api";
import {
  buildSaleReceiptMessage,
  isPhoneMasked,
  sendSaleWhatsApp,
} from "@/features/messages/whatsapp";
import type { SaleDetail } from "./api";

export interface SaleSuccessSheetProps {
  sale: SaleDetail | null;
  shop?: CurrentShopDetails | null;
  onClose: () => void;
}

export function SaleSuccessSheet({ sale, shop, onClose }: SaleSuccessSheetProps) {
  const t = useTranslations("pos");
  const { locale } = useLocaleStore();

  if (!sale) return null;

  const handleWhatsAppShare = async () => {
    const msgData = {
      customerName: sale.customer_name,
      shopName: shop?.name || "Repair Shop",
      saleNo: sale.sale_no,
      invoiceNo: sale.invoice_number_display,
      totalPaise: sale.total_paise,
      paidPaise: sale.paid_paise,
      balancePaise: sale.balance_paise,
      upiVpa: shop?.upi_id,
    };
    const canWhatsApp = Boolean(sale.customer_phone && !sale.customer_phone_masked && !isPhoneMasked(sale.customer_phone));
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
    <Sheet open={Boolean(sale)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl max-h-[90vh] overflow-y-auto px-4 pb-6 pt-5"
      >
        <SheetHeader className="text-center space-y-2 pb-4">
          <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-7 h-7" />
          </div>
          <SheetTitle className="text-lg font-extrabold">
            {t("saleCompleteTitle", { saleNo: sale.sale_no })}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {sale.invoice_number_display
              ? t("saleInvoiceIssuedDesc", { invoiceNo: sale.invoice_number_display })
              : t("saleCompletedDesc")}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-4">
          <div className="rounded-2xl border bg-neutral-50 p-4 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="text-neutral-600">{t("totalLabel")}</span>
              <span className="font-bold tabular-nums">{formatPaise(sale.total_paise)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-neutral-600">{t("paidLabel")}</span>
              <span className="font-bold tabular-nums text-emerald-700">
                {formatPaise(sale.paid_paise)}
              </span>
            </div>
            {sale.balance_paise > 0 && (
              <div className="flex justify-between text-sm">
                <span className="text-neutral-600">{t("udhaarBalanceLabel")}</span>
                <span className="font-bold tabular-nums text-rose-600">
                  {formatPaise(sale.balance_paise)}
                </span>
              </div>
            )}
          </div>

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

          <div className="grid grid-cols-2 gap-2.5">
            <Link href={`/print/receipt/?type=sale&id=${sale.id}`} className="block">
              <Button
                type="button"
                variant="outline"
                className="w-full h-12 rounded-2xl font-semibold gap-2"
              >
                <Printer className="w-4 h-4" />
                <span>{t("printReceiptBtn")}</span>
              </Button>
            </Link>
            <Button
              type="button"
              variant="outline"
              onClick={handleWhatsAppShare}
              className="w-full h-12 rounded-2xl font-semibold gap-2 text-emerald-700 border-emerald-200 hover:bg-emerald-50"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{t("shareWhatsAppBtn")}</span>
            </Button>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <Link href={`/pos/sales/detail/?id=${sale.id}`} className="block">
              <Button
                type="button"
                variant="ghost"
                className="w-full h-11 rounded-2xl font-semibold gap-1.5 text-neutral-700"
              >
                <Receipt className="w-4 h-4" />
                <span>{t("viewSaleBtn")}</span>
              </Button>
            </Link>
            <Button
              type="button"
              onClick={onClose}
              className="w-full h-11 rounded-2xl font-bold bg-neutral-900 text-white hover:bg-neutral-800 gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>{t("newSaleBtn")}</span>
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
