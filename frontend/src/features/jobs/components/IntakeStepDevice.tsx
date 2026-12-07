"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Plus, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useBrands, useDevices, Device as ExistingDevice } from "@/features/devices/api";
import {
  useDeviceCategories,
  categoryLabel,
  categoryIcon,
  formatCategoryCode,
  type DeviceCategory,
} from "@/features/devices/categories";
import { ImeiCaptureField } from "@/features/devices/ImeiCaptureField";
import { useIntakeStore } from "../intake-store";

interface IntakeStepDeviceProps {
  errors?: Record<string, string>;
  onNext?: () => void;
}

export function IntakeStepDevice({ errors, onNext }: IntakeStepDeviceProps) {
  const t = useTranslations("intake");
  const tRoot = useTranslations();
  const draft = useIntakeStore((s) => s.draft);
  const updateDevice = useIntakeStore((s) => s.updateDevice);
  const updateDraft = useIntakeStore((s) => s.updateDraft);
  const modelInputRef = React.useRef<HTMLInputElement>(null);
  const colorInputRef = React.useRef<HTMLInputElement>(null);

  const { data: activeCategories = [], isPending: isLoadingCategories } = useDeviceCategories({
    activeOnly: true,
  });
  const { data: allCategories = [] } = useDeviceCategories();

  const { data: customerDevices } = useDevices(draft.customer.id);

  const [isAddingNew, setIsAddingNew] = useState(() => !draft.device.id);
  const [customBrand, setCustomBrand] = useState(Boolean(draft.device.brandText && !draft.device.brandId));

  const { data: brands = [] } = useBrands(draft.device.category || undefined);

  // Default to the first active category when none is selected yet
  useEffect(() => {
    if (!draft.device.category && activeCategories.length > 0) {
      updateDevice({ category: activeCategories[0].code });
    }
  }, [draft.device.category, activeCategories, updateDevice]);

  const pickerCategories = useMemo(() => {
    if (!draft.device.category) return activeCategories;
    if (activeCategories.some((c) => c.code === draft.device.category)) {
      return activeCategories;
    }
    const inactiveFromAll = allCategories.find((c) => c.code === draft.device.category);
    const fallback: DeviceCategory = inactiveFromAll ?? {
      id: draft.device.category,
      code: draft.device.category,
      name: formatCategoryCode(draft.device.category),
      is_system: false,
      is_active: false,
      sort_order: 999,
      icon: "wrench",
      identifier_types: ["serial", "model_no"],
      supports_lock: false,
      fault_chips: [],
      condition_tags: [],
      default_warranty_days: 30,
      version: 1,
      created_at: "",
      updated_at: "",
    };
    return [fallback, ...activeCategories];
  }, [activeCategories, allCategories, draft.device.category]);

  const lookupCategory = (code: string) =>
    allCategories.find((c) => c.code === code) ?? activeCategories.find((c) => c.code === code);

  const resetLockIfUnsupported = (cat?: DeviceCategory) => {
    if (cat && !cat.supports_lock && draft.lockType !== "none") {
      updateDraft({ lockType: "none", lockValue: "" });
    }
  };

  const handleSelectCategory = (cat: DeviceCategory) => {
    updateDevice({ category: cat.code, brandId: undefined, brandText: "" });
    resetLockIfUnsupported(cat);
  };

  const handleSelectExistingDevice = (dev: ExistingDevice) => {
    updateDevice({
      id: dev.id,
      category: dev.category,
      brandId: dev.brand_id ?? undefined,
      brandText: dev.brand_name || dev.brand_text,
      model: dev.model,
      color: dev.color || "",
      identifiers: dev.identifiers.map((ident) => ({
        type: ident.type as "imei1" | "imei2" | "serial",
        value: ident.value,
        capturedVia: ident.captured_via || "manual",
        confirmInvalid: ident.confirm_invalid,
      })),
    });
    resetLockIfUnsupported(lookupCategory(dev.category));
    setIsAddingNew(false);
  };

  const handleStartAddNew = () => {
    const firstActive = activeCategories[0];
    const nextCategory = firstActive?.code || draft.device.category || "";
    updateDevice({
      id: undefined,
      category: nextCategory,
      brandId: undefined,
      brandText: "",
      model: "",
      color: "",
      identifiers: [],
    });
    resetLockIfUnsupported(lookupCategory(nextCategory));
    setIsAddingNew(true);
  };

  // Primary IMEI identifier helper
  const primaryImei = draft.device.identifiers.find((i) => i.type === "imei1");
  const imeiValue = primaryImei?.value || "";
  const isConfirmInvalid = primaryImei?.confirmInvalid || false;
  const capturedVia = primaryImei?.capturedVia || "manual";

  const handleImeiChange = (val: string, source: "manual" | "barcode" | "ocr" = "manual") => {
    const cleaned = val.replace(/\D/g, "").slice(0, 15);
    const existing = draft.device.identifiers.filter((i) => i.type !== "imei1");
    if (!cleaned) {
      updateDevice({ identifiers: existing });
    } else {
      updateDevice({
        identifiers: [
          ...existing,
          {
            type: "imei1",
            value: cleaned,
            capturedVia: source,
            confirmInvalid: primaryImei?.confirmInvalid ?? false,
          },
        ],
      });
    }
  };

  const handleToggleConfirmInvalid = (checked: boolean) => {
    if (!primaryImei) return;
    const updated = draft.device.identifiers.map((ident) =>
      ident.type === "imei1" ? { ...ident, confirmInvalid: checked } : ident
    );
    updateDevice({ identifiers: updated });
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
          {t("stepDeviceTitle")}
        </h2>
        <p className="text-xs text-neutral-500 mt-0.5">
          {t("stepDeviceSubtitle")}
        </p>
      </div>

      {/* Selected Existing Device Card */}
      {draft.device.id && !isAddingNew ? (() => {
        const selectedCat = lookupCategory(draft.device.category);
        const SelectedIcon = categoryIcon(selectedCat?.icon);
        return (
          <div className="p-4 bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800 rounded-2xl flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-sky-100 dark:bg-sky-900/60 flex items-center justify-center text-sky-600 dark:text-sky-400">
                <SelectedIcon className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                  {draft.device.brandText ? `${draft.device.brandText} ` : ""}
                  {draft.device.model}
                </p>
                <p className="text-xs text-neutral-500 font-mono">
                  {primaryImei?.value
                    ? `IMEI: ${primaryImei.value}`
                    : selectedCat
                      ? categoryLabel(tRoot, selectedCat)
                      : formatCategoryCode(draft.device.category)}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleStartAddNew}
              className="h-8 text-xs font-medium"
            >
              {t("changeDevice")}
            </Button>
          </div>
        );
      })() : null}

      {/* Existing Devices Picker for returning customer */}
      {draft.customer.id && customerDevices && customerDevices.length > 0 && !draft.device.id ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
              {t("customerPreviousDevices")} ({customerDevices.length})
            </label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleStartAddNew}
              className="h-7 text-xs text-sky-600 font-semibold px-2"
            >
              + {t("addNewDevice")}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-2 max-h-56 overflow-y-auto">
            {customerDevices.map((dev) => {
              const imei = dev.identifiers.find((i) => i.type === "imei1")?.value;
              const devCat = lookupCategory(dev.category);
              const DevIcon = categoryIcon(devCat?.icon);
              const devCatLabel = devCat
                ? categoryLabel(tRoot, devCat)
                : formatCategoryCode(dev.category);
              return (
                <button
                  key={dev.id}
                  type="button"
                  onClick={() => handleSelectExistingDevice(dev)}
                  className="w-full p-3 text-left rounded-2xl border border-neutral-200 dark:border-neutral-800 hover:border-sky-500 bg-white dark:bg-neutral-900 flex items-center justify-between transition-all"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-neutral-600 dark:text-neutral-300">
                      <DevIcon className="w-4 h-4" />
                    </div>
                    <div>
                      <p className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                        {dev.brand_name ? `${dev.brand_name} ` : ""}
                        {dev.model}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {imei ? (
                          <span className="font-mono">{devCatLabel} • IMEI: {imei}</span>
                        ) : (
                          devCatLabel
                        )}
                      </p>
                    </div>
                  </div>
                  <Plus className="w-4 h-4 text-neutral-400" />
                </button>
              );
            })}
          </div>

          <div className="relative py-2">
            <div className="absolute inset-0 flex items-center">
              <span className="w-full border-t border-neutral-200 dark:border-neutral-800" />
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white dark:bg-neutral-950 px-2 text-neutral-400">
                {t("orAddDeviceBelow")}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {/* New Device Form */}
      {(isAddingNew || !draft.device.id) && (
        <div className="space-y-4">
          {/* Category Chips */}
          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1.5">
              {t("deviceCategory")} *
            </label>
            {isLoadingCategories && pickerCategories.length === 0 ? (
              <div className="flex items-center gap-2 py-3 text-xs text-neutral-500">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{tRoot("common.loading")}</span>
              </div>
            ) : pickerCategories.length === 0 ? (
              <p className="text-xs text-neutral-500 py-2">{t("noActiveCategories")}</p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {pickerCategories.map((cat) => {
                  const isSelected = draft.device.category === cat.code;
                  const Icon = categoryIcon(cat.icon);
                  const label = categoryLabel(tRoot, cat);
                  return (
                    <button
                      key={cat.code}
                      type="button"
                      onClick={() => handleSelectCategory(cat)}
                      className={`flex flex-col items-center justify-center p-2.5 rounded-2xl border text-xs font-semibold transition-all min-w-0 ${
                        isSelected
                          ? "border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 shadow-sm"
                          : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50"
                      }`}
                    >
                      <Icon className="w-5 h-5 mb-1 shrink-0" />
                      <span className="truncate w-full text-center text-[11px]">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {errors?.category && (
              <p className="text-xs text-red-500 font-medium mt-1">{errors.category}</p>
            )}
          </div>

          {/* Brand Selection */}
          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
              {t("deviceBrand")} *
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {brands.slice(0, 10).map((b) => {
                const isSelected = draft.device.brandId === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => {
                      setCustomBrand(false);
                      updateDevice({ brandId: b.id, brandText: b.name });
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                      isSelected
                        ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 border-transparent shadow-sm"
                        : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400"
                    }`}
                  >
                    {b.name}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setCustomBrand(true);
                  updateDevice({ brandId: undefined, brandText: "" });
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all ${
                  customBrand
                    ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 border-transparent shadow-sm"
                    : "bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800 text-neutral-700 dark:text-neutral-300 hover:border-neutral-400"
                }`}
              >
                + {t("otherBrand")}
              </button>
            </div>

            {customBrand && (
              <Input
                type="text"
                placeholder={t("specifyBrandPlaceholder")}
                value={draft.device.brandText || ""}
                onChange={(e) => updateDevice({ brandText: e.target.value })}
                enterKeyHint="next"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    modelInputRef.current?.focus();
                  }
                }}
                className={`h-11 text-sm rounded-xl ${errors?.brandId ? "border-red-500" : ""}`}
              />
            )}
            {errors?.brandId && (
              <p className="text-xs text-red-500 font-medium mt-1">{errors.brandId}</p>
            )}
          </div>

          {/* Model & Color */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                {t("deviceModel")} *
              </label>
              <Input
                ref={modelInputRef}
                type="text"
                placeholder="iPhone 13"
                value={draft.device.model}
                onChange={(e) => updateDevice({ model: e.target.value })}
                enterKeyHint="next"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    colorInputRef.current?.focus();
                  }
                }}
                className={`h-11 text-sm rounded-xl ${errors?.model ? "border-red-500" : ""}`}
              />
              {errors?.model && (
                <p className="text-xs text-red-500 font-medium mt-1">{errors.model}</p>
              )}
            </div>

            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                {t("deviceColor")}
              </label>
              <Input
                ref={colorInputRef}
                type="text"
                placeholder={t("colourPlaceholder")}
                value={draft.device.color}
                onChange={(e) => updateDevice({ color: e.target.value })}
                enterKeyHint="next"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    document.getElementById("intake-imei-1")?.focus();
                  }
                }}
                className="h-11 text-sm rounded-xl"
              />
            </div>
          </div>

          {/* IMEI 1 */}
          <ImeiCaptureField
            id="intake-imei-1"
            label={t("deviceImei1")}
            value={imeiValue}
            capturedVia={capturedVia}
            confirmInvalid={isConfirmInvalid}
            onConfirmInvalidChange={handleToggleConfirmInvalid}
            onChange={(val, source) => handleImeiChange(val, source)}
            enterKeyHint="go"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onNext?.();
              }
            }}
            error={errors?.["identifiers.0.value"]}
          />
        </div>
      )}
    </div>
  );
}
