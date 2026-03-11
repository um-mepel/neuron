import { useMLStore } from "../../store/ml";

export function MLStatus() {
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const isProcessing = useMLStore((s) => s.isProcessing);
  const isSyncing = useMLStore((s) => s.isSyncing);
  const setupStatus = useMLStore((s) => s.setupStatus);
  const recluster = useMLStore((s) => s.recluster);
  const topics = useMLStore((s) => s.topics);

  const statusText = sidecarRunning
    ? isSyncing
      ? setupStatus
      : isProcessing
        ? "Processing..."
        : `${topics.length} cluster${topics.length !== 1 ? "s" : ""}`
    : setupStatus;

  return (
    <div className="border-t border-base-700/30 px-3 py-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`w-2 h-2 rounded-full flex-shrink-0 ${
              sidecarRunning
                ? isSyncing || isProcessing
                  ? "bg-accent-amber animate-pulse"
                  : "bg-accent-lime"
                : "bg-accent-cyan animate-pulse"
            }`}
          />
          <span className="text-xs text-base-400 truncate" title={statusText}>
            {statusText}
          </span>
        </div>
        {sidecarRunning && (
          <button
            onClick={() => recluster()}
            disabled={isProcessing}
            className="p-1 rounded text-base-500 hover:text-accent-cyan hover:bg-base-700 transition-colors disabled:opacity-40 flex-shrink-0"
            title="Re-cluster notes"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="currentColor"
              className={isProcessing ? "animate-spin" : ""}
            >
              <path d="M6 1v2a3 3 0 11-2.12.88L2.47 2.47A5 5 0 106 1z" />
            </svg>
          </button>
        )}
      </div>
    </div>
  );
}
