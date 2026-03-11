import { useState, useCallback } from "react";
import { useMLStore } from "../../store/ml";
import { CLUSTER_COLORS } from "../../types";
import type { ClusterInfo } from "../../types";

export function MergePanel() {
  const topics = useMLStore((s) => s.topics);
  const mergeClusters = useMLStore((s) => s.mergeClusters);
  const recluster = useMLStore((s) => s.recluster);
  const isProcessing = useMLStore((s) => s.isProcessing);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<"merge" | "view">("view");

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleMerge = useCallback(async () => {
    if (selectedIds.size < 2) return;
    await mergeClusters(Array.from(selectedIds));
    setSelectedIds(new Set());
    setMode("view");
  }, [selectedIds, mergeClusters]);

  return (
    <div className="flex-1 overflow-auto p-6">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-xl font-semibold text-base-100">
              Manage Clusters
            </h1>
            <p className="text-sm text-base-400 mt-1">
              Merge or reorganize topic clusters
            </p>
          </div>
          <div className="flex gap-2">
            {mode === "merge" ? (
              <>
                <button
                  onClick={() => {
                    setMode("view");
                    setSelectedIds(new Set());
                  }}
                  className="px-3 py-1.5 text-xs text-base-400 hover:text-base-200 bg-base-700 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleMerge}
                  disabled={selectedIds.size < 2 || isProcessing}
                  className="px-3 py-1.5 text-xs bg-accent-magenta/20 text-accent-magenta rounded-lg transition-colors disabled:opacity-40 border border-accent-magenta/30"
                >
                  Merge {selectedIds.size} Clusters
                </button>
              </>
            ) : (
              <button
                onClick={() => setMode("merge")}
                className="px-3 py-1.5 text-xs text-base-300 bg-base-700 rounded-lg hover:bg-base-600 transition-colors"
              >
                Select to Merge
              </button>
            )}
          </div>
        </div>

        <div className="space-y-3">
          {topics.map((topic, idx) => {
            const color = CLUSTER_COLORS[idx % CLUSTER_COLORS.length];
            const isSelected = selectedIds.has(topic.id.toString());

            return (
              <div
                key={topic.id}
                className={`p-4 rounded-xl border transition-all ${
                  mode === "merge" ? "cursor-pointer" : ""
                }`}
                style={{
                  borderColor: isSelected ? color : `${color}20`,
                  backgroundColor: isSelected
                    ? `${color}10`
                    : `${color}05`,
                }}
                onClick={() => {
                  if (mode === "merge") toggleSelect(topic.id.toString());
                }}
              >
                <div className="flex items-center gap-3">
                  {mode === "merge" && (
                    <div
                      className="w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0"
                      style={{
                        borderColor: color,
                        backgroundColor: isSelected ? color : "transparent",
                      }}
                    >
                      {isSelected && (
                        <svg
                          width="10"
                          height="10"
                          viewBox="0 0 10 10"
                          fill="#050510"
                        >
                          <path d="M2 5l2 2 4-4" stroke="#050510" strokeWidth="2" fill="none" />
                        </svg>
                      )}
                    </div>
                  )}

                  <div
                    className="w-3 h-3 rounded-full flex-shrink-0"
                    style={{
                      backgroundColor: color,
                      boxShadow: `0 0 8px ${color}60`,
                    }}
                  />

                  <div className="flex-1 min-w-0">
                    <h3 className="text-sm font-semibold" style={{ color }}>
                      {topic.topic.replace(/_/g, " ")}
                    </h3>
                    <p className="text-xs text-base-400 mt-0.5">
                      {topic.size} note{topic.size !== 1 ? "s" : ""} &middot;{" "}
                      {topic.keywords}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
