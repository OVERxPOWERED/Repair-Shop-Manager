"use client";

import React from "react";
import { useTranslations } from "next-intl";
import {
  User,
  Activity,
  Layers,
  Wrench,
  DollarSign,
  Edit2,
  Camera,
  MapPin,
  Store,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatPaise } from "@/lib/format/money";
import { formatDate } from "@/lib/format/date";
import { useLocaleStore } from "@/i18n/store";
import { useAssignableStaff } from "@/features/staff/api";
import { useDeviceCategories, chipLabel, categoryIcon, categoryLabel, formatCategoryCode } from "@/features/devices/categories";
import { useIntakeStore } from "../intake-store";

export function IntakeStepConfirmation() {
  const t = useTranslations("intake");
  const tRoot = useTranslations();
  const locale = useLocaleStore((s) => s.locale);
  const draft = useIntakeStore((s) => s.draft);
  const setStep = useIntakeStore((s) => s.setStep);

  const { data: categories = [] } = useDeviceCategories();
  const selectedCategory = categories.find((c) => c.code === draft.device.category);
  const supportsLock = selectedCategory ? selectedCategory.supports_lock : false;
  const DeviceIcon = categoryIcon(selectedCategory?.icon);

  const { data: staffList = [] } = useAssignableStaff();
  const assignedStaff = staffList.find((m) => m.id === draft.assignedToId);
  const tDevices = useTranslations("devices");

  const ServiceIcon =
    draft.serviceMode === "on_site"
      ? MapPin
      : draft.serviceMode === "pickup_drop"
      ? Truck
      : Store;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
          {t("stepConfirmationTitle")}
        </h2>
        <p className="text-xs text-neutral-500 mt-0.5">
          {t("stepConfirmationSubtitle")}
        </p>
      </div>

      <div className="space-y-3">
        {/* Customer Summary */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-xl bg-sky-100 dark:bg-sky-950 flex items-center justify-center text-sky-600 mt-0.5">
              <User className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{t("customer")}</p>
              <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {draft.customer.name}
              </p>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 font-mono">
                {draft.customer.phone}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(0)}
            aria-label={t("editSection", { section: t("customer") })}
            className="h-8 px-2 gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t("edit")}</span>
          </Button>
        </div>

        {/* Service Type & Visit Summary */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-cyan-100 dark:bg-cyan-950 flex items-center justify-center text-cyan-600 mt-0.5 shrink-0">
              <ServiceIcon className="w-4 h-4" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{t("visit.serviceTypeLabel")}</p>
              <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t(`visit.modes.${draft.serviceMode}`)}
              </p>
              {draft.serviceMode !== "walk_in" && (
                <>
                  {draft.visitDate && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-400">
                      {formatDate(draft.visitDate, locale)}
                      {draft.visitSlot ? ` • ${t(`visit.slots.${draft.visitSlot}`)}` : ""}
                    </p>
                  )}
                  {draft.visitAddress && (
                    <p className="text-xs text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap break-words">
                      {draft.visitAddress}
                    </p>
                  )}
                  {draft.visitNotes && (
                    <p className="text-xs text-neutral-500 italic">{draft.visitNotes}</p>
                  )}
                  {draft.visitFeePaise > 0 && (
                    <p className="text-xs font-semibold text-neutral-800 dark:text-neutral-200">
                      {t("visit.defaultFeeLabel")}: {formatPaise(draft.visitFeePaise)}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(0)}
            aria-label={t("editSection", { section: t("visit.serviceTypeLabel") })}
            className="h-8 px-2 gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t("edit")}</span>
          </Button>
        </div>

        {/* Device Summary */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-xl bg-indigo-100 dark:bg-indigo-950 flex items-center justify-center text-indigo-600 mt-0.5">
              <DeviceIcon className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                {t("device")} •{" "}
                {selectedCategory
                  ? categoryLabel(tRoot, selectedCategory)
                  : formatCategoryCode(draft.device.category)}
              </p>
              <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {draft.device.brandText ? `${draft.device.brandText} ` : ""}
                {draft.device.model}
                {draft.device.color ? ` (${draft.device.color})` : ""}
              </p>
              {draft.device.identifiers.map((ident, idx) => (
                <p key={idx} className="text-xs text-neutral-600 dark:text-neutral-400 font-mono">
                  {ident.type === "serial"
                    ? tDevices("serialShort")
                    : ident.type === "imei2"
                    ? "IMEI 2"
                    : "IMEI"}
                  : {ident.value}
                </p>
              ))}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(0)}
            aria-label={t("editSection", { section: t("device") })}
            className="h-8 px-2 gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t("edit")}</span>
          </Button>
        </div>

        {/* Problem & Lock */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950 flex items-center justify-center text-amber-600 mt-0.5">
              <Wrench className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{t("faultAndLock")}</p>
              <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {draft.faultDescription}
              </p>
              {supportsLock && (
                <p className="text-xs text-neutral-600 dark:text-neutral-400 capitalize mt-0.5">
                  {t("lock")}: {t(`lockTypes.${draft.lockType}`)}
                  {draft.lockType !== "none" && draft.lockValue ? ` (${t("configured")})` : ""}
                </p>
              )}
              {draft.internalNote && (
                <p className="text-xs text-neutral-500 italic mt-0.5">
                  Note: {draft.internalNote}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(1)}
            aria-label={t("editSection", { section: t("faultAndLock") })}
            className="h-8 px-2 gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t("edit")}</span>
          </Button>
        </div>

        {/* Condition & Photos */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center text-emerald-600 mt-0.5">
              <Activity className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{t("conditionAndPhotos")}</p>
              {draft.conditionTags.length > 0 ? (
                <p className="text-xs font-medium text-neutral-900 dark:text-neutral-100 mt-0.5">
                  {draft.conditionTags.map((tag) => chipLabel(tRoot, "intake.conditionTags", tag)).join(", ")}
                </p>
              ) : (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">{t("noneRecorded")}</p>
              )}
              {draft.photos.length > 0 && (
                <p className="text-xs text-sky-700 dark:text-sky-400 font-semibold mt-0.5 flex items-center gap-1">
                  <Camera className="w-3 h-3" />
                  {draft.photos.length} {t("photosAttached")}
                </p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(1)}
            aria-label={t("editSection", { section: t("conditionAndPhotos") })}
            className="h-8 px-2 gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t("edit")}</span>
          </Button>
        </div>

        {/* Accessories */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-xl bg-purple-100 dark:bg-purple-950 flex items-center justify-center text-purple-600 mt-0.5">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{t("receivedAccessories")}</p>
              {draft.accessories.length > 0 ? (
                <p className="text-xs font-medium text-neutral-900 dark:text-neutral-100 mt-0.5">
                  {draft.accessories.join(", ")}
                </p>
              ) : (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">{t("noneRecorded")}</p>
              )}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(1)}
            aria-label={t("editSection", { section: t("receivedAccessories") })}
            className="h-8 px-2 gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t("edit")}</span>
          </Button>
        </div>

        {/* Estimate, Date & Assignment */}
        <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800 flex items-start justify-between">
          <div className="flex gap-3">
            <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-950 flex items-center justify-center text-teal-600 mt-0.5">
              <DollarSign className="w-4 h-4" />
            </div>
            <div>
              <p className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">{t("estimateAndTechnician")}</p>
              <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {draft.estimatePaise > 0 ? formatPaise(draft.estimatePaise) : t("noEstimateSet")}
              </p>
              {draft.expectedDate && (
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  {t("expectedBy")}: {formatDate(draft.expectedDate, locale)}
                </p>
              )}
              <p className="text-xs text-neutral-600 dark:text-neutral-400 capitalize">
                {t("assignedTo")}: {assignedStaff?.display_name || t("unassignedOption")} •{" "}
                <span className="font-semibold">{t(`priorities.${draft.priority}`)}</span>
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setStep(2)}
            aria-label={t("editSection", { section: t("estimateAndTechnician") })}
            className="h-8 px-2 gap-1 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 shrink-0"
          >
            <Edit2 className="w-3.5 h-3.5" />
            <span>{t("edit")}</span>
          </Button>
        </div>
      </div>
    </div>
  );
}
