"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  ChevronRight,
  RotateCcw,
  Sparkles,
  Loader2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { ZodError } from "zod";
import { Button } from "@/components/ui/button";
import { useIntakeStore, TOTAL_INTAKE_STEPS } from "@/features/jobs/intake-store";
import {
  step1Schema,
  step2Schema,
  step3Schema,
} from "@/features/jobs/intake-schema";
import { ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { useCreateJob, uploadJobPhotoDirect, JobCreatePayload } from "@/features/jobs/api";
import { IntakeStepCustomer } from "@/features/jobs/components/IntakeStepCustomer";
import { IntakeStepDevice } from "@/features/jobs/components/IntakeStepDevice";
import { IntakeStepCondition } from "@/features/jobs/components/IntakeStepCondition";
import { IntakeStepAccessories } from "@/features/jobs/components/IntakeStepAccessories";
import { IntakeStepProblem } from "@/features/jobs/components/IntakeStepProblem";
import { IntakeStepEstimate } from "@/features/jobs/components/IntakeStepEstimate";
import { IntakeStepAssignment } from "@/features/jobs/components/IntakeStepAssignment";
import { IntakeStepConfirmation } from "@/features/jobs/components/IntakeStepConfirmation";

const FORM_STEPS = 3; // 0: Customer & device, 1: Problem & condition, 2: Estimate & assignment
const REVIEW_STEP = TOTAL_INTAKE_STEPS - 1; // 3: Review

export default function NewJobPage() {
  const t = useTranslations("intake");
  const tRoot = useTranslations();
  const router = useRouter();

  const draft = useIntakeStore((s) => s.draft);
  const setStep = useIntakeStore((s) => s.setStep);
  const clearDraft = useIntakeStore((s) => s.clearDraft);
  const isDraftRestored = useIntakeStore((s) => s.isDraftRestored);
  const dismissRestoredBanner = useIntakeStore((s) => s.dismissRestoredBanner);

  const [stepErrors, setStepErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState<string | null>(null);

  const createJobMutation = useCreateJob();

  const currentStep = Math.max(0, Math.min(REVIEW_STEP, draft.step));

  const collectZodErrors = (zodError: ZodError, target: Record<string, string>) => {
    zodError.errors.forEach((err) => {
      const rawPath = err.path.map(String);
      const normalizedPath =
        rawPath[0] === "customer" || rawPath[0] === "device" ? rawPath.slice(1) : rawPath;
      const field = normalizedPath.join(".");
      const key = err.message.replace(/^errors\.intake\./, "errors.");
      try {
        target[field] = t(key as Parameters<typeof t>[0]);
      } catch {
        target[field] = err.message;
      }
    });
  };

  const resolveInvalidElement = (fieldKey: string): HTMLElement | null => {
    if (fieldKey === "name") {
      return (
        document.getElementById("intake-customer-name") ??
        document.getElementById("intake-customer-search")
      );
    }
    if (fieldKey === "phone") {
      return (
        document.getElementById("intake-customer-phone") ??
        document.getElementById("intake-customer-search")
      );
    }
    if (fieldKey === "visitAddress") return document.getElementById("visit-address");
    if (fieldKey === "visitDate") return document.getElementById("visit-date");
    if (fieldKey === "visitNotes") return document.getElementById("visit-notes");
    if (fieldKey === "visitFeePaise") return document.getElementById("visit-fee");
    if (fieldKey === "category") return document.getElementById("intake-device-category");
    if (fieldKey === "brandId") {
      return (
        document.getElementById("intake-device-brand-input") ??
        document.getElementById("intake-device-brand")
      );
    }
    if (fieldKey === "model") return document.getElementById("intake-device-model");
    if (fieldKey.startsWith("identifiers.")) {
      const idx = Number(fieldKey.split(".")[1]);
      const identType = Number.isInteger(idx) ? draft.device.identifiers[idx]?.type : undefined;
      if (identType === "imei2") return document.getElementById("intake-imei-2");
      if (identType === "serial") return document.getElementById("intake-serial");
      return (
        document.getElementById("intake-imei-1") ??
        document.getElementById("intake-imei-2") ??
        document.getElementById("intake-serial")
      );
    }
    if (fieldKey === "faultDescription") return document.getElementById("intake-fault-description");
    if (fieldKey === "lockValue") return document.getElementById("intake-lock-value");
    if (fieldKey === "estimatePaise") return document.getElementById("intake-estimate-cost");
    if (fieldKey === "expectedDate") return document.getElementById("intake-expected-date");
    return null;
  };

  const focusFirstInvalidField = (errors: Record<string, string>) => {
    const orderedKeys = [
      "name",
      "phone",
      "visitAddress",
      "visitDate",
      "visitNotes",
      "visitFeePaise",
      "category",
      "brandId",
      "model",
      ...Object.keys(errors).filter((k) => k.startsWith("identifiers.")),
      "faultDescription",
      "lockValue",
      "estimatePaise",
      "expectedDate",
    ];
    requestAnimationFrame(() => {
      for (const key of orderedKeys) {
        if (!errors[key]) continue;
        const el = resolveInvalidElement(key);
        if (el) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.focus({ preventScroll: true });
          return;
        }
      }
    });
  };

  const focusSection = (sectionId: string, preferredTargetId?: string) => {
    requestAnimationFrame(() => {
      const section = document.getElementById(sectionId);
      const preferred = preferredTargetId ? document.getElementById(preferredTargetId) : null;
      const focusTarget =
        preferred ??
        section?.querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ) ??
        section;
      (section ?? focusTarget)?.scrollIntoView({ behavior: "smooth", block: "start" });
      focusTarget?.focus({ preventScroll: true });
    });
  };

  const getStep1Payload = () => ({
    customer: draft.customer,
    device: draft.device,
    serviceMode: draft.serviceMode,
    visitAddress: draft.visitAddress,
    visitDate: draft.visitDate,
    visitSlot: draft.visitSlot,
    visitNotes: draft.visitNotes,
    visitFeePaise: draft.visitFeePaise,
  });

  const getStep2Payload = () => ({
    faultDescription: draft.faultDescription,
    lockType: draft.lockType,
    lockValue: draft.lockValue,
    internalNote: draft.internalNote,
    conditionTags: draft.conditionTags,
    deviceCondition: draft.deviceCondition,
    accessories: draft.accessories,
  });

  const getStep3Payload = () => ({
    estimatePaise: draft.estimatePaise,
    expectedDate: draft.expectedDate,
    advancePaise: draft.advancePaise,
    advanceMode: draft.advanceMode,
    assignedToId: draft.assignedToId,
    priority: draft.priority,
  });

  const validateCurrentStep = (): boolean => {
    setStepErrors({});
    const schemaByStep = [step1Schema, step2Schema, step3Schema] as const;
    const payloadByStep = [getStep1Payload, getStep2Payload, getStep3Payload] as const;

    if (currentStep >= FORM_STEPS) return true;

    const result = schemaByStep[currentStep].safeParse(payloadByStep[currentStep]());
    if (!result.success) {
      const errMap: Record<string, string> = {};
      collectZodErrors(result.error, errMap);
      setStepErrors(errMap);
      focusFirstInvalidField(errMap);
      return false;
    }

    return true;
  };

  const handleNext = () => {
    if (validateCurrentStep()) {
      setStep(currentStep + 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const handleSkip = () => {
    setStepErrors({});
    setStep(REVIEW_STEP);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleBack = () => {
    setStepErrors({});
    if (currentStep > 0) {
      setStep(currentStep - 1);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      router.back();
    }
  };

  const handleSubmit = async () => {
    const step1Res = step1Schema.safeParse(getStep1Payload());
    const step2Res = step2Schema.safeParse(getStep2Payload());

    if (!step1Res.success || !step2Res.success) {
      const errMap: Record<string, string> = {};
      if (!step1Res.success) {
        collectZodErrors(step1Res.error, errMap);
        setStep(0);
      } else if (!step2Res.success) {
        collectZodErrors(step2Res.error, errMap);
        setStep(1);
      }
      setStepErrors(errMap);
      toast.error(t("incompleteRequiredFields"));
      focusFirstInvalidField(errMap);
      return;
    }

    setIsSubmitting(true);
    setPhotoUploadProgress(null);

    try {
      const payload: JobCreatePayload = {
        fault_description: draft.faultDescription.trim(),
        condition_tags: draft.conditionTags || [],
        device_condition: draft.deviceCondition || "",
        accessories: draft.accessories || [],
        lock_type: draft.lockType,
        lock_value: draft.lockValue || "",
        estimate_paise: draft.estimatePaise || 0,
        advance_paise: draft.advancePaise > 0 ? draft.advancePaise : undefined,
        advance_mode: draft.advancePaise > 0 ? draft.advanceMode : undefined,
        advance_reference: draft.advancePaise > 0 ? draft.advanceReference?.trim() : undefined,
        expected_date: draft.expectedDate || null,
        assigned_to_id: draft.assignedToId || null,
        internal_note: draft.internalNote || "",
        priority: draft.priority || "normal",
        kind: "full",
        service_mode: draft.serviceMode,
        ...(draft.serviceMode !== "walk_in"
          ? {
              visit_address: draft.visitAddress.trim(),
              visit_date: draft.visitDate,
              visit_slot: draft.visitSlot || "",
              visit_notes: draft.visitNotes.trim(),
              ...(draft.visitFeePaise > 0
                ? {
                    visit_fee_paise: draft.visitFeePaise,
                    visit_fee_label: t("visit.defaultFeeLabel"),
                  }
                : {}),
            }
          : {}),
      };

      if (draft.customer.id) {
        payload.customer_id = draft.customer.id;
      } else {
        payload.new_customer = {
          name: draft.customer.name.trim(),
          phone: draft.customer.phone.trim(),
          ...(draft.customer.address?.trim() ? { address: draft.customer.address.trim() } : {}),
        };
      }

      if (draft.device.id) {
        payload.device_id = draft.device.id;
      } else {
        payload.new_device = {
          category: draft.device.category,
          brand_id: draft.device.brandId || undefined,
          brand_text:
            !draft.device.brandId && draft.device.brandText?.trim()
              ? draft.device.brandText.trim()
              : undefined,
          model: draft.device.model.trim(),
          color: draft.device.color?.trim() || undefined,
          identifiers: (draft.device.identifiers || [])
            .filter((i) => i.value && i.value.trim().length > 0)
            .map((i) => ({
              type: i.type,
              value: i.type === "serial" ? i.value.trim().toUpperCase() : i.value.trim(),
              captured_via: i.capturedVia || "manual",
              confirm_invalid: i.confirmInvalid ?? false,
            })),
        };
      }

      // Submit job creation with exact draft idempotency key
      const createdJob = await createJobMutation.mutateAsync({
        body: payload,
        idempotencyKey: draft.idempotencyKey,
      });

      // Sequential photo uploads if blobs exist
      const photosToUpload = (draft.photos || []).filter((p) => p.blob);
      if (photosToUpload.length > 0) {
        setPhotoUploadProgress(t("uploadingPhotosProgress", { count: photosToUpload.length }));
        let uploadFailures = 0;

        for (let i = 0; i < photosToUpload.length; i++) {
          const photo = photosToUpload[i];
          try {
            if (photo.blob) {
              await uploadJobPhotoDirect(createdJob.id, {
                blob: photo.blob,
                kind: photo.kind,
                caption: photo.caption,
              });
            }
          } catch {
            uploadFailures++;
          }
        }

        if (uploadFailures > 0) {
          toast.warning(t("photoUploadPartialWarning", { failed: uploadFailures }));
        }
      }

      toast.success(t("jobCreatedSuccess", { jobNo: createdJob.job_no }));
      clearDraft();
      router.push(`/jobs/detail/?id=${createdJob.id}`);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        const msg = errorMessage(tRoot, err);
        const mappedErrors: Record<string, string> = {};
        const fieldAlias: Record<string, string> = {
          visit_address: "visitAddress",
          visit_date: "visitDate",
          visit_slot: "visitSlot",
          visit_notes: "visitNotes",
          visit_fee_paise: "visitFeePaise",
        };
        let hasStep1Error = err.code.startsWith("job.visit_");
        let hasStep2Error = false;
        for (const [k, v] of Object.entries(err.fields || {})) {
          const fieldMsg =
            err.code !== "validation.failed" && tRoot.has(`errors.${err.code}`)
              ? msg
              : v[0] || msg;
          mappedErrors[k] = fieldMsg;
          if (fieldAlias[k]) {
            mappedErrors[fieldAlias[k]] = fieldMsg;
            hasStep1Error = true;
          }
          if (
            k === "category" ||
            k === "model" ||
            k === "name" ||
            k === "phone" ||
            k.startsWith("identifiers")
          ) {
            hasStep1Error = true;
          }
          if (k === "fault_description" || k === "lock_value") {
            if (k === "fault_description") mappedErrors.faultDescription = fieldMsg;
            if (k === "lock_value") mappedErrors.lockValue = fieldMsg;
            hasStep2Error = true;
          }
        }
        if (err.code === "job.visit_address_required" && !mappedErrors.visitAddress) {
          mappedErrors.visitAddress = msg;
        }
        if (
          (err.code === "job.visit_date_required" || err.code === "job.visit_date_past") &&
          !mappedErrors.visitDate
        ) {
          mappedErrors.visitDate = msg;
        }
        if (Object.keys(mappedErrors).length > 0) {
          setStepErrors(mappedErrors);
          if (hasStep1Error) {
            setStep(0);
            focusFirstInvalidField(mappedErrors);
          } else if (hasStep2Error) {
            setStep(1);
            focusFirstInvalidField(mappedErrors);
          }
        }
        toast.error(msg);
      } else {
        const message = err instanceof Error ? err.message : t("jobCreateFailed");
        toast.error(message);
      }
    } finally {
      setIsSubmitting(false);
      setPhotoUploadProgress(null);
    }
  };

  const stepTitles = [
    t("steps.customerDevice"),
    t("steps.problemCondition"),
    t("steps.estimateAssignment"),
    t("steps.review"),
  ];

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-white dark:bg-neutral-950 pb-44">
      {/* Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-b border-neutral-200 dark:border-neutral-800 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleBack}
              aria-label={t("back") || "Back"}
              className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div>
              <h1 className="text-base font-bold text-neutral-900 dark:text-neutral-100 leading-tight">
                {t("newJobSheetTitle")}
              </h1>
              <p className="text-[11px] font-medium text-neutral-600 dark:text-neutral-400">
                {currentStep < FORM_STEPS
                  ? t("stepIndicator", { step: currentStep + 1, total: FORM_STEPS })
                  : t("reviewStepLabel")}
                :{" "}
                <span className="text-neutral-800 dark:text-neutral-200 font-semibold">
                  {stepTitles[currentStep]}
                </span>
              </p>
            </div>
          </div>

          {/* Reset / Discard Action */}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={clearDraft}
            className="h-8 px-2.5 text-xs text-neutral-600 dark:text-neutral-300 hover:text-red-600 font-medium"
          >
            <RotateCcw className="w-3.5 h-3.5 mr-1" />
            {t("reset")}
          </Button>
        </div>

        {/* 3 Steps + Review Progress Line */}
        <div className="grid grid-cols-4 gap-1.5 mt-3">
          {Array.from({ length: TOTAL_INTAKE_STEPS }).map((_, idx) => (
            <div
              key={idx}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                idx < currentStep
                  ? "bg-sky-500"
                  : idx === currentStep
                  ? "bg-sky-500 ring-2 ring-sky-500/20"
                  : "bg-neutral-100 dark:bg-neutral-800"
              }`}
            />
          ))}
        </div>
      </header>

      {/* Restored Draft Banner */}
      {isDraftRestored && (
        <div className="mx-4 mt-3 p-3 bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800 rounded-2xl flex items-center justify-between text-xs text-sky-900 dark:text-sky-200 animate-in fade-in duration-300">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-sky-600 shrink-0" />
            <span>{t("draftRestoredNotice")}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={clearDraft}
              className="text-xs font-semibold text-red-600 dark:text-red-400 underline hover:no-underline"
            >
              {t("discardDraft")}
            </button>
            <button
              type="button"
              onClick={dismissRestoredBanner}
              aria-label={t("dismiss") || "Dismiss"}
              className="w-5 h-5 rounded-full hover:bg-sky-100 dark:hover:bg-sky-900 flex items-center justify-center text-sky-700"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Step Content Container */}
      <main className="flex-1 px-4 pt-5 max-w-lg mx-auto w-full">
        {currentStep === 0 && (
          <div className="space-y-6">
            <section id="intake-section-customer" className="space-y-3">
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t("stepCustomerTitle")}
              </h2>
              <IntakeStepCustomer
                embedded
                errors={stepErrors}
                onNext={() => focusSection("intake-section-device")}
              />
            </section>

            <section
              id="intake-section-device"
              tabIndex={-1}
              className="pt-6 border-t border-neutral-200 dark:border-neutral-800 space-y-3 outline-none"
            >
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t("stepDeviceTitle")}
              </h2>
              <IntakeStepDevice
                embedded
                errors={stepErrors}
                onNext={handleNext}
              />
            </section>
          </div>
        )}

        {currentStep === 1 && (
          <div className="space-y-6">
            <section id="intake-section-problem" className="space-y-3">
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t("stepProblemTitle")}
              </h2>
              <IntakeStepProblem
                embedded
                errors={stepErrors}
                onNext={() =>
                  focusSection("intake-section-condition", "intake-device-condition-notes")
                }
              />
            </section>

            <section
              id="intake-section-condition"
              tabIndex={-1}
              className="pt-6 border-t border-neutral-200 dark:border-neutral-800 space-y-3 outline-none"
            >
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t("stepConditionTitle")}
              </h2>
              <IntakeStepCondition embedded />
            </section>

            <section
              id="intake-section-accessories"
              className="pt-6 border-t border-neutral-200 dark:border-neutral-800 space-y-3"
            >
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t("stepAccessoriesTitle")}
              </h2>
              <IntakeStepAccessories embedded />
            </section>
          </div>
        )}

        {currentStep === 2 && (
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800">
              <p className="text-xs text-neutral-600 dark:text-neutral-400">
                {t("optionalStepNotice")}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleSkip}
                className="h-9 px-3 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800 bg-white dark:bg-neutral-950 shrink-0"
              >
                {t("skipToReview")}
              </Button>
            </div>

            <section id="intake-section-estimate" className="space-y-3">
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t("stepEstimateTitle")}
              </h2>
              <IntakeStepEstimate
                embedded
                errors={stepErrors}
                onNext={() => focusSection("intake-assignment-section")}
              />
            </section>

            <section
              id="intake-section-assignment"
              className="pt-6 border-t border-neutral-200 dark:border-neutral-800 space-y-3"
            >
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                {t("stepAssignmentTitle")}
              </h2>
              <IntakeStepAssignment embedded />
            </section>
          </div>
        )}

        {currentStep === REVIEW_STEP && <IntakeStepConfirmation />}
      </main>

      {/* Sticky Bottom Actions Bar */}
      <footer className="fixed bottom-0 left-0 right-0 z-50 bg-white/95 dark:bg-neutral-950/95 backdrop-blur-md border-t border-neutral-200 dark:border-neutral-800 p-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))]">
        <div className="max-w-lg mx-auto flex items-center gap-3">
          {currentStep > 0 && (
            <Button
              type="button"
              variant="outline"
              onClick={handleBack}
              className="h-12 min-h-[48px] px-5 rounded-2xl text-sm font-semibold border-neutral-200 dark:border-neutral-800"
            >
              {t("back")}
            </Button>
          )}

          {currentStep < REVIEW_STEP ? (
            <Button
              type="button"
              onClick={handleNext}
              className="flex-1 h-12 min-h-[48px] rounded-2xl text-sm font-bold bg-sky-700 hover:bg-sky-800 text-white shadow-lg shadow-sky-700/20 active:scale-[0.98] transition-all"
            >
              {currentStep === FORM_STEPS - 1 ? t("review") : t("next")}
              <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          ) : (
            <Button
              type="button"
              disabled={isSubmitting}
              onClick={handleSubmit}
              className="flex-1 h-12 min-h-[48px] rounded-2xl text-sm font-bold bg-sky-700 hover:bg-sky-800 text-white shadow-lg shadow-sky-700/25 active:scale-[0.98] transition-all"
            >
              {isSubmitting ? (
                <div className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{photoUploadProgress || t("creatingJobSheet")}</span>
                </div>
              ) : (
                <span>{t("createJobSheetSubmit")}</span>
              )}
            </Button>
          )}
        </div>
      </footer>
    </div>
  );
}
