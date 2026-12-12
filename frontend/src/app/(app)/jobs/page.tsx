"use client";

import React, { useState, useEffect, useTransition } from "react";
import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Wrench, Plus, Search, X, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useJobCounts, useJobs } from "@/features/jobs/api";
import { JobCard } from "@/features/jobs/components/JobCard";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/states/EmptyState";
import { todayIst } from "@/lib/format/date";
import { cn } from "@/lib/utils";

const FILTER_GROUPS = [
  { id: "all", labelKey: "groups.all", countKey: "all" },
  { id: "pending", labelKey: "groups.pending", countKey: "pending" },
  { id: "in_progress", labelKey: "groups.in_progress", countKey: "in_progress" },
  { id: "repaired", labelKey: "groups.repaired", countKey: "repaired" },
  { id: "delivered", labelKey: "groups.delivered", countKey: "delivered" },
  { id: "closed", labelKey: "groups.closed", countKey: "closed" },
] as const;

function JobsContent() {
  const t = useTranslations("jobs");
  const tNav = useTranslations("nav");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [, startTransition] = useTransition();

  const visitModeParam =
    searchParams.get("visits_today") === "true"
      ? "visits_today"
      : searchParams.get("filter") === "visits"
      ? "visits"
      : searchParams.get("filter") === "visits_today"
      ? "visits_today"
      : null;
  const selectedGroup = visitModeParam ? "" : searchParams.get("group") || "all";
  const initialQ = searchParams.get("q") || "";

  const [searchQuery, setSearchQuery] = useState(initialQ);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQ);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const { data: counts } = useJobCounts();

  const jobQueryParams =
    visitModeParam === "visits_today"
      ? {
          visits_today: true,
          ordering: "visit_date,visit_slot",
          q: debouncedQuery || undefined,
        }
      : visitModeParam === "visits"
      ? {
          service_mode: ["on_site", "pickup_drop"],
          visit_date_after: todayIst(),
          ordering: "visit_date,visit_slot",
          q: debouncedQuery || undefined,
        }
      : {
          group: selectedGroup !== "all" ? selectedGroup : undefined,
          q: debouncedQuery || undefined,
          ordering: "-updated_at",
        };

  const {
    data: jobsData,
    isLoading: isLoadingJobs,
    isFetching: isFetchingJobs,
  } = useJobs(jobQueryParams);

  const handleGroupSelect = (group: string) => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("visits_today");
    params.delete("filter");
    if (group === "all") {
      params.delete("group");
    } else {
      params.set("group", group);
    }
    startTransition(() => {
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`);
    });
  };

  const handleVisitChipSelect = (mode: "visits_today" | "visits") => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("group");
    params.delete("visits_today");
    params.delete("filter");
    if (mode === "visits_today") {
      params.set("visits_today", "true");
    } else {
      params.set("filter", "visits");
    }
    startTransition(() => {
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`);
    });
  };

  const handleClearSearch = () => {
    setSearchQuery("");
    setDebouncedQuery("");
    const params = new URLSearchParams(searchParams.toString());
    params.delete("q");
    startTransition(() => {
      const qs = params.toString();
      router.replace(`${pathname}${qs ? `?${qs}` : ""}`);
    });
  };

  const jobs = jobsData?.items ?? [];

  return (
    <div className="flex-1 flex flex-col pb-4">
      {/* 1. Sticky Header Area: Title, Action, Search Bar & Filter Pills */}
      <div className="sticky top-0 z-10 bg-background/95 backdrop-blur-md border-b px-4 pt-4 pb-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-bold tracking-tight truncate">{tNav("jobs")}</h1>
          <Link href="/jobs/new/" className="shrink-0">
            <Button size="sm" className="gap-1.5">
              <Plus className="h-4 w-4" />
              <span>{t("list.createJob")}</span>
            </Button>
          </Link>
        </div>

        {/* Search Bar */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("list.searchPlaceholder")}
            className="h-10 pl-9 pr-9 rounded-xl bg-muted/40 border-muted text-sm focus-visible:bg-background"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={handleClearSearch}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Horizontal Scrollable Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 -mx-4 px-4">
          {FILTER_GROUPS.slice(0, 1).map((grp) => {
            const count = counts ? counts[grp.countKey] : undefined;
            const isSelected = !visitModeParam && selectedGroup === grp.id;

            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => handleGroupSelect(grp.id)}
                className={cn(
                  "whitespace-nowrap px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all duration-150 shrink-0 border",
                  isSelected
                    ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 border-neutral-950 dark:border-white shadow-sm"
                    : "bg-white dark:bg-card text-neutral-600 dark:text-neutral-400 border-neutral-200/90 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-850"
                )}
              >
                <span>{t(grp.labelKey)}</span>
                {count !== undefined && (
                  <span
                    className={cn(
                      "ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums",
                      isSelected
                        ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900"
                        : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => handleVisitChipSelect("visits_today")}
            className={cn(
              "whitespace-nowrap px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all duration-150 shrink-0 border",
              visitModeParam === "visits_today"
                ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 border-neutral-950 dark:border-white shadow-sm"
                : "bg-white dark:bg-card text-neutral-600 dark:text-neutral-400 border-neutral-200/90 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-850"
            )}
          >
            <span>{t("list.visitsTodayChip")}</span>
          </button>

          <button
            type="button"
            onClick={() => handleVisitChipSelect("visits")}
            className={cn(
              "whitespace-nowrap px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all duration-150 shrink-0 border",
              visitModeParam === "visits"
                ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 border-neutral-950 dark:border-white shadow-sm"
                : "bg-white dark:bg-card text-neutral-600 dark:text-neutral-400 border-neutral-200/90 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-850"
            )}
          >
            <span>{t("list.visitsChip")}</span>
          </button>

          {FILTER_GROUPS.slice(1).map((grp) => {
            const count = counts ? counts[grp.countKey] : undefined;
            const isSelected = !visitModeParam && selectedGroup === grp.id;

            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => handleGroupSelect(grp.id)}
                className={cn(
                  "whitespace-nowrap px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all duration-150 shrink-0 border",
                  isSelected
                    ? "bg-neutral-950 text-white dark:bg-white dark:text-neutral-950 border-neutral-950 dark:border-white shadow-sm"
                    : "bg-white dark:bg-card text-neutral-600 dark:text-neutral-400 border-neutral-200/90 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-850"
                )}
              >
                <span>{t(grp.labelKey)}</span>
                {count !== undefined && (
                  <span
                    className={cn(
                      "ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] font-bold tabular-nums",
                      isSelected
                        ? "bg-neutral-800 text-white dark:bg-neutral-200 dark:text-neutral-900"
                        : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. Jobs Feed */}
      <div className="flex-1 flex flex-col px-4 py-3">
        {isLoadingJobs && jobs.length === 0 ? (
          <div className="space-y-3">
            <Skeleton className="h-32 w-full rounded-2xl" />
            <Skeleton className="h-32 w-full rounded-2xl" />
            <Skeleton className="h-32 w-full rounded-2xl" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="flex-1 flex items-center justify-center">
            <EmptyState
              icon={Wrench}
              title={t("list.noJobs")}
              body={t("list.noJobsDesc")}
              action={
                <Link href="/jobs/new/">
                  <Button>
                    <Plus className="h-4 w-4" />
                    <span>{t("list.createJob")}</span>
                  </Button>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="space-y-2.5">
            {isFetchingJobs && (
              <div className="flex items-center justify-end py-1 text-xs font-medium text-neutral-600 dark:text-neutral-300 gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>{t("updating")}</span>
              </div>
            )}
            {jobs.map((job) => (
              <JobCard key={job.id} job={job} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function JobsPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex-1 p-4 space-y-3">
          <Skeleton className="h-11 w-full rounded-2xl" />
          <Skeleton className="h-9 w-full rounded-full" />
          <Skeleton className="h-32 w-full rounded-2xl" />
          <Skeleton className="h-32 w-full rounded-2xl" />
        </div>
      }
    >
      <JobsContent />
    </React.Suspense>
  );
}
