import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import type { NoteEntry, NoteRecord } from "../types";

let autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
const AUTO_SAVE_DELAY = 2000;

const confirmedNoteIds = new Set<string>();

interface NotesState {
  fileTree: NoteEntry[];
  activeNote: NoteRecord | null;
  activeContent: string;
  isLoading: boolean;
  isDirty: boolean;
  vaultPath: string | null;
  error: string | null;

  loadVaultPath: () => Promise<void>;
  loadFileTree: () => Promise<void>;
  createNote: (title: string, folder?: string) => Promise<NoteRecord | null>;
  openNote: (path: string, id: string) => Promise<void>;
  updateContent: (content: string) => void;
  saveActiveNote: () => Promise<void>;
  persistNote: () => Promise<void>;
  deleteNote: (id: string, path: string) => Promise<void>;
  setError: (error: string | null) => void;
  handleDirtyNavigation: () => Promise<boolean>;
}

export const useNotesStore = create<NotesState>((set, get) => ({
  fileTree: [],
  activeNote: null,
  activeContent: "",
  isLoading: false,
  isDirty: false,
  vaultPath: null,
  error: null,

  setError: (error) => set({ error }),

  loadVaultPath: async () => {
    try {
      const path = await invoke<string | null>("get_vault_path");
      set({ vaultPath: path });
    } catch {
      set({ vaultPath: null });
    }
  },

  loadFileTree: async () => {
    try {
      const tree = await invoke<NoteEntry[]>("list_notes");
      set({ fileTree: tree });
    } catch {
      set({ fileTree: [] });
    }
  },

  createNote: async (title: string, folder?: string) => {
    try {
      const note = await invoke<NoteRecord>("create_note", { title, folder });
      await get().loadFileTree();
      set({ error: null });
      return note;
    } catch (e) {
      const msg = typeof e === "string" ? e : String(e);
      set({ error: msg });
      console.error("Failed to create note:", e);
      return null;
    }
  },

  handleDirtyNavigation: async () => {
    const { isDirty, activeNote } = get();
    if (!isDirty || !activeNote) return true;

    if (confirmedNoteIds.has(activeNote.id)) {
      await get().persistNote();
      return true;
    }

    const shouldSave = window.confirm("Save changes to this note?");
    if (shouldSave) {
      confirmedNoteIds.add(activeNote.id);
      await get().persistNote();
    } else {
      set({ isDirty: false });
    }
    return true;
  },

  openNote: async (path: string, id: string) => {
    await get().handleDirtyNavigation();

    if (autoSaveTimer) {
      clearTimeout(autoSaveTimer);
      autoSaveTimer = null;
    }

    set({ isLoading: true });
    try {
      const content = await invoke<string>("read_note", { path });
      const notes = get().fileTree;
      const findNote = (entries: NoteEntry[]): NoteRecord | null => {
        for (const entry of entries) {
          if (entry.id === id) {
            return {
              id: entry.id,
              title: entry.title,
              path: entry.path,
              content_hash: "",
              created_at: 0,
              updated_at: entry.updated_at,
            };
          }
          if (entry.children.length > 0) {
            const found = findNote(entry.children);
            if (found) return found;
          }
        }
        return null;
      };
      const note = findNote(notes);
      set({
        activeNote: note,
        activeContent: content,
        isLoading: false,
        isDirty: false,
        error: null,
      });
    } catch (e) {
      console.error("Failed to open note:", e);
      set({ isLoading: false });
    }
  },

  updateContent: (content: string) => {
    set({ activeContent: content, isDirty: true });

    const { activeNote } = get();
    if (activeNote && confirmedNoteIds.has(activeNote.id)) {
      if (autoSaveTimer) clearTimeout(autoSaveTimer);
      autoSaveTimer = setTimeout(() => {
        get().persistNote();
      }, AUTO_SAVE_DELAY);
    }
  },

  persistNote: async () => {
    const { activeNote, activeContent, isDirty } = get();
    if (!activeNote || !activeNote.id || !isDirty) return;
    try {
      const updated = await invoke<NoteRecord>("update_note", {
        id: activeNote.id,
        content: activeContent,
      });
      set({ activeNote: updated, isDirty: false });

      const { useMLStore } = await import("./ml");
      const mlState = useMLStore.getState();
      if (mlState.sidecarRunning) {
        mlState.embedNote(updated.id, activeContent);
      }
    } catch (e) {
      console.error("Failed to persist note:", e);
    }
  },

  saveActiveNote: async () => {
    const { activeNote, activeContent } = get();
    if (!activeNote || !activeNote.id) return;

    confirmedNoteIds.add(activeNote.id);

    try {
      const updated = await invoke<NoteRecord>("update_note", {
        id: activeNote.id,
        content: activeContent,
      });
      set({ activeNote: updated, isDirty: false });

      const { useMLStore } = await import("./ml");
      const { useUIStore } = await import("./ui");
      const mlState = useMLStore.getState();
      if (mlState.sidecarRunning) {
        await mlState.embedNote(updated.id, activeContent);
        mlState.getNeighbors(updated.id);

        useUIStore.getState().forceViewMode("graph");
        useUIStore.getState().highlightNote(updated.id);
      }
    } catch (e) {
      console.error("Failed to save note:", e);
    }
  },

  deleteNote: async (id: string, path: string) => {
    try {
      await invoke("delete_note", { id, path });
      confirmedNoteIds.delete(id);
      const { activeNote } = get();
      if (activeNote?.id === id) {
        set({ activeNote: null, activeContent: "", isDirty: false });
      }
      await get().loadFileTree();
    } catch (e) {
      console.error("Failed to delete note:", e);
    }
  },
}));
