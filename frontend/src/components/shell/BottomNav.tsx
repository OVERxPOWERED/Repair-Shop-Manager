"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  LayoutDashboard,
  Wrench,
  Users,
  Receipt,
  Grid,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { hapticTick } from "@/native/haptics";

export function BottomNav() {
  const pathname = usePathname();
  const t = useTranslations("nav");
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  const tabs = [
    { href: "/home/", label: t("home"), icon: LayoutDashboard },
    { href: "/jobs/", label: t("jobs"), icon: Wrench },
    { href: "/customers/", label: t("customers"), icon: Users },
    { href: "/invoices/", label: t("invoices"), icon: Receipt },
    { href: "/more/", label: t("more"), icon: Grid },
  ];

  const isRouteMatch = (href: string) =>
    pathname === href || (href !== "/home/" && pathname.startsWith(href));

  return (
    <nav
      className="fixed bottom-0 left-0 right-0 max-w-md md:max-w-3xl mx-auto bg-white/95 backdrop-blur-md border-t border-neutral-200/80 px-2 flex items-center justify-around z-40 h-16 pb-[env(safe-area-inset-bottom,0px)]"
      aria-label="Main Navigation"
    >
      {/* Subtle top transition bar while a route is switching */}
      {pendingHref && (
        <div
          aria-hidden="true"
          className="absolute top-0 left-0 right-0 h-0.5 overflow-hidden bg-neutral-200/60"
        >
          <div className="h-full w-1/2 bg-neutral-950 animate-pulse rounded-full mx-auto" />
        </div>
      )}

      {tabs.map(({ href, label, icon: Icon }) => {
        const isCurrent = isRouteMatch(href);
        const isPending = pendingHref === href;
        const isActive = pendingHref ? isPending : isCurrent;

        return (
          <Link
            key={href}
            href={href}
            onClick={() => {
              if (!isCurrent) {
                setPendingHref(href);
                void hapticTick();
              }
            }}
            className={cn(
              "relative flex flex-col items-center justify-center min-h-[48px] min-w-[56px] px-2.5 py-1 rounded-2xl transition-all duration-200 ease-out active:scale-90",
              isActive
                ? "text-neutral-950 font-bold"
                : "text-neutral-500 hover:text-neutral-900 font-medium"
            )}
          >
            <span
              className={cn(
                "flex items-center justify-center w-10 h-7 rounded-full transition-all duration-200 ease-out",
                isActive ? "bg-neutral-950/10" : "bg-transparent"
              )}
            >
              <Icon
                className={cn(
                  "h-5 w-5 transition-transform duration-200 ease-out",
                  isActive ? "stroke-[2.25] scale-110" : "stroke-[1.75] scale-100",
                  isPending && "animate-pulse"
                )}
              />
            </span>
            <span className="text-[10px] mt-0.5 tracking-tight">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
