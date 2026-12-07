"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertCircle, Plus, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { useCreateDevice, useUpdateDevice, useBrands, type Device, type DeviceIdentifier } from "./api";
import {
  useDeviceCategories,
  categoryLabel,
  categoryIcon,
  formatCategoryCode,
  filterIdentifiersByCategory,
  type DeviceCategory,
} from "./categories";
import { ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { ImeiCaptureField } from "./ImeiCaptureField";
import { SerialCaptureField } from "./SerialCaptureField";

interface DeviceFormSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customerId: string;
  device?: Device | null;
  onSaved?: (device: Device) => void;
}

export function DeviceFormSheet({ open, onOpenChange, customerId, device, onSaved }: DeviceFormSheetProps) {
  const t = useTranslations("devices");
  const tCommon = useTranslations("common");
  const tRoot = useTranslations();

  const isEdit = Boolean(device);

  const { data: allCategories = [], isPending: isLoadingCategories } = useDeviceCategories();
  const activeCategories = useMemo(
    () => allCategories.filter((c) => c.is_active),
    [allCategories],
  );
  const pickerCategories = useMemo(() => {
    if (!device?.category) return activeCategories;
    if (activeCategories.some((c) => c.code === device.category)) return activeCategories;
    const existing = allCategories.find((c) => c.code === device.category);
    const fallback: DeviceCategory = existing ?? {
      id: device.category,
      code: device.category,
      name: formatCategoryCode(device.category),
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
    return [...activeCategories, fallback];
  }, [activeCategories, allCategories, device]);

  const [category, setCategory] = useState<string>("");
  const [brandId, setBrandId] = useState<string>("other");
  const [brandText, setBrandText] = useState("");
  const [model, setModel] = useState("");
  const [color, setColor] = useState("");
  const [notes, setNotes] = useState("");

  const [identifiers, setIdentifiers] = useState<Array<DeviceIdentifier>>([]);
  const [showImei2, setShowImei2] = useState(false);

  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [generalError, setGeneralError] = useState<string | null>(null);

  const { data: brands = [] } = useBrands(category || undefined);

  // Prepopulate form on open / device change
  useEffect(() => {
    if (device) {
      setCategory(device.category);
      setBrandId(device.brand_id ?? "other");
      setBrandText(device.brand_text ?? "");
      setModel(device.model);
      setColor(device.color ?? "");
      setNotes(device.notes ?? "");
      const mapped = (device.identifiers ?? []).map((ident) => ({
        id: ident.id,
        type: ident.type,
        value: ident.value,
        luhn_valid: ident.luhn_valid,
        captured_via: ident.captured_via ?? "manual",
        confirm_invalid: ident.luhn_valid === false,
      }));
      setIdentifiers(mapped);
      setShowImei2(mapped.some((i) => i.type === "imei2"));
    } else {
      const firstCat = activeCategories[0];
      setCategory(firstCat?.code ?? "");
      setBrandId("");
      setBrandText("");
      setModel("");
      setColor("");
      setNotes("");
      setIdentifiers([]);
      setShowImei2(false);
    }
    setFormErrors({});
    setGeneralError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, open]);

  // If categories finish loading after create sheet opens, default to the first active category
  useEffect(() => {
    if (open && !device && !category && activeCategories.length > 0) {
      setCategory(activeCategories[0].code);
    }
  }, [open, device, category, activeCategories]);

  // When category changes, clear identifiers that the new category does not use; keep model text.
  const handleCategoryChange = (newCat: string) => {
    if (newCat === category) return;
    setCategory(newCat);
    setBrandId("");
    setBrandText("");
    const catObj = pickerCategories.find((c) => c.code === newCat);
    const filtered = filterIdentifiersByCategory(identifiers, catObj?.identifier_types);
    setIdentifiers(filtered);
    if (!catObj?.identifier_types?.includes("imei")) {
      setShowImei2(false);
    } else {
      setShowImei2(filtered.some((i) => i.type === "imei2"));
    }
  };

  const createDeviceMutation = useCreateDevice();
  const updateDeviceMutation = useUpdateDevice();
  const isSubmitting = createDeviceMutation.isPending || updateDeviceMutation.isPending;

  const upsertIdentifier = (
    type: DeviceIdentifier["type"],
    patch: Partial<DeviceIdentifier>,
  ) => {
    setIdentifiers((prev) => {
      const idx = prev.findIndex((i) => i.type === type);
      if (idx >= 0) {
        const nextVal = patch.value !== undefined ? patch.value : prev[idx].value;
        if (!nextVal) {
          return prev.filter((_, i) => i !== idx);
        }
        const copy = [...prev];
        copy[idx] = { ...copy[idx], ...patch };
        return copy;
      }
      if (!patch.value) return prev;
      return [
        ...prev,
        {
          type,
          value: patch.value,
          captured_via: patch.captured_via ?? "manual",
          confirm_invalid: patch.confirm_invalid ?? false,
        },
      ];
    });
  };

  const removeIdentifierType = (type: DeviceIdentifier["type"]) => {
    setIdentifiers((prev) => prev.filter((i) => i.type !== type));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors({});
    setGeneralError(null);

    if (!category) {
      setFormErrors({ category: t("categoryRequired") });
      return;
    }

    if (!model.trim()) {
      setFormErrors({ model: t("modelRequired") });
      return;
    }

    const selectedBrand = brands.find((b) => b.id === brandId);
    const finalBrandId = selectedBrand ? selectedBrand.id : null;
    const finalBrandText = finalBrandId ? "" : brandText.trim();

    // Filter valid identifiers
    const cleanedIdentifiers = identifiers
      .filter((i) => i.value && i.value.trim().length > 0)
      .map((i) => ({
        type: i.type,
        value: i.type === "serial" ? i.value.trim().toUpperCase() : i.value.trim(),
        captured_via: i.captured_via ?? "manual",
        confirm_invalid: Boolean(i.confirm_invalid),
      }));

    try {
      if (isEdit && device) {
        const updated = await updateDeviceMutation.mutateAsync({
          id: device.id,
          version: device.version,
          customer_id: customerId,
          category,
          brand_id: finalBrandId,
          brand_text: finalBrandText,
          model: model.trim(),
          color: color.trim(),
          notes: notes.trim(),
          identifiers: cleanedIdentifiers,
        });
        toast.success(t("deviceUpdatedSuccess"));
        onOpenChange(false);
        onSaved?.(updated);
      } else {
        const created = await createDeviceMutation.mutateAsync({
          customer_id: customerId,
          category,
          brand_id: finalBrandId,
          brand_text: finalBrandText,
          model: model.trim(),
          color: color.trim(),
          notes: notes.trim(),
          identifiers: cleanedIdentifiers,
        });
        toast.success(t("deviceCreatedSuccess"));
        onOpenChange(false);
        onSaved?.(created);
      }
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === "imei.invalid_check_digit") {
          setGeneralError(t("imeiCheckDigitError"));
        } else if (err.code === "imei.invalid_format") {
          setGeneralError(t("imeiFormatError"));
        } else if (err.code === "device.category_invalid") {
          const msg = errorMessage(tRoot, err);
          setGeneralError(msg);
          setFormErrors({ category: msg });
        } else if (err.fields && Object.keys(err.fields).length > 0) {
          const srvErrors: Record<string, string> = {};
          for (const [k, v] of Object.entries(err.fields)) {
            srvErrors[k] = v[0] || err.message;
          }
          setFormErrors(srvErrors);
        } else {
          setGeneralError(errorMessage(tRoot, err));
        }
      } else {
        setGeneralError(tCommon("errors.generic"));
      }
    }
  };

  const selectedCategoryObj = pickerCategories.find((c) => c.code === category);
  const HeaderIcon = categoryIcon(selectedCategoryObj?.icon);
  const identifierTypes = selectedCategoryObj?.identifier_types ?? [];
  const usesModelNo = identifierTypes.includes("model_no");

  const imei1Ident = identifiers.find((i) => i.type === "imei1");
  const imei2Ident = identifiers.find((i) => i.type === "imei2");
  const serialIdent = identifiers.find((i) => i.type === "serial");
  const legacyMeidIdent = identifiers.find((i) => i.type === "meid");

  const showImeiFields = identifierTypes.includes("imei") || Boolean(imei1Ident) || Boolean(imei2Ident);
  const showSerialField = identifierTypes.includes("serial") || Boolean(serialIdent);
  const showAnyIdentifier = showImeiFields || showSerialField || Boolean(legacyMeidIdent);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[92vh] overflow-y-auto px-6 py-6 sm:max-w-lg mx-auto">
        <SheetHeader className="text-left space-y-1 mb-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-1">
            <HeaderIcon className="h-5 w-5" />
          </div>
          <SheetTitle className="text-xl font-bold tracking-tight">
            {isEdit ? t("editDeviceTitle") : t("newDeviceTitle")}
          </SheetTitle>
          <SheetDescription className="text-sm text-muted-foreground">
            {isEdit ? t("editDeviceSubtitle") : t("newDeviceSubtitle")}
          </SheetDescription>
        </SheetHeader>

        {generalError && (
          <div className="mb-4 rounded-xl border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{generalError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Category Selector */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">{t("categoryLabel")}</Label>
            {isLoadingCategories && pickerCategories.length === 0 ? (
              <div className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{tCommon("loading")}</span>
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                {pickerCategories.map((cat) => {
                  const Icon = categoryIcon(cat.icon);
                  const isSelected = category === cat.code;
                  const label = categoryLabel(tRoot, cat);
                  return (
                    <button
                      key={cat.code}
                      type="button"
                      onClick={() => handleCategoryChange(cat.code)}
                      className={`flex flex-col items-center justify-center p-2 rounded-xl border transition-all text-xs font-medium gap-1 min-w-0 ${
                        isSelected
                          ? "border-primary bg-primary/10 text-primary ring-1 ring-primary"
                          : "border-border hover:bg-muted text-muted-foreground"
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className="truncate w-full text-center text-[11px]">{label}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {formErrors.category && <p className="text-xs text-destructive">{formErrors.category}</p>}
          </div>

          {/* Brand Picker */}
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold">{t("brandLabel")}</Label>
            <Select value={brandId} onValueChange={setBrandId}>
              <SelectTrigger className="h-11 rounded-xl">
                <SelectValue placeholder={t("selectBrandPlaceholder")} />
              </SelectTrigger>
              <SelectContent>
                {brands.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
                <SelectItem value="other">{t("brandOtherOption")}</SelectItem>
              </SelectContent>
            </Select>

            {/* If Other selected, show custom brand text */}
            {brandId === "other" && (
              <Input
                value={brandText}
                onChange={(e) => setBrandText(e.target.value)}
                placeholder={t("customBrandPlaceholder")}
                className="h-10 mt-1.5 rounded-xl text-sm"
              />
            )}
          </div>

          {/* Model Name / Number */}
          <div className="space-y-1.5">
            <Label htmlFor="dev-model" className="text-xs font-semibold">
              {usesModelNo ? t("modelNumberLabel") : t("modelLabel")}{" "}
              <span className="text-destructive">*</span>
            </Label>
            <Input
              id="dev-model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={usesModelNo ? t("modelNumberPlaceholder") : t("modelPlaceholder")}
              className="h-11 rounded-xl"
            />
            {usesModelNo && (
              <p className="text-[11px] text-muted-foreground">{t("modelNumberHint")}</p>
            )}
            {formErrors.model && <p className="text-xs text-destructive">{formErrors.model}</p>}
          </div>

          {/* Color */}
          <div className="space-y-1.5">
            <Label htmlFor="dev-color" className="text-xs font-semibold">
              {t("colorLabel")}
            </Label>
            <Input
              id="dev-color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              placeholder={t("colorPlaceholder")}
              className="h-11 rounded-xl"
            />
          </div>

          {/* Identifiers Section */}
          {showAnyIdentifier && (
            <div className="space-y-3 pt-1">
              <Label className="text-xs font-semibold block">{t("identifiersTitle")}</Label>

              {showImeiFields && (
                <div className="space-y-3">
                  <ImeiCaptureField
                    id="dev-imei-1"
                    label="IMEI 1"
                    value={imei1Ident?.value ?? ""}
                    capturedVia={imei1Ident?.captured_via ?? "manual"}
                    confirmInvalid={Boolean(imei1Ident?.confirm_invalid)}
                    onChange={(newVal, source) => {
                      const digits = newVal.replace(/\D/g, "").slice(0, 15);
                      upsertIdentifier("imei1", {
                        value: digits,
                        captured_via: source,
                      });
                    }}
                    onConfirmInvalidChange={(confirmed) => {
                      upsertIdentifier("imei1", { confirm_invalid: confirmed });
                    }}
                  />

                  {showImei2 || imei2Ident ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                          IMEI 2
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            removeIdentifierType("imei2");
                            setShowImei2(false);
                          }}
                          className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive gap-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{tCommon("delete")}</span>
                        </Button>
                      </div>
                      <ImeiCaptureField
                        id="dev-imei-2"
                        value={imei2Ident?.value ?? ""}
                        capturedVia={imei2Ident?.captured_via ?? "manual"}
                        confirmInvalid={Boolean(imei2Ident?.confirm_invalid)}
                        onChange={(newVal, source) => {
                          const digits = newVal.replace(/\D/g, "").slice(0, 15);
                          upsertIdentifier("imei2", {
                            value: digits,
                            captured_via: source,
                          });
                        }}
                        onConfirmInvalidChange={(confirmed) => {
                          upsertIdentifier("imei2", { confirm_invalid: confirmed });
                        }}
                      />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowImei2(true)}
                      className="text-xs text-primary font-medium hover:underline flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>{t("addImei2Btn")}</span>
                    </button>
                  )}
                </div>
              )}

              {showSerialField && (
                <SerialCaptureField
                  id="dev-serial"
                  label={t("serialNo")}
                  value={serialIdent?.value ?? ""}
                  capturedVia={serialIdent?.captured_via ?? "manual"}
                  onChange={(newVal, source) => {
                    upsertIdentifier("serial", {
                      value: newVal,
                      captured_via: source,
                    });
                  }}
                />
              )}

              {legacyMeidIdent && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="dev-meid" className="text-xs font-semibold">
                      MEID
                    </Label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => removeIdentifierType("meid")}
                      className="h-7 px-2 text-xs text-muted-foreground hover:text-destructive gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  <Input
                    id="dev-meid"
                    value={legacyMeidIdent.value}
                    onChange={(e) =>
                      upsertIdentifier("meid", {
                        value: e.target.value.toUpperCase(),
                        captured_via: "manual",
                      })
                    }
                    placeholder={t("serialPlaceholder")}
                    className="h-10 rounded-xl font-mono text-sm"
                  />
                </div>
              )}
            </div>
          )}

          {/* Notes */}
          <div className="space-y-1.5">
            <Label htmlFor="dev-notes" className="text-xs font-semibold">
              {t("notesLabel")}
            </Label>
            <Textarea
              id="dev-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t("notesPlaceholder")}
              className="min-h-[60px] rounded-xl text-sm"
            />
          </div>

          {/* Actions */}
          <div className="pt-3 flex gap-3">
            <Button
              type="button"
              variant="outline"
              className="flex-1 h-12 rounded-xl text-sm font-medium"
              onClick={() => onOpenChange(false)}
            >
              {tCommon("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="flex-1 h-12 rounded-xl text-sm font-medium"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {tCommon("submitting")}
                </>
              ) : isEdit ? (
                t("saveDeviceBtn")
              ) : (
                t("createDeviceBtn")
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
