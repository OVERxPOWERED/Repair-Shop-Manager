import { describe, it, expect, beforeEach } from "vitest";
import {
  mapLegacyStep,
  useIntakeStore,
  createEmptyDraft,
  INTAKE_DRAFT_VERSION,
} from "./intake-store";

describe("mapLegacyStep (8-step index -> 3-step + review index)", () => {
  it("maps all legacy 8-step indices to the correct new step", () => {
    expect(mapLegacyStep(0)).toBe(0); // Customer -> Customer & device
    expect(mapLegacyStep(1)).toBe(0); // Device -> Customer & device
    expect(mapLegacyStep(2)).toBe(1); // Condition -> Problem & condition
    expect(mapLegacyStep(3)).toBe(1); // Accessories -> Problem & condition
    expect(mapLegacyStep(4)).toBe(1); // Problem -> Problem & condition
    expect(mapLegacyStep(5)).toBe(2); // Estimate -> Estimate & assignment
    expect(mapLegacyStep(6)).toBe(2); // Assignment -> Estimate & assignment
    expect(mapLegacyStep(7)).toBe(3); // Confirmation -> Review
  });

  it("clamps out-of-range legacy indices safely", () => {
    expect(mapLegacyStep(-1)).toBe(0);
    expect(mapLegacyStep(99)).toBe(3);
    expect(mapLegacyStep(Number.NaN)).toBe(0);
  });
});

describe("useIntakeStore draft migration & step bounds", () => {
  beforeEach(() => {
    localStorage.clear();
    useIntakeStore.getState().clearDraft();
  });

  it("clamps setStep between 0 and 3", () => {
    useIntakeStore.getState().setStep(-5);
    expect(useIntakeStore.getState().draft.step).toBe(0);

    useIntakeStore.getState().setStep(2);
    expect(useIntakeStore.getState().draft.step).toBe(2);

    useIntakeStore.getState().setStep(7);
    expect(useIntakeStore.getState().draft.step).toBe(3);
  });

  it("migrates a legacy version-0 persisted draft to the matching 3-step index", async () => {
    const legacyBase = createEmptyDraft();
    delete legacyBase.stepVersion;

    const cases: Array<[number, number]> = [
      [0, 0],
      [1, 0],
      [2, 1],
      [3, 1],
      [4, 1],
      [5, 2],
      [6, 2],
      [7, 3],
    ];

    for (const [oldStep, expectedNewStep] of cases) {
      localStorage.setItem(
        "fixpro.intakeDraft",
        JSON.stringify({
          state: {
            draft: {
              ...legacyBase,
              step: oldStep,
              customer: { name: "Ramesh", phone: "9876543210" },
            },
          },
          version: 0,
        })
      );

      await useIntakeStore.persist.rehydrate();
      const state = useIntakeStore.getState();
      expect(state.draft.step).toBe(expectedNewStep);
      expect(state.draft.stepVersion).toBe(INTAKE_DRAFT_VERSION);
    }
  });

  it("preserves new version-1 persisted step index without remapping", async () => {
    const modernDraft = createEmptyDraft();
    localStorage.setItem(
      "fixpro.intakeDraft",
      JSON.stringify({
        state: {
          draft: {
            ...modernDraft,
            step: 2,
            stepVersion: INTAKE_DRAFT_VERSION,
            customer: { name: "Ramesh", phone: "9876543210" },
          },
        },
        version: 1,
      })
    );

    await useIntakeStore.persist.rehydrate();
    expect(useIntakeStore.getState().draft.step).toBe(2);
  });
});
