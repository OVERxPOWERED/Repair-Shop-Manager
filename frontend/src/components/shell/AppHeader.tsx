"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Wrench, ChevronDown, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { useAuthStore, useCurrentShop } from "@/lib/auth/store";
import { ShopSwitcher } from "./ShopSwitcher";
import { GlobalSearchSheet } from "./GlobalSearchSheet";

export function AppHeader() {
  const currentShop = useCurrentShop();
  const { shops, user } = useAuthStore();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const t = useTranslations("nav");
  const tSearch = useTranslations("search");

  const hasMultipleShops = shops.length > 1;

  const initials = user?.name
    ? user.name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0].toUpperCase())
        .join("")
    : "FP";

  // Translated per shop type (audit G5: was "Tv_appliance Repair Shop", English only)
  const SHOP_TYPE_KEYS = {
    mobile: "shopTypeHeader.mobile",
    computer: "shopTypeHeader.computer",
    tv_appliance: "shopTypeHeader.tv_appliance",
    other: "shopTypeHeader.other",
  } as const;
  const shopType = currentShop?.shop_type as keyof typeof SHOP_TYPE_KEYS | undefined;
  const shopTypeLabel = t(shopType && shopType in SHOP_TYPE_KEYS ? SHOP_TYPE_KEYS[shopType] : "shopTypeHeader.other");

  return (
    <>
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-neutral-100 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-neutral-950 flex items-center justify-center text-white shadow-sm shrink-0">
            <Wrench className="w-5 h-5 text-white" />
          </div>

          <div>
            {hasMultipleShops ? (
              <button
                type="button"
                onClick={() => setSwitcherOpen(true)}
                className="flex items-center gap-1 text-sm font-bold text-neutral-950 hover:opacity-80 transition-opacity"
              >
                <span className="truncate max-w-[160px] sm:max-w-[200px]">
                  {currentShop?.shop_name || "FixPro Shop"}
                </span>
                <ChevronDown className="w-4 h-4 text-neutral-500 shrink-0" />
              </button>
            ) : (
              <h2 className="text-sm font-bold text-neutral-950 truncate max-w-[180px] sm:max-w-[240px]">
                {currentShop?.shop_name || "FixPro Shop"}
              </h2>
            )}
            <p className="text-[11px] text-neutral-500 font-medium">{shopTypeLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label={tSearch("openLabel")}
            className="w-9 h-9 rounded-full bg-neutral-50 border border-neutral-200/80 flex items-center justify-center text-neutral-700 hover:bg-neutral-100 active:scale-95 transition-all"
          >
            <Search className="w-4 h-4" />
          </button>

          <Link
            href="/more/"
            className="w-9 h-9 rounded-full bg-neutral-950 text-white font-bold text-xs flex items-center justify-center shadow-sm hover:opacity-90 active:scale-95 transition-all"
            aria-label="User Profile and More Menu"
          >
            {initials}
          </Link>
        </div>
      </header>

      <GlobalSearchSheet open={searchOpen} onOpenChange={setSearchOpen} />

      {hasMultipleShops && (
        <ShopSwitcher open={switcherOpen} onOpenChange={setSwitcherOpen} />
      )}
    </>
  );
}
