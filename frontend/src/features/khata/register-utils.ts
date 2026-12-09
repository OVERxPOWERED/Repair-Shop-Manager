import { formatPaise } from "@/lib/format/money";

export const NOTE_DENOMINATIONS = [500, 200, 100, 50, 20, 10] as const;

export type NoteDenomination = (typeof NOTE_DENOMINATIONS)[number];

export type DenominationCounts = {
  "500": number;
  "200": number;
  "100": number;
  "50": number;
  "20": number;
  "10": number;
  coins_paise: number;
};

export function emptyDenominations(): DenominationCounts {
  return {
    "500": 0,
    "200": 0,
    "100": 0,
    "50": 0,
    "20": 0,
    "10": 0,
    coins_paise: 0,
  };
}

function sanitizeNonNegativeInt(val: unknown): number {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) return 0;
  return Math.floor(val);
}

/**
 * Computes total cash in integer paise from note counts and coins_paise.
 * Never uses floating-point arithmetic.
 */
export function computeDenominationSumPaise(counts: Partial<DenominationCounts>): number {
  let totalPaise = 0;
  for (const note of NOTE_DENOMINATIONS) {
    const key = String(note) as `${NoteDenomination}`;
    const qty = sanitizeNonNegativeInt(counts[key]);
    totalPaise += qty * note * 100;
  }
  totalPaise += sanitizeNonNegativeInt(counts.coins_paise);
  return totalPaise;
}

export type DifferenceTone = "exact" | "short" | "excess";

export function getDifferenceTone(differencePaise: number): DifferenceTone {
  if (differencePaise === 0) return "exact";
  return differencePaise < 0 ? "short" : "excess";
}

export function getDifferenceColorClass(differencePaise: number): string {
  const tone = getDifferenceTone(differencePaise);
  if (tone === "exact") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800";
  }
  return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/30 dark:text-amber-300 dark:border-amber-800";
}

export type ExpenseCategoryTranslator = {
  (key: string): string;
  has: (key: string) => boolean;
};

export function expenseCategoryLabel(
  tRoot: ExpenseCategoryTranslator,
  cat: { code: string; name: string; is_system?: boolean } | string,
): string {
  if (typeof cat === "string") {
    if (!cat) return "";
    const key = `expenseCategories.${cat}`;
    try {
      if (tRoot.has(key)) return tRoot(key);
    } catch {
      // ignore
    }
    return cat.replace(/_/g, " ");
  }
  if (cat.is_system !== false) {
    const key = `expenseCategories.${cat.code}`;
    try {
      if (tRoot.has(key)) return tRoot(key);
    } catch {
      // ignore
    }
  }
  return cat.name || cat.code.replace(/_/g, " ");
}

export function formatRegisterCloseShareText(
  session: {
    opened_at: string;
    closed_at: string | null;
    opening_cash_paise: number;
    expected_cash_paise: number;
    expected_upi_paise: number;
    expected_card_paise: number;
    expected_bank_paise: number;
    counted_cash_paise: number | null;
    difference_paise: number | null;
    notes?: string;
    totals?: {
      cash_in_paise: number;
      cash_out_paise: number;
      cash_expenses_paise: number;
      upi_expenses_paise: number;
    };
  },
  shopName: string,
): string {
  const dateLabel = new Date(session.closed_at || session.opened_at).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  const diff = session.difference_paise ?? 0;
  const diffSign = diff > 0 ? "+" : "";
  const lines = [
    `${shopName} — Day Close (${dateLabel})`,
    `Opening Cash: ${formatPaise(session.opening_cash_paise)}`,
    `Expected Cash: ${formatPaise(session.expected_cash_paise)}`,
    `Counted Cash: ${formatPaise(session.counted_cash_paise ?? 0)}`,
    `Difference: ${diffSign}${formatPaise(diff)}`,
    `UPI Received: ${formatPaise(session.expected_upi_paise)}`,
    `Card Received: ${formatPaise(session.expected_card_paise)}`,
    `Bank Received: ${formatPaise(session.expected_bank_paise)}`,
  ];
  if (session.totals && session.totals.upi_expenses_paise > 0) {
    lines.push(`UPI Expenses: ${formatPaise(session.totals.upi_expenses_paise)}`);
  }
  if (session.notes) {
    lines.push(`Notes: ${session.notes}`);
  }
  return lines.join("\n");
}
