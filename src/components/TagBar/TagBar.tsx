import { useEffect } from "react";
import { useMLStore } from "../../store/ml";
import { useNotesStore } from "../../store/notes";

export function TagBar() {
  const tags = useMLStore((s) => s.tags);
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const extractTags = useMLStore((s) => s.extractTags);
  const activeNote = useNotesStore((s) => s.activeNote);
  const activeContent = useNotesStore((s) => s.activeContent);

  useEffect(() => {
    if (!activeNote?.id || !sidecarRunning || !activeContent) return;

    const timer = setTimeout(() => {
      extractTags(activeNote.id, activeContent);
    }, 2000);

    return () => clearTimeout(timer);
  }, [activeNote?.id, activeContent, sidecarRunning, extractTags]);

  if (!sidecarRunning || tags.length === 0) return null;

  return (
    <div className="flex items-center gap-2 px-4 py-1.5 bg-base-850 border-t border-base-700/30">
      <span className="text-xs text-base-500 flex-shrink-0">Tags:</span>
      <div className="flex flex-wrap gap-1 overflow-hidden">
        {tags.map((t) => (
          <span
            key={t.tag}
            className="px-2 py-0.5 text-xs rounded-full bg-accent-teal/10 text-accent-teal border border-accent-teal/20"
            title={`Confidence: ${(t.score * 100).toFixed(0)}%`}
          >
            {t.tag}
          </span>
        ))}
      </div>
    </div>
  );
}
