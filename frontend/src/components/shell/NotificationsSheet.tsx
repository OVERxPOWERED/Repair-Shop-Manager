"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Bell, Users, MailPlus, AlertTriangle, ChevronRight, CheckCircle2 } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { usePermission } from "@/lib/auth/store";
import { usePendingJoinRequests, useMyInvites } from "@/features/staff/api";
import { useJoinModalStore } from "@/features/staff/joinModalStore";
import { useLowStockItems } from "@/features/inventory/api";
import { useShopSettings } from "@/features/settings/api";

interface NotificationsSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function useNotificationCount(): number {
  const canManageStaff = usePermission("staff.manage");
  const canViewInventory = usePermission("inventory.view");
  const { data: shopSettings } = useShopSettings();
  const trackInventory = shopSettings?.track_inventory ?? true;

  const { data: joinRequests = [] } = usePendingJoinRequests();
  const { data: myInvites = [] } = useMyInvites();
  const { data: lowStockItems = [] } = useLowStockItems(canViewInventory && trackInventory);

  let count = 0;
  if (canManageStaff && joinRequests.length > 0) count += joinRequests.length;
  if (myInvites.length > 0) count += myInvites.length;
  if (canViewInventory && trackInventory && lowStockItems.length > 0) count += 1;
  return count;
}

export function NotificationsSheet({ open, onOpenChange }: NotificationsSheetProps) {
  const t = useTranslations("notifications");
  const router = useRouter();

  const canManageStaff = usePermission("staff.manage");
  const canViewInventory = usePermission("inventory.view");
  const { data: shopSettings } = useShopSettings();
  const trackInventory = shopSettings?.track_inventory ?? true;

  const { data: joinRequests = [] } = usePendingJoinRequests();
  const { data: myInvites = [] } = useMyInvites();
  const { data: lowStockItems = [] } = useLowStockItems(canViewInventory && trackInventory);
  const requestOpenJoinModal = useJoinModalStore((s) => s.requestOpen);

  const hasJoinRequests = canManageStaff && joinRequests.length > 0;
  const hasMyInvites = myInvites.length > 0;
  const hasLowStock = canViewInventory && trackInventory && lowStockItems.length > 0;
  const hasAny = hasJoinRequests || hasMyInvites || hasLowStock;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="top"
        className="rounded-b-3xl max-h-[80vh] flex flex-col px-4 pt-5 pb-6 max-w-md md:max-w-2xl mx-auto"
      >
        <SheetHeader className="text-left space-y-1 mb-4">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-900 dark:text-neutral-100">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <SheetTitle className="text-base font-bold">{t("title")}</SheetTitle>
              <SheetDescription className="text-xs text-muted-foreground">
                {t("subtitle")}
              </SheetDescription>
            </div>
          </div>
        </SheetHeader>

        {!hasAny ? (
          <div className="py-8 flex flex-col items-center text-center space-y-2">
            <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CheckCircle2 className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-foreground">{t("emptyTitle")}</p>
            <p className="text-xs text-muted-foreground max-w-xs">{t("emptyBody")}</p>
          </div>
        ) : (
          <div className="space-y-2.5 overflow-y-auto">
            {hasJoinRequests && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  requestOpenJoinModal();
                }}
                className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100/60 transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">
                      {t("joinRequestsTitle", { count: joinRequests.length })}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t("joinRequestsBody")}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            )}

            {hasMyInvites && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  router.push("/invites/");
                }}
                className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/70 dark:bg-sky-950/30 hover:bg-sky-100/60 transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-700 dark:text-sky-300 flex items-center justify-center shrink-0">
                    <MailPlus className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">
                      {t("myInvitesTitle", { count: myInvites.length })}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t("myInvitesBody")}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            )}

            {hasLowStock && (
              <button
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  router.push("/inventory/low-stock/");
                }}
                className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100/60 transition-colors text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-foreground truncate">
                      {t("lowStockTitle", { count: lowStockItems.length })}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {t("lowStockBody")}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </button>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
