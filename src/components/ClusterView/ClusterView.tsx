import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useMLStore } from "../../store/ml";
import { useNotesStore } from "../../store/notes";
import { useUIStore } from "../../store/ui";
import { CLUSTER_COLORS } from "../../types";
import type { ClusterInfo } from "../../types";

export function ClusterView() {
  const topics = useMLStore((s) => s.topics);
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const recluster = useMLStore((s) => s.recluster);
  const isProcessing = useMLStore((s) => s.isProcessing);
  const openNote = useNotesStore((s) => s.openNote);
  const forceViewMode = useUIStore((s) => s.forceViewMode);
  const [expandedCluster, setExpandedCluster] = useState<number | null>(null);

  useEffect(() => {
    if (sidecarRunning && topics.length === 0) {
      useMLStore.getState().getTopics();
    }
  }, [sidecarRunning]);

  return (
    <div className="flex-1 overflow-auto p-6">
      <div className="max-w-5xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-semibold text-base-100">Clusters</h1>
            <p className="text-sm text-base-400 mt-1">
              {topics.length} topic{topics.length !== 1 ? "s" : ""} discovered
            </p>
          </div>
          <button
            onClick={() => recluster()}
            disabled={isProcessing || !sidecarRunning}
            className="px-4 py-2 bg-accent-blue/10 text-accent-blue rounded-lg text-sm font-medium hover:bg-accent-blue/20 transition-colors disabled:opacity-40 disabled:cursor-not-allowed border border-accent-blue/20"
          >
            {isProcessing ? "Clustering..." : "Re-cluster"}
          </button>
        </div>

        {!sidecarRunning ? (
          <div className="text-center py-20 text-base-500">
            <p className="text-lg mb-2">ML sidecar not running</p>
            <p className="text-sm">Start the sidecar to enable clustering</p>
          </div>
        ) : topics.length === 0 ? (
          <div className="text-center py-20 text-base-500">
            <p className="text-lg mb-2">No clusters yet</p>
            <p className="text-sm">
              Add some notes and click Re-cluster to discover topics
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {topics.map((topic, idx) => (
              <ClusterCard
                key={topic.id}
                topic={topic}
                color={CLUSTER_COLORS[idx % CLUSTER_COLORS.length]}
                isExpanded={expandedCluster === topic.id}
                onToggle={() =>
                  setExpandedCluster(
                    expandedCluster === topic.id ? null : topic.id
                  )
                }
                onOpenNote={(path, id) => {
                  forceViewMode("editor");
                  openNote(path, id);
                }}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function ClusterCard({
  topic,
  color,
  isExpanded,
  onToggle,
  onOpenNote,
}: {
  topic: ClusterInfo;
  color: string;
  isExpanded: boolean;
  onToggle: () => void;
  onOpenNote: (path: string, id: string) => void;
}) {
  const [notes, setNotes] = useState<{ id: string; title: string; path: string }[]>([]);

  useEffect(() => {
    if (isExpanded && topic.notes.length > 0) {
      invoke<any[]>("list_notes").then((tree) => {
        const flat: any[] = [];
        const flatten = (entries: any[]) => {
          for (const e of entries) {
            if (!e.is_folder) flat.push(e);
            if (e.children?.length) flatten(e.children);
          }
        };
        flatten(tree);

        const matched = topic.notes
          .map((nid) => flat.find((n) => n.id === nid))
          .filter(Boolean);
        setNotes(matched);
      });
    }
  }, [isExpanded, topic.notes]);

  const keywords = topic.keywords.split(", ").filter(Boolean).slice(0, 5);
  const description =
    topic.description && topic.description.trim().length > 0
      ? topic.description
      : keywords.length > 0
      ? `Notes about ${keywords.slice(0, 3).join(", ")}`
      : "Mixed-topic cluster of related notes";

  return (
    <div
      className="rounded-xl border transition-all overflow-hidden cursor-pointer"
      style={{
        borderColor: `${color}30`,
        background: `linear-gradient(135deg, ${color}08, ${color}03)`,
      }}
      onClick={onToggle}
    >
      <div className="p-4">
        <div className="flex items-start justify-between mb-2">
          <div
            className="w-3 h-3 rounded-full flex-shrink-0 mt-1"
            style={{ backgroundColor: color, boxShadow: `0 0 8px ${color}60` }}
          />
          <span className="text-xs text-base-400 font-mono">
            {topic.size} note{topic.size !== 1 ? "s" : ""}
          </span>
        </div>

        <h3
          className="text-sm font-semibold"
          style={{ color }}
        >
          {topic.topic.replace(/_/g, " ")}
        </h3>
        <p className="text-xs text-base-400 mt-0.5 mb-2">
          {description}
        </p>

        <div className="flex flex-wrap gap-1">
          {keywords.map((kw) => (
            <span
              key={kw}
              className="px-2 py-0.5 text-xs rounded-full"
              style={{
                backgroundColor: `${color}15`,
                color: `${color}cc`,
                border: `1px solid ${color}25`,
              }}
            >
              {kw}
            </span>
          ))}
        </div>
      </div>

      {isExpanded && notes.length > 0 && (
        <div className="border-t px-4 py-3 space-y-1" style={{ borderColor: `${color}20` }}>
          {notes.map((note) => (
            <div
              key={note.id}
              className="text-sm text-base-300 hover:text-base-100 py-1 px-2 rounded hover:bg-base-800/50 transition-colors"
              onClick={(e) => {
                e.stopPropagation();
                onOpenNote(note.path, note.id);
              }}
            >
              {note.title}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
