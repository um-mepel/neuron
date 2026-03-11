import {
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { useUIStore } from "../../store/ui";
import { useNotesStore } from "../../store/notes";
import type { CanvasNode, CanvasEdge, CanvasData, NoteEntry } from "../../types";

const MIN_ZOOM = 0.15;
const MAX_ZOOM = 3;
const DEFAULT_CARD_W = 260;
const DEFAULT_CARD_H = 160;
const DEFAULT_TEXT_H = 120;
const SAVE_DEBOUNCE = 1000;
const PORT_RADIUS = 6;
const GRID_SIZE = 20;

type DragMode =
  | { kind: "none" }
  | { kind: "pan"; startX: number; startY: number; startPanX: number; startPanY: number }
  | { kind: "move"; nodeId: string; offsetX: number; offsetY: number }
  | { kind: "resize"; nodeId: string; startW: number; startH: number; startMouseX: number; startMouseY: number }
  | { kind: "edge"; fromId: string; fromPort: string; mouseX: number; mouseY: number };

function snapToGrid(v: number): number {
  return Math.round(v / GRID_SIZE) * GRID_SIZE;
}

function generateId(): string {
  return "c" + Math.random().toString(36).slice(2, 10);
}

function getPortPos(
  node: CanvasNode,
  port: string
): { x: number; y: number } {
  switch (port) {
    case "top":
      return { x: node.x + node.width / 2, y: node.y };
    case "bottom":
      return { x: node.x + node.width / 2, y: node.y + node.height };
    case "left":
      return { x: node.x, y: node.y + node.height / 2 };
    case "right":
      return { x: node.x + node.width, y: node.y + node.height / 2 };
    default:
      return { x: node.x + node.width / 2, y: node.y + node.height / 2 };
  }
}

function closestPort(node: CanvasNode, px: number, py: number): string {
  const ports = ["top", "bottom", "left", "right"];
  let best = "top";
  let bestDist = Infinity;
  for (const p of ports) {
    const pos = getPortPos(node, p);
    const d = Math.hypot(pos.x - px, pos.y - py);
    if (d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}

function edgePath(
  from: CanvasNode,
  to: CanvasNode,
  fromPort: string,
  toPort: string
): string {
  const a = getPortPos(from, fromPort);
  const b = getPortPos(to, toPort);

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  const curve = Math.min(dist * 0.4, 80);

  let c1x = a.x,
    c1y = a.y,
    c2x = b.x,
    c2y = b.y;

  if (fromPort === "right") c1x += curve;
  else if (fromPort === "left") c1x -= curve;
  else if (fromPort === "bottom") c1y += curve;
  else c1y -= curve;

  if (toPort === "right") c2x += curve;
  else if (toPort === "left") c2x -= curve;
  else if (toPort === "bottom") c2y += curve;
  else c2y -= curve;

  return `M ${a.x} ${a.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${b.x} ${b.y}`;
}

function bestPortPair(
  from: CanvasNode,
  to: CanvasNode
): [string, string] {
  const fromCenter = {
    x: from.x + from.width / 2,
    y: from.y + from.height / 2,
  };
  const toCenter = {
    x: to.x + to.width / 2,
    y: to.y + to.height / 2,
  };
  return [
    closestPort(from, toCenter.x, toCenter.y),
    closestPort(to, fromCenter.x, fromCenter.y),
  ];
}

export function CanvasView() {
  const activeCanvasPath = useUIStore((s) => s.activeCanvasPath);
  const forceViewMode = useUIStore((s) => s.forceViewMode);
  const openNote = useNotesStore((s) => s.openNote);
  const fileTree = useNotesStore((s) => s.fileTree);

  const [nodes, setNodes] = useState<CanvasNode[]>([]);
  const [edges, setEdges] = useState<CanvasEdge[]>([]);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<DragMode>({ kind: "none" });
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [showNotePicker, setShowNotePicker] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dataRef = useRef<CanvasData>({ nodes: [], edges: [] });

  // Keep ref in sync
  useEffect(() => {
    dataRef.current = { nodes, edges };
  }, [nodes, edges]);

  // Load canvas data
  useEffect(() => {
    if (!activeCanvasPath) return;
    (async () => {
      try {
        const raw = await invoke<string>("read_canvas", {
          path: activeCanvasPath,
        });
        const data: CanvasData = JSON.parse(raw);
        // Strip out any note cards pointing at notes inside folders.
        // For now, canvases are restricted to notes at the vault root only.
        const cleanedNodes = (data.nodes || []).filter(
          (n) => !(n.type === "note" && n.notePath && n.notePath.includes("/"))
        );
        setNodes(cleanedNodes);
        setEdges(data.edges || []);
        setPanX(0);
        setPanY(0);
        setZoom(1);
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      } catch {
        setNodes([]);
        setEdges([]);
      }
    })();
  }, [activeCanvasPath]);

  // Auto-save
  const scheduleSave = useCallback(() => {
    if (!activeCanvasPath) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      try {
        await invoke("save_canvas", {
          path: activeCanvasPath,
          data: JSON.stringify(dataRef.current),
        });
      } catch (e) {
        console.error("Canvas save failed:", e);
      }
    }, SAVE_DEBOUNCE);
  }, [activeCanvasPath]);

  // Cleanup save timer
  useEffect(() => {
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        // Final save on unmount
        if (activeCanvasPath) {
          invoke("save_canvas", {
            path: activeCanvasPath,
            data: JSON.stringify(dataRef.current),
          }).catch(() => {});
        }
      }
    };
  }, [activeCanvasPath]);

  const nodeMap = useMemo(() => {
    const m = new Map<string, CanvasNode>();
    for (const n of nodes) m.set(n.id, n);
    return m;
  }, [nodes]);

  // Screen coords -> canvas coords
  const screenToCanvas = useCallback(
    (sx: number, sy: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (sx - rect.left - panX) / zoom,
        y: (sy - rect.top - panY) / zoom,
      };
    },
    [panX, panY, zoom]
  );

  // Zoom handler
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      e.preventDefault();
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;

      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom * factor));

      setPanX(mouseX - (mouseX - panX) * (newZoom / zoom));
      setPanY(mouseY - (mouseY - panY) * (newZoom / zoom));
      setZoom(newZoom);
    },
    [zoom, panX, panY]
  );

  // Mouse down on canvas background => pan
  const handleBgMouseDown = useCallback(
    (e: ReactMouseEvent) => {
      if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
        setDrag({
          kind: "pan",
          startX: e.clientX,
          startY: e.clientY,
          startPanX: panX,
          startPanY: panY,
        });
        e.preventDefault();
      } else if (e.button === 0) {
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      }
    },
    [panX, panY]
  );

  // Node header mousedown => move
  const handleNodeMouseDown = useCallback(
    (e: ReactMouseEvent, nodeId: string) => {
      e.stopPropagation();
      const node = nodeMap.get(nodeId);
      if (!node) return;
      const pos = screenToCanvas(e.clientX, e.clientY);
      setDrag({
        kind: "move",
        nodeId,
        offsetX: pos.x - node.x,
        offsetY: pos.y - node.y,
      });
      setSelectedNodeId(nodeId);
      setSelectedEdgeId(null);
    },
    [nodeMap, screenToCanvas]
  );

  // Resize handle
  const handleResizeMouseDown = useCallback(
    (e: ReactMouseEvent, nodeId: string) => {
      e.stopPropagation();
      const node = nodeMap.get(nodeId);
      if (!node) return;
      setDrag({
        kind: "resize",
        nodeId,
        startW: node.width,
        startH: node.height,
        startMouseX: e.clientX,
        startMouseY: e.clientY,
      });
    },
    [nodeMap]
  );

  // Port click => start edge
  const handlePortMouseDown = useCallback(
    (e: ReactMouseEvent, nodeId: string, port: string) => {
      e.stopPropagation();
      setDrag({
        kind: "edge",
        fromId: nodeId,
        fromPort: port,
        mouseX: e.clientX,
        mouseY: e.clientY,
      });
    },
    []
  );

  // Global mouse move
  useEffect(() => {
    const onMove = (e: globalThis.MouseEvent) => {
      if (drag.kind === "pan") {
        setPanX(drag.startPanX + (e.clientX - drag.startX));
        setPanY(drag.startPanY + (e.clientY - drag.startY));
      } else if (drag.kind === "move") {
        const pos = screenToCanvas(e.clientX, e.clientY);
        setNodes((prev) =>
          prev.map((n) =>
            n.id === drag.nodeId
              ? { ...n, x: snapToGrid(pos.x - drag.offsetX), y: snapToGrid(pos.y - drag.offsetY) }
              : n
          )
        );
      } else if (drag.kind === "resize") {
        const dw = (e.clientX - drag.startMouseX) / zoom;
        const dh = (e.clientY - drag.startMouseY) / zoom;
        setNodes((prev) =>
          prev.map((n) =>
            n.id === drag.nodeId
              ? {
                  ...n,
                  width: Math.max(160, snapToGrid(drag.startW + dw)),
                  height: Math.max(80, snapToGrid(drag.startH + dh)),
                }
              : n
          )
        );
      } else if (drag.kind === "edge") {
        setDrag({ ...drag, mouseX: e.clientX, mouseY: e.clientY });
      }
    };

    const onUp = (e: globalThis.MouseEvent) => {
      if (drag.kind === "edge") {
        const pos = screenToCanvas(e.clientX, e.clientY);
        // Find node under cursor
        const target = nodes.find(
          (n) =>
            n.id !== drag.fromId &&
            pos.x >= n.x &&
            pos.x <= n.x + n.width &&
            pos.y >= n.y &&
            pos.y <= n.y + n.height
        );
        if (target) {
          const fromNode = nodeMap.get(drag.fromId);
          if (fromNode) {
            const exists = edges.some(
              (e) =>
                (e.from === drag.fromId && e.to === target.id) ||
                (e.from === target.id && e.to === drag.fromId)
            );
            if (!exists) {
              setEdges((prev) => [
                ...prev,
                {
                  id: generateId(),
                  from: drag.fromId,
                  to: target.id,
                  label: "",
                },
              ]);
              scheduleSave();
            }
          }
        }
      }
      if (drag.kind === "move" || drag.kind === "resize") {
        scheduleSave();
      }
      setDrag({ kind: "none" });
    };

    if (drag.kind !== "none") {
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
      return () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };
    }
  }, [drag, nodes, edges, nodeMap, screenToCanvas, zoom, scheduleSave]);

  // Delete key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Delete" || e.key === "Backspace") {
        const active = document.activeElement;
        if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) return;

        if (selectedEdgeId) {
          setEdges((prev) => prev.filter((edge) => edge.id !== selectedEdgeId));
          setSelectedEdgeId(null);
          scheduleSave();
        } else if (selectedNodeId) {
          setNodes((prev) => prev.filter((n) => n.id !== selectedNodeId));
          setEdges((prev) =>
            prev.filter((e) => e.from !== selectedNodeId && e.to !== selectedNodeId)
          );
          setSelectedNodeId(null);
          scheduleSave();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedNodeId, selectedEdgeId, scheduleSave]);

  // Add a text block
  const addTextBlock = useCallback(() => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const cx = (rect.width / 2 - panX) / zoom;
    const cy = (rect.height / 2 - panY) / zoom;
    const newNode: CanvasNode = {
      id: generateId(),
      type: "text",
      x: snapToGrid(cx - DEFAULT_CARD_W / 2),
      y: snapToGrid(cy - DEFAULT_TEXT_H / 2),
      width: DEFAULT_CARD_W,
      height: DEFAULT_TEXT_H,
      content: "",
    };
    setNodes((prev) => [...prev, newNode]);
    setSelectedNodeId(newNode.id);
    scheduleSave();
  }, [panX, panY, zoom, scheduleSave]);

  // Flatten file tree for note picker
  // For now, canvases only support notes at the vault root (no folders)
  const flatNotes = useMemo(() => {
    const result: { id: string; title: string; path: string }[] = [];
    const walk = (entries: NoteEntry[]) => {
      for (const e of entries) {
        if (!e.is_folder && e.id && !e.path.includes("/")) {
          result.push({ id: e.id, title: e.title, path: e.path });
        }
        if (e.children?.length) walk(e.children);
      }
    };
    walk(fileTree);
    return result;
  }, [fileTree]);

  // Add note card
  const addNoteCard = useCallback(
    (noteId: string, notePath: string) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const cx = (rect.width / 2 - panX) / zoom;
      const cy = (rect.height / 2 - panY) / zoom;

      const already = nodes.some(
        (n) => n.type === "note" && n.noteId === noteId
      );
      if (already) {
        setShowNotePicker(false);
        return;
      }

      const newNode: CanvasNode = {
        id: generateId(),
        type: "note",
        x: snapToGrid(cx - DEFAULT_CARD_W / 2),
        y: snapToGrid(cy - DEFAULT_CARD_H / 2),
        width: DEFAULT_CARD_W,
        height: DEFAULT_CARD_H,
        noteId,
        notePath,
      };
      setNodes((prev) => [...prev, newNode]);
      setSelectedNodeId(newNode.id);
      setShowNotePicker(false);
      scheduleSave();
    },
    [panX, panY, zoom, nodes, scheduleSave]
  );

  // Update text content for text blocks
  const updateTextContent = useCallback(
    (nodeId: string, content: string) => {
      setNodes((prev) =>
        prev.map((n) => (n.id === nodeId ? { ...n, content } : n))
      );
      scheduleSave();
    },
    [scheduleSave]
  );

  // Double-click note card => open in editor
  const handleNoteDoubleClick = useCallback(
    (notePath: string, noteId: string) => {
      forceViewMode("editor");
      openNote(notePath, noteId);
    },
    [forceViewMode, openNote]
  );

  // Edge click
  const handleEdgeClick = useCallback(
    (e: ReactMouseEvent, edgeId: string) => {
      e.stopPropagation();
      setSelectedEdgeId(edgeId);
      setSelectedNodeId(null);
    },
    []
  );

  if (!activeCanvasPath) {
    return (
      <div className="flex-1 flex items-center justify-center text-base-500">
        Select or create a canvas from the sidebar
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col bg-base-900 relative overflow-hidden">
      {/* Toolbar */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 bg-base-800/90 backdrop-blur border border-base-700/50 rounded-lg px-3 py-1.5 shadow-lg">
        <button
          onClick={() => setShowNotePicker(true)}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-base-200 hover:bg-base-700 transition-colors"
          title="Add note card"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
            <path d="M2 1.5A1.5 1.5 0 013.5 0h5.086a1.5 1.5 0 011.06.44l2.415 2.414A1.5 1.5 0 0112.5 3.914V12.5A1.5 1.5 0 0111 14H3.5A1.5 1.5 0 012 12.5v-11zM3.5 1a.5.5 0 00-.5.5v11a.5.5 0 00.5.5H11a.5.5 0 00.5-.5V4H9.5A1.5 1.5 0 018 2.5V1H3.5z" />
          </svg>
          Note
        </button>
        <div className="w-px h-4 bg-base-600" />
        <button
          onClick={addTextBlock}
          className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-medium text-base-200 hover:bg-base-700 transition-colors"
          title="Add text block"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor">
            <path d="M2.5 1A1.5 1.5 0 001 2.5v9A1.5 1.5 0 002.5 13h9a1.5 1.5 0 001.5-1.5v-9A1.5 1.5 0 0011.5 1h-9zm0 1h9a.5.5 0 01.5.5v9a.5.5 0 01-.5.5h-9a.5.5 0 01-.5-.5v-9a.5.5 0 01.5-.5z" />
            <path d="M4 4h6v1H4zM4 6.5h4v1H4z" />
          </svg>
          Text
        </button>
        <div className="w-px h-4 bg-base-600" />
        <span className="text-[10px] text-base-500 px-1">
          {Math.round(zoom * 100)}%
        </span>
      </div>

      {/* Note Picker Modal */}
      {showNotePicker && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/40">
          <div className="bg-base-800 border border-base-700 rounded-lg shadow-xl w-72 max-h-80 flex flex-col">
            <div className="flex items-center justify-between px-3 py-2 border-b border-base-700/50">
              <span className="text-sm font-medium text-base-200">
                Add Note
              </span>
              <button
                onClick={() => setShowNotePicker(false)}
                className="text-base-400 hover:text-base-200 text-lg leading-none"
              >
                &times;
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {flatNotes.length === 0 ? (
                <div className="px-3 py-4 text-xs text-base-500 text-center">
                  No notes in vault
                </div>
              ) : (
                flatNotes.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => addNoteCard(n.id, n.path)}
                    className="w-full text-left px-3 py-1.5 text-sm text-base-300 hover:bg-base-700 hover:text-base-100 transition-colors"
                  >
                    {n.title}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Canvas area */}
      <div
        ref={containerRef}
        className="flex-1 relative cursor-grab active:cursor-grabbing"
        onMouseDown={handleBgMouseDown}
        onWheel={handleWheel}
        style={{ overflow: "hidden" }}
      >
        {/* Grid pattern */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ zIndex: 0 }}>
          <defs>
            <pattern
              id="canvas-grid"
              width={GRID_SIZE * zoom}
              height={GRID_SIZE * zoom}
              patternUnits="userSpaceOnUse"
              x={panX % (GRID_SIZE * zoom)}
              y={panY % (GRID_SIZE * zoom)}
            >
              <circle
                cx={1}
                cy={1}
                r={0.5}
                fill="rgba(255,255,255,0.04)"
              />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#canvas-grid)" />
        </svg>

        {/* Transform wrapper */}
        <div
          style={{
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
            transformOrigin: "0 0",
            position: "absolute",
            top: 0,
            left: 0,
            width: 0,
            height: 0,
          }}
        >
          {/* SVG edges layer */}
          <svg
            className="absolute pointer-events-none"
            style={{
              overflow: "visible",
              top: 0,
              left: 0,
              width: 1,
              height: 1,
              zIndex: 1,
            }}
          >
            <defs>
              <marker
                id="arrowhead"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon
                  points="0 0, 8 3, 0 6"
                  fill="rgba(100,200,255,0.7)"
                />
              </marker>
              <marker
                id="arrowhead-selected"
                markerWidth="8"
                markerHeight="6"
                refX="7"
                refY="3"
                orient="auto"
              >
                <polygon
                  points="0 0, 8 3, 0 6"
                  fill="#00e5ff"
                />
              </marker>
            </defs>
            {edges.map((edge) => {
              const from = nodeMap.get(edge.from);
              const to = nodeMap.get(edge.to);
              if (!from || !to) return null;
              const [fp, tp] = bestPortPair(from, to);
              const d = edgePath(from, to, fp, tp);
              const isSelected = edge.id === selectedEdgeId;
              return (
                <g key={edge.id}>
                  {/* Fat invisible hit area */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    style={{ pointerEvents: "stroke", cursor: "pointer" }}
                    onClick={(e) => handleEdgeClick(e, edge.id)}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={isSelected ? "#00e5ff" : "rgba(100,200,255,0.35)"}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                    markerEnd={
                      isSelected
                        ? "url(#arrowhead-selected)"
                        : "url(#arrowhead)"
                    }
                    style={{ pointerEvents: "none" }}
                  />
                </g>
              );
            })}

            {/* Edge being drawn */}
            {drag.kind === "edge" && (() => {
              const fromNode = nodeMap.get(drag.fromId);
              if (!fromNode) return null;
              const start = getPortPos(fromNode, drag.fromPort);
              const end = screenToCanvas(drag.mouseX, drag.mouseY);
              return (
                <line
                  x1={start.x}
                  y1={start.y}
                  x2={end.x}
                  y2={end.y}
                  stroke="rgba(100,200,255,0.5)"
                  strokeWidth={1.5}
                  strokeDasharray="6 3"
                  style={{ pointerEvents: "none" }}
                />
              );
            })()}
          </svg>

          {/* Node cards */}
          {nodes.map((node) => (
            <NodeCard
              key={node.id}
              node={node}
              isSelected={node.id === selectedNodeId}
              onHeaderMouseDown={handleNodeMouseDown}
              onResizeMouseDown={handleResizeMouseDown}
              onPortMouseDown={handlePortMouseDown}
              onDoubleClickNote={handleNoteDoubleClick}
              onTextChange={updateTextContent}
            />
          ))}
        </div>
      </div>

      {/* Help text */}
      <div className="absolute bottom-3 right-3 text-[10px] text-base-600 leading-relaxed z-10">
        <span>Shift+drag to pan</span>
        <span className="mx-1.5">·</span>
        <span>Scroll to zoom</span>
        <span className="mx-1.5">·</span>
        <span>Drag ports to connect</span>
        <span className="mx-1.5">·</span>
        <span>Del to remove</span>
      </div>
    </div>
  );
}

interface NodeCardProps {
  node: CanvasNode;
  isSelected: boolean;
  onHeaderMouseDown: (e: ReactMouseEvent, id: string) => void;
  onResizeMouseDown: (e: ReactMouseEvent, id: string) => void;
  onPortMouseDown: (e: ReactMouseEvent, id: string, port: string) => void;
  onDoubleClickNote: (path: string, id: string) => void;
  onTextChange: (id: string, content: string) => void;
}

function NodeCard({
  node,
  isSelected,
  onHeaderMouseDown,
  onResizeMouseDown,
  onPortMouseDown,
  onDoubleClickNote,
  onTextChange,
}: NodeCardProps) {
  const [noteContent, setNoteContent] = useState<string | null>(null);

  useEffect(() => {
    if (node.type === "note" && node.notePath) {
      // For now, only notes at the vault root are supported on canvases
      if (node.notePath.includes("/")) {
        setNoteContent("Notes inside folders are not supported on canvases yet.");
        return;
      }
      invoke<string>("read_note", { path: node.notePath })
        .then((c) => setNoteContent(c))
        .catch(() => setNoteContent("(could not load)"));
    }
  }, [node.type, node.notePath]);

  const title =
    node.type === "note"
      ? node.notePath?.replace(/\.md$/, "").split("/").pop() || "Note"
      : "Text";

  const borderColor = isSelected ? "border-accent-blue" : "border-base-600/60";
  const headerBg =
    node.type === "note"
      ? "bg-accent-blue/10"
      : "bg-accent-purple/10";

  return (
    <div
      className={`absolute rounded-lg border ${borderColor} bg-base-800/95 shadow-lg backdrop-blur-sm flex flex-col group`}
      style={{
        left: node.x,
        top: node.y,
        width: node.width,
        height: node.height,
        zIndex: isSelected ? 20 : 10,
        cursor: "default",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div
        className={`flex items-center gap-1.5 px-2.5 py-1.5 ${headerBg} rounded-t-lg cursor-move select-none border-b border-base-700/30`}
        onMouseDown={(e) => onHeaderMouseDown(e, node.id)}
        onDoubleClick={() => {
          if (node.type === "note" && node.notePath && node.noteId) {
            onDoubleClickNote(node.notePath, node.noteId);
          }
        }}
      >
        {node.type === "note" ? (
          <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" className="text-accent-blue/60 shrink-0">
            <path d="M2 1.5A1.5 1.5 0 013.5 0h5.086a1.5 1.5 0 011.06.44l2.415 2.414A1.5 1.5 0 0112.5 3.914V12.5A1.5 1.5 0 0111 14H3.5A1.5 1.5 0 012 12.5v-11z" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 14 14" fill="currentColor" className="text-accent-purple/60 shrink-0">
            <rect x="1" y="1" width="12" height="12" rx="2" />
          </svg>
        )}
        <span className="text-xs font-medium text-base-200 truncate">
          {title}
        </span>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden p-2 min-h-0">
        {node.type === "note" ? (
          <div className="text-xs text-base-400 leading-relaxed whitespace-pre-wrap overflow-hidden h-full">
            {noteContent
              ? noteContent.slice(0, 300) + (noteContent.length > 300 ? "..." : "")
              : "Loading..."}
          </div>
        ) : (
          <textarea
            value={node.content || ""}
            onChange={(e) => onTextChange(node.id, e.target.value)}
            placeholder="Type here..."
            className="w-full h-full bg-transparent text-xs text-base-200 resize-none outline-none placeholder-base-600 leading-relaxed"
            onClick={(e) => e.stopPropagation()}
          />
        )}
      </div>

      {/* Connection ports */}
      {["top", "bottom", "left", "right"].map((port) => {
        const pos = getPortPos(
          { ...node, x: 0, y: 0 } as CanvasNode,
          port
        );
        const style: React.CSSProperties = {
          position: "absolute",
          width: PORT_RADIUS * 2,
          height: PORT_RADIUS * 2,
          borderRadius: "50%",
          transform: "translate(-50%, -50%)",
          left: pos.x,
          top: pos.y,
          cursor: "crosshair",
          zIndex: 30,
        };
        return (
          <div
            key={port}
            className="bg-accent-blue/0 hover:bg-accent-blue/60 border border-transparent hover:border-accent-blue transition-all opacity-0 group-hover:opacity-100"
            style={style}
            onMouseDown={(e) => onPortMouseDown(e, node.id, port)}
          />
        );
      })}

      {/* Resize handle */}
      <div
        className="absolute bottom-0 right-0 w-3 h-3 cursor-se-resize opacity-0 group-hover:opacity-60 transition-opacity"
        onMouseDown={(e) => onResizeMouseDown(e, node.id)}
      >
        <svg width="12" height="12" viewBox="0 0 12 12" className="text-base-400">
          <path d="M11 1v10H1" fill="none" stroke="currentColor" strokeWidth="1" />
          <path d="M11 5v6H5" fill="none" stroke="currentColor" strokeWidth="1" />
        </svg>
      </div>
    </div>
  );
}
