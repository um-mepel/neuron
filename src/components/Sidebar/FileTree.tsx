import { useState, useRef, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNotesStore } from "../../store/notes";
import { useMLStore } from "../../store/ml";
import type { NoteEntry } from "../../types";

interface FileTreeProps {
  entries: NoteEntry[];
  depth: number;
}

function collectFolders(entries: NoteEntry[], prefix = ""): { name: string; path: string }[] {
  const result: { name: string; path: string }[] = [];
  for (const e of entries) {
    if (e.is_folder) {
      const display = prefix ? `${prefix}/${e.title}` : e.title;
      result.push({ name: display, path: e.path });
      result.push(...collectFolders(e.children, display));
    }
  }
  return result;
}

export function FileTree({ entries, depth }: FileTreeProps) {
  const loadFileTree = useNotesStore((s) => s.loadFileTree);

  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const noteId = e.dataTransfer.getData("text/note-id");
      if (!noteId) return;
      try {
        await invoke("move_note_to_folder", { noteId, folderPath: "" });
        await loadFileTree();
      } catch (err) {
        console.error("Move to root failed:", err);
      }
    },
    [loadFileTree]
  );

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("text/note-id")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={depth === 0 ? handleDrop : undefined}
      className="min-h-[20px]"
    >
      {entries.map((entry) => (
        <FileTreeItem key={entry.path} entry={entry} depth={depth} />
      ))}
    </div>
  );
}

function FileTreeItem({ entry, depth }: { entry: NoteEntry; depth: number }) {
  const [expanded, setExpanded] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const activeNote = useNotesStore((s) => s.activeNote);
  const openNote = useNotesStore((s) => s.openNote);
  const deleteNote = useNotesStore((s) => s.deleteNote);
  const fileTree = useNotesStore((s) => s.fileTree);
  const loadFileTree = useNotesStore((s) => s.loadFileTree);
  const embedFolder = useMLStore((s) => s.embedFolder);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isActive = activeNote?.path === entry.path;
  const paddingLeft = 12 + depth * 16;

  useEffect(() => {
    if (!contextMenu) return;
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [contextMenu]);

  const handleMoveToFolder = useCallback(
    async (folderPath: string) => {
      setContextMenu(null);
      try {
        // Re-embed old folder if the note was in one
        const oldFolder = entry.path.includes("/")
          ? entry.path.substring(0, entry.path.lastIndexOf("/"))
          : "";

        await invoke("move_note_to_folder", {
          noteId: entry.id,
          folderPath,
        });
        await loadFileTree();
        await embedFolder(folderPath);
        if (oldFolder) await embedFolder(oldFolder);
      } catch (e) {
        console.error("Move failed:", e);
      }
    },
    [entry.id, entry.path, loadFileTree, embedFolder]
  );

  const handleMoveToRoot = useCallback(async () => {
    setContextMenu(null);
    try {
      const oldFolder = entry.path.includes("/")
        ? entry.path.substring(0, entry.path.lastIndexOf("/"))
        : "";

      await invoke("move_note_to_folder", {
        noteId: entry.id,
        folderPath: "",
      });
      await loadFileTree();
      if (oldFolder) await embedFolder(oldFolder);
    } catch (e) {
      console.error("Move failed:", e);
    }
  }, [entry.id, entry.path, loadFileTree, embedFolder]);

  const folders = collectFolders(fileTree);
  const currentFolder = entry.path.includes("/")
    ? entry.path.substring(0, entry.path.lastIndexOf("/"))
    : "";

  // --- Drag-and-drop handlers ---

  const handleDragStart = useCallback(
    (e: React.DragEvent) => {
      e.dataTransfer.setData("text/note-id", entry.id);
      e.dataTransfer.effectAllowed = "move";
    },
    [entry.id]
  );

  const handleFolderDragOver = useCallback(
    (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes("text/note-id")) {
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "move";
        setDragOver(true);
      }
    },
    []
  );

  const handleFolderDragLeave = useCallback(() => {
    setDragOver(false);
  }, []);

  const handleFolderDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragOver(false);
      const noteId = e.dataTransfer.getData("text/note-id");
      if (!noteId) return;
      try {
        await invoke("move_note_to_folder", {
          noteId,
          folderPath: entry.path,
        });
        await loadFileTree();
        await embedFolder(entry.path);
      } catch (err) {
        console.error("Move failed:", err);
      }
    },
    [entry.path, loadFileTree, embedFolder]
  );

  if (entry.is_folder) {
    return (
      <div>
        <button
          onClick={() => setExpanded(!expanded)}
          onDragOver={handleFolderDragOver}
          onDragLeave={handleFolderDragLeave}
          onDrop={handleFolderDrop}
          className={`w-full flex items-center gap-1.5 py-1 text-sm transition-colors ${
            dragOver
              ? "bg-accent-blue/20 text-accent-blue"
              : "text-base-300 hover:bg-base-700/50"
          }`}
          style={{ paddingLeft }}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 12 12"
            fill="currentColor"
            className={`transition-transform ${expanded ? "rotate-90" : ""}`}
          >
            <path d="M4 2l4 4-4 4V2z" />
          </svg>
          <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" className="opacity-50 flex-shrink-0">
            <path d="M1.5 2.5A1 1 0 012.5 1.5h3l1.5 1.5h4.5a1 1 0 011 1v7a1 1 0 01-1 1h-9a1 1 0 01-1-1v-8.5z" />
          </svg>
          <span className="truncate">{entry.title}</span>
        </button>
        {expanded && (
          <FileTree entries={entry.children} depth={depth + 1} />
        )}
      </div>
    );
  }

  return (
    <div className="relative">
      <div
        draggable
        onDragStart={handleDragStart}
        className={`group flex items-center gap-1.5 py-1 pr-2 text-sm cursor-grab active:cursor-grabbing transition-colors ${
          isActive
            ? "bg-accent-blue/10 text-accent-blue"
            : "text-base-300 hover:bg-base-700/50 hover:text-base-100"
        }`}
        style={{ paddingLeft }}
        onClick={() => openNote(entry.path, entry.id)}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY });
        }}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" className="opacity-50 flex-shrink-0">
          <path d="M3 1h4l3 3v7a1 1 0 01-1 1H3a1 1 0 01-1-1V2a1 1 0 011-1z" />
        </svg>
        <span className="truncate">{entry.title}</span>
      </div>

      {contextMenu && (
        <div
          ref={menuRef}
          className="fixed z-50 min-w-[160px] bg-base-800 border border-base-600 rounded-lg shadow-xl py-1 text-xs"
          style={{ left: contextMenu.x, top: contextMenu.y }}
        >
          {folders.length > 0 && (
            <>
              <div className="px-3 py-1 text-base-500 font-semibold uppercase tracking-wider text-[10px]">
                Move to folder
              </div>
              {folders
                .filter((f) => f.path !== currentFolder)
                .map((folder) => (
                  <button
                    key={folder.path}
                    className="w-full text-left px-3 py-1.5 text-base-200 hover:bg-base-700 transition-colors"
                    onClick={() => handleMoveToFolder(folder.path)}
                  >
                    {folder.name}
                  </button>
                ))}
              {currentFolder && (
                <button
                  className="w-full text-left px-3 py-1.5 text-base-200 hover:bg-base-700 transition-colors"
                  onClick={handleMoveToRoot}
                >
                  (root)
                </button>
              )}
              <div className="border-t border-base-700 my-1" />
            </>
          )}
          <button
            className="w-full text-left px-3 py-1.5 text-accent-rose hover:bg-base-700 transition-colors"
            onClick={() => {
              setContextMenu(null);
              if (confirm(`Delete "${entry.title}"?`)) {
                deleteNote(entry.id, entry.path);
              }
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
