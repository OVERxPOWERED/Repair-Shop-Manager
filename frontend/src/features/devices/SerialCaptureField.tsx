"use client";

import React, { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Barcode, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { isNative } from "@/native/platform";
import { scanBarcode, scanBarcodeFromImage } from "@/native/barcode";
import { BarcodeScanSheet } from "./BarcodeScanSheet";

export interface SerialCaptureFieldProps {
  id?: string;
  label?: string;
  value: string;
  capturedVia?: "manual" | "barcode" | "ocr";
  onChange: (value: string, capturedVia: "manual" | "barcode") => void;
  placeholder?: string;
  error?: string;
  disabled?: boolean;
  className?: string;
  enterKeyHint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}

const MAX_SERIAL_LENGTH = 40;

export function SerialCaptureField({
  id = "serial-input",
  label,
  value,
  capturedVia = "manual",
  onChange,
  placeholder,
  error,
  disabled = false,
  className = "",
  enterKeyHint,
  onKeyDown,
}: SerialCaptureFieldProps) {
  const t = useTranslations("devices");
  const [mounted, setMounted] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [scanSheetOpen, setScanSheetOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const upper = e.target.value.toUpperCase().slice(0, MAX_SERIAL_LENGTH);
    onChange(upper, "manual");
  };

  const handleBlur = () => {
    const trimmed = value.trim();
    if (trimmed !== value) {
      onChange(trimmed, capturedVia === "barcode" ? "barcode" : "manual");
    }
  };

  const handleScanBarcodeCamera = async () => {
    try {
      setIsScanning(true);
      const text = await scanBarcode();
      if (!text) return;
      const normalized = text.trim().toUpperCase().slice(0, MAX_SERIAL_LENGTH);
      if (!normalized) return;
      onChange(normalized, "barcode");
      toast.success(t("imeiCapture.sourceBarcode"));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      toast.error(msg);
    } finally {
      setIsScanning(false);
    }
  };

  const handleScanBarcodeGallery = async () => {
    try {
      setIsScanning(true);
      const res = await scanBarcodeFromImage("gallery");
      if (!res) return;
      const normalized = (res.barcode ?? "").trim().toUpperCase().slice(0, MAX_SERIAL_LENGTH);
      if (!normalized) {
        toast.error(t("imeiCapture.noBarcodeFound"));
        return;
      }
      onChange(normalized, "barcode");
      toast.success(t("imeiCapture.sourceBarcode"));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes("cancel")) {
        toast.error(msg);
      }
    } finally {
      setIsScanning(false);
    }
  };

  const showNativeActions = mounted && isNative();

  return (
    <div className={`space-y-1.5 ${className}`}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {label && (
            <label
              htmlFor={id}
              className="text-xs font-semibold text-neutral-700 dark:text-neutral-300"
            >
              {label}
            </label>
          )}

          {value.length > 0 && (
            <Badge
              variant="secondary"
              className="text-[10px] px-1.5 py-0 font-medium capitalize"
            >
              {capturedVia === "barcode"
                ? t("imeiCapture.sourceBarcode")
                : t("imeiCapture.sourceManual")}
            </Badge>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="text"
          maxLength={MAX_SERIAL_LENGTH}
          placeholder={placeholder || t("serialNumberPlaceholder")}
          value={value}
          onChange={handleTextChange}
          onBlur={handleBlur}
          disabled={disabled}
          enterKeyHint={enterKeyHint}
          onKeyDown={onKeyDown}
          className={`h-11 text-sm font-mono uppercase tracking-wider rounded-xl ${
            error ? "border-red-500" : ""
          }`}
        />

        {showNativeActions && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || isScanning}
            onClick={() => setScanSheetOpen(true)}
            className="h-11 px-3 rounded-xl border-neutral-200 dark:border-neutral-800 flex items-center gap-1.5 text-xs font-semibold shrink-0"
            title={t("imeiCapture.scanBtn")}
          >
            {isScanning ? (
              <Loader2 className="w-4 h-4 animate-spin text-sky-600" />
            ) : (
              <Barcode className="w-4 h-4 text-neutral-700 dark:text-neutral-300" />
            )}
            <span className="hidden sm:inline">{t("imeiCapture.scanBtn")}</span>
          </Button>
        )}
      </div>

      {error && <p className="text-xs text-red-500 font-medium mt-1">{error}</p>}

      <BarcodeScanSheet
        open={scanSheetOpen}
        onOpenChange={setScanSheetOpen}
        onSelectCamera={handleScanBarcodeCamera}
        onSelectGallery={handleScanBarcodeGallery}
      />
    </div>
  );
}
