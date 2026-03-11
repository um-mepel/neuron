import { useState, useCallback, useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useNotesStore } from "../../store/notes";
import { useMLStore } from "../../store/ml";
import { useUIStore } from "../../store/ui";
import type { NoteRecord, Neighbor } from "../../types";

export function SearchModal() {
  const [query, setQuery] = useState("");
  const [textResults, setTextResults] = useState<NoteRecord[]>([]);
  const [semanticResults, setSemanticResults] = useState<Neighbor[]>([]);
  const [mode, setMode] = useState<"text" | "semantic">("text");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const openNote = useNotesStore((s) => s.openNote);
  const fileTree = useNotesStore((s) => s.fileTree);
  const toggleSearch = useUIStore((s) => s.toggleSearch);
  const forceViewMode = useUIStore((s) => s.forceViewMode);
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const semanticSearch = useMLStore((s) => s.semanticSearch);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const findInTree = useCallback(
    (id: string): { title: string; path: string; id: string } | null => {
      const search = (entries: any[]): any => {
        for (const e of entries) {
          if (e.id === id) return e;
          if (e.children?.length) {
            const found = search(e.children);
            if (found) return found;
          }
        }
        return null;
      };
      return search(fileTree);
    },
    [fileTree]
  );

  const doSearch = useCallback(
    async (q: string) => {
      if (!q.trim()) {
        setTextResults([]);
        setSemanticResults([]);
        return;
      }

      if (mode === "text") {
        try {
          const results = await invoke<NoteRecord[]>("search_notes", {
            query: q,
          });
          setTextResults(results);
          setSelectedIndex(0);
        } catch {
          setTextResults([]);
        }
      } else {
        if (sidecarRunning) {
          const results = await semanticSearch(q, 10);
          setSemanticResults(results);
          setSelectedIndex(0);
        }
      }
    },
    [mode, sidecarRunning, semanticSearch]
  );

  useEffect(() => {
    const timer = setTimeout(() => doSearch(query), 200);
    return () => clearTimeout(timer);
  }, [query, doSearch]);

  const results =
    mode === "text"
      ? textResults.map((r) => ({ id: r.id, title: r.title, path: r.path, score: undefined }))
      : semanticResults.map((r) => {
          const note = findInTree(r.id);
          return {
            id: r.id,
            title: note?.title || r.id.slice(0, 12),
            path: note?.path || "",
            score: r.score,
          };
        });

  const handleSelect = useCallback(
    (item: { id: string; path: string }) => {
      if (item.path) {
        forceViewMode("editor");
        openNote(item.path, item.id);
      }
      toggleSearch();
    },
    [openNote, toggleSearch, forceViewMode]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") {
        toggleSearch();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, results.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter" && results[selectedIndex]) {
        handleSelect(results[selectedIndex]);
      } else if (e.key === "Tab") {
        e.preventDefault();
        setMode((m) => (m === "text" ? "semantic" : "text"));
      }
    },
    [toggleSearch, results, selectedIndex, handleSelect]
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[20vh] bg-black/50 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) toggleSearch();
      }}
    >
      <div className="w-full max-w-xl bg-base-850 rounded-xl border border-base-700/50 shadow-2xl overflow-hidden">
        <div className="flex items-center border-b border-base-700/30">
          <div className="flex items-center gap-1 px-3">
            <button
              onClick={() => setMode("text")}
              className={`px-2 py-1.5 text-xs rounded transition-colors ${
                mode === "text"
                  ? "bg-base-700 text-base-100"
                  : "text-base-500 hover:text-base-300"
              }`}
            >
              Text
            </button>
            <button
              onClick={() => setMode("semantic")}
              className={`px-2 py-1.5 text-xs rounded transition-colors ${
                mode === "semantic"
                  ? "bg-accent-cyan/20 text-accent-cyan"
                  : "text-base-500 hover:text-base-300"
              }`}
              disabled={!sidecarRunning}
            >
              Semantic
            </button>
          </div>
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              mode === "text" ? "Search notes..." : "Search by meaning..."
            }
            className="flex-1 bg-transparent text-base-100 text-sm px-3 py-3 focus:outline-none placeholder-base-500"
          />
          <span className="text-xs text-base-600 px-3">TAB to toggle</span>
        </div>

        <div className="max-h-80 overflow-y-auto">
          {results.length === 0 && query.trim() ? (
            <div className="px-4 py-6 text-center text-base-500 text-sm">
              No results found
            </div>
          ) : (
            results.map((item, idx) => (
              <div
                key={item.id}
                className={`flex items-center justify-between px-4 py-2.5 cursor-pointer transition-colors ${
                  idx === selectedIndex
                    ? "bg-accent-blue/10"
                    : "hover:bg-base-800"
                }`}
                onClick={() => handleSelect(item)}
                onMouseEnter={() => setSelectedIndex(idx)}
              >
                <span className="text-sm text-base-200 truncate">
                  {item.title}
                </span>
                {item.score !== undefined && (
                  <span className="text-xs text-accent-cyan font-mono ml-2 flex-shrink-0">
                    {(item.score * 100).toFixed(0)}%
                  </span>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
