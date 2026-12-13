"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ArrowLeft,
  User as UserIcon,
  Mail,
  Phone,
  Store,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ChevronRight,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { profileSchema, type ProfileFormValues } from "@/features/auth/schemas";
import { api, ApiError } from "@/lib/api/client";
import { useAuthStore, useCurrentShop, type MyShop, type User } from "@/lib/auth/store";
import { useLocaleStore } from "@/i18n/store";
import { errorMessage } from "@/i18n/config";

export default function AccountProfilePage() {
  const router = useRouter();
  const t = useTranslations("accountProfile");
  const tAuth = useTranslations("auth");
  const tErrors = useTranslations("errors");
  const locale = useLocaleStore((s) => s.locale);
  const { user, setSession } = useAuthStore();
  const currentShop = useCurrentShop();

  const [saving, setSaving] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      name: user?.name || "",
      email: user?.email || "",
      phone: user?.phone?.replace("+91", "") || "",
      preferred_locale: (user?.preferred_locale as "en" | "hi" | "hi-Latn") || locale || "en",
    },
  });

  useEffect(() => {
    if (user) {
      reset({
        name: user.name || "",
        email: user.email || "",
        phone: user.phone?.replace("+91", "") || "",
        preferred_locale: (user.preferred_locale as "en" | "hi" | "hi-Latn") || locale || "en",
      });
    }
  }, [user, reset, locale]);

  const onSubmit = async (values: ProfileFormValues) => {
    setSaving(true);
    setGlobalError(null);

    try {
      const payload: Record<string, string | null> = {
        name: values.name.trim(),
        email: values.email?.trim() ? values.email.trim() : null,
        phone: values.phone?.trim() ? values.phone.trim() : null,
        preferred_locale: locale,
      };

      const res = await api<{ user: User; shops: MyShop[]; pending_invites?: number }>("/auth/me/", {
        method: "PATCH",
        body: payload,
        shop: false,
      });

      await setSession({
        user: res.user,
        shops: res.shops,
        pendingInvites: res.pending_invites ?? useAuthStore.getState().pendingInvites,
      });

      toast.success(t("savedSuccess"));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fields) {
          if (err.fields.name) setError("name", { message: err.fields.name[0] });
          if (err.fields.email) setError("email", { message: err.fields.email[0] });
          if (err.fields.phone) setError("phone", { message: err.fields.phone[0] });
        }
        setGlobalError(errorMessage(tErrors, err.code) || err.message);
      } else {
        setGlobalError(tErrors("generic"));
      }
    } finally {
      setSaving(false);
    }
  };

  const initials = user?.name
    ? user.name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0].toUpperCase())
        .join("")
    : "FP";

  return (
    <div className="flex-1 px-4 py-4 space-y-5 animate-in fade-in duration-300">
      {/* Header */}
      <div className="flex items-center gap-2.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={() => router.back()}
          className="rounded-xl h-9 w-9 shrink-0"
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-lg font-bold tracking-tight text-foreground">{t("title")}</h1>
          <p className="text-xs text-muted-foreground">{t("subtitle")}</p>
        </div>
      </div>

      {/* Avatar & Current Role Banner */}
      <div className="rounded-2xl border bg-card p-4 shadow-sm flex items-center gap-3.5">
        <div className="w-14 h-14 rounded-2xl bg-neutral-950 text-white flex items-center justify-center font-bold text-lg tracking-wider shrink-0">
          {initials}
        </div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-base font-bold text-foreground truncate">
              {user?.name || "FixPro"}
            </span>
            {currentShop?.role_name && (
              <Badge variant="secondary" className="text-[10px] uppercase font-bold">
                {currentShop.role_name}
              </Badge>
            )}
          </div>
          {currentShop?.shop_name && (
            <p className="text-xs text-muted-foreground flex items-center gap-1.5 truncate">
              <Store className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{currentShop.shop_name}</span>
            </p>
          )}
        </div>
      </div>

      {/* Edit Form */}
      <form
        id="account-profile-form"
        onSubmit={handleSubmit(onSubmit)}
        className="rounded-2xl border bg-card p-4 shadow-sm space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="account-name" className="text-xs font-semibold">
            {tAuth("fullName")}
          </Label>
          <div className="relative">
            <UserIcon className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400 pointer-events-none" />
            <Input
              id="account-name"
              {...register("name")}
              placeholder={tAuth("namePlaceholder")}
              className="pl-10 h-11 rounded-xl"
              disabled={saving}
            />
          </div>
          {errors.name && (
            <p className="text-xs font-semibold text-rose-600 flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>
                {errors.name.message?.startsWith("auth.")
                  ? tAuth(errors.name.message.replace("auth.", "") as Parameters<typeof tAuth>[0])
                  : errors.name.message}
              </span>
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="account-email" className="text-xs font-semibold">
            {tAuth("emailOptional")}
          </Label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400 pointer-events-none" />
            <Input
              id="account-email"
              type="email"
              {...register("email")}
              placeholder={tAuth("emailPlaceholder")}
              className="pl-10 h-11 rounded-xl"
              disabled={saving}
            />
          </div>
          {errors.email && (
            <p className="text-xs font-semibold text-rose-600 flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>
                {errors.email.message?.startsWith("auth.")
                  ? tAuth(errors.email.message.replace("auth.", "") as Parameters<typeof tAuth>[0])
                  : errors.email.message}
              </span>
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="account-phone" className="text-xs font-semibold">
            {tAuth("phoneOptional")}
          </Label>
          <div className="relative">
            <Phone className="hidden" />
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-neutral-500">
              +91
            </span>
            <Input
              id="account-phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              {...register("phone")}
              placeholder="98765 43210"
              className="pl-12 h-11 rounded-xl"
              disabled={saving}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">{t("phoneHint")}</p>
          {errors.phone && (
            <p className="text-xs font-semibold text-rose-600 flex items-center gap-1">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>
                {errors.phone.message?.startsWith("auth.")
                  ? tAuth(errors.phone.message.replace("auth.", "") as Parameters<typeof tAuth>[0])
                  : errors.phone.message}
              </span>
            </p>
          )}
        </div>

        {globalError && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2 text-xs font-medium text-rose-700">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{globalError}</span>
          </div>
        )}

        <Button
          type="submit"
          disabled={saving}
          className="w-full h-11 rounded-xl font-semibold gap-2"
        >
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          <span>{saving ? tAuth("verifying") : t("saveBtn")}</span>
        </Button>
      </form>

      {/* Shortcut to full More / Settings menu */}
      <button
        type="button"
        onClick={() => router.push("/more/")}
        className="w-full flex items-center justify-between p-4 rounded-2xl border bg-card shadow-sm hover:bg-neutral-50 dark:hover:bg-neutral-900 transition-colors text-left"
      >
        <span className="text-sm font-semibold text-foreground">{t("openSettingsBtn")}</span>
        <ChevronRight className="w-4 h-4 text-muted-foreground" />
      </button>
    </div>
  );
}
