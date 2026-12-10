import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiList, newIdempotencyKey, type ListMeta } from "@/lib/api/client";
import { useAuthStore } from "@/lib/auth/store";
import type { Payment, PaymentMode } from "@/features/billing/api";
import type { DenominationCounts } from "./register-utils";

export type ExpenseCategory = {
  id: string;
  code: string;
  name: string;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
  version: number;
  created_at: string;
  updated_at: string;
};

export type Expense = {
  id: string;
  category_id: string;
  category_code: string;
  category_name: string;
  amount_paise: number;
  expense_date: string;
  paid_via: PaymentMode;
  supplier_id: string | null;
  supplier_name: string | null;
  note: string;
  photo_url: string | null;
  register_session_id: string | null;
  is_register_closed: boolean;
  recurring_id: string | null;
  created_by_id: string | null;
  created_by_name: string;
  version: number;
  created_at: string;
  updated_at: string;
};

export type ExpenseListMeta = ListMeta & {
  total_paise?: number;
};

export type ExpenseInput = {
  category_id: string;
  amount_paise: number;
  expense_date: string;
  paid_via: PaymentMode;
  supplier_id?: string | null;
  note?: string;
};

export type RecurringExpense = {
  id: string;
  name: string;
  category_id: string;
  category_code: string;
  category_name: string;
  amount_paise: number;
  paid_via: PaymentMode;
  day_of_month: number;
  is_active: boolean;
  last_generated_for: string | null;
  note: string;
  version: number;
  created_at: string;
  updated_at: string;
};

export type RecurringExpenseInput = {
  name: string;
  category_id: string;
  amount_paise: number;
  paid_via: PaymentMode;
  day_of_month: number;
  is_active?: boolean;
  note?: string;
};

export type CashRegisterTotals = {
  opening_cash_paise: number;
  cash_in_paise: number;
  cash_out_paise: number;
  cash_expenses_paise: number;
  upi_expenses_paise: number;
  card_expenses_paise: number;
  bank_expenses_paise: number;
  expected_cash_paise: number;
  expected_upi_paise: number;
  expected_card_paise: number;
  expected_bank_paise: number;
  outside_session_count: number;
  outside_session_paise: number;
};

export type CashRegisterSession = {
  id: string;
  is_open: boolean;
  opened_by_id: string;
  opened_by_name: string;
  opened_at: string;
  opening_cash_paise: number;
  closed_by_id: string | null;
  closed_by_name: string | null;
  closed_at: string | null;
  expected_cash_paise: number;
  expected_upi_paise: number;
  expected_card_paise: number;
  expected_bank_paise: number;
  counted_cash_paise: number | null;
  difference_paise: number | null;
  denominations: Partial<DenominationCounts>;
  notes: string;
  reopened_by_id: string | null;
  reopened_by_name: string | null;
  reopened_at: string | null;
  reopen_reason: string;
  totals: CashRegisterTotals;
  version: number;
  created_at: string;
  updated_at: string;
};

export const khataKeys = {
  categories: (shopId: string | null, activeOnly: boolean) =>
    ["expense-categories", shopId, activeOnly ? "active" : "all"] as const,
  expenses: (shopId: string | null, filters: Record<string, string>) =>
    ["expenses", shopId, filters] as const,
  recurring: (shopId: string | null) => ["recurring-expenses", shopId] as const,
  registerCurrent: (shopId: string | null) => ["register", "current", shopId] as const,
  registerSessions: (shopId: string | null) => ["register", "sessions", shopId] as const,
  registerSession: (shopId: string | null, id: string | null) =>
    ["register", "session", shopId, id] as const,
  dues: (shopId: string | null, sort: string, q: string) =>
    ["dues", shopId, sort, q] as const,
  customerLedger: (shopId: string | null, customerId: string | null) =>
    ["customer-ledger", shopId, customerId] as const,
  summary: (shopId: string | null, period: string, date: string) =>
    ["khata-summary", shopId, period, date] as const,
};

export function useExpenseCategories({ activeOnly = false, enabled = true } = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: khataKeys.categories(shopId, activeOnly),
    queryFn: async () => {
      const params = new URLSearchParams({ page_size: "100" });
      if (activeOnly) params.set("is_active", "true");
      const res = await apiList<ExpenseCategory>(`/expense-categories/?${params.toString()}`);
      return res.items;
    },
    enabled: Boolean(shopId) && enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export function useCreateExpenseCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: { name: string; is_active?: boolean; sort_order?: number }) =>
      api<ExpenseCategory>("/expense-categories/", { method: "POST", body: data }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expense-categories"] });
    },
  });
}

export function useUpdateExpenseCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, data }: { id: string; version: number; data: Partial<ExpenseCategory> }) =>
      api<ExpenseCategory>(`/expense-categories/${id}/`, {
        method: "PATCH",
        body: data,
        ifMatch: version,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expense-categories"] });
    },
  });
}

export function useDeleteExpenseCategory() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<void>(`/expense-categories/${id}/`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expense-categories"] });
    },
  });
}

export type ExpenseFilters = {
  date_from?: string;
  date_to?: string;
  category?: string;
  paid_via?: string;
  enabled?: boolean;
};

export function useExpenses(filters: ExpenseFilters = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  const { enabled = true, ...rest } = filters;
  const queryMap: Record<string, string> = {};
  if (rest.date_from) queryMap.date_from = rest.date_from;
  if (rest.date_to) queryMap.date_to = rest.date_to;
  if (rest.category) queryMap.category = rest.category;
  if (rest.paid_via) queryMap.paid_via = rest.paid_via;

  return useQuery({
    queryKey: khataKeys.expenses(shopId, queryMap),
    queryFn: async () => {
      const params = new URLSearchParams({ page_size: "100", ...queryMap });
      const res = await apiList<Expense>(`/expenses/?${params.toString()}`);
      return {
        items: res.items,
        meta: res.meta as ExpenseListMeta,
      };
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useCreateExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: ExpenseInput) =>
      api<Expense>("/expenses/", { method: "POST", body: data }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["khata-summary"] });
    },
  });
}

export function useUpdateExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, version, data }: { id: string; version: number; data: Partial<ExpenseInput> }) =>
      api<Expense>(`/expenses/${id}/`, {
        method: "PATCH",
        body: data,
        ifMatch: version,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["khata-summary"] });
    },
  });
}

export function useDeleteExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/expenses/${id}/`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["khata-summary"] });
    },
  });
}

export function useUploadExpensePhoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, file }: { id: string; file: File }) => {
      const fd = new FormData();
      fd.append("file", file);
      return api<Expense>(`/expenses/${id}/photo/`, { method: "POST", body: fd });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}

export function useDeleteExpensePhoto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/expenses/${id}/photo/`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}

export function useRecurringExpenses(enabled = true) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: khataKeys.recurring(shopId),
    queryFn: async () => {
      const res = await apiList<RecurringExpense>("/recurring-expenses/?page_size=100");
      return res.items;
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useCreateRecurringExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (data: RecurringExpenseInput) =>
      api<RecurringExpense>("/recurring-expenses/", { method: "POST", body: data }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recurring-expenses"] });
    },
  });
}

export function useUpdateRecurringExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      version,
      data,
    }: {
      id: string;
      version: number;
      data: Partial<RecurringExpenseInput>;
    }) =>
      api<RecurringExpense>(`/recurring-expenses/${id}/`, {
        method: "PATCH",
        body: data,
        ifMatch: version,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recurring-expenses"] });
    },
  });
}

export function useDeleteRecurringExpense() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`/recurring-expenses/${id}/`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["recurring-expenses"] });
    },
  });
}

export function useCurrentRegister(enabled = true) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: khataKeys.registerCurrent(shopId),
    queryFn: () => api<CashRegisterSession | null>("/register/current/"),
    enabled: Boolean(shopId) && enabled,
  });
}

export function useRegisterSessions(enabled = true) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: khataKeys.registerSessions(shopId),
    queryFn: async () => {
      const res = await apiList<CashRegisterSession>("/register/sessions/?page_size=50");
      return res.items;
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useRegisterSession(id: string | null) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: khataKeys.registerSession(shopId, id),
    queryFn: () => api<CashRegisterSession>(`/register/sessions/${id}/`),
    enabled: Boolean(shopId) && Boolean(id),
  });
}

export function useOpenRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (opening_cash_paise: number) =>
      api<CashRegisterSession>("/register/open/", {
        method: "POST",
        body: { opening_cash_paise },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["register"] });
    },
  });
}

export function useCloseRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      counted_cash_paise: number;
      denominations?: Partial<DenominationCounts>;
      notes?: string;
    }) =>
      api<CashRegisterSession>("/register/close/", {
        method: "POST",
        body: payload,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}

export function useReopenRegister() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api<CashRegisterSession>(`/register/sessions/${id}/reopen/`, {
        method: "POST",
        body: { reason },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}

export type DuesCustomer = {
  id: string;
  name: string;
  phone: string | null;
  phone_masked: boolean;
  preferred_locale: string;
  balance_paise: number;
  oldest_due_date: string | null;
  open_jobs_count: number;
};

export type DuesListMeta = ListMeta & {
  total_paise?: number;
};

export type LedgerEntryKind = "opening_balance" | "adjustment";
export type LedgerItemKind =
  | "job_delivered"
  | "sale_completed"
  | "sale_return"
  | "payment"
  | "refund"
  | LedgerEntryKind;

export type CustomerLedgerItem = {
  id: string;
  kind: LedgerItemKind;
  date: string;
  timestamp: string;
  amount_paise: number;
  running_balance_paise: number;
  description: string;
  job_id: string | null;
  job_no: number | null;
  sale_id: string | null;
  sale_no: number | null;
  payment_id: string | null;
  entry_id: string | null;
  mode: PaymentMode | null;
  reference: string;
  reason: string;
  created_by_name: string;
};

export type CustomerLedgerResponse = {
  customer: {
    id: string;
    name: string;
    phone: string | null;
    phone_masked: boolean;
    preferred_locale: string;
  };
  balance_paise: number;
  opening_balance_paise: number;
  period_closing_balance_paise: number;
  items: CustomerLedgerItem[];
};

export type CollectDuesResponse = {
  payments: Payment[];
  balance_paise: number;
};

export function useDues({
  sort = "balance",
  q = "",
  pageSize = 100,
  enabled = true,
}: {
  sort?: "balance" | "age";
  q?: string;
  pageSize?: number;
  enabled?: boolean;
} = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  const trimmedQ = q.trim();
  return useQuery({
    queryKey: khataKeys.dues(shopId, sort, trimmedQ),
    queryFn: async () => {
      const params = new URLSearchParams({ sort, page_size: String(pageSize) });
      if (trimmedQ) params.set("q", trimmedQ);
      const res = await apiList<DuesCustomer>(`/dues/?${params.toString()}`);
      return {
        items: res.items,
        meta: res.meta as DuesListMeta,
      };
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useCustomerLedger(customerId?: string | null, enabled = true) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: khataKeys.customerLedger(shopId, customerId ?? null),
    queryFn: () => api<CustomerLedgerResponse>(`/customers/${customerId}/ledger/`),
    enabled: Boolean(shopId && customerId) && enabled,
  });
}

export function useCollectDues(customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      amount_paise: number;
      mode: PaymentMode;
      reference?: string;
      idempotencyKey?: string;
    }) => {
      const { idempotencyKey = newIdempotencyKey(), ...rest } = payload;
      return api<CollectDuesResponse>(`/customers/${customerId}/ledger/collect/`, {
        method: "POST",
        body: { ...rest, idempotency_key: idempotencyKey },
        idempotencyKey,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["dues"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["customer"] });
      qc.invalidateQueries({ queryKey: ["customer-ledger"] });
      qc.invalidateQueries({ queryKey: ["jobs"] });
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["khata-summary"] });
    },
  });
}

export function useAddLedgerEntry(customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      kind: LedgerEntryKind;
      amount_paise: number;
      reason: string;
      entry_date?: string;
    }) =>
      api<{ id: string; balance_paise: number }>(`/customers/${customerId}/ledger/entries/`, {
        method: "POST",
        body: payload,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["dues"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["customer"] });
      qc.invalidateQueries({ queryKey: ["customer-ledger"] });
    },
  });
}

export type KhataExpenseCategorySummary = {
  category_id: string;
  name: string;
  code: string;
  amount: number;
};

export type KhataDailyPoint = {
  date: string;
  earned: number;
  profit: number | null;
  money_in: number;
};

export type KhataSummary = {
  period: "day" | "month" | "custom";
  start_date: string;
  end_date: string;
  can_see_profit: boolean;
  earned_jobs: number;
  earned_sales: number;
  returns: number;
  earned_total: number;
  parts_cost_jobs: number | null;
  parts_cost_sales: number | null;
  parts_cost_total: number | null;
  expenses_total: number | null;
  expenses_by_category: KhataExpenseCategorySummary[] | null;
  parts_purchases_total: number | null;
  profit: number | null;
  money_in: {
    cash: number;
    upi: number;
    card: number;
    bank: number;
    total: number;
  };
  udhaar_given: number;
  jobs_received: number;
  jobs_delivered: number;
  sales_count: number;
  daily: KhataDailyPoint[] | null;
};

export function useKhataSummary({
  period,
  date,
  enabled = true,
}: {
  period: "day" | "month";
  date: string;
  enabled?: boolean;
}) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: khataKeys.summary(shopId, period, date),
    queryFn: () => {
      const params = new URLSearchParams({ period, date });
      return api<KhataSummary>(`/khata/summary/?${params.toString()}`);
    },
    enabled: Boolean(shopId) && Boolean(date) && enabled,
  });
}
