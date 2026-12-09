import { create } from "zustand";
import {
  addOrIncrementCartLine,
  formatDecimalMillis,
  parseDecimalMillis,
  type ItemCandidate,
  type PosCartLine,
  type PosSaleKind,
} from "./cart-maths";

export type PosCustomerRef = {
  id: string;
  name: string;
  phone: string | null;
  phone_masked: boolean;
  preferred_locale?: string;
};

type PosCartState = {
  shopId: string | null;
  mode: PosSaleKind;
  lines: PosCartLine[];
  customer: PosCustomerRef | null;
  note: string;
  ensureShop: (shopId: string | null) => void;
  setMode: (mode: PosSaleKind) => void;
  addOrIncrementItem: (item: ItemCandidate) => void;
  addFreeTextLine: (input: {
    description: string;
    unitPricePaise: number;
    quantity?: string;
    taxRateBp?: number;
  }) => void;
  updateLine: (lineId: string, patch: Partial<Omit<PosCartLine, "id" | "itemId">>) => void;
  stepLineQuantity: (lineId: string, deltaWhole: number) => void;
  removeLine: (lineId: string) => void;
  setCustomer: (customer: PosCustomerRef | null) => void;
  setNote: (note: string) => void;
  clearCart: () => void;
};

function makeClientLineId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export const usePosCartStore = create<PosCartState>((set) => ({
  shopId: null,
  mode: "counter",
  lines: [],
  customer: null,
  note: "",

  ensureShop: (shopId) =>
    set((state) => {
      if (state.shopId === shopId) return state;
      return {
        shopId,
        lines: [],
        customer: null,
        note: "",
      };
    }),

  setMode: (mode) => set({ mode }),

  addOrIncrementItem: (item) =>
    set((state) => ({
      mode: "counter",
      lines: addOrIncrementCartLine(state.lines, item, makeClientLineId()),
    })),

  addFreeTextLine: ({ description, unitPricePaise, quantity = "1", taxRateBp = 0 }) =>
    set((state) => ({
      lines: [
        ...state.lines,
        {
          id: makeClientLineId(),
          itemId: null,
          description: description.trim(),
          quantity: parseDecimalMillis(quantity) > 0 ? quantity : "1",
          unitPricePaise: Math.max(0, unitPricePaise),
          discountPaise: 0,
          taxRateBp: Math.max(0, taxRateBp),
          hsnSac: "",
        },
      ],
    })),

  updateLine: (lineId, patch) =>
    set((state) => ({
      lines: state.lines.map((line) => (line.id === lineId ? { ...line, ...patch } : line)),
    })),

  stepLineQuantity: (lineId, deltaWhole) =>
    set((state) => ({
      lines: state.lines.flatMap((line) => {
        if (line.id !== lineId) return [line];
        const current = parseDecimalMillis(line.quantity);
        const next = current + deltaWhole * 1000;
        if (next <= 0) {
          return [];
        }
        return [{ ...line, quantity: formatDecimalMillis(next) }];
      }),
    })),

  removeLine: (lineId) =>
    set((state) => ({
      lines: state.lines.filter((line) => line.id !== lineId),
    })),

  setCustomer: (customer) => set({ customer }),

  setNote: (note) => set({ note }),

  clearCart: () =>
    set({
      lines: [],
      customer: null,
      note: "",
    }),
}));
