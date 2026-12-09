"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  AlertTriangle,
  ArrowLeft,
  Edit2,
  ExternalLink,
  History,
  Loader2,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CardSkeleton, EmptyState, ErrorState, PermissionDenied } from "@/components/states";
import { usePermission } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { useShopSettings } from "@/features/settings/api";
import { formatDateTime } from "@/lib/format/date";
import { formatPaise } from "@/lib/format/money";
import { errorMessage } from "@/lib/api/errors";
import {
  useDeleteItem,
  useItem,
  useItemMovements,
} from "@/features/inventory/api";
import { ItemFormSheet } from "@/features/inventory/ItemFormSheet";
import { StockAdjustSheet } from "@/features/inventory/StockAdjustSheet";
import { formatQuantity, itemCategoryLabel } from "@/features/inventory/utils";

function ItemDetailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const itemId = searchParams.get("id");
  const t = useTranslations("inventory");
  const tCommon = useTranslations("common");
  const tRoot = useTranslations();
  const { locale } = useLocaleStore();

  const canView = usePermission("inventory.view");
  const canEdit = usePermission("inventory.edit");
  const canAdjust = usePermission("stock.adjust");
  const canSeeCost = usePermission("money.see_cost_profit");
  const { data: shopSettings } = useShopSettings();
  const gstEnabled = Boolean(shopSettings?.gst_enabled);

  const [editOpen, setEditOpen] = useState(false);
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const itemQuery = useItem(canView ? itemId : null);
  const movementsQuery = useItemMovements(canView ? itemId : null);
  const deleteMutation = useDeleteItem();

  if (!canView) {
    return (
      <div className="flex-1 px-4 py-6">
        <PermissionDenied />
      </div>
    );
  }

  if (itemQuery.isLoading) {
    return (
      <div className="flex-1 px-4 py-4 space-y-4">
        <CardSkeleton />
        <CardSkeleton />
      </div>
    );
  }

  if (itemQuery.isError || !itemQuery.data) {
    return (
      <div className="flex-1 px-4 py-4">
        <ErrorState error={itemQuery.error} onRetry={() => itemQuery.refetch()} />
      </div>
    );
  }

  const item = itemQuery.data;
  const movements = movementsQuery.data?.items ?? [];

  const handleDeleteOrDeactivate = async () => {
    try {
      const res = await deleteMutation.mutateAsync(item.id);
      setConfirmDeleteOpen(false);
      if (res === null) {
        toast.success(t("itemDeleted"));
        router.replace("/inventory/");
      } else {
        toast.success(t("itemDeactivated"));
      }
    } catch (err) {
      toast.error(errorMessage(tRoot, err));
    }
  };

  return (
    <div className="flex-1 px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => router.push("/inventory/")}
            aria-label={tCommon("back")}
            className="w-10 h-10 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-700 hover:bg-neutral-200 shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h1 className="text-base font-bold text-neutral-950 truncate">{item.name}</h1>
              {!item.is_active && (
                <Badge variant="outline" className="text-[10px]">
                  {t("inactiveBadge")}
                </Badge>
              )}
            </div>
            <p className="text-xs text-neutral-500 truncate">
              {[
                item.brand,
                item.category_code
                  ? itemCategoryLabel(
                      { code: item.category_code, name: item.category_name || item.category_code },
                      t,
                    )
                  : item.category_name,
              ]
                .filter(Boolean)
                .join(" · ") || t("partFallback")}
            </p>
          </div>
        </div>

        {canEdit && (
          <div className="flex items-center gap-1.5 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setEditOpen(true)}
              aria-label={tCommon("edit")}
              className="h-10 w-10 rounded-xl"
            >
              <Edit2 className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => setConfirmDeleteOpen(true)}
              aria-label={tCommon("delete")}
              className="h-10 w-10 rounded-xl text-rose-600 hover:text-rose-700"
            >
              <Trash2 className="w-4 h-4" />
            </Button>
          </div>
        )}
      </div>

      {/* Stock & Pricing Card */}
      <div className="bg-white rounded-2xl p-4 border border-neutral-200/80 shadow-sm space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
              {t("currentStock")}
            </p>
            <div className="flex items-center gap-2 mt-0.5">
              <p className="text-2xl font-extrabold text-neutral-950 tabular-nums">
                {formatQuantity(item.qty_on_hand, item.unit)}
              </p>
              {item.is_low_stock && (
                <Badge
                  variant="secondary"
                  className="bg-amber-100 text-amber-800 border-amber-200 text-[10px] font-bold gap-1"
                >
                  <AlertTriangle className="w-3 h-3" />
                  {t("lowStockBadge")}
                </Badge>
              )}
            </div>
          </div>

          {canAdjust && (
            <Button
              type="button"
              size="sm"
              onClick={() => setAdjustOpen(true)}
              className="h-10 px-3 rounded-xl font-bold gap-1.5 shrink-0"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              {t("adjustStock")}
            </Button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2 rounded-xl bg-neutral-50 p-3 border border-neutral-100">
          <div>
            <p className="text-[11px] text-neutral-500">{t("reservedStock")}</p>
            <p className="text-sm font-bold text-sky-700 tabular-nums">
              {formatQuantity(item.reserved_qty, item.unit)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-neutral-500">{t("availableStock")}</p>
            <p
              className={`text-sm font-bold tabular-nums ${
                Number(item.available_qty) < 0 ? "text-amber-700" : "text-emerald-700"
              }`}
            >
              {formatQuantity(item.available_qty, item.unit)}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-neutral-100">
          <div>
            <p className="text-[11px] text-neutral-500">{t("salePrice")}</p>
            <p className="text-sm font-bold text-neutral-900 tabular-nums">
              {formatPaise(item.price_paise)}
            </p>
          </div>

          {canSeeCost && item.cost_paise !== null && (
            <div>
              <p className="text-[11px] text-neutral-500">{t("costPrice")}</p>
              <p className="text-sm font-bold text-neutral-900 tabular-nums">
                {formatPaise(item.cost_paise)}
              </p>
            </div>
          )}

          <div>
            <p className="text-[11px] text-neutral-500">{t("reorderLevel")}</p>
            <p className="text-sm font-semibold text-neutral-800 tabular-nums">
              {formatQuantity(item.reorder_level, item.unit)}
            </p>
          </div>

          {(item.sku || item.barcode) && (
            <div>
              <p className="text-[11px] text-neutral-500">
                {item.sku ? t("sku") : t("barcode")}
              </p>
              <p className="text-xs font-mono text-neutral-800 truncate">
                {item.sku || item.barcode}
              </p>
            </div>
          )}

          {item.sku && item.barcode && (
            <div>
              <p className="text-[11px] text-neutral-500">{t("barcode")}</p>
              <p className="text-xs font-mono text-neutral-800 truncate">{item.barcode}</p>
            </div>
          )}

          {gstEnabled && (
            <div>
              <p className="text-[11px] text-neutral-500">{t("gstAndHsn")}</p>
              <p className="text-xs font-semibold text-neutral-800">
                {item.tax_rate_bp / 100}%{item.hsn_sac ? ` · HSN ${item.hsn_sac}` : ""}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Movement History */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 px-1">
          <History className="w-4 h-4 text-neutral-500" />
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
            {t("movementHistory")}
          </h2>
        </div>

        {movementsQuery.isLoading ? (
          <CardSkeleton />
        ) : movementsQuery.isError ? (
          <ErrorState error={movementsQuery.error} onRetry={() => movementsQuery.refetch()} />
        ) : movements.length === 0 ? (
          <EmptyState icon={History} title={t("noMovementsTitle")} body={t("noMovementsBody")} />
        ) : (
          <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm divide-y divide-neutral-100 overflow-hidden">
            {movements.map((mv) => {
              const isPos = !mv.quantity.startsWith("-");
              return (
                <div key={mv.id} className="p-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant="outline" className="text-[10px] font-bold">
                        {t(`movementKinds.${mv.kind}`)}
                      </Badge>
                      <span className="text-[11px] text-neutral-400">
                        {formatDateTime(mv.moved_at, locale)}
                      </span>
                    </div>
                    {mv.note && (
                      mv.ref_type === "job" && mv.ref_id ? (
                        <Link
                          href={`/jobs/detail/?id=${mv.ref_id}`}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline mt-1"
                        >
                          <span>{mv.note}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </Link>
                      ) : (
                        <p className="text-xs text-neutral-700 mt-1 break-words">{mv.note}</p>
                      )
                    )}
                    {!mv.note && mv.ref_type === "job" && mv.ref_id && (
                      <Link
                        href={`/jobs/detail/?id=${mv.ref_id}`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 hover:underline mt-1"
                      >
                        <span>{t("viewJobLink")}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </Link>
                    )}
                    <p className="text-[11px] text-neutral-500 mt-0.5">
                      {mv.moved_by_name}
                      {mv.supplier_name ? ` · ${mv.supplier_name}` : ""}
                      {canSeeCost && mv.unit_cost_paise !== null && mv.unit_cost_paise > 0
                        ? ` · @ ${formatPaise(mv.unit_cost_paise)}`
                        : ""}
                    </p>
                  </div>

                  <div className="text-right shrink-0">
                    <p
                      className={`text-sm font-bold tabular-nums ${
                        isPos ? "text-emerald-700" : "text-rose-700"
                      }`}
                    >
                      {isPos ? `+${formatQuantity(mv.quantity)}` : formatQuantity(mv.quantity)}{" "}
                      {item.unit}
                    </p>
                    {mv.running_qty !== null && (
                      <p className="text-[11px] text-neutral-500 tabular-nums">
                        {t("balanceLabel", {
                          qty: formatQuantity(mv.running_qty, item.unit),
                        })}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ItemFormSheet open={editOpen} onOpenChange={setEditOpen} item={item} />
      <StockAdjustSheet open={adjustOpen} onOpenChange={setAdjustOpen} item={item} />

      <Dialog open={confirmDeleteOpen} onOpenChange={setConfirmDeleteOpen}>
        <DialogContent className="sm:max-w-sm rounded-3xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">{t("deletePartTitle")}</DialogTitle>
            <DialogDescription className="text-xs text-neutral-500">
              {movements.length > 0 ? t("deactivatePartDesc") : t("deletePartDesc")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex flex-row gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmDeleteOpen(false)}
              className="flex-1 rounded-xl"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleDeleteOrDeactivate}
              disabled={deleteMutation.isPending}
              className="flex-1 rounded-xl font-bold"
            >
              {deleteMutation.isPending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : movements.length > 0 ? (
                t("deactivate")
              ) : (
                tCommon("delete")
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function ItemDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 px-4 py-4">
          <CardSkeleton />
        </div>
      }
    >
      <ItemDetailContent />
    </Suspense>
  );
}
