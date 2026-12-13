const DEFAULT_APP_WEB_URL = "https://fixpro-web-one.vercel.app";
const PENDING_JOIN_CODE_KEY = "fixpro.pending_join_code";

export function getAppWebUrl(): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const base =
    configured && /^https?:\/\//i.test(configured) ? configured : DEFAULT_APP_WEB_URL;
  return base.replace(/\/+$/, "");
}

export function normalizeJoinCode(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,24}$/.test(cleaned)) return null;
  return cleaned;
}

/**
 * Builds the canonical HTTPS invite/join URL shared in WhatsApp, SMS, and Telegram.
 * When the app is installed (with App Links verified), Android opens FixPro directly;
 * otherwise, it opens the web installation / Play Store fallback URL.
 */
export function buildJoinLink(code?: string | null): string {
  const clean = normalizeJoinCode(code);
  const base = `${getAppWebUrl()}/join/`;
  if (!clean) return base;
  return `${base}?code=${encodeURIComponent(clean)}`;
}

/** Extracts a shop join code from an incoming deep-link or web URL pointing to `/join`. */
export function extractJoinCodeFromUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl, getAppWebUrl());
    const pathname = parsed.pathname.replace(/\/+$/, "");
    if (pathname !== "/join") return null;
    return normalizeJoinCode(parsed.searchParams.get("code"));
  } catch {
    return null;
  }
}

export const PENDING_JOIN_CODE_EVENT = "fixpro:pending-join-code";

export function storePendingJoinCode(code: string): void {
  const clean = normalizeJoinCode(code);
  if (!clean || typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PENDING_JOIN_CODE_KEY, clean);
  } catch {
    // Ignore storage quota or private-mode errors.
  }
  if (typeof CustomEvent !== "undefined") {
    window.dispatchEvent(new CustomEvent(PENDING_JOIN_CODE_EVENT, { detail: clean }));
  }
}

export function getPendingJoinCode(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return normalizeJoinCode(window.localStorage.getItem(PENDING_JOIN_CODE_KEY));
  } catch {
    return null;
  }
}

export function clearPendingJoinCode(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PENDING_JOIN_CODE_KEY);
  } catch {
    // Ignore storage errors.
  }
}
