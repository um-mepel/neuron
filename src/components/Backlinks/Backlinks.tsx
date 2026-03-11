import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNotesStore } from "../../store/notes";
import type { NoteRecord } from "../../types";

interface BacklinkEntry {
  note: NoteRecord;
  context: string;
}

export function Backlinks() {
  const activeNote = useNotesStore((s) => s.activeNote);
  const openNote = useNotesStore((s) => s.openNote);
  const [backlinks, setBacklinks] = useState<BacklinkEntry[]>([]);
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    if (!activeNote?.id) {
      setBacklinks([]);
      return;
    }

    invoke<BacklinkEntry[]>("get_backlinks", { noteId: activeNote.id })
      .then(setBacklinks)
      .catch(() => setBacklinks([]));
  }, [activeNote?.id]);

  if (!activeNote) return null;

  return (
    <div className="border-t border-base-700/50 bg-base-850">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 px-4 py-2 text-xs font-semibold text-base-400 uppercase tracking-wider hover:bg-base-800 transition-colors"
      >
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          fill="currentColor"
          className={`transition-transform ${expanded ? "rotate-90" : ""}`}
        >
          <path d="M3 1l4 4-4 4V1z" />
        </svg>
        Backlinks
        {backlinks.length > 0 && (
          <span className="ml-auto text-accent-blue font-mono">
            {backlinks.length}
          </span>
        )}
      </button>
      {expanded && (
        <div className="px-4 pb-3">
          {backlinks.length === 0 ? (
            <p className="text-xs text-base-500 py-2">No backlinks yet</p>
          ) : (
            <div className="space-y-2">
              {backlinks.map((bl) => (
                <div
                  key={bl.note.id}
                  className="p-2 rounded bg-base-800 hover:bg-base-750 cursor-pointer transition-colors"
                  onClick={() => openNote(bl.note.path, bl.note.id)}
                >
                  <p className="text-sm text-base-200 font-medium">
                    {bl.note.title}
                  </p>
                  {bl.context && (
                    <p className="text-xs text-base-500 mt-1 truncate">
                      {bl.context}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
