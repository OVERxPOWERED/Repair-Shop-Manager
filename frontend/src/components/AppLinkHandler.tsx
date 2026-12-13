"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { onAppUrlOpen } from "@/native/app";
import {
  extractJoinCodeFromUrl,
  storePendingJoinCode,
} from "@/features/staff/inviteLink";
import { useAuthStore } from "@/lib/auth/store";

/**
 * Listens for Android App Links / deep links via Capacitor and routes signed-in
 * users to `/onboarding/choice/?code=...` (or persists the code across auth).
 */
export function AppLinkHandler() {
  const router = useRouter();
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const [queuedCode, setQueuedCode] = useState<string | null>(null);

  useEffect(() => {
    return onAppUrlOpen((url) => {
      const code = extractJoinCodeFromUrl(url);
      if (code) {
        storePendingJoinCode(code);
        setQueuedCode(code);
      }
    });
  }, []);

  useEffect(() => {
    if (!queuedCode) return;
    if (status !== "signedIn") return;
    if (!user?.name || user.name.trim().length < 2) return;

    const code = queuedCode;
    setQueuedCode(null);
    router.push(`/onboarding/choice/?code=${encodeURIComponent(code)}`);
  }, [queuedCode, status, user, router]);

  return null;
}
