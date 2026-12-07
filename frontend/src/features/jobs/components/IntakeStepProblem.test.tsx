import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen } from "@testing-library/react";
import { IntlProvider } from "@/i18n/IntlProvider";
import { IntakeStepProblem } from "./IntakeStepProblem";
import { useIntakeStore } from "../intake-store";

vi.mock("@/features/devices/categories", async () => {
  const actual = await vi.importActual<typeof import("@/features/devices/categories")>(
    "@/features/devices/categories",
  );
  return {
    ...actual,
    useDeviceCategories: vi.fn().mockReturnValue({
      data: [
        {
          id: "cat-ac",
          code: "ac",
          name: "AC",
          is_system: true,
          is_active: true,
          sort_order: 6,
          icon: "air-vent",
          identifier_types: ["serial", "model_no"],
          supports_lock: false,
          fault_chips: ["not_cooling", "gas_leak"],
          condition_tags: ["filter_dirty"],
          default_warranty_days: 30,
          version: 1,
          created_at: "",
          updated_at: "",
        },
        {
          id: "cat-mobile",
          code: "mobile",
          name: "Mobile",
          is_system: true,
          is_active: true,
          sort_order: 1,
          icon: "smartphone",
          identifier_types: ["imei", "serial"],
          supports_lock: true,
          fault_chips: ["display", "battery"],
          condition_tags: ["screen_cracked"],
          default_warranty_days: 30,
          version: 1,
          created_at: "",
          updated_at: "",
        },
      ],
      isPending: false,
    }),
  };
});

function renderWithIntl(ui: React.ReactElement) {
  return render(<IntlProvider>{ui}</IntlProvider>);
}

describe("IntakeStepProblem", () => {
  beforeEach(() => {
    useIntakeStore.getState().clearDraft();
  });

  it("hides the lock section when selected category has supports_lock: false", () => {
    useIntakeStore.getState().updateDevice({ category: "ac" });
    renderWithIntl(<IntakeStepProblem />);

    expect(screen.getByText("Not Cooling")).toBeInTheDocument();
    expect(screen.getByText("Gas Leak")).toBeInTheDocument();
    expect(screen.queryByText(/Screen Lock \/ Password/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^PIN$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Pattern$/i })).not.toBeInTheDocument();
  });

  it("shows the lock section when selected category has supports_lock: true", () => {
    useIntakeStore.getState().updateDevice({ category: "mobile" });
    renderWithIntl(<IntakeStepProblem />);

    expect(screen.getByText("Display / Screen")).toBeInTheDocument();
    expect(screen.getByText(/Screen Lock \/ Password/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^PIN$/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Pattern$/i })).toBeInTheDocument();
  });
});
