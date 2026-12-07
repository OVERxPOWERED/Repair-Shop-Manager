"use client";

import React, { useState, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  Store,
  Upload,
  Loader2,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePermission } from "@/lib/auth/store";
import { ApiError } from "@/lib/api/client";
import { GST_STATES } from "@/lib/constants/gst-states";
import {
  useShopSettings,
  useUpdateShopSettings,
  useUploadShopLogo,
  type ShopSettings,
} from "@/features/settings/api";

// Must match backend Shop.ShopTypeChoices (apps/tenancy/models.py).
const SHOP_TYPE_KEYS = ["mobile", "computer", "tv_appliance", "other"] as const;

export default function ShopProfilePage() {
  const router = useRouter();
  const t = useTranslations("settings");
  const tErrors = useTranslations("errors");
  const tCustomers = useTranslations("customers");
  const canEdit = usePermission("shop.settings");

  const { data: shop, isLoading, error, refetch } = useShopSettings();
  const updateMutation = useUpdateShopSettings();
  const uploadLogoMutation = useUploadShopLogo();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [formData, setFormData] = useState({
    name: "",
    shop_type: "mobile",
    phone: "",
    address_line1: "",
    address_line2: "",
    city: "",
    pincode: "",
    state_code: "",
  });

  const [conflictError, setConflictError] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (shop) {
      setFormData({
        name: shop.name || "",
        shop_type: shop.shop_type || "mobile",
        phone: shop.phone || "",
        address_line1: shop.address_line1 || "",
        address_line2: shop.address_line2 || "",
        city: shop.city || "",
        pincode: shop.pincode || "",
        state_code: shop.state_code || "",
      });
      setConflictError(false);
    }
  }, [shop]);

  const handleLogoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error(t("profile.invalidLogoFile"));
      return;
    }

    try {
      await uploadLogoMutation.mutateAsync(file);
      toast.success(t("profile.logoUpdated"));
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : t("profile.logoUploadFailed");
      toast.error(msg);
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shop || !canEdit) return;

    setFieldErrors({});
    setConflictError(false);

    // Validation
    const errs: Record<string, string> = {};
    if (!formData.name.trim()) {
      errs.name = t("profile.nameRequired");
    }
    if (formData.phone && !/^\d{10}$/.test(formData.phone.replace(/\D/g, ""))) {
      errs.phone = t("profile.invalidPhone");
    }
    if (formData.pincode && !/^\d{6}$/.test(formData.pincode.trim())) {
      errs.pincode = t("profile.invalidPincode");
    }

    if (Object.keys(errs).length > 0) {
      setFieldErrors(errs);
      return;
    }

    try {
      await updateMutation.mutateAsync({
        data: {
          name: formData.name.trim(),
          shop_type: formData.shop_type,
          phone: formData.phone.trim(),
          address_line1: formData.address_line1.trim(),
          address_line2: formData.address_line2.trim(),
          city: formData.city.trim(),
          pincode: formData.pincode.trim(),
          state_code: formData.state_code,
        },
        version: shop.version,
      });
      toast.success(t("profile.saved"));
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictError(true);
        toast.error(t("conflictToast"));
      } else if (err instanceof ApiError && err.fields) {
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fields)) {
          mapped[k] = Array.isArray(v) ? v[0] : String(v);
        }
        setFieldErrors(mapped);
        toast.error(t("fixValidationErrors"));
      } else {
        toast.error(t("profile.updateFailed"));
      }
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center p-4">
        <Loader2 className="w-8 h-8 text-neutral-400 animate-spin" />
      </div>
    );
  }

  if (error || !shop) {
    return (
      <div className="min-h-screen bg-neutral-50 p-4 max-w-xl mx-auto">
        <div className="bg-white rounded-3xl p-6 border border-neutral-200 text-center space-y-4">
          <AlertCircle className="w-10 h-10 text-rose-500 mx-auto" />
          <h2 className="text-base font-bold text-neutral-900">{t("profile.loadFailed")}</h2>
          <Button onClick={() => refetch()} variant="outline" className="rounded-xl">
            {tErrors("retry")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-50 pb-24">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-neutral-200/80 px-4 py-3.5">
        <div className="max-w-xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => router.back()}
              className="w-9 h-9 rounded-full bg-neutral-100 flex items-center justify-center text-neutral-600 hover:bg-neutral-200 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-neutral-900">{t("profile.title")}</h1>
              <p className="text-xs text-neutral-500">{t("profile.subtitle")}</p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-6">
        {/* Permission Notice */}
        {!canEdit && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{t("noEditPermission")}</span>
          </div>
        )}

        {/* Conflict Error Banner */}
        {conflictError && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{t("conflictBanner")}</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => refetch()}
              className="shrink-0 rounded-xl bg-white border-rose-300 text-rose-700 hover:bg-rose-100"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1" />
              {tCustomers("reloadBtn")}
            </Button>
          </div>
        )}

        {/* Logo Section */}
        <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-neutral-900">{t("profile.logo")}</h2>
              <p className="text-xs text-neutral-500">{t("profile.logoHint")}</p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="relative w-20 h-20 rounded-2xl border border-neutral-200 bg-neutral-50 flex items-center justify-center overflow-hidden shrink-0">
              {shop.logo_url ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={shop.logo_url}
                  alt={shop.name}
                  className="w-full h-full object-contain p-1"
                />
              ) : (
                <Store className="w-8 h-8 text-neutral-400" />
              )}
            </div>

            <div className="space-y-1.5 flex-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={handleLogoSelect}
                disabled={!canEdit || uploadLogoMutation.isPending}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!canEdit || uploadLogoMutation.isPending}
                onClick={() => fileInputRef.current?.click()}
                className="rounded-xl text-xs font-semibold"
              >
                {uploadLogoMutation.isPending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    {t("profile.uploadingLogo")}
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5 mr-1.5" />
                    {shop.logo_url ? t("profile.changeLogo") : t("profile.uploadLogo")}
                  </>
                )}
              </Button>
              <p className="text-[11px] text-neutral-400 leading-tight">
                {t("profile.logoRecommended")}
              </p>
            </div>
          </div>
        </div>

        {/* Shop Details Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm p-5 space-y-4">
            <h2 className="text-sm font-bold text-neutral-900 border-b border-neutral-100 pb-3">
              {t("profile.infoSectionTitle")}
            </h2>

            {/* Shop Name */}
            <div className="space-y-1.5">
              <Label htmlFor="name" className="text-xs font-semibold text-neutral-700">
                {t("profile.name")} <span className="text-rose-500">*</span>
              </Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                disabled={!canEdit || updateMutation.isPending}
                placeholder={t("profile.namePlaceholder")}
                className="h-11 rounded-xl"
              />
              {fieldErrors.name && (
                <p className="text-xs text-rose-500 font-medium">{fieldErrors.name}</p>
              )}
            </div>

            {/* Shop Type */}
            <div className="space-y-1.5">
              <Label htmlFor="shop_type" className="text-xs font-semibold text-neutral-700">
                {t("profile.shopType")}
              </Label>
              <Select
                value={formData.shop_type}
                onValueChange={(val) => setFormData({ ...formData, shop_type: val })}
                disabled={!canEdit || updateMutation.isPending}
              >
                <SelectTrigger className="h-11 rounded-xl">
                  <SelectValue placeholder={t("profile.selectShopType")} />
                </SelectTrigger>
                <SelectContent>
                  {SHOP_TYPE_KEYS.map((key) => (
                    <SelectItem key={key} value={key}>
                      {t(`profile.shopTypes.${key}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Phone */}
            <div className="space-y-1.5">
              <Label htmlFor="phone" className="text-xs font-semibold text-neutral-700">
                {t("profile.phone")}
              </Label>
              <Input
                id="phone"
                type="tel"
                value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                disabled={!canEdit || updateMutation.isPending}
                placeholder={t("profile.phonePlaceholder")}
                className="h-11 rounded-xl"
              />
              {fieldErrors.phone && (
                <p className="text-xs text-rose-500 font-medium">{fieldErrors.phone}</p>
              )}
            </div>
          </div>

          {/* Address Section */}
          <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm p-5 space-y-4">
            <h2 className="text-sm font-bold text-neutral-900 border-b border-neutral-100 pb-3">
              {t("profile.addressSectionTitle")}
            </h2>

            {/* Address Line 1 */}
            <div className="space-y-1.5">
              <Label htmlFor="addr1" className="text-xs font-semibold text-neutral-700">
                {t("profile.address1")}
              </Label>
              <Input
                id="addr1"
                value={formData.address_line1}
                onChange={(e) => setFormData({ ...formData, address_line1: e.target.value })}
                disabled={!canEdit || updateMutation.isPending}
                placeholder={t("profile.address1Placeholder")}
                className="h-11 rounded-xl"
              />
            </div>

            {/* Address Line 2 */}
            <div className="space-y-1.5">
              <Label htmlFor="addr2" className="text-xs font-semibold text-neutral-700">
                {t("profile.address2")}
              </Label>
              <Input
                id="addr2"
                value={formData.address_line2}
                onChange={(e) => setFormData({ ...formData, address_line2: e.target.value })}
                disabled={!canEdit || updateMutation.isPending}
                placeholder={t("profile.address2Placeholder")}
                className="h-11 rounded-xl"
              />
            </div>

            {/* City & Pincode Grid */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="city" className="text-xs font-semibold text-neutral-700">
                  {t("profile.city")}
                </Label>
                <Input
                  id="city"
                  value={formData.city}
                  onChange={(e) => setFormData({ ...formData, city: e.target.value })}
                  disabled={!canEdit || updateMutation.isPending}
                  placeholder={t("profile.cityPlaceholder")}
                  className="h-11 rounded-xl"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pincode" className="text-xs font-semibold text-neutral-700">
                  {t("profile.pincode")}
                </Label>
                <Input
                  id="pincode"
                  value={formData.pincode}
                  onChange={(e) => setFormData({ ...formData, pincode: e.target.value })}
                  disabled={!canEdit || updateMutation.isPending}
                  placeholder={t("profile.pincodePlaceholder")}
                  maxLength={6}
                  className="h-11 rounded-xl"
                />
                {fieldErrors.pincode && (
                  <p className="text-xs text-rose-500 font-medium">{fieldErrors.pincode}</p>
                )}
              </div>
            </div>

            {/* State */}
            <div className="space-y-1.5">
              <Label htmlFor="state_code" className="text-xs font-semibold text-neutral-700">
                {t("profile.state")}
              </Label>
              <Select
                value={formData.state_code}
                onValueChange={(val) => setFormData({ ...formData, state_code: val })}
                disabled={!canEdit || updateMutation.isPending}
              >
                <SelectTrigger className="h-11 rounded-xl">
                  <SelectValue placeholder={t("profile.selectState")} />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  {GST_STATES.map((st) => (
                    <SelectItem key={st.code} value={st.code}>
                      {st.name} ({st.code})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Submit CTA */}
          {canEdit && (
            <div className="pt-2">
              <Button
                type="submit"
                disabled={updateMutation.isPending}
                className="w-full h-12 rounded-xl text-sm font-bold bg-neutral-900 text-white hover:bg-neutral-800"
              >
                {updateMutation.isPending ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    {t("savingChanges")}
                  </>
                ) : (
                  t("saveChanges")
                )}
              </Button>
            </div>
          )}
        </form>
      </main>
    </div>
  );
}
