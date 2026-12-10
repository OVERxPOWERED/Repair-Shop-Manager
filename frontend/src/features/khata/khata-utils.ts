import { intlLocale, type Locale } from "@/i18n/config";
import { formatPaise } from "@/lib/format/money";

const TZ = "Asia/Kolkata";

/**
 * Formats integer paise in Indian number system (₹1,23,456).
 * Omits ".00" when whole rupees; keeps 2 decimals when fractional paise exist.
 */
export function formatKhataPaise(paise: number): string {
  const formatted = formatPaise(paise);
  return formatted.endsWith(".00") ? formatted.slice(0, -3) : formatted;
}

/** Step a YYYY-MM-DD date string by deltaDays using UTC calendar arithmetic. */
export function stepDayYmd(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

/** Step a YYYY-MM-DD date string by deltaMonths, returning the 1st of that month (YYYY-MM-01). */
export function stepMonthYmd(ymd: string, deltaMonths: number): string {
  const [y, m] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return dt.toISOString().slice(0, 10);
}

export function canStepNextDay(ymd: string, todayYmd: string): boolean {
  return ymd < todayYmd;
}

export function canStepNextMonth(ymd: string, todayYmd: string): boolean {
  return ymd.slice(0, 7) < todayYmd.slice(0, 7);
}

export function formatDayLabel(ymd: string, locale: Locale): string {
  const d = new Date(`${ymd}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return ymd;
  return new Intl.DateTimeFormat(intlLocale[locale], {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: TZ,
  }).format(d);
}

export function formatMonthLabel(ymd: string, locale: Locale): string {
  const d = new Date(`${ymd.slice(0, 7)}-15T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return ymd.slice(0, 7);
  return new Intl.DateTimeFormat(intlLocale[locale], {
    month: "long",
    year: "numeric",
    timeZone: TZ,
  }).format(d);
}

export function formatShortDay(ymd: string, locale: Locale): string {
  const d = new Date(`${ymd}T12:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return ymd;
  return new Intl.DateTimeFormat(intlLocale[locale], {
    day: "numeric",
    month: "short",
    timeZone: TZ,
  }).format(d);
}
