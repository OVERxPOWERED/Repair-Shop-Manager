"use client";

import React, { useState } from "react";
import { Barcode, Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { scanBarcode } from "@/native/barcode";
import { NativeUnavailableError } from "@/native/platform";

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
  const [scanning, setScanning] = useState(false);

  const handleClick = async () => {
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

  return (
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
  );
}
