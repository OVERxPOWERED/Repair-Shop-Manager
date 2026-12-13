import { create } from "zustand";

interface JoinModalState {
  triggerCount: number;
  requestOpen: () => void;
}

export const useJoinModalStore = create<JoinModalState>((set) => ({
  triggerCount: 0,
  requestOpen: () => set((s) => ({ triggerCount: s.triggerCount + 1 })),
}));
