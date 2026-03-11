import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { NoteEntry, Neighbor, TagInfo, UmapCoord, ClusterInfo } from "../types";

interface MLState {
  sidecarRunning: boolean;
  isProcessing: boolean;
  isSyncing: boolean;
  setupStatus: string;
  neighbors: Neighbor[];
  tags: TagInfo[];
  umapCoords: UmapCoord[];
  topics: ClusterInfo[];
  hierarchy: Record<string, unknown>[] | null;

  initListener: () => () => void;
  stopSidecar: () => Promise<void>;
  checkStatus: () => Promise<boolean>;
  syncAllNotes: () => Promise<void>;
  embedNote: (id: string, text: string) => Promise<Neighbor[]>;
  recluster: () => Promise<void>;
  getTopics: () => Promise<ClusterInfo[]>;
  getNeighbors: (id: string, k?: number) => Promise<Neighbor[]>;
  semanticSearch: (query: string, k?: number) => Promise<Neighbor[]>;
  extractTags: (id: string, text: string) => Promise<TagInfo[]>;
  mergeClusters: (clusterIds: string[]) => Promise<void>;
  getUmapCoords: () => Promise<UmapCoord[]>;
  getHierarchy: () => Promise<void>;
  embedFolder: (folderPath: string) => Promise<void>;
  saveMlState: () => Promise<void>;
  loadMlState: () => Promise<void>;
}

function flattenNotes(entries: NoteEntry[]): NoteEntry[] {
  const result: NoteEntry[] = [];
  for (const e of entries) {
    if (!e.is_folder && e.id) result.push(e);
    if (e.children?.length) result.push(...flattenNotes(e.children));
  }
  return result;
}

export const useMLStore = create<MLState>((set, get) => ({
  sidecarRunning: false,
  isProcessing: false,
  isSyncing: false,
  setupStatus: "Waiting...",
  neighbors: [],
  tags: [],
  umapCoords: [],
  topics: [],
  hierarchy: null,

  initListener: () => {
    const unlisteners: (() => void)[] = [];

    listen<string>("ml-setup-progress", (event) => {
      const msg = event.payload;
      if (msg === "ready") {
        set({ sidecarRunning: true, setupStatus: "Ready", isSyncing: false });
      } else if (msg.startsWith("error:")) {
        set({ sidecarRunning: false, setupStatus: msg.slice(6) });
      } else {
        set({ setupStatus: msg });
      }
    }).then((fn) => unlisteners.push(fn));

    // Listen for bulk sync results from Rust backend
    listen<{
      status: string;
      clusters?: ClusterInfo[];
      coords?: UmapCoord[];
      topic_count?: number;
    }>("ml-sync-complete", (event) => {
      const data = event.payload;
      const updates: Partial<MLState> = { isSyncing: false, setupStatus: "Ready" };
      if (data.clusters) updates.topics = data.clusters;
      if (data.coords) updates.umapCoords = data.coords;
      set(updates as any);
    }).then((fn) => unlisteners.push(fn));

    // Fallback poll in case events were emitted before listeners registered
    setTimeout(() => {
      get().checkStatus().then((running) => {
        if (running && get().topics.length === 0) {
          get().getTopics();
          get().getUmapCoords();
        }
      });
    }, 3000);

    return () => {
      for (const fn of unlisteners) fn();
    };
  },

  stopSidecar: async () => {
    try {
      await invoke("stop_sidecar");
    } finally {
      set({ sidecarRunning: false, setupStatus: "Stopped" });
    }
  },

  checkStatus: async () => {
    try {
      const running = await invoke<boolean>("sidecar_status");
      set({ sidecarRunning: running });
      if (running) set({ setupStatus: "Ready" });
      return running;
    } catch {
      set({ sidecarRunning: false });
      return false;
    }
  },

  syncAllNotes: async () => {
    if (get().isSyncing) return;
    set({ isSyncing: true, setupStatus: "Indexing notes..." });

    try {
      const { useNotesStore } = await import("./notes");
      await useNotesStore.getState().loadFileTree();
      const fileTree = useNotesStore.getState().fileTree;
      const notes = flattenNotes(fileTree);

      if (notes.length === 0) {
        set({ isSyncing: false, setupStatus: "Ready" });
        return;
      }

      // Embed each note
      let embedded = 0;
      for (const note of notes) {
        try {
          const content = await invoke<string>("read_note", { path: note.path });
          if (content && content.trim().length > 10) {
            await invoke("embed_note", { id: note.id, text: content });
            embedded++;
          }
        } catch {
          // Skip notes that can't be read
        }
      }

      // Recluster if we embedded enough
      if (embedded >= 2) {
        set({ setupStatus: "Clustering..." });
        const response = await invoke<{
          status: string;
          clusters: ClusterInfo[];
          coords?: UmapCoord[];
        }>("recluster");
        const topics = response.clusters || [];
        const umapCoords = response.coords || [];
        set({ topics, umapCoords });

        // Fetch UMAP coords separately if not in response
        if (umapCoords.length === 0 && topics.length > 0) {
          await get().getUmapCoords();
        }
      }

      set({ isSyncing: false, setupStatus: "Ready" });
    } catch (e) {
      console.error("Sync failed:", e);
      set({ isSyncing: false, setupStatus: "Ready" });
    }
  },

  embedNote: async (id, text) => {
    set({ isProcessing: true });
    try {
      const response = await invoke<{
        status: string;
        neighbors: Neighbor[];
        assigned_cluster?: number;
        cluster_probability?: number;
        auto_recluster?: boolean;
        clusters?: ClusterInfo[];
        coords?: UmapCoord[];
      }>("embed_note", { id, text });
      const neighbors = response.neighbors || [];
      const updates: Partial<MLState> & { neighbors: Neighbor[]; isProcessing: boolean } = {
        neighbors,
        isProcessing: false,
      };

      if (response.clusters) {
        updates.topics = response.clusters;
      }

      if (response.auto_recluster) {
        if (response.coords && response.coords.length > 0) {
          updates.umapCoords = response.coords;
        } else {
          setTimeout(() => get().getUmapCoords(), 100);
        }
      }

      set(updates);
      return neighbors;
    } catch (e) {
      console.error("Embed failed:", e);
      set({ isProcessing: false });
      return [];
    }
  },

  recluster: async () => {
    set({ isProcessing: true });
    try {
      const response = await invoke<{
        status: string;
        clusters: ClusterInfo[];
        coords?: UmapCoord[];
      }>("recluster");
      const topics = response.clusters || [];
      const umapCoords = response.coords || [];
      set({ topics, isProcessing: false });

      if (umapCoords.length > 0) {
        set({ umapCoords });
      } else {
        await get().getUmapCoords();
      }
    } catch (e) {
      console.error("Recluster failed:", e);
      set({ isProcessing: false });
    }
  },

  getTopics: async () => {
    try {
      const response = await invoke<{
        status: string;
        clusters: ClusterInfo[];
      }>("get_topics");
      const topics = response.clusters || [];
      set({ topics });
      return topics;
    } catch (e) {
      console.error("Get topics failed:", e);
      return [];
    }
  },

  getNeighbors: async (id, k = 5) => {
    try {
      const response = await invoke<{
        status: string;
        neighbors: Neighbor[];
      }>("get_neighbors", { id, k });
      const neighbors = response.neighbors || [];
      set({ neighbors });
      return neighbors;
    } catch (e) {
      console.error("Get neighbors failed:", e);
      return [];
    }
  },

  semanticSearch: async (query, k = 10) => {
    try {
      const response = await invoke<{
        status: string;
        results: Neighbor[];
      }>("semantic_search", { query, k });
      return response.results || [];
    } catch (e) {
      console.error("Semantic search failed:", e);
      return [];
    }
  },

  extractTags: async (id, text) => {
    try {
      const response = await invoke<{
        status: string;
        tags: TagInfo[];
      }>("extract_tags", { id, text });
      const tags = response.tags || [];
      set({ tags });
      return tags;
    } catch (e) {
      console.error("Extract tags failed:", e);
      return [];
    }
  },

  mergeClusters: async (clusterIds) => {
    try {
      await invoke("merge_clusters", { clusterIds });
      await get().getTopics();
      await get().getUmapCoords();
    } catch (e) {
      console.error("Merge clusters failed:", e);
    }
  },

  getUmapCoords: async () => {
    try {
      const response = await invoke<{
        status: string;
        coords: UmapCoord[];
      }>("get_umap_coords");
      const coords = response.coords || [];
      set({ umapCoords: coords });
      return coords;
    } catch (e) {
      console.error("Get UMAP coords failed:", e);
      return [];
    }
  },

  getHierarchy: async () => {
    try {
      const response = await invoke<{
        status: string;
        hierarchy: Record<string, unknown>[] | null;
      }>("get_hierarchy");
      set({ hierarchy: response.hierarchy ?? null });
    } catch (e) {
      console.error("Get hierarchy failed:", e);
    }
  },

  embedFolder: async (folderPath: string) => {
    try {
      const { useNotesStore } = await import("./notes");
      const fileTree = useNotesStore.getState().fileTree;

      const collectNotePaths = (entries: NoteEntry[], targetPath: string): string[] => {
        const paths: string[] = [];
        for (const e of entries) {
          if (e.is_folder && e.path === targetPath) {
            const gather = (items: NoteEntry[]) => {
              for (const item of items) {
                if (!item.is_folder && item.id) paths.push(item.path);
                if (item.children?.length) gather(item.children);
              }
            };
            gather(e.children);
            return paths;
          }
          if (e.children?.length) {
            const found = collectNotePaths(e.children, targetPath);
            if (found.length > 0) return found;
          }
        }
        return paths;
      };

      const notePaths = collectNotePaths(fileTree, folderPath);
      if (notePaths.length === 0) return;

      const contents: string[] = [];
      for (const p of notePaths) {
        try {
          const content = await invoke<string>("read_note", { path: p });
          if (content && content.trim().length > 5) contents.push(content);
        } catch { /* skip */ }
      }

      if (contents.length > 0) {
        const folderId = `folder:${folderPath}`;
        await invoke("embed_note", { id: folderId, text: contents.join("\n\n") });
      }
    } catch (e) {
      console.error("Embed folder failed:", e);
    }
  },

  saveMlState: async () => {
    try {
      await invoke("save_ml_state");
    } catch (e) {
      console.error("Save ML state failed:", e);
    }
  },

  loadMlState: async () => {
    try {
      await invoke("load_ml_state");
    } catch (e) {
      console.error("Load ML state failed:", e);
    }
  },
}));
