import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlProvider } from "@/i18n/IntlProvider";
import MorePage from "./page";

const mockUseShopSettings = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
  }),
}));

vi.mock("@/features/settings/api", () => ({
  useShopSettings: () => mockUseShopSettings(),
}));

vi.mock("@/lib/auth/store", () => ({
  useAuthStore: () => ({
    user: { id: "u1", name: "Suresh", phone: "9999999999", email: null, preferred_locale: "en" },
    setSession: vi.fn(),
    signOut: vi.fn(),
  }),
  useCurrentShop: () => ({
    membership_id: "m1",
    shop_id: "s1",
    shop_name: "Test Shop",
    shop_type: "mobile",
    city: "Indore",
    role_id: "r1",
    role_name: "Owner",
    permissions: [
      "shop.settings",
      "expenses.manage",
      "register.close",
      "payments.view",
      "inventory.view",
      "inventory.edit",
      "pos.sell",
    ],
  }),
  usePermission: () => true,
}));

vi.mock("@/lib/api/client", () => ({
  api: vi.fn().mockResolvedValue(null),
  ApiError: class ApiError extends Error {},
}));

function renderMorePage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider>
        <MorePage />
      </IntlProvider>
    </QueryClientProvider>,
  );
}

describe("MorePage track_inventory visibility", () => {
  beforeEach(() => {
    mockUseShopSettings.mockReset();
  });

  it("shows Parts & stock, Stock in, and Suppliers when track_inventory is true", () => {
    mockUseShopSettings.mockReturnValue({
      data: { id: "s1", track_inventory: true },
    });

    renderMorePage();

    expect(screen.getByText("Parts & stock")).toBeInTheDocument();
    expect(screen.getByText("Stock in")).toBeInTheDocument();
    expect(screen.getByText("Suppliers")).toBeInTheDocument();
  });

  it("hides Parts & stock, Stock in, and Suppliers when track_inventory is false", () => {
    mockUseShopSettings.mockReturnValue({
      data: { id: "s1", track_inventory: false },
    });

    renderMorePage();

    expect(screen.queryByText("Parts & stock")).toBeNull();
    expect(screen.queryByText("Stock in")).toBeNull();
    expect(screen.queryByText("Suppliers")).toBeNull();
    // POS & Finance entries remain visible
    expect(screen.getByText("Counter sale")).toBeInTheDocument();
    expect(screen.getByText("Dues / Udhaar")).toBeInTheDocument();
    expect(screen.getByText("Expenses")).toBeInTheDocument();
  });
});
