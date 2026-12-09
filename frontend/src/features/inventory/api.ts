import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, apiList, newIdempotencyKey } from "@/lib/api/client";
import { useAuthStore } from "@/lib/auth/store";
import type { PaymentMode } from "@/features/billing/api";
import type { Expense } from "@/features/khata/api";

export type ItemCategory = {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  is_system: boolean;
  is_active: boolean;
  sort_order: number;
  version: number;
  created_at: string;
  updated_at: string;
};

export type Item = {
  id: string;
  category_id: string | null;
  category_code: string | null;
  category_name: string | null;
  sku: string;
  name: string;
  brand: string;
  barcode: string;
  hsn_sac: string;
  unit: string;
  cost_paise: number | null;
  price_paise: number;
  tax_rate_bp: number;
  reorder_level: string;
  is_service: boolean;
  is_active: boolean;
  qty_on_hand: string;
  reserved_qty: string;
  available_qty: string;
  is_low_stock: boolean;
  version: number;
  created_at: string;
  updated_at: string;
};

export type LowStockItem = Item & {
  last_supplier_id: string | null;
  last_supplier_name: string | null;
  last_supplier_phone: string;
  suggested_order_qty: string;
};

export type ItemInput = {
  category_id?: string | null;
  sku?: string;
  name: string;
  brand?: string;
  barcode?: string;
  hsn_sac?: string;
  unit?: string;
  cost_paise?: number;
  price_paise?: number;
  tax_rate_bp?: number;
  reorder_level?: string;
  is_service?: boolean;
  is_active?: boolean;
  opening_stock?: string;
};

export type StockMovement = {
  id: string;
  item_id: string;
  kind: "in" | "out" | "adjust" | "return_in" | "return_out" | "repair_use" | "sale";
  quantity: string;
  running_qty: string | null;
  unit_cost_paise: number | null;
  supplier_id: string | null;
  supplier_name: string | null;
  ref_type: string;
  ref_id: string | null;
  note: string;
  moved_by_id: string | null;
  moved_by_name: string;
  moved_at: string;
};

export type Supplier = {
  id: string;
  name: string;
  phone: string;
  address: string;
  gstin: string | null;
  notes: string;
  balance_paise: number;
  version: number;
  created_at: string;
  updated_at: string;
};

export type SupplierInput = {
  name: string;
  phone?: string;
  address?: string;
  gstin?: string | null;
  notes?: string;
};

export type StockPurchaseLine = {
  id: string;
  item_id: string;
  item_name: string;
  item_unit: string;
  quantity: string;
  unit_cost_paise: number | null;
  line_total_paise: number | null;
};

export type StockPurchase = {
  id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  bill_no: string;
  purchase_date: string;
  total_paise: number | null;
  amount_paid_paise: number;
  paid_via: PaymentMode;
  note: string;
  expense_id: string | null;
  created_by_id: string | null;
  created_by_name: string;
  lines: StockPurchaseLine[];
  version: number;
  created_at: string;
  updated_at: string;
};

export type StockPurchaseCreateInput = {
  supplier_id?: string | null;
  bill_no?: string;
  purchase_date?: string;
  amount_paid_paise: number;
  paid_via: PaymentMode;
  note?: string;
  lines: Array<{
    item_id: string;
    quantity: string;
    unit_cost_paise: number;
  }>;
};

export const inventoryKeys = {
  categories: (shopId: string | null, activeOnly: boolean) =>
    ["item-categories", shopId, activeOnly ? "active" : "all"] as const,
  items: (shopId: string | null, filters: Record<string, string>) =>
    ["items", shopId, filters] as const,
  lowStock: (shopId: string | null) => ["low-stock", shopId] as const,
  item: (shopId: string | null, id: string | null) => ["item", shopId, id] as const,
  movements: (shopId: string | null, itemId: string | null) =>
    ["item-movements", shopId, itemId] as const,
  suppliers: (shopId: string | null, q: string) => ["suppliers", shopId, q] as const,
  supplier: (shopId: string | null, id: string | null) => ["supplier", shopId, id] as const,
  supplierPayments: (shopId: string | null, id: string | null) =>
    ["supplier-payments", shopId, id] as const,
  purchases: (shopId: string | null, supplierId: string | null) =>
    ["stock-purchases", shopId, supplierId ?? "all"] as const,
};

export function useItemCategories({ activeOnly = true, enabled = true } = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.categories(shopId, activeOnly),
    queryFn: async () => {
      const params = new URLSearchParams({ page_size: "100" });
      if (activeOnly) params.set("is_active", "true");
      const res = await apiList<ItemCategory>(`/item-categories/?${params.toString()}`);
      return res.items;
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useCreateItemCategory() {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: (data: { name: string }) =>
      api<ItemCategory>("/item-categories/", { method: "POST", body: data }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["item-categories", shopId] });
    },
  });
}

export function useItems({
  q = "",
  category = "",
  lowStock = false,
  isActive,
  barcode = "",
  pageSize = 50,
  enabled = true,
}: {
  q?: string;
  category?: string;
  lowStock?: boolean;
  isActive?: boolean;
  barcode?: string;
  pageSize?: number;
  enabled?: boolean;
} = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  const filters: Record<string, string> = { page_size: String(pageSize) };
  if (q.trim()) filters.q = q.trim();
  if (category) filters.category = category;
  if (lowStock) filters.low_stock = "true";
  if (isActive !== undefined) filters.is_active = isActive ? "true" : "false";
  if (barcode.trim()) filters.barcode = barcode.trim();

  return useQuery({
    queryKey: inventoryKeys.items(shopId, filters),
    queryFn: () => {
      const params = new URLSearchParams(filters);
      return apiList<Item>(`/items/?${params.toString()}`);
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export async function lookupItemByBarcode(barcode: string): Promise<Item | null> {
  const trimmed = barcode.trim();
  if (!trimmed) return null;
  const params = new URLSearchParams({ barcode: trimmed, page_size: "1" });
  const res = await apiList<Item>(`/items/?${params.toString()}`);
  return res.items[0] ?? null;
}

export function useItem(itemId: string | null) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.item(shopId, itemId),
    queryFn: () => api<Item>(`/items/${itemId}/`),
    enabled: Boolean(shopId) && Boolean(itemId),
  });
}

export function useLowStockItems(enabled = true) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.lowStock(shopId),
    queryFn: () => api<LowStockItem[]>("/items/low-stock/"),
    enabled: Boolean(shopId) && enabled,
  });
}

export function useCreateItem() {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: (data: ItemInput) =>
      api<Item>("/items/", {
        method: "POST",
        body: data,
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["items", shopId] });
      queryClient.invalidateQueries({ queryKey: ["low-stock", shopId] });
    },
  });
}

export function useUpdateItem() {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: ({ id, data, version }: { id: string; data: Partial<ItemInput>; version: number }) =>
      api<Item>(`/items/${id}/`, {
        method: "PATCH",
        body: data,
        ifMatch: version,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(inventoryKeys.item(shopId, updated.id), updated);
      queryClient.invalidateQueries({ queryKey: ["items", shopId] });
      queryClient.invalidateQueries({ queryKey: ["low-stock", shopId] });
    },
  });
}

export function useDeleteItem() {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: (id: string) =>
      api<Item | null>(`/items/${id}/`, { method: "DELETE" }),
    onSuccess: (_res, id) => {
      queryClient.invalidateQueries({ queryKey: ["items", shopId] });
      queryClient.invalidateQueries({ queryKey: inventoryKeys.item(shopId, id) });
      queryClient.invalidateQueries({ queryKey: ["low-stock", shopId] });
    },
  });
}

export function useItemMovements(itemId: string | null) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.movements(shopId, itemId),
    queryFn: () => apiList<StockMovement>(`/items/${itemId}/movements/?page_size=100`),
    enabled: Boolean(shopId) && Boolean(itemId),
  });
}

export function useAdjustStock(itemId: string) {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: (data: { quantity: string; reason: string }) =>
      api<{ movement: StockMovement; qty_on_hand: string }>(`/items/${itemId}/adjust/`, {
        method: "POST",
        body: data,
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: inventoryKeys.item(shopId, itemId) });
      queryClient.invalidateQueries({ queryKey: inventoryKeys.movements(shopId, itemId) });
      queryClient.invalidateQueries({ queryKey: ["items", shopId] });
      queryClient.invalidateQueries({ queryKey: ["low-stock", shopId] });
    },
  });
}

export function useSuppliers({ q = "", pageSize = 100, enabled = true } = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.suppliers(shopId, q.trim()),
    queryFn: () => {
      const params = new URLSearchParams({ page_size: String(pageSize) });
      if (q.trim()) params.set("q", q.trim());
      return apiList<Supplier>(`/suppliers/?${params.toString()}`);
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useSupplier(supplierId: string | null) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.supplier(shopId, supplierId),
    queryFn: () => api<Supplier>(`/suppliers/${supplierId}/`),
    enabled: Boolean(shopId) && Boolean(supplierId),
  });
}

export function useCreateSupplier() {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: (data: SupplierInput) =>
      api<Supplier>("/suppliers/", {
        method: "POST",
        body: data,
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["suppliers", shopId] });
    },
  });
}

export function useUpdateSupplier() {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: ({ id, data, version }: { id: string; data: Partial<SupplierInput>; version: number }) =>
      api<Supplier>(`/suppliers/${id}/`, {
        method: "PATCH",
        body: data,
        ifMatch: version,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(inventoryKeys.supplier(shopId, updated.id), updated);
      queryClient.invalidateQueries({ queryKey: ["suppliers", shopId] });
    },
  });
}

export function useSupplierPayments(supplierId: string | null) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.supplierPayments(shopId, supplierId),
    queryFn: () => apiList<Expense>(`/suppliers/${supplierId}/payments/?page_size=100`),
    enabled: Boolean(shopId) && Boolean(supplierId),
  });
}

export function usePaySupplier(supplierId: string) {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: (data: { amount_paise: number; paid_via: PaymentMode; note?: string; expense_date?: string }) =>
      api<{ expense: Expense; balance_paise: number }>(`/suppliers/${supplierId}/pay/`, {
        method: "POST",
        body: data,
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: inventoryKeys.supplier(shopId, supplierId) });
      queryClient.invalidateQueries({ queryKey: ["suppliers", shopId] });
      queryClient.invalidateQueries({ queryKey: inventoryKeys.supplierPayments(shopId, supplierId) });
      queryClient.invalidateQueries({ queryKey: ["expenses", shopId] });
      queryClient.invalidateQueries({ queryKey: ["register", "current", shopId] });
    },
  });
}

export function useStockPurchases({
  supplierId = null,
  pageSize = 50,
  enabled = true,
}: {
  supplierId?: string | null;
  pageSize?: number;
  enabled?: boolean;
} = {}) {
  const shopId = useAuthStore((s) => s.shopId);
  return useQuery({
    queryKey: inventoryKeys.purchases(shopId, supplierId),
    queryFn: () => {
      const params = new URLSearchParams({ page_size: String(pageSize) });
      if (supplierId) params.set("supplier", supplierId);
      return apiList<StockPurchase>(`/stock-purchases/?${params.toString()}`);
    },
    enabled: Boolean(shopId) && enabled,
  });
}

export function useCreateStockPurchase() {
  const queryClient = useQueryClient();
  const shopId = useAuthStore((s) => s.shopId);
  return useMutation({
    mutationFn: (data: StockPurchaseCreateInput) =>
      api<StockPurchase>("/stock-purchases/", {
        method: "POST",
        body: data,
        idempotencyKey: newIdempotencyKey(),
      }),
    onSuccess: (_res, vars) => {
      queryClient.invalidateQueries({ queryKey: ["stock-purchases", shopId] });
      queryClient.invalidateQueries({ queryKey: ["items", shopId] });
      queryClient.invalidateQueries({ queryKey: ["low-stock", shopId] });
      queryClient.invalidateQueries({ queryKey: ["suppliers", shopId] });
      if (vars.supplier_id) {
        queryClient.invalidateQueries({ queryKey: inventoryKeys.supplier(shopId, vars.supplier_id) });
        queryClient.invalidateQueries({ queryKey: inventoryKeys.supplierPayments(shopId, vars.supplier_id) });
      }
      queryClient.invalidateQueries({ queryKey: ["expenses", shopId] });
      queryClient.invalidateQueries({ queryKey: ["register", "current", shopId] });
    },
  });
}
