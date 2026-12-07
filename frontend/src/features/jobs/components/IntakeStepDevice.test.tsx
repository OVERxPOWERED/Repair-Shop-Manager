import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { IntlProvider } from "@/i18n/IntlProvider";
import { IntakeStepDevice } from "./IntakeStepDevice";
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
          fault_chips: ["not_cooling"],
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
          fault_chips: ["display"],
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

vi.mock("@/features/devices/api", () => ({
  useBrands: vi.fn().mockReturnValue({ data: [] }),
  useDevices: vi.fn().mockReturnValue({ data: [] }),
  useImeiLookup: vi.fn().mockReturnValue({ data: undefined, isLoading: false }),
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(<IntlProvider>{ui}</IntlProvider>);
}

describe("IntakeStepDevice identifier visibility", () => {
  beforeEach(() => {
    useIntakeStore.getState().clearDraft();
  });

  it("shows Serial and Model number hint (not IMEI) when category has ['serial', 'model_no']", () => {
    useIntakeStore.getState().updateDevice({ category: "ac" });
    renderWithIntl(<IntakeStepDevice />);

    expect(screen.getByLabelText(/Serial No\./i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Model number/i)).toBeInTheDocument();
    expect(screen.getByText(/On the sticker on the back or side/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/IMEI 1/i)).not.toBeInTheDocument();
  });

  it("shows both IMEI and Serial fields when category has ['imei', 'serial']", () => {
    useIntakeStore.getState().updateDevice({ category: "mobile" });
    renderWithIntl(<IntakeStepDevice />);

    expect(screen.getByLabelText(/IMEI 1/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Serial No\./i)).toBeInTheDocument();
    expect(screen.queryByText(/On the sticker on the back or side/i)).not.toBeInTheDocument();
  });

  it("clears unused IMEI identifiers when switching category while keeping serial and model", () => {
    useIntakeStore.getState().updateDevice({
      category: "mobile",
      model: "Dual Unit",
      identifiers: [
        { type: "imei1", value: "490154203237518", capturedVia: "manual" },
        { type: "serial", value: "5CD1234XYZ", capturedVia: "manual" },
      ],
    });
    renderWithIntl(<IntakeStepDevice />);

    fireEvent.click(screen.getByRole("button", { name: /^AC$/i }));

    const nextDevice = useIntakeStore.getState().draft.device;
    expect(nextDevice.category).toBe("ac");
    expect(nextDevice.model).toBe("Dual Unit");
    expect(nextDevice.identifiers).toEqual([
      { type: "serial", value: "5CD1234XYZ", capturedVia: "manual" },
    ]);
  });
});
