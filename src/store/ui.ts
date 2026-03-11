import { create } from "zustand";
import type { ViewMode } from "../types";

interface UIState {
  viewMode: ViewMode;
  sidebarOpen: boolean;
  sidebarWidth: number;
  searchOpen: boolean;
  rightPanelOpen: boolean;
  highlightedNoteId: string | null;
  activeCanvasPath: string | null;

  setViewMode: (mode: ViewMode) => void;
  forceViewMode: (mode: ViewMode) => void;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  toggleSearch: () => void;
  toggleRightPanel: () => void;
  highlightNote: (id: string) => void;
  openCanvas: (path: string) => void;
}

export const useUIStore = create<UIState>((set) => ({
  viewMode: "editor",
  sidebarOpen: true,
  sidebarWidth: 260,
  searchOpen: false,
  rightPanelOpen: false,
  highlightedNoteId: null,
  activeCanvasPath: null,

  setViewMode: async (mode) => {
    const { useNotesStore } = await import("./notes");
    await useNotesStore.getState().handleDirtyNavigation();
    set({ viewMode: mode });
  },

  forceViewMode: (mode) => set({ viewMode: mode }),

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSidebarWidth: (width) => set({ sidebarWidth: width }),
  toggleSearch: () => set((s) => ({ searchOpen: !s.searchOpen })),
  toggleRightPanel: () => set((s) => ({ rightPanelOpen: !s.rightPanelOpen })),
  highlightNote: (id) => {
    set({ highlightedNoteId: id });
    setTimeout(() => set({ highlightedNoteId: null }), 3000);
  },
  // Temporarily disable canvases: ignore openCanvas requests
  openCanvas: () => {
    // no-op while canvas feature is disabled
  },
}));
