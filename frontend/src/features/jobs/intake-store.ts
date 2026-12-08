import { create } from "zustand";
import { persist } from "zustand/middleware";
import { newIdempotencyKey } from "@/lib/api/client";
import type { ServiceMode, VisitSlot } from "./api";

export type IntakePhoto = {
  localId: string;
  blob?: Blob;
  previewUrl?: string;
  kind: "before" | "after" | "damage" | "other";
  caption?: string;
};

export const TOTAL_INTAKE_STEPS = 4; // 0: Customer & device, 1: Problem & condition, 2: Estimate & assignment, 3: Review
export const INTAKE_DRAFT_VERSION = 2;

/**
 * Maps a persisted 8-step intake index (0..7) to the 3-step + review index (0..3).
 */
export function mapLegacyStep(oldStep: number): number {
  if (!Number.isFinite(oldStep) || oldStep <= 1) return 0; // 0 Customer, 1 Device -> 0 Customer & device
  if (oldStep <= 4) return 1; // 2 Condition, 3 Accessories, 4 Problem -> 1 Problem & condition
  if (oldStep <= 6) return 2; // 5 Estimate, 6 Assignment -> 2 Estimate & assignment
  return 3; // 7 Confirmation -> 3 Review
}

export type IntakeDraft = {
  idempotencyKey: string;
  stepVersion?: number;
  step: number; // 0..3
  customer: {
    id?: string;
    name: string;
    phone: string;
    address?: string;
  };
  serviceMode: ServiceMode;
  visitAddress: string;
  visitDate: string | null;
  visitSlot: VisitSlot;
  visitNotes: string;
  visitFeePaise: number;
  device: {
    id?: string;
    category: string;
    brandId?: string;
    brandText?: string;
    model: string;
    color: string;
    identifiers: {
      type: "imei1" | "imei2" | "serial";
      value: string;
      capturedVia?: "manual" | "barcode" | "ocr";
      confirmInvalid?: boolean;
    }[];
  };
  conditionTags: string[];
  deviceCondition: string;
  photos: IntakePhoto[];
  accessories: string[];
  accessoriesInitialized?: boolean;
  faultDescription: string;
  lockType: "none" | "pin" | "pattern" | "password";
  lockValue: string;
  internalNote: string;
  estimatePaise: number;
  expectedDate: string | null;
  advancePaise: number;
  advanceMode: "cash" | "upi" | "card" | "bank";
  advanceReference?: string;
  assignedToId: string | null;
  priority: "low" | "normal" | "urgent";
};

export function createEmptyDraft(): IntakeDraft {
  return {
    idempotencyKey: newIdempotencyKey(),
    stepVersion: INTAKE_DRAFT_VERSION,
    step: 0,
    customer: { name: "", phone: "", address: "" },
    serviceMode: "walk_in",
    visitAddress: "",
    visitDate: null,
    visitSlot: "",
    visitNotes: "",
    visitFeePaise: 0,
    device: {
      category: "",
      model: "",
      color: "",
      identifiers: [],
    },
    conditionTags: [],
    deviceCondition: "",
    photos: [],
    accessories: [],
    accessoriesInitialized: false,
    faultDescription: "",
    lockType: "none",
    lockValue: "",
    internalNote: "",
    estimatePaise: 0,
    expectedDate: null,
    advancePaise: 0,
    advanceMode: "cash",
    advanceReference: "",
    assignedToId: null,
    priority: "normal",
  };
}

export type IntakeStoreState = {
  draft: IntakeDraft;
  isDraftRestored: boolean;
  setStep: (step: number) => void;
  updateDraft: (patch: Partial<IntakeDraft>) => void;
  updateCustomer: (customer: Partial<IntakeDraft["customer"]>) => void;
  updateDevice: (device: Partial<IntakeDraft["device"]>) => void;
  addPhoto: (photo: IntakePhoto) => void;
  removePhoto: (localId: string) => void;
  clearDraft: () => void;
  dismissRestoredBanner: () => void;
};

export const useIntakeStore = create<IntakeStoreState>()(
  persist(
    (set) => ({
      draft: createEmptyDraft(),
      isDraftRestored: false,

      setStep: (step) =>
        set((state) => ({
          draft: { ...state.draft, step: Math.max(0, Math.min(TOTAL_INTAKE_STEPS - 1, step)) },
        })),

      updateDraft: (patch) =>
        set((state) => ({
          draft: { ...state.draft, ...patch },
        })),

      updateCustomer: (customer) =>
        set((state) => ({
          draft: {
            ...state.draft,
            customer: { ...state.draft.customer, ...customer },
          },
        })),

      updateDevice: (device) =>
        set((state) => ({
          draft: {
            ...state.draft,
            device: { ...state.draft.device, ...device },
          },
        })),

      addPhoto: (photo) =>
        set((state) => {
          if (state.draft.photos.length >= 20) return state;
          return {
            draft: {
              ...state.draft,
              photos: [...state.draft.photos, photo],
            },
          };
        }),

      removePhoto: (localId) =>
        set((state) => ({
          draft: {
            ...state.draft,
            photos: state.draft.photos.filter((p) => p.localId !== localId),
          },
        })),

      clearDraft: () =>
        set({
          draft: createEmptyDraft(),
          isDraftRestored: false,
        }),

      dismissRestoredBanner: () =>
        set({
          isDraftRestored: false,
        }),
    }),
    {
      name: "fixpro.intakeDraft",
      version: 1,
      migrate: (persistedState: unknown, version: number) => {
        if (!persistedState || typeof persistedState !== "object") {
          return persistedState as IntakeStoreState;
        }
        const state = persistedState as { draft?: Partial<IntakeDraft> };
        if (version < 1 && state.draft) {
          const oldStep = typeof state.draft.step === "number" ? state.draft.step : 0;
          return {
            ...state,
            draft: {
              ...state.draft,
              step: mapLegacyStep(oldStep),
              stepVersion: INTAKE_DRAFT_VERSION,
            },
          };
        }
        return persistedState as IntakeStoreState;
      },
      partialize: (state) => {
        // Exclude lockValue (never store plaintext secrets in localStorage)
        // Exclude photo blob (Blobs cannot be serialized to JSON)
        const { lockValue: _, ...safeDraft } = state.draft;
        const safePhotos = safeDraft.photos.map(({ blob: _b, ...photo }) => photo);
        return {
          draft: {
            ...safeDraft,
            stepVersion: INTAKE_DRAFT_VERSION,
            lockValue: "",
            photos: safePhotos,
          },
        };
      },
      onRehydrateStorage: () => (state) => {
        if (state) {
          const empty = createEmptyDraft();
          const rawDraft = state.draft as Partial<IntakeDraft> | undefined;
          const needsLegacyStepMap = rawDraft?.stepVersion !== INTAKE_DRAFT_VERSION;
          const rawStep = typeof rawDraft?.step === "number" ? rawDraft.step : 0;
          const mappedStep = needsLegacyStepMap
            ? mapLegacyStep(rawStep)
            : Math.max(0, Math.min(TOTAL_INTAKE_STEPS - 1, rawStep));
          state.draft = {
            ...empty,
            ...rawDraft,
            step: mappedStep,
            stepVersion: INTAKE_DRAFT_VERSION,
            customer: { ...empty.customer, ...rawDraft?.customer },
            device: { ...empty.device, ...rawDraft?.device },
          };
          const d = state.draft;
          const hasContent = Boolean(
            d.customer?.name ||
              d.customer?.phone ||
              d.device?.model ||
              d.faultDescription ||
              d.conditionTags?.length ||
              d.accessories?.length ||
              (d.serviceMode && d.serviceMode !== "walk_in") ||
              d.step > 0
          );
          if (hasContent) {
            state.isDraftRestored = true;
          }
        }
      },
    }
  )
);
