import { useState, useCallback, useEffect } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { useNotesStore } from "../../store/notes";
import { useUIStore } from "../../store/ui";
import { FileTree } from "./FileTree";
import { MLStatus } from "./MLStatus";

export function Sidebar() {
  const sidebarOpen = useUIStore((s) => s.sidebarOpen);
  const sidebarWidth = useUIStore((s) => s.sidebarWidth);
  const fileTree = useNotesStore((s) => s.fileTree);
  const createNote = useNotesStore((s) => s.createNote);
  const openNote = useNotesStore((s) => s.openNote);
  const loadFileTree = useNotesStore((s) => s.loadFileTree);
  const vaultPath = useNotesStore((s) => s.vaultPath);
  const loadVaultPath = useNotesStore((s) => s.loadVaultPath);
  const error = useNotesStore((s) => s.error);
  const setError = useNotesStore((s) => s.setError);

  const [isCreating, setIsCreating] = useState(false);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [newFolderTitle, setNewFolderTitle] = useState("");

  useEffect(() => {
    loadVaultPath();
  }, [loadVaultPath]);

  const handleSelectVault = useCallback(async () => {
    const selected = await open({ directory: true, multiple: false });
    if (selected && typeof selected === "string") {
      await invoke("set_vault_path", { path: selected });
      await loadVaultPath();
      await loadFileTree();
    }
  }, [loadVaultPath, loadFileTree]);

  const handleClickCreate = useCallback(() => {
    if (!vaultPath) {
      handleSelectVault();
      return;
    }
    setIsCreating(true);
  }, [vaultPath, handleSelectVault]);

  const handleCreate = useCallback(async () => {
    if (!newTitle.trim()) return;

    if (!vaultPath) {
      await handleSelectVault();
      return;
    }

    const note = await createNote(newTitle.trim());
    if (note) {
      setNewTitle("");
      setIsCreating(false);
      await openNote(note.path, note.id);
    }
  }, [newTitle, createNote, openNote, vaultPath, handleSelectVault]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleCreate();
      if (e.key === "Escape") {
        setIsCreating(false);
        setNewTitle("");
        setError(null);
      }
    },
    [handleCreate, setError]
  );

  const handleClickCreateFolder = useCallback(() => {
    if (!vaultPath) {
      handleSelectVault();
      return;
    }
    setIsCreatingFolder(true);
  }, [vaultPath, handleSelectVault]);

  const handleCreateFolder = useCallback(async () => {
    if (!newFolderTitle.trim()) return;
    try {
      await invoke("create_folder", { title: newFolderTitle.trim(), parent: null });
      setNewFolderTitle("");
      setIsCreatingFolder(false);
      await loadFileTree();
    } catch (e: unknown) {
      setError(String(e));
    }
  }, [newFolderTitle, loadFileTree, setError]);

  const handleFolderKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleCreateFolder();
      if (e.key === "Escape") {
        setIsCreatingFolder(false);
        setNewFolderTitle("");
      }
    },
    [handleCreateFolder]
  );

  // Auto-dismiss error after 3s
  useEffect(() => {
    if (error) {
      const timer = setTimeout(() => setError(null), 3000);
      return () => clearTimeout(timer);
    }
  }, [error, setError]);

  if (!sidebarOpen) return null;

  return (
    <div
      className="flex flex-col bg-base-850 border-r border-base-700/50 overflow-hidden"
      style={{ width: sidebarWidth, minWidth: 200, maxWidth: 400 }}
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-base-700/30">
        <span className="text-xs font-semibold text-base-400 uppercase tracking-wider">
          Notes
        </span>
        <div className="flex items-center gap-1">
          <button
            onClick={handleClickCreateFolder}
            className="p-1 rounded hover:bg-base-700 text-base-400 hover:text-accent-blue transition-colors"
            title="New folder"
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
              <path d="M1.5 2.5A1 1 0 012.5 1.5h3l1.5 1.5h4.5a1 1 0 011 1v7a1 1 0 01-1 1h-9a1 1 0 01-1-1v-8.5z" />
            </svg>
          </button>
          <button
            onClick={handleClickCreate}
            className="p-1 rounded hover:bg-base-700 text-base-400 hover:text-accent-blue transition-colors"
            title={vaultPath ? "New note" : "Select vault folder"}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
              <rect x="6.25" y="2" width="1.5" height="10" rx="0.5" />
              <rect x="2" y="6.25" width="10" height="1.5" rx="0.5" />
            </svg>
          </button>
        </div>
      </div>

      {error && (
        <div className="px-3 py-2 bg-accent-rose/10 border-b border-accent-rose/20 text-xs text-accent-rose">
          {error}
        </div>
      )}

      {isCreating && (
        <div className="px-3 py-2 border-b border-base-700/30">
          <input
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            onBlur={() => {
              if (!newTitle.trim()) {
                setIsCreating(false);
                setError(null);
              }
            }}
            placeholder="Note title..."
            className="w-full bg-base-700 text-base-100 text-sm px-2 py-1.5 rounded border border-base-600 focus:border-accent-blue focus:outline-none placeholder-base-500"
          />
        </div>
      )}

      {isCreatingFolder && (
        <div className="px-3 py-2 border-b border-base-700/30">
          <input
            autoFocus
            value={newFolderTitle}
            onChange={(e) => setNewFolderTitle(e.target.value)}
            onKeyDown={handleFolderKeyDown}
            onBlur={() => {
              if (!newFolderTitle.trim()) {
                setIsCreatingFolder(false);
              }
            }}
            placeholder="Folder name..."
            className="w-full bg-base-700 text-base-100 text-sm px-2 py-1.5 rounded border border-base-600 focus:border-accent-blue focus:outline-none placeholder-base-500"
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1">
        {!vaultPath ? (
          <div className="px-3 py-6 text-center">
            <p className="text-base-500 text-xs mb-3">
              Select a folder to store your notes
            </p>
            <button
              onClick={handleSelectVault}
              className="px-3 py-1.5 bg-base-700 hover:bg-base-600 text-base-200 rounded text-xs font-medium transition-colors border border-base-600 hover:border-accent-blue/30"
            >
              Open Vault
            </button>
          </div>
        ) : fileTree.length === 0 ? (
          <div className="px-3 py-6 text-center text-base-500 text-xs">
            No notes yet. Click + to create one.
          </div>
        ) : (
          <FileTree entries={fileTree} depth={0} />
        )}
      </div>

      {vaultPath && (
        <div
          className="px-3 py-1.5 border-t border-base-700/30 text-xs text-base-600 truncate cursor-pointer hover:text-base-400 transition-colors"
          onClick={handleSelectVault}
          title={`Vault: ${vaultPath}\nClick to change`}
        >
          {vaultPath.split("/").pop()}
        </div>
      )}

      <MLStatus />
    </div>
  );
}
