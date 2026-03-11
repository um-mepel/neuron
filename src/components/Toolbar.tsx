import { useUIStore } from "../store/ui";
import { useNotesStore } from "../store/notes";
import { useMLStore } from "../store/ml";
import { NeuronLogo } from "./Logo/NeuronLogo";
import type { ViewMode } from "../types";

const VIEW_MODES: { mode: ViewMode; label: string; icon: string }[] = [
  { mode: "editor", label: "Editor", icon: "⌘" },
  { mode: "graph", label: "Graph", icon: "◈" },
  { mode: "clusters", label: "Clusters", icon: "◉" },
  { mode: "scatter", label: "Scatter", icon: "⊙" },
];

export function Toolbar() {
  const viewMode = useUIStore((s) => s.viewMode);
  const setViewMode = useUIStore((s) => s.setViewMode);
  const toggleSidebar = useUIStore((s) => s.toggleSidebar);
  const isDirty = useNotesStore((s) => s.isDirty);
  const activeNote = useNotesStore((s) => s.activeNote);
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const isProcessing = useMLStore((s) => s.isProcessing);

  return (
    <div
      className="h-11 flex items-center justify-between px-3 bg-base-850 border-b border-base-700/50 select-none"
      data-tauri-drag-region
    >
      <div className="flex items-center gap-3">
        <button
          onClick={toggleSidebar}
          className="p-1.5 rounded hover:bg-base-700 text-base-400 hover:text-base-200 transition-colors"
          title="Toggle sidebar"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <rect x="2" y="3" width="12" height="1.5" rx="0.5" />
            <rect x="2" y="7" width="12" height="1.5" rx="0.5" />
            <rect x="2" y="11" width="12" height="1.5" rx="0.5" />
          </svg>
        </button>

        <div className="flex items-center gap-2">
          <NeuronLogo size={20} animated={isProcessing} />
          <span className="text-sm font-semibold text-base-300 tracking-tight">
            Neuron
          </span>
        </div>

        {activeNote && (
          <>
            <span className="text-base-600">/</span>
            <span className="text-sm text-base-300 flex items-center gap-1.5">
              {activeNote.title}
              {isDirty && (
                <span
                  className="w-2 h-2 rounded-full bg-accent-amber"
                  title="Unsaved changes"
                />
              )}
            </span>
          </>
        )}
      </div>

      <div className="flex items-center gap-1">
        {VIEW_MODES.map(({ mode, label, icon }) => (
          <button
            key={mode}
            onClick={() => setViewMode(mode)}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${
              viewMode === mode
                ? "bg-base-700 text-accent-blue"
                : "text-base-400 hover:text-base-200 hover:bg-base-700/50"
            }`}
            title={label}
          >
            <span className="mr-1">{icon}</span>
            {label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <div
          className={`w-1.5 h-1.5 rounded-full ${
            sidecarRunning
              ? isProcessing
                ? "bg-accent-amber animate-pulse"
                : "bg-accent-lime"
              : "bg-base-500"
          }`}
          title={
            sidecarRunning
              ? isProcessing
                ? "ML processing..."
                : "ML ready"
              : "ML offline"
          }
        />
      </div>
    </div>
  );
}
