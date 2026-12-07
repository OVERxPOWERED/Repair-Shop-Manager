"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  MessageSquare,
  Smartphone,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Loader2,
  Edit3,
  ShieldCheck,
  Info,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { usePermission } from "@/lib/auth/store";
import { ApiError } from "@/lib/api/client";
import {
  useShopSettings,
  useUpdateShopSettings,
  useMessageTemplates,
  useUpdateMessageTemplate,
  type MessageTemplate,
} from "@/features/settings/api";

const SMS_EVENT_KEYS = [
  "job_created",
  "status_update",
  "estimate_ready",
  "ready_for_pickup",
  "delivered",
  "invoice_issued",
  "payment_received",
] as const;

const KNOWN_TEMPLATE_KEYS = [
  "job_received",
  "job_created",
  "status_update",
  "estimate_ready",
  "ready_for_pickup",
  "delivered",
  "invoice",
  "invoice_issued",
  "payment_received",
  "otp",
] as const;

export default function MessagingSettingsPage() {
  const router = useRouter();
  const t = useTranslations("settings");
  const tCommon = useTranslations("common");
  const tCustomers = useTranslations("customers");
  const canEdit = usePermission("shop.settings");

  const templateVariables = [
    { token: "{customer_name}", sample: "Rahul Sharma" },
    { token: "{shop_name}", sample: "Star Mobile" },
    { token: "{job_no}", sample: "1042" },
    { token: "{device_name}", sample: "iPhone 13" },
    { token: "{status}", sample: t("messaging.sampleStatus") },
    { token: "{estimate_amount}", sample: "₹1,800" },
    { token: "{balance_amount}", sample: "₹500" },
    { token: "{tracking_url}", sample: "https://fixpro.in/track/abc" },
  ];

  const getTemplateLabel = (key: string) =>
    KNOWN_TEMPLATE_KEYS.includes(key as (typeof KNOWN_TEMPLATE_KEYS)[number])
      ? t(`messaging.templateKeys.${key}`)
      : key.replace(/_/g, " ");

  const { data: shop, isLoading: shopLoading, error: shopError, refetch: refetchShop } = useShopSettings();
  const updateShopMutation = useUpdateShopSettings();

  const {
    data: templates = [],
    isLoading: templatesLoading,
    error: templatesError,
    refetch: refetchTemplates,
  } = useMessageTemplates();
  const updateTemplateMutation = useUpdateMessageTemplate();

  const [activeTab, setActiveTab] = useState<"whatsapp" | "sms">("whatsapp");
  const [editingTemplate, setEditingTemplate] = useState<MessageTemplate | null>(null);
  const [templateBody, setTemplateBody] = useState("");
  const [templateActive, setTemplateActive] = useState(true);

  // Auto SMS event toggles
  const [selectedEvents, setSelectedEvents] = useState<string[]>([]);
  const [conflictError, setConflictError] = useState(false);

  useEffect(() => {
    if (shop) {
      setSelectedEvents(shop.auto_sms_events || []);
      setConflictError(false);
    }
  }, [shop]);

  const toggleEvent = async (eventKey: string) => {
    if (!shop || !canEdit) return;
    const next = selectedEvents.includes(eventKey)
      ? selectedEvents.filter((k) => k !== eventKey)
      : [...selectedEvents, eventKey];

    setSelectedEvents(next);

    try {
      await updateShopMutation.mutateAsync({
        data: { auto_sms_events: next },
        version: shop.version,
      });
      toast.success(t("messaging.triggersUpdated"));
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setConflictError(true);
        toast.error(t("conflictToast"));
      } else {
        toast.error(t("messaging.triggersUpdateFailed"));
      }
      setSelectedEvents(shop.auto_sms_events || []);
    }
  };

  const openTemplateEdit = (tmpl: MessageTemplate) => {
    setEditingTemplate(tmpl);
    setTemplateBody(tmpl.body);
    setTemplateActive(tmpl.is_active);
  };

  const insertVariable = (token: string) => {
    setTemplateBody((prev) => prev + " " + token);
  };

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTemplate || !templateBody.trim()) return;

    try {
      await updateTemplateMutation.mutateAsync({
        id: editingTemplate.id,
        data: {
          body: templateBody.trim(),
          is_active: templateActive,
        },
      });
      toast.success(t("messaging.templateUpdated"));
      setEditingTemplate(null);
    } catch (err: unknown) {
      const msg = err instanceof ApiError ? err.message : t("messaging.templateSaveFailed");
      toast.error(msg);
    }
  };

  const previewBody = (raw: string) => {
    let text = raw;
    for (const v of templateVariables) {
      text = text.replaceAll(v.token, v.sample);
    }
    return text;
  };

  const filteredTemplates = templates.filter((tmpl) => tmpl.channel === activeTab);

  if (shopLoading || templatesLoading) {
    return (
      <div className="min-h-screen bg-neutral-50 flex items-center justify-center p-4">
        <Loader2 className="w-8 h-8 text-neutral-400 animate-spin" />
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
              <h1 className="text-base font-bold text-neutral-900">{t("messaging.title")}</h1>
              <p className="text-xs text-neutral-500">{t("messaging.subtitle")}</p>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-xl mx-auto p-4 space-y-6">
        {/* Permission Notice */}
        {!canEdit && (
          <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <span>{t("messaging.noEditPermission")}</span>
          </div>
        )}

        {/* Conflict Error */}
        {conflictError && (
          <div className="rounded-2xl bg-rose-50 border border-rose-200 p-4 text-xs text-rose-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{t("conflictBanner")}</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => refetchShop()}
              className="shrink-0 rounded-xl bg-white border-rose-300 text-rose-700"
            >
              <RefreshCw className="w-3.5 h-3.5 mr-1" />
              {tCustomers("reloadBtn")}
            </Button>
          </div>
        )}

        {/* 1. Automated SMS Triggers */}
        <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-neutral-600" />
              <h2 className="text-sm font-bold text-neutral-900">{t("messaging.autoSms")}</h2>
            </div>
            <Badge variant="outline" className="text-[10px] font-semibold text-neutral-500">
              {t("messaging.activeCount", { count: selectedEvents.length })}
            </Badge>
          </div>

          <p className="text-xs text-neutral-500">
            {t("messaging.autoSmsDesc")}
          </p>

          <div className="divide-y divide-neutral-100">
            {SMS_EVENT_KEYS.map((evKey) => {
              const isChecked = selectedEvents.includes(evKey);
              return (
                <div key={evKey} className="flex items-center justify-between py-3">
                  <div className="space-y-0.5 pr-4">
                    <Label className="text-xs font-semibold text-neutral-800">
                      {t(`messaging.events.${evKey}.label`)}
                    </Label>
                    <p className="text-[11px] text-neutral-400">
                      {t(`messaging.events.${evKey}.desc`)}
                    </p>
                  </div>
                  <Switch
                    checked={isChecked}
                    onCheckedChange={() => toggleEvent(evKey)}
                    disabled={!canEdit || updateShopMutation.isPending}
                  />
                </div>
              );
            })}
          </div>
        </div>

        {/* 2. Message Templates (WhatsApp & SMS) */}
        <div className="bg-white rounded-2xl border border-neutral-200/80 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-neutral-600" />
              <h2 className="text-sm font-bold text-neutral-900">{t("messaging.templates")}</h2>
            </div>
          </div>

          {/* Channel Tabs */}
          <div className="flex rounded-xl bg-neutral-100 p-1">
            <button
              type="button"
              onClick={() => setActiveTab("whatsapp")}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                activeTab === "whatsapp"
                  ? "bg-white text-neutral-900 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-900"
              }`}
            >
              {t("messaging.tabWhatsapp")}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("sms")}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                activeTab === "sms"
                  ? "bg-white text-neutral-900 shadow-sm"
                  : "text-neutral-500 hover:text-neutral-900"
              }`}
            >
              {t("messaging.tabSms")}
            </button>
          </div>

          {activeTab === "sms" && (
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-3 text-xs text-blue-800 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 text-blue-600 mt-0.5" />
              <div>
                <span className="font-semibold">{t("messaging.traiTitle")}</span> {t("messaging.traiDesc")}
              </div>
            </div>
          )}

          {activeTab === "whatsapp" && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
              <div>
                {t("messaging.whatsappHint")}
              </div>
            </div>
          )}

          {/* Templates list */}
          <div className="space-y-3 pt-1">
            {filteredTemplates.length === 0 ? (
              <p className="text-xs text-neutral-400 text-center py-4">{t("messaging.noTemplates")}</p>
            ) : (
              filteredTemplates.map((tmpl) => (
                <div
                  key={tmpl.id}
                  className="rounded-xl border border-neutral-200 p-4 space-y-2 hover:border-neutral-300 transition-colors"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-neutral-900 capitalize">
                        {getTemplateLabel(tmpl.key)}
                      </span>
                      <Badge variant="outline" className="text-[10px] font-mono uppercase">
                        {tmpl.locale}
                      </Badge>
                      {tmpl.shop && (
                        <Badge className="text-[10px] bg-neutral-900 text-white">{t("messaging.customBadge")}</Badge>
                      )}
                    </div>
                    {activeTab === "whatsapp" && canEdit && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => openTemplateEdit(tmpl)}
                        className="h-7 text-xs rounded-lg font-semibold text-neutral-600 hover:text-neutral-900"
                      >
                        <Edit3 className="w-3.5 h-3.5 mr-1" />
                        {tCommon("edit")}
                      </Button>
                    )}
                  </div>

                  <p className="text-xs text-neutral-600 font-mono bg-neutral-50 p-2.5 rounded-lg whitespace-pre-wrap leading-relaxed">
                    {tmpl.body}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </main>

      {/* Edit WhatsApp Template Dialog */}
      <Dialog open={Boolean(editingTemplate)} onOpenChange={(open) => !open && setEditingTemplate(null)}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <form onSubmit={handleSaveTemplate}>
            <DialogHeader>
              <DialogTitle className="text-base font-bold capitalize">
                {t("messaging.editDialogTitle", {
                  name: editingTemplate ? getTemplateLabel(editingTemplate.key) : "",
                })}
              </DialogTitle>
              <DialogDescription className="text-xs">
                {t("messaging.editDialogDesc")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-3">
              {/* Variable chips */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("messaging.availableVariables")}</Label>
                <div className="flex flex-wrap gap-1.5">
                  {templateVariables.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => insertVariable(v.token)}
                      className="px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-[11px] font-mono transition-colors"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
              </div>

              {/* Template Body Textarea */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("messaging.templateTextLabel")}</Label>
                <Textarea
                  value={templateBody}
                  onChange={(e) => setTemplateBody(e.target.value)}
                  rows={4}
                  className="rounded-xl text-xs font-mono leading-relaxed"
                />
              </div>

              {/* Live Preview */}
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-neutral-700">{t("messaging.previewLabel")}</Label>
                <div className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl text-xs text-neutral-800 leading-relaxed whitespace-pre-wrap">
                  {previewBody(templateBody)}
                </div>
              </div>

              {/* Active Toggle */}
              <div className="flex items-center justify-between pt-1">
                <Label className="text-xs font-semibold text-neutral-700">{t("messaging.templateActiveLabel")}</Label>
                <Switch checked={templateActive} onCheckedChange={setTemplateActive} />
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingTemplate(null)}
                className="rounded-xl"
              >
                {tCommon("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={updateTemplateMutation.isPending}
                className="rounded-xl bg-neutral-900 text-white"
              >
                {updateTemplateMutation.isPending ? t("saving") : t("messaging.saveTemplateBtn")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
