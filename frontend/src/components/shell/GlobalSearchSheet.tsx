"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import {
  Search,
  X,
  LayoutDashboard,
  Wrench,
  Plus,
  MapPin,
  Users,
  Receipt,
  Zap,
  ShoppingBag,
  Package,
  ArrowDownToLine,
  AlertTriangle,
  Truck,
  BookOpen,
  Wallet,
  Vault,
  Coins,
  BarChart3,
  Shield,
  Sliders,
  Tag,
  Printer,
  MessageSquare,
  Store,
  Download,
  Trash2,
  ChevronRight,
  Loader2,
  Layers,
  Smartphone,
} from "lucide-react";

import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { useAuthStore, usePermission } from "@/lib/auth/store";
import { apiList } from "@/lib/api/client";
import { useCurrentShopDetails } from "@/features/billing/api";
import type { Job } from "@/features/jobs/api";
import type { Customer } from "@/features/customers/api";
import type { Item } from "@/features/inventory/api";

interface GlobalSearchSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface SearchScreenItem {
  id: string;
  href: string;
  titleKey: string;
  icon: React.ComponentType<{ className?: string }>;
  keywords: string;
  visible: boolean;
}

export function GlobalSearchSheet({ open, onOpenChange }: GlobalSearchSheetProps) {
  const router = useRouter();
  const t = useTranslations("search");
  const tRoot = useTranslations();
  const shopId = useAuthStore((s) => s.shopId);

  const canViewReports = usePermission("reports.view_basic");
  const canViewPayments = usePermission("payments.view");
  const canManageExpenses = usePermission("expenses.manage");
  const canCloseRegister = usePermission("register.close");
  const canViewInventory = usePermission("inventory.view");
  const canEditInventory = usePermission("inventory.edit");
  const canSellPos = usePermission("pos.sell");
  const canManageStaff = usePermission("staff.manage");
  const canManageSettings = usePermission("shop.settings");

  const { data: currentShop } = useCurrentShopDetails();
  const trackInventory = currentShop?.track_inventory === true;

  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      const id = window.setTimeout(() => inputRef.current?.focus(), 80);
      return () => window.clearTimeout(id);
    } else {
      setQuery("");
      setDebouncedQuery("");
    }
  }, [open]);

  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(query.trim()), 220);
    return () => window.clearTimeout(id);
  }, [query]);

  // Every screen indexed with English, Devanagari Hindi, and Hinglish/shopkeeper terms
  const allScreens = useMemo<SearchScreenItem[]>(
    () => [
      {
        id: "home",
        href: "/home/",
        titleKey: "nav.home",
        icon: LayoutDashboard,
        keywords: "home dashboard मुख्य होम mukhya aaj today summary",
        visible: true,
      },
      {
        id: "new-job",
        href: "/jobs/new/",
        titleKey: "home.addJob",
        icon: Plus,
        keywords: "new job create job sheet intake naya job नई जॉब शीट रिपेयर repair add device parchi पर्ची",
        visible: true,
      },
      {
        id: "jobs",
        href: "/jobs/",
        titleKey: "nav.jobs",
        icon: Wrench,
        keywords: "jobs repair sheets जॉब शीट मरम्मत pending delivered repaired status list",
        visible: true,
      },
      {
        id: "visits-today",
        href: "/jobs/?visits_today=true",
        titleKey: "home.todaysVisits",
        icon: MapPin,
        keywords: "visits today onsite pickup home service विज़िट आज घर सेवा ac tv appliance",
        visible: true,
      },
      {
        id: "customers",
        href: "/customers/",
        titleKey: "nav.customers",
        icon: Users,
        keywords: "customers client contacts ग्राहक कस्टमर grahak phone number directory",
        visible: true,
      },
      {
        id: "invoices",
        href: "/invoices/",
        titleKey: "nav.invoices",
        icon: Receipt,
        keywords: "invoices bills gst tax credit note बिल इनवॉइस रसीद raseed bill of supply",
        visible: true,
      },
      {
        id: "quick-bill",
        href: "/pos/?mode=quick",
        titleKey: "home.quickBill",
        icon: Zap,
        keywords: "quick bill counter sale pos accessories तुरंत बिल काउंटर सेल turant bill cover glass charger",
        visible: canSellPos,
      },
      {
        id: "pos-sales",
        href: "/pos/sales/",
        titleKey: "home.counterSale",
        icon: ShoppingBag,
        keywords: "pos sales history counter बिक्री bikri return refund",
        visible: canSellPos,
      },
      {
        id: "dues",
        href: "/more/dues/",
        titleKey: "khata.dues.title",
        icon: BookOpen,
        keywords: "udhaar dues pending balance bakiya उधार बकाया bakiya collect reminder whatsapp",
        visible: canViewPayments,
      },
      {
        id: "khata",
        href: "/more/khata/",
        titleKey: "khata.profit.title",
        icon: Coins,
        keywords: "khata profit income munafa earning खाता मुनाफा कमाई kamai daily monthly",
        visible: canViewReports,
      },
      {
        id: "expenses",
        href: "/more/expenses/",
        titleKey: "khata.expenses.title",
        icon: Wallet,
        keywords: "expenses kharcha rent salary tea electricity खर्चा खर्च किराया बिजली चाय",
        visible: canManageExpenses || canViewReports,
      },
      {
        id: "register",
        href: "/more/register/",
        titleKey: "khata.register.title",
        icon: Vault,
        keywords: "cash register drawer day close galla गल्ला कैश रजिस्टर दिन बंद cash count",
        visible: canCloseRegister,
      },
      {
        id: "inventory",
        href: "/inventory/",
        titleKey: "inventory.title",
        icon: Package,
        keywords: "inventory parts stock items purza spare पार्ट्स स्टॉक पुर्जा सामान samaan",
        visible: canViewInventory && trackInventory,
      },
      {
        id: "stock-in",
        href: "/inventory/stock-in/",
        titleKey: "inventory.stockIn",
        icon: ArrowDownToLine,
        keywords: "stock in purchase buy parts स्टॉक इन खरीदारी kharidari maal aaya",
        visible: canEditInventory && trackInventory,
      },
      {
        id: "low-stock",
        href: "/inventory/low-stock/",
        titleKey: "inventory.lowStockPageTitle",
        icon: AlertTriangle,
        keywords: "low stock reorder कम स्टॉक खत्म khatam order parts",
        visible: canViewInventory && trackInventory,
      },
      {
        id: "suppliers",
        href: "/inventory/suppliers/",
        titleKey: "inventory.suppliers",
        icon: Truck,
        keywords: "suppliers vendor distributor dealer सप्लायर विक्रेता डीलर vyapari",
        visible: canViewInventory && trackInventory,
      },
      {
        id: "reports",
        href: "/more/reports/",
        titleKey: "reports.title",
        icon: BarChart3,
        keywords: "reports analytics summary रिपोर्ट हिसाब hisaab",
        visible: canViewReports,
      },
      {
        id: "staff",
        href: "/more/staff/",
        titleKey: "staff.title",
        icon: Users,
        keywords: "staff team technicians employees join code स्टाफ टीम कारीगर karigar engineer",
        visible: canManageStaff,
      },
      {
        id: "roles",
        href: "/more/roles/",
        titleKey: "roles.title",
        icon: Shield,
        keywords: "roles permissions access अधिकार रोल permission manager front desk",
        visible: canManageStaff,
      },
      {
        id: "settings-profile",
        href: "/more/settings/profile/",
        titleKey: "settings.profile.title",
        icon: Store,
        keywords: "shop profile name address logo language hindi hinglish दुकान प्रोफाइल भाषा bhasha",
        visible: canManageSettings,
      },
      {
        id: "settings-categories",
        href: "/more/settings/categories/",
        titleKey: "settings.categories.title",
        icon: Smartphone,
        keywords: "device categories mobile laptop tv ac fridge कैटेगरी डिवाइस fault chips",
        visible: canManageSettings,
      },
      {
        id: "settings-billing",
        href: "/more/settings/billing/",
        titleKey: "settings.billing.title",
        icon: Receipt,
        keywords: "billing gst upi qr invoice prefix बिलिंग जीएसटी यूपीआई",
        visible: canManageSettings,
      },
      {
        id: "settings-jobs",
        href: "/more/settings/jobs/",
        titleKey: "settings.jobs.title",
        icon: Sliders,
        keywords: "job settings warranty terms जॉब सेटिंग्स वारंटी शर्तें",
        visible: canManageSettings,
      },
      {
        id: "settings-brands",
        href: "/more/settings/brands/",
        titleKey: "settings.brands.title",
        icon: Tag,
        keywords: "brands samsung apple vivo oppo xiaomi ब्रांड",
        visible: canManageSettings,
      },
      {
        id: "settings-accessories",
        href: "/more/settings/accessories/",
        titleKey: "settings.accessories.title",
        icon: Layers,
        keywords: "accessories charger sim tray cover एक्सेसरीज चार्जर सिम",
        visible: canManageSettings,
      },
      {
        id: "settings-printer",
        href: "/more/settings/printer/",
        titleKey: "more.thermalPrinter",
        icon: Printer,
        keywords: "printer bluetooth thermal receipt 58mm 80mm प्रिंटर ब्लूटूथ रसीद",
        visible: true,
      },
      {
        id: "settings-messaging",
        href: "/more/settings/messaging/",
        titleKey: "settings.messaging.title",
        icon: MessageSquare,
        keywords: "messaging whatsapp sms template मैसेज व्हाट्सएप संदेश",
        visible: canManageSettings,
      },
      {
        id: "settings-export",
        href: "/more/settings/data/export/",
        titleKey: "more.export",
        icon: Download,
        keywords: "export csv download backup data एक्सपोर्ट डाउनलोड बैकअप",
        visible: canManageSettings,
      },
      {
        id: "settings-trash",
        href: "/more/settings/data/trash/",
        titleKey: "more.trash",
        icon: Trash2,
        keywords: "trash deleted restore bin कचरा डिलीट रीस्टोर",
        visible: canManageSettings,
      },
    ],
    [
      canCloseRegister,
      canEditInventory,
      canManageExpenses,
      canManageSettings,
      canManageStaff,
      canSellPos,
      canViewInventory,
      canViewPayments,
      canViewReports,
      trackInventory,
    ],
  );

  const matchingScreens = useMemo(() => {
    const visible = allScreens.filter((s) => s.visible);
    const q = query.trim().toLowerCase();
    if (!q) return visible.slice(0, 8);
    const tokens = q.split(/\s+/).filter(Boolean);
    return visible.filter((item) => {
      const translatedTitle = tRoot(item.titleKey as never).toLowerCase();
      const haystack = `${translatedTitle} ${item.keywords.toLowerCase()}`;
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [allScreens, query, tRoot]);

  const liveEnabled = open && Boolean(shopId) && debouncedQuery.length >= 2;

  const jobsQuery = useQuery({
    queryKey: ["global-search", "jobs", shopId, debouncedQuery],
    queryFn: () =>
      apiList<Job>(`/jobs/?q=${encodeURIComponent(debouncedQuery)}&page_size=5`),
    enabled: liveEnabled,
    staleTime: 15_000,
  });

  const customersQuery = useQuery({
    queryKey: ["global-search", "customers", shopId, debouncedQuery],
    queryFn: () =>
      apiList<Customer>(`/customers/?q=${encodeURIComponent(debouncedQuery)}&page_size=5`),
    enabled: liveEnabled,
    staleTime: 15_000,
  });

  const partsQuery = useQuery({
    queryKey: ["global-search", "parts", shopId, debouncedQuery],
    queryFn: () =>
      apiList<Item>(
        `/inventory/items/?q=${encodeURIComponent(debouncedQuery)}&page_size=5`,
      ),
    enabled: liveEnabled && canViewInventory && trackInventory,
    staleTime: 15_000,
  });

  const jobResults = jobsQuery.data?.items ?? [];
  const customerResults = customersQuery.data?.items ?? [];
  const partResults = partsQuery.data?.items ?? [];
  const isLiveLoading =
    liveEnabled && (jobsQuery.isFetching || customersQuery.isFetching || partsQuery.isFetching);

  const hasAnyResult =
    matchingScreens.length > 0 ||
    jobResults.length > 0 ||
    customerResults.length > 0 ||
    partResults.length > 0;

  const navigateTo = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="top"
        className="rounded-b-3xl max-h-[85vh] flex flex-col px-4 pt-4 pb-5 max-w-md mx-auto"
      >
        <SheetHeader className="text-left mb-3">
          <SheetTitle className="text-base font-bold tracking-tight">{t("title")}</SheetTitle>
        </SheetHeader>

        {/* Search Input */}
        <div className="relative mb-3">
          <Search className="w-4 h-4 text-neutral-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <Input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("placeholder")}
            className="h-11 pl-10 pr-9 rounded-xl bg-neutral-100/80 border-neutral-200 text-sm focus-visible:bg-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label="Clear"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-700"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
          {!query && (
            <p className="text-[11px] text-neutral-500 px-1">{t("tip")}</p>
          )}

          {matchingScreens.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 px-1">
                {t("screensHeading")}
              </p>
              <div className="rounded-2xl border border-neutral-200/80 bg-white divide-y divide-neutral-100 overflow-hidden">
                {matchingScreens.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.href)}
                      className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-xl bg-neutral-100 text-neutral-700 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="text-sm font-semibold text-neutral-900 truncate">
                          {tRoot(item.titleKey as never)}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {isLiveLoading && (
            <div className="flex items-center justify-center gap-2 py-3 text-xs text-neutral-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t("searching")}</span>
            </div>
          )}

          {jobResults.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 px-1">
                {t("jobsHeading")}
              </p>
              <div className="rounded-2xl border border-neutral-200/80 bg-white divide-y divide-neutral-100 overflow-hidden">
                {jobResults.map((job) => (
                  <button
                    key={job.id}
                    type="button"
                    onClick={() => navigateTo(`/jobs/detail/?id=${job.id}`)}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-neutral-900 truncate">
                        #{job.job_no} · {job.customer?.name}
                      </p>
                      <p className="text-xs text-neutral-500 truncate">
                        {[job.device?.brand_name, job.device?.model].filter(Boolean).join(" ")}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {customerResults.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 px-1">
                {t("customersHeading")}
              </p>
              <div className="rounded-2xl border border-neutral-200/80 bg-white divide-y divide-neutral-100 overflow-hidden">
                {customerResults.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => navigateTo(`/customers/detail/?id=${c.id}`)}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-neutral-900 truncate">{c.name}</p>
                      {c.phone && (
                        <p className="text-xs text-neutral-500 font-mono truncate">{c.phone}</p>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {partResults.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 px-1">
                {t("partsHeading")}
              </p>
              <div className="rounded-2xl border border-neutral-200/80 bg-white divide-y divide-neutral-100 overflow-hidden">
                {partResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(`/inventory/detail/?id=${item.id}`)}
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-neutral-50 active:bg-neutral-100 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-neutral-900 truncate">{item.name}</p>
                      {item.sku && (
                        <p className="text-xs text-neutral-500 font-mono truncate">{item.sku}</p>
                      )}
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {query.trim().length > 0 && !isLiveLoading && !hasAnyResult && (
            <div className="py-8 text-center text-xs text-neutral-500">
              {t("noResults")}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
