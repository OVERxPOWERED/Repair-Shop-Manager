"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Calendar, MapPin, Store, Truck } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MoneyInput } from "@/components/forms/MoneyInput";
import { todayIst, tomorrowIst } from "@/lib/format/date";
import type { ServiceMode, VisitSlot } from "../api";

export interface VisitFieldsProps {
  serviceMode: ServiceMode;
  visitAddress: string;
  visitDate: string | null;
  visitSlot: VisitSlot;
  visitNotes: string;
  visitFeePaise?: number;
  showFee?: boolean;
  allowPastDate?: boolean;
  onServiceModeChange: (mode: ServiceMode) => void;
  onVisitAddressChange: (address: string) => void;
  onVisitDateChange: (date: string | null) => void;
  onVisitSlotChange: (slot: VisitSlot) => void;
  onVisitNotesChange: (notes: string) => void;
  onVisitFeePaiseChange?: (paise: number) => void;
  errors?: Record<string, string>;
}

const SERVICE_MODES: Array<{ id: ServiceMode; icon: typeof Store }> = [
  { id: "walk_in", icon: Store },
  { id: "on_site", icon: MapPin },
  { id: "pickup_drop", icon: Truck },
];

const VISIT_SLOTS: Array<Exclude<VisitSlot, "">> = [
  "morning",
  "afternoon",
  "evening",
  "anytime",
];

export function VisitFields({
  serviceMode,
  visitAddress,
  visitDate,
  visitSlot,
  visitNotes,
  visitFeePaise = 0,
  showFee = false,
  allowPastDate = false,
  onServiceModeChange,
  onVisitAddressChange,
  onVisitDateChange,
  onVisitSlotChange,
  onVisitNotesChange,
  onVisitFeePaiseChange,
  errors,
}: VisitFieldsProps) {
  const t = useTranslations("intake.visit");
  const today = todayIst();
  const tomorrow = tomorrowIst();

  const addressError = errors?.visitAddress || errors?.visit_address;
  const dateError = errors?.visitDate || errors?.visit_date;
  const notesError = errors?.visitNotes || errors?.visit_notes;
  const feeError = errors?.visitFeePaise || errors?.visit_fee_paise;

  return (
    <div className="space-y-4">
      {/* Service Type Selector */}
      <div>
        <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
          {t("serviceTypeLabel")}
        </label>
        <div className="grid grid-cols-3 gap-2">
          {SERVICE_MODES.map(({ id, icon: Icon }) => {
            const isSelected = serviceMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onServiceModeChange(id)}
                className={`flex flex-col items-center justify-center py-3 px-2 rounded-2xl border text-xs font-semibold transition-all min-w-0 ${
                  isSelected
                    ? "border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 shadow-sm"
                    : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50"
                }`}
              >
                <Icon className="w-5 h-5 mb-1 shrink-0" />
                <span className="text-center leading-tight text-[11px]">
                  {t(`modes.${id}`)}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Visit Details when on_site or pickup_drop */}
      {serviceMode !== "walk_in" && (
        <div className="p-3.5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-900/40 space-y-3.5">
          {/* Visit Address */}
          <div>
            <label
              htmlFor="visit-address"
              className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1"
            >
              {t("addressLabel")} *
            </label>
            <Textarea
              id="visit-address"
              value={visitAddress}
              onChange={(e) => onVisitAddressChange(e.target.value)}
              placeholder={t("addressPlaceholder")}
              rows={2}
              className={`rounded-xl text-sm bg-white dark:bg-neutral-950 ${
                addressError ? "border-red-500" : ""
              }`}
            />
            {addressError && (
              <p className="text-xs text-red-500 font-medium mt-1">{addressError}</p>
            )}
          </div>

          {/* Visit Date + Today / Tomorrow quick chips */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="visit-date"
                className="text-xs font-semibold text-neutral-700 dark:text-neutral-300"
              >
                {t("dateLabel")} *
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onVisitDateChange(today)}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                    visitDate === today
                      ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 border-transparent"
                      : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300"
                  }`}
                >
                  {t("todayChip")}
                </button>
                <button
                  type="button"
                  onClick={() => onVisitDateChange(tomorrow)}
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition-colors ${
                    visitDate === tomorrow
                      ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 border-transparent"
                      : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300"
                  }`}
                >
                  {t("tomorrowChip")}
                </button>
              </div>
            </div>
            <div className="relative">
              <Calendar className="w-4 h-4 text-neutral-400 absolute left-3 top-3.5 pointer-events-none" />
              <Input
                id="visit-date"
                type="date"
                min={allowPastDate ? undefined : today}
                value={visitDate || ""}
                onChange={(e) => onVisitDateChange(e.target.value || null)}
                className={`pl-9 h-11 text-sm rounded-xl bg-white dark:bg-neutral-950 ${
                  dateError ? "border-red-500" : ""
                }`}
              />
            </div>
            {dateError && (
              <p className="text-xs text-red-500 font-medium mt-1">{dateError}</p>
            )}
          </div>

          {/* Visit Slot */}
          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
              {t("slotLabel")}
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {VISIT_SLOTS.map((slot) => {
                const isSelected = visitSlot === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => onVisitSlotChange(isSelected ? "" : slot)}
                    className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-all ${
                      isSelected
                        ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 border-transparent shadow-sm"
                        : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-300 hover:border-neutral-400"
                    }`}
                  >
                    {t(`slots.${slot}`)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Visit Notes */}
          <div>
            <label
              htmlFor="visit-notes"
              className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1"
            >
              {t("notesLabel")}
            </label>
            <Input
              id="visit-notes"
              type="text"
              maxLength={300}
              value={visitNotes}
              onChange={(e) => onVisitNotesChange(e.target.value)}
              placeholder={t("notesPlaceholder")}
              className={`h-11 text-sm rounded-xl bg-white dark:bg-neutral-950 ${
                notesError ? "border-red-500" : ""
              }`}
            />
            {notesError && (
              <p className="text-xs text-red-500 font-medium mt-1">{notesError}</p>
            )}
          </div>

          {/* Optional Visit Fee */}
          {showFee && onVisitFeePaiseChange && (
            <div>
              <label
                htmlFor="visit-fee"
                className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1"
              >
                {t("feeLabel")}
              </label>
              <MoneyInput
                id="visit-fee"
                value={visitFeePaise}
                onChange={onVisitFeePaiseChange}
                placeholder="0.00"
                error={feeError}
                className="h-11 text-sm rounded-xl bg-white dark:bg-neutral-950"
              />
              <p className="text-[11px] text-neutral-500 mt-1">{t("feeHint")}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
