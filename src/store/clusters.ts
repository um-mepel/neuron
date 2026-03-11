import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import type { ClusterWithCount, UmapCoord } from "../types";

interface ClustersState {
  clusters: ClusterWithCount[];
  umapCoords: UmapCoord[];
  isLoading: boolean;

  loadClusters: () => Promise<void>;
  setUmapCoords: (coords: UmapCoord[]) => void;
}

export const useClustersStore = create<ClustersState>((set) => ({
  clusters: [],
  umapCoords: [],
  isLoading: false,

  loadClusters: async () => {
    set({ isLoading: true });
    try {
      const clusters = await invoke<ClusterWithCount[]>("get_clusters");
      set({ clusters, isLoading: false });
    } catch (e) {
      console.error("Failed to load clusters:", e);
      set({ isLoading: false });
    }
  },

  setUmapCoords: (coords) => set({ umapCoords: coords }),
}));
