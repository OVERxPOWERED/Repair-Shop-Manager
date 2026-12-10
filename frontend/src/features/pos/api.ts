import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiList, newIdempotencyKey, type ListMeta } from "@/lib/api/client";
import { useAuthStore } from "@/lib/auth/store";
import type { Payment, PaymentMode } from "@/features/billing/api";
import type { PosSaleKind } from "./cart-maths";

export type SaleStatus = "completed" | "returned";

export type SaleLine = {
  id: string;
  position: number;
  item_id: string | null;
  item_name: string | null;
  item_unit: string | null;
  item_qty_on_hand: string | null;
  description: string;
  quantity: string;
  unit_price_paise: number;
  discount_paise: number;
  unit_cost_paise?: number;
  tax_rate_bp: number;
  hsn_sac: string;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  line_total_paise: number;
  returned_qty: string;
  remaining_qty: string;
  negative_stock_warning: boolean;
};

export type SaleReturnLine = {
  id: string;
  sale_line_id: string;
  description: string;
  quantity: string;
  value_paise: number;
};

export type SaleReturn = {
  id: string;
  sale_id: string;
  reason: string;
  returned_value_paise: number;
  refund_paise: number;
  refund_mode: PaymentMode;
  credit_note_id: string | null;
  credit_note_number_display: string | null;
  created_by_id: string | null;
  created_by_name: string;
  created_at: string;
  lines: SaleReturnLine[];
};

export type SaleListItem = {
  id: string;
  sale_no: number;
  kind: PosSaleKind;
  customer_id: string | null;
  customer_name: string | null;
  status: SaleStatus;
  total_paise: number;
  paid_paise: number;
  returned_value_paise: number;
  balance_paise: number;
  invoice_id: string | null;
  invoice_number_display: string | null;
  items_count: number;
  sold_by_id: string;
  sold_by_name: string;
  sold_at: string;
  note: string;
  negative_stock_warning: boolean;
  version: number;
  created_at: string;
  updated_at: string;
};

export type SaleDetail = SaleListItem & {
  customer_phone: string | null;
  customer_phone_masked: boolean;
  subtotal_paise: number;
  discount_paise: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  round_off_paise: number;
  credit_note_ids: string[];
  negative_stock_items: Array<{
    item_id: string;
    item_name: string;
    qty_on_hand: string;
  }>;
  lines: SaleLine[];
  payments: Payment[];
  returns: SaleReturn[];
};

export type SaleListMeta = ListMeta & {
  total_paise?: number;
};

export type SaleCheckoutInput = {
  kind: PosSaleKind;
  customer_id?: string | null;
  lines: Array<{
    item_id?: string | null;
    description?: string;
    quantity: string;
    unit_price_paise?: number;
    discount_paise?: number;
    tax_rate_bp?: number;
    hsn_sac?: string;
  }>;
  payments: Array<{
    mode: PaymentMode;
    amount_paise: number;
    reference?: string;
  }>;
  issue_invoice?: boolean;
  customer_gstin?: string;
  place_of_supply_state?: string;
  note?: string;
  idempotency_key: string;
};

export type SaleReturnInput = {
  lines: Array<{
    sale_line_id: string;
    quantity: string;
  }>;
  refund_mode: PaymentMode;
  reason: string;
  idempotency_key: string;
};

export type SaleReceiptData = {
  title: string;
  header: {
    shop_name: string;
    shop_phone: string | null;
    shop_address: string | null;
    shop_gstin: string | null;
    date: string;
    document_number: string;
    customer_name: string | null;
    customer_phone: string | null;
  };
  sale_id: string;
  sale_no: number;
  kind: PosSaleKind;
  status: SaleStatus;
  sold_at: string;
  invoice_id: string | null;
  invoice_number_display: string | null;
  lines: Array<{
    id: string;
    description: string;
    quantity: string;
    unit_price_paise: number;
    discount_paise: number;
    tax_rate_bp: number;
    line_total_paise: number;
    returned_qty: string;
  }>;
  payments: Array<{
    id: string;
    direction: "in" | "out";
    mode: PaymentMode;
    amount_paise: number;
    reference: string;
    received_at: string;
  }>;
  subtotal_paise: number;
  discount_paise: number;
  taxable_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  round_off_paise: number;
  total_paise: number;
  paid_paise: number;
  returned_value_paise: number;
  balance_paise: number;
  upi_uri: string | null;
};

export const posKeys = {
  sales: (shopId: string | null, filters: Record<string, string>) =>
    ["sales", shopId, filters] as const,
  sale: (shopId: string | null, id: string | null) => ["sale", shopId, id] as const,
  receipt: (shopId: string | null, id: string | null) => ["sale-receipt", shopId, id] as const,
};

export type SalesFilter = {
  date?: string;
  date_from?: string;
  date_to?: string;
  kind?: PosSaleKind | "";
  customer?: string;
  q?: string;
  pageSize?: number;
  enabled?: boolean;
};

export function useSales(filters: SalesFilter = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  const { enabled = true, pageSize = 50, ...rest } = filters;
  const queryMap: Record<string, string> = { page_size: String(pageSize) };
  if (rest.date) queryMap.date = rest.date;
  if (rest.date_from) queryMap.date_from = rest.date_from;
  if (rest.date_to) queryMap.date_to = rest.date_to;
  if (rest.kind) queryMap.kind = rest.kind;
  if (rest.customer) queryMap.customer = rest.customer;
  if (rest.q?.trim()) queryMap.q = rest.q.trim();

  return useQuery({
    queryKey: posKeys.sales(shopId, queryMap),
    queryFn: async () => {
      const params = new URLSearchParams(queryMap);
      const res = await apiList<SaleListItem>(`/sales/?${params.toString()}`);
      return {
        items: res.items,
        meta: res.meta as SaleListMeta,
      };
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useSale(saleId: string | null | undefined, enabled = true) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: posKeys.sale(shopId, saleId ?? null),
    queryFn: () => api<SaleDetail>(`/sales/${saleId}/`),
    enabled: Boolean(shopId && saleId) && enabled,
  });
}

export function useSaleReceipt(saleId: string | null | undefined, enabled = true) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: posKeys.receipt(shopId, saleId ?? null),
    queryFn: () => api<SaleReceiptData>(`/sales/${saleId}/receipt/`),
    enabled: Boolean(shopId && saleId) && enabled,
  });
}

export function useCheckoutSale() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: SaleCheckoutInput) =>
      api<SaleDetail>("/sales/checkout/", {
        method: "POST",
        body: payload,
        idempotencyKey: payload.idempotency_key,
      }),
    onSuccess: (sale) => {
      qc.setQueryData(["sale", useAuthStore.getState().shopId, sale.id], sale);
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["items"] });
      qc.invalidateQueries({ queryKey: ["item"] });
      qc.invalidateQueries({ queryKey: ["item-movements"] });
      qc.invalidateQueries({ queryKey: ["low-stock"] });
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["dues"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["customer"] });
      qc.invalidateQueries({ queryKey: ["customer-ledger"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["khata-summary"] });
    },
  });
}

export function useReturnSale(saleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: SaleReturnInput) =>
      api<{ sale_return: SaleReturn; sale: SaleDetail }>(`/sales/${saleId}/return/`, {
        method: "POST",
        body: payload,
        idempotencyKey: payload.idempotency_key,
      }),
    onSuccess: (res) => {
      qc.setQueryData(["sale", useAuthStore.getState().shopId, saleId], res.sale);
      qc.invalidateQueries({ queryKey: ["sales"] });
      qc.invalidateQueries({ queryKey: ["sale-receipt"] });
      qc.invalidateQueries({ queryKey: ["items"] });
      qc.invalidateQueries({ queryKey: ["item"] });
      qc.invalidateQueries({ queryKey: ["item-movements"] });
      qc.invalidateQueries({ queryKey: ["low-stock"] });
      qc.invalidateQueries({ queryKey: ["register"] });
      qc.invalidateQueries({ queryKey: ["dues"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["customer"] });
      qc.invalidateQueries({ queryKey: ["customer-ledger"] });
      qc.invalidateQueries({ queryKey: ["invoices"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["khata-summary"] });
    },
  });
}
