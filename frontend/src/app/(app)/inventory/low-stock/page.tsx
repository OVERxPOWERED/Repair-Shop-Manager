"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  MessageCircle,
  Printer,
  Share2,
  Truck,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, ListSkeleton, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { useCurrentShopDetails } from "@/features/billing/api";
import { useLowStockItems } from "@/features/inventory/api";
import {
  buildReorderListText,
  groupLowStockBySupplier,
  type ReorderSupplierGroup,
} from "@/features/inventory/reorder";
import { formatQuantity } from "@/features/inventory/utils";
import { reorderListReceiptModel } from "@/lib/printer/receipt";
import { printReceipt } from "@/lib/printer/render-canvas";
import { getPrinterService, getStoredPrinterConfig, PrinterError } from "@/native/printer";
import { isNative } from "@/native/platform";
import { openWhatsApp, shareText } from "@/native/share";

export default function LowStockPage() {
  const router = useRouter();
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tPrinter = useTranslations("printer");
  const { locale } = useLocaleStore();

  const canView = usePermission("inventory.view");
  const { data: currentShop } = useCurrentShopDetails();
  const lowStockQuery = useLowStockItems(canView);
  const [isPrinting, setIsPrinting] = useState(false);

  const groups = useMemo(
    () => groupLowStockBySupplier(lowStockQuery.data ?? []),
    [lowStockQuery.data],
  );

  if (!canView) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  const handleShareGroup = async (group: ReorderSupplierGroup) => {
    const text = buildReorderListText(group, currentShop?.name, locale);
    try {
      const result = await shareText({
        title: t("reorderShareTitle", {
          supplier: group.supplierName || t("noSupplierGroup"),
        }),
        text,
      });
      if (result === "copied") {
        toast.success(t("reorderCopied"));
      }
    } catch {
      toast.error(t("reorderShareFailed"));
    }
  };

  const handleWhatsAppGroup = async (group: ReorderSupplierGroup) => {
    if (!group.supplierPhone) return;
    const text = buildReorderListText(group, currentShop?.name, locale);
    await openWhatsApp(group.supplierPhone, text);
  };

  const handlePrint = async () => {
    if (groups.length === 0) return;
    setIsPrinting(true);
    try {
      const cfg = await getStoredPrinterConfig();
      const paperWidth = cfg.paperWidth || 58;
      const model = reorderListReceiptModel(groups, currentShop, {
        reorderList: t("reorderReceiptTitle"),
        noSupplier: t("noSupplierGroup"),
      });
      if (isNative() || getPrinterService().isConnected()) {
        await printReceipt(model, { paperWidth });
        toast.success(tPrinter("printSuccess"));
      } else {
        router.push(`/print/receipt/?type=reorder&size=${paperWidth}`);
      }
    } catch (err: unknown) {
      if (err instanceof PrinterError && err.reason === "not_found") {
        toast.error(tPrinter("notConfiguredError"));
      } else {
        const msg = err instanceof Error ? err.message : tPrinter("printFailed");
        toast.error(msg);
      }
    } finally {
      setIsPrinting(false);
    }
  };

  return (
    <div className="flex-1 px-4 py-4 space-y-4 pb-16">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => router.back()}
            aria-label={tCommon("back")}
            className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-700 hover:bg-neutral-200 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg font-bold text-neutral-950 truncate">
              {t("lowStockPageTitle")}
            </h1>
            <p className="text-xs text-neutral-500 truncate">
              {t("lowStockPageSubtitle")}
            </p>
          </div>
        </div>

        {groups.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handlePrint}
            disabled={isPrinting}
            className="h-10 px-3 rounded-xl font-bold gap-1.5 shrink-0"
          >
            {isPrinting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            <span>{t("printReorderBtn")}</span>
          </Button>
        )}
      </div>

      {/* Content */}
      {lowStockQuery.isLoading ? (
        <ListSkeleton rows={4} />
      ) : lowStockQuery.isError ? (
        <ErrorState error={lowStockQuery.error} onRetry={() => lowStockQuery.refetch()} />
      ) : groups.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title={t("lowStockEmptyTitle")}
          body={t("lowStockEmptyBody")}
        />
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <div
              key={group.key}
              className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm overflow-hidden"
            >
              {/* Supplier Group Header */}
              <div className="p-3.5 bg-neutral-50/80 border-b border-neutral-100 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                    <Truck className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-neutral-900 truncate">
                      {group.supplierName || t("noSupplierGroup")}
                    </p>
                    <p className="text-[11px] text-neutral-500 truncate">
                      {t("lowStockGroupCount", { count: group.items.length })}
                      {group.supplierPhone ? ` · ${group.supplierPhone}` : ""}
                    </p>
                  </div>
                </div>
              </div>

              {/* Items */}
              <div className="divide-y divide-neutral-100">
                {group.items.map((item) => (
                  <Link
                    key={item.id}
                    href={`/inventory/detail/?id=${item.id}`}
                    className="p-3.5 flex items-center justify-between gap-3 hover:bg-neutral-50 transition-colors"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <p className="text-sm font-bold text-neutral-900 truncate">
                          {item.name}
                        </p>
                        {Number(item.qty_on_hand) < 0 && (
                          <Badge
                            variant="outline"
                            className="text-[10px] font-bold bg-rose-50 text-rose-700 border-rose-200 px-1.5 py-0 gap-0.5"
                          >
                            <AlertTriangle className="w-2.5 h-2.5" />
                            {t("negativeBadge")}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs text-neutral-500 mt-0.5 tabular-nums">
                        {t("stockVsReorder", {
                          onHand: formatQuantity(item.qty_on_hand, item.unit),
                          reorder: formatQuantity(item.reorder_level, item.unit),
                        })}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                        {t("suggestedOrderLabel")}
                      </p>
                      <p className="text-sm font-extrabold text-amber-700 tabular-nums">
                        +{formatQuantity(item.suggested_order_qty, item.unit)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>

              {/* Group Actions */}
              <div className="p-3 bg-neutral-50/50 border-t border-neutral-100 flex items-center gap-2">
                {group.supplierPhone && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleWhatsAppGroup(group)}
                    className="flex-1 h-9 rounded-xl text-xs font-bold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>{t("whatsAppReorderBtn")}</span>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => handleShareGroup(group)}
                  className="flex-1 h-9 rounded-xl text-xs font-bold gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>{t("shareReorderList")}</span>
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
