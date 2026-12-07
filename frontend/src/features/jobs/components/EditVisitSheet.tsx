"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api/client";
import { errorMessage } from "@/lib/api/errors";
import { useUpdateJob, type Job, type ServiceMode, type VisitSlot } from "../api";
import { editVisitSchema } from "../intake-schema";
import { VisitFields } from "./VisitFields";

export interface EditVisitSheetProps {
  job: Job;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onJobRefresh?: () => void;
}

export function EditVisitSheet({
  job,
  open,
  onOpenChange,
  onJobRefresh,
}: EditVisitSheetProps) {
  const t = useTranslations("jobs");
  const tIntake = useTranslations("intake");
  const tCommon = useTranslations("common");
  const tRoot = useTranslations();
  const updateMutation = useUpdateJob();

  const [serviceMode, setServiceMode] = useState<ServiceMode>(job.service_mode || "walk_in");
  const [visitAddress, setVisitAddress] = useState(job.visit_address || "");
  const [visitDate, setVisitDate] = useState<string | null>(job.visit_date || null);
  const [visitSlot, setVisitSlot] = useState<VisitSlot>(job.visit_slot || "");
  const [visitNotes, setVisitNotes] = useState(job.visit_notes || "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (open) {
      setServiceMode(job.service_mode || "walk_in");
      setVisitAddress(job.visit_address || "");
      setVisitDate(job.visit_date || null);
      setVisitSlot(job.visit_slot || "");
      setVisitNotes(job.visit_notes || "");
      setFieldErrors({});
    }
  }, [open, job]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFieldErrors({});

    const parsed = editVisitSchema.safeParse({
      serviceMode,
      visitAddress,
      visitDate,
      visitSlot,
      visitNotes,
      visitFeePaise: 0,
    });

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.errors) {
        const field = issue.path.join(".");
        const key = issue.message.replace(/^errors\.intake\./, "errors.");
        try {
          nextErrors[field] = tIntake(key as any);
        } catch {
          nextErrors[field] = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    try {
      await updateMutation.mutateAsync({
        jobId: job.id,
        body:
          serviceMode === "walk_in"
            ? { service_mode: "walk_in" }
            : {
                service_mode: serviceMode,
                visit_address: visitAddress.trim(),
                visit_date: visitDate,
                visit_slot: visitSlot || "",
                visit_notes: visitNotes.trim(),
              },
        expectedVersion: job.version,
      });

      toast.success(t("detail.jobUpdatedSuccess"));
      onOpenChange(false);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.status === 409 && err.code === "concurrency.version_mismatch") {
          toast.error(t("detail.conflictWarning"));
          onOpenChange(false);
          onJobRefresh?.();
          return;
        }
        const msg = errorMessage(tRoot, err);
        const srvErrors: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fields || {})) {
          srvErrors[k] =
            err.code !== "validation.failed" && tRoot.has(`errors.${err.code}`)
              ? msg
              : v[0] || msg;
        }
        if (err.code === "job.visit_address_required" && !srvErrors.visit_address) {
          srvErrors.visit_address = msg;
        }
        if (
          (err.code === "job.visit_date_required" || err.code === "job.visit_date_past") &&
          !srvErrors.visit_date
        ) {
          srvErrors.visit_date = msg;
        }
        if (Object.keys(srvErrors).length > 0) {
          setFieldErrors(srvErrors);
        }
        toast.error(msg);
        return;
      }
      const msg = err instanceof Error ? err.message : tCommon("errors.generic");
      toast.error(msg);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-3xl max-h-[90vh] overflow-y-auto p-6 sm:max-w-lg mx-auto">
        <SheetHeader className="mb-4">
          <SheetTitle className="text-base font-bold">
            {t("visit.editSheetTitle")}
          </SheetTitle>
        </SheetHeader>

        <form onSubmit={handleSave} className="space-y-4">
          <VisitFields
            serviceMode={serviceMode}
            visitAddress={visitAddress}
            visitDate={visitDate}
            visitSlot={visitSlot}
            visitNotes={visitNotes}
            showFee={false}
            allowPastDate={true}
            onServiceModeChange={setServiceMode}
            onVisitAddressChange={setVisitAddress}
            onVisitDateChange={setVisitDate}
            onVisitSlotChange={setVisitSlot}
            onVisitNotesChange={setVisitNotes}
            errors={fieldErrors}
          />

          <div className="pt-2 flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1 rounded-xl h-10 text-xs"
            >
              {tCommon("cancel")}
            </Button>
            <Button
              type="submit"
              disabled={updateMutation.isPending}
              className="flex-1 rounded-xl h-10 text-xs font-bold bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"
            >
              {updateMutation.isPending ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" />
                  <span>{t("detail.saving")}</span>
                </>
              ) : (
                <span>{t("detail.saveChanges")}</span>
              )}
            </Button>
          </div>
        </form>
      </SheetContent>
    </Sheet>
  );
}
