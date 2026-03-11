import { useEffect, useCallback } from "react";
import { listen } from "@tauri-apps/api/event";
import { Sidebar } from "./components/Sidebar/Sidebar";
import { Editor } from "./components/Editor/Editor";
import { VaultSelect } from "./components/VaultSelect/VaultSelect";
import { Toolbar } from "./components/Toolbar";
import { ClusterView } from "./components/ClusterView/ClusterView";
import { ScatterView } from "./components/ScatterView/ScatterView";
import { NeuralGraph } from "./components/NeuralGraph/NeuralGraph";
import { CanvasView } from "./components/Canvas/CanvasView";
import { SearchModal } from "./components/Search/SearchModal";
import { NeuronLogo } from "./components/Logo/NeuronLogo";
import { useNotesStore } from "./store/notes";
import { useUIStore } from "./store/ui";
import { useMLStore } from "./store/ml";

export default function App() {
  const loadFileTree = useNotesStore((s) => s.loadFileTree);
  const viewMode = useUIStore((s) => s.viewMode);
  const searchOpen = useUIStore((s) => s.searchOpen);
  const initListener = useMLStore((s) => s.initListener);

  const loadVaultPath = useNotesStore((s) => s.loadVaultPath);

  useEffect(() => {
    loadVaultPath();
    loadFileTree();
  }, [loadVaultPath, loadFileTree]);

  // Listen for ML setup progress events (Rust auto-starts the sidecar)
  useEffect(() => {
    const cleanup = initListener();
    return cleanup;
  }, [initListener]);

  useEffect(() => {
    const unlisten = listen<string[]>("vault-changed", () => {
      loadFileTree();
    });
    return () => {
      unlisten.then((fn) => fn());
    };
  }, [loadFileTree]);

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "s") {
      e.preventDefault();
      useNotesStore.getState().saveActiveNote();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "p") {
      e.preventDefault();
      useUIStore.getState().toggleSearch();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "b") {
      e.preventDefault();
      useUIStore.getState().toggleSidebar();
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
      e.preventDefault();
      useUIStore.getState().toggleRightPanel();
    }
  }, []);

  useEffect(() => {
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleKeyDown]);

  return (
    <div className="flex flex-col h-screen w-screen bg-base-900 text-base-100 overflow-hidden">
      <Toolbar />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar />
        <MainContent viewMode={viewMode} />
      </div>
      {searchOpen && <SearchModal />}
    </div>
  );
}

function MainContent({ viewMode }: { viewMode: string }) {
  const activeNote = useNotesStore((s) => s.activeNote);

  switch (viewMode) {
    case "editor":
      if (!activeNote) return <EmptyState />;
      return <Editor />;
    case "graph":
      return <NeuralGraph />;
    case "clusters":
      return <ClusterView />;
    case "scatter":
      return <ScatterView />;
    case "canvas":
      return <CanvasView />;
    default:
      return <Editor />;
  }
}

function EmptyState() {
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const setupStatus = useMLStore((s) => s.setupStatus);

  return (
    <div className="flex-1 flex items-center justify-center text-base-400">
      <div className="text-center max-w-md">
        <div className="flex justify-center mb-6">
          <NeuronLogo size={80} animated />
        </div>
        <h2 className="text-2xl font-bold mb-1 text-base-100 tracking-tight">
          Neuron
        </h2>
        <p className="text-sm text-base-500 leading-relaxed mb-6">
          Your ideas, clustered and connected. Select a note or create a new one
          to get started.
        </p>
        <div className="flex items-center justify-center gap-2 mb-6">
          <div
            className={`w-2 h-2 rounded-full ${
              sidecarRunning ? "bg-accent-lime" : "bg-accent-amber animate-pulse"
            }`}
          />
          <span className="text-xs text-base-500">
            {sidecarRunning ? "ML engine ready" : setupStatus}
          </span>
        </div>
        <VaultSelect />
      </div>
    </div>
  );
}
