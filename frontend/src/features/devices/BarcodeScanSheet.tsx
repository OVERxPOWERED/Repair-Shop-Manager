"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Camera, Image as ImageIcon } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";

export interface BarcodeScanSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelectCamera: () => void;
  onSelectGallery: () => void;
}

export function BarcodeScanSheet({
  open,
  onOpenChange,
  onSelectCamera,
  onSelectGallery,
}: BarcodeScanSheetProps) {
  const t = useTranslations("devices.imeiCapture");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="rounded-t-3xl px-5 py-6 sm:max-w-md mx-auto"
      >
        <SheetHeader className="text-left space-y-1 mb-4">
          <SheetTitle className="text-base font-bold tracking-tight">
            {t("scanSheetTitle")}
          </SheetTitle>
          <SheetDescription className="text-xs text-muted-foreground">
            {t("scanSheetDesc")}
          </SheetDescription>
        </SheetHeader>

        <div className="space-y-2.5 pb-2">
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onSelectCamera();
            }}
            className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl border border-neutral-200 bg-white hover:bg-neutral-50 active:scale-[0.99] transition-all text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-neutral-950 text-white flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-neutral-950">{t("scanWithCamera")}</p>
              <p className="text-xs text-neutral-500 mt-0.5">{t("scanWithCameraDesc")}</p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onSelectGallery();
            }}
            className="w-full flex items-center gap-3.5 p-3.5 rounded-2xl border border-neutral-200 bg-white hover:bg-neutral-50 active:scale-[0.99] transition-all text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center shrink-0">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-neutral-950">{t("chooseFromGallery")}</p>
              <p className="text-xs text-neutral-500 mt-0.5">{t("chooseFromGalleryDesc")}</p>
            </div>
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
