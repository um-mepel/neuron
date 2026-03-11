import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNotesStore } from "../../store/notes";
import { useMLStore } from "../../store/ml";
import { useUIStore } from "../../store/ui";
import type { NoteRecord } from "../../types";

interface RelatedNote {
  note: NoteRecord | null;
  id: string;
  score: number;
}

export function RelatedNotes() {
  const rightPanelOpen = useUIStore((s) => s.rightPanelOpen);
  const activeNote = useNotesStore((s) => s.activeNote);
  const openNote = useNotesStore((s) => s.openNote);
  const neighbors = useMLStore((s) => s.neighbors);
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const tags = useMLStore((s) => s.tags);
  const [relatedNotes, setRelatedNotes] = useState<RelatedNote[]>([]);

  useEffect(() => {
    if (!neighbors.length) {
      setRelatedNotes([]);
      return;
    }

    const fetchNotes = async () => {
      const results: RelatedNote[] = [];
      for (const neighbor of neighbors.slice(0, 5)) {
        try {
          const notes = await invoke<
            { id: string; title: string; path: string }[]
          >("list_notes");
          const findInTree = (
            entries: any[]
          ): { id: string; title: string; path: string } | null => {
            for (const e of entries) {
              if (e.id === neighbor.id) return e;
              if (e.children?.length) {
                const found = findInTree(e.children);
                if (found) return found;
              }
            }
            return null;
          };
          const found = findInTree(notes);
          results.push({
            note: found
              ? {
                  id: found.id,
                  title: found.title,
                  path: found.path,
                  content_hash: "",
                  created_at: 0,
                  updated_at: 0,
                }
              : null,
            id: neighbor.id,
            score: neighbor.score,
          });
        } catch {
          results.push({ note: null, id: neighbor.id, score: neighbor.score });
        }
      }
      setRelatedNotes(results);
    };

    fetchNotes();
  }, [neighbors]);

  if (!rightPanelOpen) return null;

  return (
    <div className="w-64 border-l border-base-700/50 bg-base-850 flex flex-col overflow-hidden">
      <div className="px-3 py-2 border-b border-base-700/30">
        <span className="text-xs font-semibold text-base-400 uppercase tracking-wider">
          Related Notes
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {!sidecarRunning ? (
          <p className="text-xs text-base-500 py-4 text-center">
            ML sidecar not running
          </p>
        ) : !activeNote ? (
          <p className="text-xs text-base-500 py-4 text-center">
            Open a note to see related notes
          </p>
        ) : relatedNotes.length === 0 ? (
          <p className="text-xs text-base-500 py-4 text-center">
            No related notes found yet
          </p>
        ) : (
          relatedNotes.map((rn) => (
            <div
              key={rn.id}
              className="p-2 rounded bg-base-800 hover:bg-base-750 cursor-pointer transition-colors"
              onClick={() => {
                if (rn.note) openNote(rn.note.path, rn.note.id);
              }}
            >
              <div className="flex items-center justify-between">
                <p className="text-sm text-base-200 truncate">
                  {rn.note?.title || rn.id}
                </p>
                <span className="text-xs text-accent-cyan font-mono ml-2 flex-shrink-0">
                  {(rn.score * 100).toFixed(0)}%
                </span>
              </div>
            </div>
          ))
        )}
      </div>

      {tags.length > 0 && (
        <div className="border-t border-base-700/30 p-3">
          <span className="text-xs font-semibold text-base-400 uppercase tracking-wider">
            Suggested Tags
          </span>
          <div className="flex flex-wrap gap-1 mt-2">
            {tags.map((t) => (
              <span
                key={t.tag}
                className="px-2 py-0.5 text-xs rounded-full bg-accent-purple/20 text-accent-purple border border-accent-purple/30"
              >
                {t.tag}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
