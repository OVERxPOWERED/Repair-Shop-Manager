"use client";

import React from "react";
import { locales, localeLabels, type Locale } from "@/i18n/config";
import { useLocaleStore } from "@/i18n/store";

interface LanguageSwitcherProps {
  onLocaleChange?: (locale: Locale) => void;
  className?: string;
  variant?: "compact" | "cards";
}

export function LanguageSwitcher({
  onLocaleChange,
  className = "",
  variant = "compact",
}: LanguageSwitcherProps) {
  const currentLocale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);

  const handleSelect = (locale: Locale) => {
    setLocale(locale);
    onLocaleChange?.(locale);
  };

  if (variant === "compact") {
    return (
      <div
        role="group"
        aria-label="Language"
        className={`inline-flex items-center rounded-full border border-neutral-200 bg-neutral-100/80 p-0.5 ${className}`}
      >
        {locales.map((loc) => {
          const isSelected = currentLocale === loc;
          return (
            <button
              key={loc}
              type="button"
              aria-pressed={isSelected}
              onClick={() => handleSelect(loc)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold transition-all ${
                isSelected
                  ? "bg-neutral-950 text-white shadow-sm"
                  : "text-neutral-700 hover:text-neutral-950"
              }`}
            >
              {localeLabels[loc]}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={`space-y-3 ${className}`}>
      {locales.map((loc) => {
        const isSelected = currentLocale === loc;
        return (
          <button
            key={loc}
            type="button"
            onClick={() => handleSelect(loc)}
            className={`flex w-full items-center justify-between rounded-2xl border p-4 text-left transition-all ${
              isSelected
                ? "border-neutral-950 bg-neutral-950 text-white shadow-sm"
                : "border-neutral-200 bg-white text-neutral-900 hover:bg-neutral-50"
            }`}
          >
            <div className="flex flex-col">
              <span className="text-base font-semibold">{localeLabels[loc]}</span>
              <span
                className={`text-xs ${
                  isSelected ? "text-neutral-300" : "text-neutral-600 font-medium"
                }`}
              >
                {loc === "en" && "English (India)"}
                {loc === "hi" && "हिन्दी भाषा"}
                {loc === "hi-Latn" && "Hinglish (Hindi in Roman script)"}
              </span>
            </div>
            <div
              className={`flex h-6 w-6 items-center justify-center rounded-full border ${
                isSelected
                  ? "border-white bg-white text-neutral-950"
                  : "border-neutral-300 bg-white"
              }`}
            >
              {isSelected && <div className="h-2.5 w-2.5 rounded-full bg-neutral-950" />}
            </div>
          </button>
        );
      })}
    </div>
  );
}
