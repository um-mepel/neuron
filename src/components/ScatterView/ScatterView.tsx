import { useEffect, useRef, useCallback } from "react";
import { useMLStore } from "../../store/ml";
import { useNotesStore } from "../../store/notes";
import { useUIStore } from "../../store/ui";
import { CLUSTER_COLORS } from "../../types";
import type { UmapCoord } from "../../types";

export function ScatterView() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const umapCoords = useMLStore((s) => s.umapCoords);
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const getUmapCoords = useMLStore((s) => s.getUmapCoords);
  const openNote = useNotesStore((s) => s.openNote);
  const forceViewMode = useUIStore((s) => s.forceViewMode);
  const fileTree = useNotesStore((s) => s.fileTree);
  const hoveredRef = useRef<UmapCoord | null>(null);

  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const dragRef = useRef({ dragging: false, startX: 0, startY: 0, panStartX: 0, panStartY: 0 });

  useEffect(() => {
    if (sidecarRunning && umapCoords.length === 0) {
      getUmapCoords();
    }
  }, [sidecarRunning]);

  const findNote = useCallback(
    (id: string): { title: string; path: string } | null => {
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

  const toScreen = useCallback(
    (coord: UmapCoord, rect: DOMRect, bounds: { minX: number; minY: number; scale: number }) => {
      const padding = 60;
      const baseX = padding + (coord.x - bounds.minX) * bounds.scale;
      const baseY = padding + (coord.y - bounds.minY) * bounds.scale;
      return {
        sx: (baseX + panRef.current.x) * zoomRef.current + rect.width / 2 * (1 - zoomRef.current),
        sy: (baseY + panRef.current.y) * zoomRef.current + rect.height / 2 * (1 - zoomRef.current),
      };
    },
    []
  );

  const getBounds = useCallback(() => {
    const xs = umapCoords.map((c) => c.x);
    const ys = umapCoords.map((c) => c.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const container = containerRef.current;
    if (!container) return { minX, minY, scale: 1 };
    const rect = container.getBoundingClientRect();
    const padding = 60;
    const scaleX = (rect.width - padding * 2) / (maxX - minX || 1);
    const scaleY = (rect.height - padding * 2) / (maxY - minY || 1);
    return { minX, minY, scale: Math.min(scaleX, scaleY) };
  }, [umapCoords]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container || umapCoords.length === 0) return;

    const rect = container.getBoundingClientRect();
    canvas.width = rect.width * devicePixelRatio;
    canvas.height = rect.height * devicePixelRatio;
    canvas.style.width = `${rect.width}px`;
    canvas.style.height = `${rect.height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.scale(devicePixelRatio, devicePixelRatio);
    ctx.fillStyle = "#0a0a14";
    ctx.fillRect(0, 0, rect.width, rect.height);

    const bounds = getBounds();

    for (const coord of umapCoords) {
      const { sx, sy } = toScreen(coord, rect, bounds);

      if (sx < -20 || sx > rect.width + 20 || sy < -20 || sy > rect.height + 20) continue;

      const color =
        coord.cluster >= 0
          ? CLUSTER_COLORS[coord.cluster % CLUSTER_COLORS.length]
          : "#3a3a5c";

      const isHovered = hoveredRef.current?.id === coord.id;
      const radius = (isHovered ? 7 : 4) * zoomRef.current;

      ctx.beginPath();
      ctx.arc(sx, sy, radius + 4, 0, Math.PI * 2);
      const gradient = ctx.createRadialGradient(sx, sy, radius, sx, sy, radius + 4);
      gradient.addColorStop(0, `${color}30`);
      gradient.addColorStop(1, `${color}00`);
      ctx.fillStyle = gradient;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();

      if (isHovered) {
        const note = findNote(coord.id);
        const label = note?.title || coord.id.slice(0, 8);
        ctx.font = `${12 * Math.min(zoomRef.current, 1.5)}px Inter, system-ui, sans-serif`;
        ctx.fillStyle = "#cdd6f4";
        ctx.textAlign = "center";
        ctx.fillText(label, sx, sy - radius - 8);
      }
    }
  }, [umapCoords, findNote, getBounds, toScreen]);

  useEffect(() => {
    draw();
    const handleResize = () => draw();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [draw]);

  const hitTest = useCallback(
    (mouseX: number, mouseY: number): UmapCoord | null => {
      const container = containerRef.current;
      if (!container || umapCoords.length === 0) return null;

      const rect = container.getBoundingClientRect();
      const bounds = getBounds();
      let closest: UmapCoord | null = null;
      let closestDist = Infinity;

      for (const coord of umapCoords) {
        const { sx, sy } = toScreen(coord, rect, bounds);
        const dist = Math.hypot(mouseX - sx, mouseY - sy);
        const threshold = 20 * zoomRef.current;
        if (dist < threshold && dist < closestDist) {
          closest = coord;
          closestDist = dist;
        }
      }
      return closest;
    },
    [umapCoords, getBounds, toScreen]
  );

  const handleMouseMove = useCallback(
    (e: React.MouseEvent) => {
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      if (dragRef.current.dragging) {
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        panRef.current.x = dragRef.current.panStartX + dx / zoomRef.current;
        panRef.current.y = dragRef.current.panStartY + dy / zoomRef.current;
        draw();
        return;
      }

      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const closest = hitTest(mouseX, mouseY);

      if (hoveredRef.current?.id !== closest?.id) {
        hoveredRef.current = closest;
        canvas.style.cursor = closest ? "pointer" : "grab";
        draw();
      }
    },
    [draw, hitTest]
  );

  const handleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const hit = hitTest(mouseX, mouseY);
      if (!hit) {
        dragRef.current = {
          dragging: true,
          startX: e.clientX,
          startY: e.clientY,
          panStartX: panRef.current.x,
          panStartY: panRef.current.y,
        };
        if (canvasRef.current) canvasRef.current.style.cursor = "grabbing";
      }
    },
    [hitTest]
  );

  const handleMouseUp = useCallback(() => {
    dragRef.current.dragging = false;
    if (canvasRef.current) {
      canvasRef.current.style.cursor = hoveredRef.current ? "pointer" : "grab";
    }
  }, []);

  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY > 0 ? 0.9 : 1.1;
      zoomRef.current = Math.max(0.3, Math.min(5, zoomRef.current * delta));
      draw();
    },
    [draw]
  );

  const handleDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const hit = hitTest(mouseX, mouseY);
      if (hit) {
        const note = findNote(hit.id);
        if (note) {
          forceViewMode("editor");
          openNote(note.path, hit.id);
        }
      }
    },
    [hitTest, findNote, openNote, forceViewMode]
  );

  if (!sidecarRunning) {
    return (
      <div className="flex-1 flex items-center justify-center text-base-500">
        <p>ML sidecar not running</p>
      </div>
    );
  }

  if (umapCoords.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-base-500">
        <div className="text-center">
          <p className="text-lg mb-2">No UMAP data yet</p>
          <p className="text-sm">Cluster your notes first to see the scatter plot</p>
          <button
            onClick={() => getUmapCoords()}
            className="mt-4 px-4 py-2 bg-base-700 hover:bg-base-600 text-base-200 rounded-lg text-sm transition-colors"
          >
            Load UMAP Coordinates
          </button>
        </div>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="flex-1 relative bg-base-950 overflow-hidden">
      <canvas
        ref={canvasRef}
        onMouseMove={handleMouseMove}
        onMouseDown={handleMouseDown}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        onDoubleClick={handleDoubleClick}
        className="absolute inset-0"
        style={{ cursor: "grab" }}
      />
      <div className="absolute top-4 right-4 bg-base-900/70 backdrop-blur-sm rounded-lg p-3 text-xs text-base-500 border border-base-800/40 pointer-events-none">
        {umapCoords.length} notes plotted
        <br />
        <span className="text-base-600">scroll to zoom · drag to pan · double-click to open</span>
      </div>
    </div>
  );
}
