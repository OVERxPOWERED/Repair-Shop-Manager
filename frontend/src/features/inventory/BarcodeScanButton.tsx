"use client";

import React, { useState } from "react";
import { Barcode, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { scanBarcode, scanBarcodeFromImage } from "@/native/barcode";
import { isNative, NativeUnavailableError } from "@/native/platform";
import { BarcodeScanSheet } from "@/features/devices/BarcodeScanSheet";

export interface BarcodeScanButtonProps {
  onScan: (value: string) => void | Promise<void>;
  disabled?: boolean;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "icon";
}

export function BarcodeScanButton({
  onScan,
  disabled = false,
  label,
  className = "",
  size = "default",
}: BarcodeScanButtonProps) {
  const t = useTranslations("inventory");
  const tImei = useTranslations("devices.imeiCapture");
  const [scanning, setScanning] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const handleClick = () => {
    if (!isNative()) {
      toast.info(t("scannerWebHint"));
      return;
    }
    setSheetOpen(true);
  };

  const runCameraScan = async () => {
    try {
      setScanning(true);
      const code = await scanBarcode();
      if (!code) return;
      const trimmed = code.trim();
      if (!trimmed) return;
      await onScan(trimmed);
    } catch (err: unknown) {
      if (err instanceof NativeUnavailableError) {
        toast.info(t("scannerWebHint"));
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        toast.error(msg);
      }
    } finally {
      setScanning(false);
    }
  };

  const runGalleryScan = async () => {
    try {
      setScanning(true);
      const res = await scanBarcodeFromImage("gallery");
      if (!res) return;
      const trimmed = (res.barcode ?? "").trim();
      if (!trimmed) {
        toast.error(tImei("noBarcodeFound"));
        return;
      }
      await onScan(trimmed);
    } catch (err: unknown) {
      if (err instanceof NativeUnavailableError) {
        toast.info(t("scannerWebHint"));
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.toLowerCase().includes("cancel")) {
          toast.error(msg);
        }
      }
    } finally {
      setScanning(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size={size}
        disabled={disabled || scanning}
        onClick={handleClick}
        aria-label={label || t("scanBarcode")}
        title={label || t("scanBarcode")}
        className={`shrink-0 ${className}`}
      >
        {scanning ? (
          <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
        ) : (
          <Barcode className="w-4 h-4 text-neutral-700" />
        )}
        {label ? <span className="ml-1.5 text-xs font-semibold">{label}</span> : null}
      </Button>

      <BarcodeScanSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        onSelectCamera={runCameraScan}
        onSelectGallery={runGalleryScan}
      />
    </>
  );
}
