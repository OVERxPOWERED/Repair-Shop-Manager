"use client";

import React, { useState } from "react";
import { useTranslations } from "next-intl";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import { useCreateInvite, useRolesList, useShopJoinCode } from "./api";
import { buildJoinLink } from "./inviteLink";
import { errorMessage } from "@/i18n/errorMessage";
import { openExternalUrl, openWhatsApp, shareText } from "@/native/share";
import { Loader2, UserPlus, AlertCircle, CheckCircle2, MessageSquare, Share2 } from "lucide-react";
import { toast } from "sonner";

interface InviteSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface SentInviteSummary {
  phone: string;
  digits: string;
  roleName: string;
}

export function InviteSheet({ open, onOpenChange }: InviteSheetProps) {
  const t = useTranslations("staff");
  const tCommon = useTranslations("common");
  const [phone, setPhone] = useState("");
  const [roleId, setRoleId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [sentInvite, setSentInvite] = useState<SentInviteSummary | null>(null);

  const { data: roles = [], isLoading: isLoadingRoles } = useRolesList();
  const { data: joinCodeData } = useShopJoinCode();
  const assignableRoles = roles.filter((r) => r.name !== "Owner");

  const createInviteMutation = useCreateInvite();

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setSentInvite(null);
      setError(null);
    }
    onOpenChange(nextOpen);
  };

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value.replace(/\D/g, "").slice(0, 10);
    setPhone(raw);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phone.length !== 10) {
      setError(t("phoneInvalid"));
      return;
    }
    if (!roleId) {
      setError(t("selectRoleError"));
      return;
    }

    try {
      setError(null);
      const created = await createInviteMutation.mutateAsync({
        phone: `+91${phone}`,
        role_id: roleId,
      });
      const roleName =
        created.role_name ||
        assignableRoles.find((r) => r.id === roleId)?.name ||
        "Staff";
      toast.success(t("inviteSentSuccess"));
      setSentInvite({
        phone: `+91${phone}`,
        digits: phone,
        roleName,
      });
      setPhone("");
      setRoleId("");
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const inviteShareText = sentInvite
    ? joinCodeData?.join_code && !joinCodeData.is_expired && joinCodeData.enabled
      ? t("inviteShareMessageWithCode", {
          role: sentInvite.roleName,
          phone: sentInvite.phone,
          code: joinCodeData.join_code,
          link: buildJoinLink(joinCodeData.join_code),
        })
      : t("inviteShareMessagePhoneOnly", {
          role: sentInvite.roleName,
          phone: sentInvite.phone,
          link: buildJoinLink(null),
        })
    : "";

  const handleSendWhatsApp = () => {
    if (!sentInvite) return;
    void openWhatsApp(sentInvite.digits, inviteShareText);
  };

  const handleSendSms = () => {
    if (!sentInvite) return;
    openExternalUrl(`sms:+91${sentInvite.digits}?body=${encodeURIComponent(inviteShareText)}`);
  };

  const handleShareOtherApps = async () => {
    if (!sentInvite) return;
    const res = await shareText({
      title: t("inviteTitle"),
      text: inviteShareText,
    });
    if (res === "copied") {
      toast.success(t("codeCopied"));
    }
  };

  return (
    <Sheet open={open} onOpenChange={handleOpenChange}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden sm:max-w-md mx-auto"
      >
        {sentInvite ? (
          <div className="space-y-5 p-6 overflow-y-auto">
            <SheetHeader className="text-left space-y-1">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 mb-2">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <SheetTitle className="text-xl font-bold tracking-tight">{t("inviteSavedTitle")}</SheetTitle>
              <SheetDescription className="text-sm text-muted-foreground">
                {t("inviteSavedDesc", { phone: sentInvite.phone, role: sentInvite.roleName })}
              </SheetDescription>
            </SheetHeader>

            <div className="rounded-2xl border bg-muted/40 p-3.5 text-xs text-muted-foreground leading-relaxed">
              {t("invitePhoneHint")}
            </div>

            <div className="space-y-2.5">
              <Button
                type="button"
                onClick={handleSendWhatsApp}
                className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold gap-2"
              >
                <Share2 className="h-4 w-4" />
                <span>{t("sendViaWhatsApp")}</span>
              </Button>

              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSendSms}
                  className="h-11 rounded-xl text-xs font-semibold gap-1.5"
                >
                  <MessageSquare className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t("sendViaSms")}</span>
                </Button>

                <Button
                  type="button"
                  variant="outline"
                  onClick={handleShareOtherApps}
                  className="h-11 rounded-xl text-xs font-semibold gap-1.5"
                >
                  <Share2 className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t("shareInviteOther")}</span>
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2 border-t">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setSentInvite(null)}
                className="h-11 rounded-xl text-xs font-semibold"
              >
                {t("inviteAnother")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => handleOpenChange(false)}
                className="h-11 rounded-xl text-xs font-semibold"
              >
                {tCommon("close")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="px-6 pt-5 pb-3 shrink-0">
              <SheetHeader className="text-left space-y-1">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10 text-primary mb-1.5">
                  <UserPlus className="h-5 w-5" />
                </div>
                <SheetTitle className="text-xl font-bold tracking-tight">{t("inviteTitle")}</SheetTitle>
                <SheetDescription className="text-xs text-muted-foreground">{t("inviteSubtitle")}</SheetDescription>
              </SheetHeader>
            </div>

            <form
              id="invite-staff-form"
              onSubmit={handleSubmit}
              className="flex-1 overflow-y-auto px-6 pb-4 space-y-5"
            >
              {error && (
                <div className="flex items-center gap-2 rounded-xl bg-destructive/10 p-3 text-sm font-medium text-destructive">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Phone Input */}
              <div className="space-y-2">
                <Label className="text-sm font-medium">{t("phoneLabel")}</Label>
                <div className="relative flex items-center">
                  <div className="absolute left-3 flex items-center gap-1.5 border-r pr-2.5 text-sm font-semibold text-muted-foreground">
                    <span className="text-xs">🇮🇳</span>
                    <span>+91</span>
                  </div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={10}
                    placeholder="98765 43210"
                    value={phone}
                    onChange={handlePhoneChange}
                    className="h-12 w-full rounded-xl border border-input bg-background pl-20 pr-4 text-base font-semibold tracking-wider text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                </div>
                <p className="text-[11px] text-muted-foreground leading-relaxed">{t("invitePhoneHint")}</p>
              </div>

              {/* Role Selection */}
              <div className="space-y-3">
                <Label className="text-sm font-medium">{t("roleLabel")}</Label>
                {isLoadingRoles ? (
                  <div className="flex items-center justify-center py-6 text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin" />
                  </div>
                ) : (
                  <RadioGroup value={roleId} onValueChange={setRoleId} className="space-y-2">
                    {assignableRoles.map((role) => (
                      <label
                        key={role.id}
                        className={`flex items-start gap-3 rounded-2xl border p-3.5 cursor-pointer transition-colors ${
                          roleId === role.id ? "border-primary bg-primary/5" : "border-border hover:bg-neutral-50 dark:hover:bg-neutral-900"
                        }`}
                      >
                        <RadioGroupItem value={role.id} id={role.id} className="mt-1" />
                        <div className="flex-1">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-sm text-foreground">{role.name}</span>
                            {role.is_system && (
                              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                                {t("systemBadge")}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {role.name === "Manager"
                              ? t("roleManagerDesc")
                              : role.name === "Front Desk"
                              ? t("roleFrontDeskDesc")
                              : role.name === "Engineer"
                              ? t("roleEngineerDesc")
                              : t("roleCustomDesc")}
                          </p>
                        </div>
                      </label>
                    ))}
                  </RadioGroup>
                )}
              </div>
            </form>

            {/* Sticky Footer CTA so Send Invitation is always reachable without scrolling */}
            <div className="shrink-0 px-6 py-4 border-t bg-background/95 backdrop-blur-sm pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
              <Button
                form="invite-staff-form"
                type="submit"
                disabled={createInviteMutation.isPending || phone.length !== 10 || !roleId}
                className="w-full h-12 rounded-xl text-base font-semibold shadow-sm"
              >
                {createInviteMutation.isPending ? (
                  <>
                    <Loader2 className="h-5 w-5 animate-spin mr-2" />
                    {tCommon("submitting")}
                  </>
                ) : (
                  t("sendInviteCta")
                )}
              </Button>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
