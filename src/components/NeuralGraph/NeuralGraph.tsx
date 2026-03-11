import { useEffect, useRef, useMemo, useCallback, useState } from "react";
import ForceGraph3D, { ForceGraphMethods } from "react-force-graph-3d";
import * as THREE from "three";
import { invoke } from "@tauri-apps/api/core";
import { useMLStore } from "../../store/ml";
import { useNotesStore } from "../../store/notes";
import { useUIStore } from "../../store/ui";
import { CLUSTER_COLORS, FOLDER_COLORS } from "../../types";
import type { NoteEntry } from "../../types";

const UNCLUSTERED_COLOR = "#8892b0";

interface GraphNode {
  id: string;
  title: string;
  path: string;
  cluster: number;
  connectionCount: number;
  isFolder: boolean;
  childNoteIds?: string[];
  x?: number;
  y?: number;
  z?: number;
}

interface GraphLink {
  source: string;
  target: string;
  type: "backlink" | "similarity";
  score: number;
  sameCluster: boolean;
}

interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

function getNodeColor(node: GraphNode): string {
  if (node.isFolder) {
    return FOLDER_COLORS[Math.abs(hashCode(node.id)) % FOLDER_COLORS.length];
  }
  if (node.cluster < 0) return UNCLUSTERED_COLOR;
  return CLUSTER_COLORS[node.cluster % CLUSTER_COLORS.length];
}

function hashCode(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h;
}

interface FolderInfo {
  path: string;
  title: string;
  noteIds: string[];
  notePaths: string[];
}

function extractFolders(entries: NoteEntry[]): FolderInfo[] {
  const folders: FolderInfo[] = [];

  const walk = (items: NoteEntry[]) => {
    for (const item of items) {
      if (item.is_folder) {
        const noteIds: string[] = [];
        const notePaths: string[] = [];
        const collectChildren = (children: NoteEntry[]) => {
          for (const c of children) {
            if (!c.is_folder && c.id) {
              noteIds.push(c.id);
              notePaths.push(c.path);
            }
            if (c.children?.length) collectChildren(c.children);
          }
        };
        collectChildren(item.children);

        folders.push({
          path: item.path,
          title: item.title,
          noteIds,
          notePaths,
        });

        walk(item.children);
      }
    }
  };
  walk(entries);
  return folders;
}

function collectRootNoteIds(entries: NoteEntry[], folderNoteIds: Set<string>): NoteEntry[] {
  const result: NoteEntry[] = [];
  const flatten = (items: NoteEntry[]) => {
    for (const e of items) {
      if (!e.is_folder && e.id && !folderNoteIds.has(e.id)) {
        result.push(e);
      }
      if (e.children?.length) flatten(e.children);
    }
  };
  flatten(entries);
  return result;
}

export function NeuralGraph() {
  const graphRef = useRef<ForceGraphMethods | undefined>();
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 800, height: 600 });
  const [hoveredNode, setHoveredNode] = useState<GraphNode | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [showGroupInput, setShowGroupInput] = useState(false);
  const [groupName, setGroupName] = useState("");
  const [drillDownFolder, setDrillDownFolder] = useState<FolderInfo | null>(null);
  const animFrameRef = useRef<number>(0);
  const lastClickRef = useRef<{ id: string; time: number } | null>(null);

  const topics = useMLStore((s) => s.topics);
  const sidecarRunning = useMLStore((s) => s.sidecarRunning);
  const umapCoords = useMLStore((s) => s.umapCoords);
  const fileTree = useNotesStore((s) => s.fileTree);
  const openNote = useNotesStore((s) => s.openNote);
  const loadFileTree = useNotesStore((s) => s.loadFileTree);
  const forceViewMode = useUIStore((s) => s.forceViewMode);
  const highlightedNoteId = useUIStore((s) => s.highlightedNoteId);

  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        setDimensions({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    window.addEventListener("resize", updateSize);
    return () => window.removeEventListener("resize", updateSize);
  }, []);

  const folders = useMemo(() => extractFolders(fileTree), [fileTree]);

  const folderNoteIds = useMemo(() => {
    const set = new Set<string>();
    for (const f of folders) {
      for (const id of f.noteIds) set.add(id);
    }
    return set;
  }, [folders]);

  const noteClusterMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const topic of topics) {
      for (const noteId of topic.notes) {
        map[noteId] = topic.id;
      }
    }
    return map;
  }, [topics]);

  const graphData: GraphData = useMemo(() => {
    const nodes: GraphNode[] = [];
    const links: GraphLink[] = [];
    const nodeIds = new Set<string>();
    const connectionCounts: Record<string, number> = {};

    if (drillDownFolder) {
      // Drill-down: show only the folder's children as individual notes
      const flatNotes: NoteEntry[] = [];
      const flatten = (entries: NoteEntry[]) => {
        for (const e of entries) {
          if (!e.is_folder && e.id) flatNotes.push(e);
          if (e.children?.length) flatten(e.children);
        }
      };
      flatten(fileTree);

      const childSet = new Set(drillDownFolder.noteIds);
      for (const note of flatNotes) {
        if (!childSet.has(note.id)) continue;
        nodes.push({
          id: note.id,
          title: note.title,
          path: note.path,
          cluster: noteClusterMap[note.id] ?? -1,
          connectionCount: 0,
          isFolder: false,
        });
        nodeIds.add(note.id);
      }
    } else {
      // Top level: show root notes + folder nodes (folders replace their children)
      const rootNotes = collectRootNoteIds(fileTree, folderNoteIds);
      for (const note of rootNotes) {
        nodes.push({
          id: note.id,
          title: note.title,
          path: note.path,
          cluster: noteClusterMap[note.id] ?? -1,
          connectionCount: 0,
          isFolder: false,
        });
        nodeIds.add(note.id);
      }

      for (const folder of folders) {
        const folderId = `folder:${folder.path}`;
        nodes.push({
          id: folderId,
          title: folder.title,
          path: folder.path,
          cluster: noteClusterMap[folderId] ?? -1,
          connectionCount: 0,
          isFolder: true,
          childNoteIds: folder.noteIds,
        });
        nodeIds.add(folderId);
      }
    }

    // Build similarity links from UMAP coords
    const localCoords = umapCoords.filter((c) => nodeIds.has(c.id));

    if (localCoords.length >= 2) {
      // In drill-down mode, compute max distance within the group
      // so links are always formed using relative similarity
      let groupMaxDist = 6;
      if (drillDownFolder) {
        let maxD = 0;
        for (let i = 0; i < localCoords.length; i++) {
          for (let j = i + 1; j < localCoords.length; j++) {
            const d = Math.hypot(
              localCoords[i].x - localCoords[j].x,
              localCoords[i].y - localCoords[j].y
            );
            if (d > maxD) maxD = d;
          }
        }
        groupMaxDist = maxD > 0 ? maxD * 1.1 : 6;
      }

      for (let i = 0; i < localCoords.length; i++) {
        const a = localCoords[i];

        const distances: { id: string; dist: number }[] = [];
        for (let j = 0; j < localCoords.length; j++) {
          if (i === j) continue;
          const b = localCoords[j];
          const dist = Math.hypot(a.x - b.x, a.y - b.y);
          distances.push({ id: b.id, dist });
        }

        distances.sort((x, y) => x.dist - y.dist);
        // In drill-down, connect to all siblings; at top level, k-nearest only
        const kNearest = drillDownFolder
          ? distances
          : distances.slice(0, 4);

        for (const { id: targetId, dist } of kNearest) {
          if (dist > groupMaxDist) continue;
          const score = Math.max(0.05, 1 - dist / groupMaxDist);

          const existing = links.find(
            (l) =>
              (l.source === a.id && l.target === targetId) ||
              (l.source === targetId && l.target === a.id)
          );
          if (!existing) {
            const aCl = noteClusterMap[a.id] ?? -1;
            const tCl = noteClusterMap[targetId] ?? -1;
            links.push({
              source: a.id,
              target: targetId,
              type: "similarity",
              score,
              sameCluster: aCl >= 0 && aCl === tCl,
            });

            connectionCounts[a.id] = (connectionCounts[a.id] || 0) + 1;
            connectionCounts[targetId] = (connectionCounts[targetId] || 0) + 1;
          }
        }
      }
    }

    for (const node of nodes) {
      node.connectionCount = connectionCounts[node.id] || 0;
    }

    return { nodes, links };
  }, [fileTree, topics, umapCoords, drillDownFolder, folderNoteIds, noteClusterMap]);

  useEffect(() => {
    const fg = graphRef.current;
    if (!fg) return;

    const scene = fg.scene();

    const ambient = new THREE.AmbientLight(0x223344, 0.6);
    scene?.add(ambient);
    const point = new THREE.PointLight(0x8899bb, 0.6, 600);
    point.position.set(0, 120, 80);
    scene?.add(point);

    fg.cameraPosition({ x: 0, y: 0, z: 250 });

    return () => {
      scene?.remove(ambient);
      scene?.remove(point);
    };
  }, [graphData]);

  useEffect(() => {
    const fg = graphRef.current;
    if (!fg) return;

    fg.d3Force("charge")?.strength(-60);
    fg.d3Force("link")?.distance((link: any) => {
      if (link.sameCluster) return 25 + (1 - link.score) * 30;
      return 50 + (1 - link.score) * 60;
    });
  }, [graphData]);

  // Pulse animation for highlighted node
  useEffect(() => {
    if (!highlightedNoteId) return;

    const startTime = Date.now();
    const animate = () => {
      const elapsed = Date.now() - startTime;
      if (elapsed > 3000) return;
      graphRef.current?.refresh();
      animFrameRef.current = requestAnimationFrame(animate);
    };
    animFrameRef.current = requestAnimationFrame(animate);

    return () => cancelAnimationFrame(animFrameRef.current);
  }, [highlightedNoteId]);

  const nodeThreeObject = useCallback(
    (node: any) => {
      const n = node as GraphNode;
      const color = getNodeColor(n);
      const isHovered = hoveredNode?.id === n.id;
      const isHighlighted = highlightedNoteId === n.id;
      const isSelected = selectedNodeIds.has(n.id);

      const group = new THREE.Group();

      if (n.isFolder) {
        let size = 3.5;
        let emissive = 0.4;
        if (isHovered) { size = 4.5; emissive = 0.7; }

        const geo = new THREE.IcosahedronGeometry(size, 1);
        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(color),
          emissive: new THREE.Color(color),
          emissiveIntensity: emissive,
          roughness: 0.3,
          metalness: 0.3,
          wireframe: false,
        });
        group.add(new THREE.Mesh(geo, mat));

        const wireGeo = new THREE.IcosahedronGeometry(size + 0.3, 1);
        const wireMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(color),
          wireframe: true,
          transparent: true,
          opacity: 0.2,
        });
        group.add(new THREE.Mesh(wireGeo, wireMat));
      } else {
        let size = 1.8;
        let emissive = 0.3;

        if (isHovered) { size = 2.8; emissive = 0.6; }

        if (isHighlighted) {
          const t = (Date.now() % 1000) / 1000;
          const pulse = 0.5 + 0.5 * Math.sin(t * Math.PI * 2);
          size = 2.2 + pulse * 2.0;
          emissive = 0.5 + pulse * 1.5;
        }

        const geometry = new THREE.SphereGeometry(size, 16, 16);
        const material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(color),
          emissive: new THREE.Color(color),
          emissiveIntensity: emissive,
          roughness: 0.4,
          metalness: 0.2,
        });
        group.add(new THREE.Mesh(geometry, material));

        if (isHighlighted) {
          const ringGeo = new THREE.RingGeometry(size + 1.5, size + 2.2, 32);
          const ringMat = new THREE.MeshBasicMaterial({
            color: new THREE.Color(color),
            transparent: true,
            opacity: 0.3 + 0.3 * Math.sin((Date.now() % 1000) / 1000 * Math.PI * 2),
            side: THREE.DoubleSide,
          });
          group.add(new THREE.Mesh(ringGeo, ringMat));
        }
      }

      if (isSelected) {
        const outerSize = n.isFolder ? 5.5 : 3.2;
        const ringGeo = new THREE.RingGeometry(outerSize, outerSize + 0.6, 32);
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.7,
          side: THREE.DoubleSide,
        });
        group.add(new THREE.Mesh(ringGeo, ringMat));
      }

      return group;
    },
    [hoveredNode, highlightedNoteId, selectedNodeIds]
  );

  const handleNodeClick = useCallback(
    (node: any, event: MouseEvent) => {
      const n = node as GraphNode;

      if (event.shiftKey) {
        setSelectedNodeIds((prev) => {
          const next = new Set(prev);
          if (next.has(n.id)) {
            next.delete(n.id);
          } else {
            next.add(n.id);
          }
          return next;
        });
        return;
      }

      const now = Date.now();
      const last = lastClickRef.current;
      if (last && last.id === n.id && now - last.time < 400) {
        lastClickRef.current = null;
        if (n.isFolder) {
          const folder = folders.find((f) => `folder:${f.path}` === n.id);
          if (folder) {
            setDrillDownFolder(folder);
            setSelectedNodeIds(new Set());
          }
        } else {
          forceViewMode("editor");
          setTimeout(() => openNote(n.path, n.id), 50);
        }
      } else {
        lastClickRef.current = { id: n.id, time: now };
      }
    },
    [openNote, forceViewMode, folders]
  );

  const handleNodeHover = useCallback((node: any) => {
    setHoveredNode(node ? (node as GraphNode) : null);
  }, []);

  const handleBack = useCallback(() => {
    setDrillDownFolder(null);
    setSelectedNodeIds(new Set());
  }, []);

  const handleCreateGroup = useCallback(async () => {
    if (!groupName.trim() || selectedNodeIds.size === 0) return;

    try {
      const folderPath: string = await invoke("create_folder", {
        title: groupName.trim(),
        parent: null,
      });

      for (const noteId of selectedNodeIds) {
        if (!noteId.startsWith("folder:")) {
          await invoke("move_note_to_folder", { noteId, folderPath });
        }
      }

      // Re-embed the new folder
      const combinedContent: string[] = [];
      for (const noteId of selectedNodeIds) {
        if (!noteId.startsWith("folder:")) {
          const node = graphData.nodes.find((n) => n.id === noteId);
          if (node) {
            try {
              const content = await invoke<string>("read_note", { path: node.path });
              if (content) combinedContent.push(content);
            } catch { /* skip */ }
          }
        }
      }

      if (combinedContent.length > 0) {
        const folderId = `folder:${folderPath}`;
        await invoke("embed_note", {
          id: folderId,
          text: combinedContent.join("\n\n"),
        });
      }

      setSelectedNodeIds(new Set());
      setShowGroupInput(false);
      setGroupName("");
      await loadFileTree();
    } catch (e) {
      console.error("Failed to create group:", e);
    }
  }, [groupName, selectedNodeIds, loadFileTree, graphData.nodes]);

  const handleClearSelection = useCallback(() => {
    setSelectedNodeIds(new Set());
    setShowGroupInput(false);
    setGroupName("");
  }, []);

  if (!sidecarRunning) {
    return (
      <div className="flex-1 flex items-center justify-center text-base-500 bg-base-950">
        <p>ML engine is starting up...</p>
      </div>
    );
  }

  if (graphData.nodes.length === 0) {
    return (
      <div className="flex-1 flex items-center justify-center text-base-500 bg-base-950">
        <div className="text-center">
          <p className="text-lg mb-2">No neural connections yet</p>
          <p className="text-sm">Add notes and run clustering to build the graph</p>
        </div>
      </div>
    );
  }

  const folderNodeCount = graphData.nodes.filter((n) => n.isFolder).length;
  const noteNodeCount = graphData.nodes.filter((n) => !n.isFolder).length;

  return (
    <div ref={containerRef} className="flex-1 relative bg-base-950 overflow-hidden">
      <ForceGraph3D
        ref={graphRef}
        width={dimensions.width}
        height={dimensions.height}
        graphData={graphData}
        backgroundColor="#0a0a14"
        nodeThreeObject={nodeThreeObject}
        nodeLabel={(node: any) => {
          const n = node as GraphNode;
          const color = getNodeColor(n);
          if (n.isFolder) {
            return `<div style="background: rgba(10,10,20,0.9); color: #ccd0dc; padding: 6px 10px; border-radius: 6px; font-size: 11px; border: 1px solid ${color}40;">
              <strong>${n.title}</strong>
              <br/><span style="color: ${color}; font-size: 10px;">Folder &middot; ${n.childNoteIds?.length ?? 0} notes</span>
              <br/><span style="color: #667; font-size: 9px;">Double-click to enter</span>
            </div>`;
          }
          return `<div style="background: rgba(10,10,20,0.9); color: #ccd0dc; padding: 6px 10px; border-radius: 6px; font-size: 11px; border: 1px solid ${color}30;">
            <strong>${n.title}</strong>
            ${n.cluster >= 0 ? `<br/><span style="color: ${color}; font-size: 10px;">Cluster ${n.cluster}</span>` : ""}
          </div>`;
        }}
        linkColor={(link: any) => {
          const l = link as GraphLink;
          if (l.type === "backlink") return "rgba(137,180,250,0.4)";
          if (l.sameCluster) return "rgba(180,190,220,0.25)";
          return "rgba(120,130,160,0.1)";
        }}
        linkOpacity={1}
        linkWidth={(link: any) => {
          const l = link as GraphLink;
          if (l.type === "backlink") return 0.6;
          if (l.sameCluster) return 0.3 + l.score * 0.8;
          return 0.1 + l.score * 0.3;
        }}
        onNodeClick={handleNodeClick}
        onNodeHover={handleNodeHover}
        enableNodeDrag={true}
        enableNavigationControls={true}
        showNavInfo={false}
      />

      {/* Drill-down back button */}
      {drillDownFolder && (
        <button
          onClick={handleBack}
          className="absolute top-4 left-1/2 -translate-x-1/2 flex items-center gap-2 bg-base-900/85 backdrop-blur-sm rounded-lg px-4 py-2 border border-base-700/50 hover:border-accent-blue/40 transition-colors cursor-pointer"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" className="text-base-400">
            <path d="M9 2L4 7l5 5" strokeWidth="1.5" stroke="currentColor" fill="none" />
          </svg>
          <span className="text-sm text-base-300">
            Back from <strong className="text-base-100">{drillDownFolder.title}</strong>
          </span>
        </button>
      )}

      {/* HUD */}
      <div className="absolute top-4 left-4 bg-base-900/70 backdrop-blur-sm rounded-lg p-3 text-xs border border-base-800/40 pointer-events-none">
        {drillDownFolder ? (
          <>
            <p className="text-base-300 font-medium">{drillDownFolder.title}</p>
            <p className="text-base-500">{noteNodeCount} notes inside</p>
            <p className="text-base-400">{graphData.links.length} links</p>
          </>
        ) : (
          <>
            <p className="text-base-400">{noteNodeCount} notes</p>
            {folderNodeCount > 0 && (
              <p className="text-base-400">{folderNodeCount} folder{folderNodeCount > 1 ? "s" : ""}</p>
            )}
            <p className="text-base-400">{graphData.links.length} links</p>
            <p className="text-base-400">{topics.length} clusters</p>
          </>
        )}
        {!drillDownFolder && topics.length > 0 && (
          <div className="mt-2 space-y-1">
            {topics.slice(0, 6).map((t) => (
              <div key={t.id} className="flex items-center gap-1.5">
                <div
                  className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                  style={{ backgroundColor: CLUSTER_COLORS[t.id % CLUSTER_COLORS.length] }}
                />
                <span className="text-base-500 truncate max-w-[120px]">{t.topic}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Hovered node info */}
      {hoveredNode && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-base-900/85 backdrop-blur-sm rounded-lg px-4 py-2 border border-base-800/40 pointer-events-none">
          <p className="text-sm text-base-200">
            {hoveredNode.isFolder ? "📁 " : ""}{hoveredNode.title}
          </p>
          <p className="text-xs text-base-500">
            {hoveredNode.connectionCount} connections
            {hoveredNode.isFolder && hoveredNode.childNoteIds && (
              <span className="ml-2 text-base-400">
                {hoveredNode.childNoteIds.length} notes inside
              </span>
            )}
            {!hoveredNode.isFolder && hoveredNode.cluster >= 0 && (
              <span
                className="ml-2"
                style={{ color: getNodeColor(hoveredNode) }}
              >
                Cluster {hoveredNode.cluster}
              </span>
            )}
          </p>
        </div>
      )}

      {/* Highlighted note placement indicator */}
      {highlightedNoteId && (
        <div className="absolute top-4 right-4 bg-base-900/85 backdrop-blur-sm rounded-lg px-4 py-2 border border-accent-blue/30 pointer-events-none animate-pulse">
          <p className="text-xs text-accent-blue">Placing note in cluster...</p>
        </div>
      )}

      {/* Multi-select toolbar */}
      {selectedNodeIds.size > 0 && !drillDownFolder && (
        <div className="absolute bottom-4 right-4 bg-base-900/90 backdrop-blur-sm rounded-lg border border-base-700/50 p-3">
          <p className="text-xs text-base-300 mb-2">
            {selectedNodeIds.size} node{selectedNodeIds.size > 1 ? "s" : ""} selected
          </p>
          <p className="text-[10px] text-base-500 mb-2">
            Shift+click to select
          </p>
          {!showGroupInput ? (
            <div className="flex gap-2">
              {selectedNodeIds.size >= 2 && (
                <button
                  className="px-3 py-1.5 bg-accent-blue/20 hover:bg-accent-blue/30 text-accent-blue text-xs rounded border border-accent-blue/30 transition-colors"
                  onClick={() => setShowGroupInput(true)}
                >
                  Create Folder
                </button>
              )}
              <button
                className="px-3 py-1.5 bg-base-700/50 hover:bg-base-700 text-base-300 text-xs rounded border border-base-600/30 transition-colors"
                onClick={handleClearSelection}
              >
                Clear
              </button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input
                autoFocus
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleCreateGroup();
                  if (e.key === "Escape") {
                    setShowGroupInput(false);
                    setGroupName("");
                  }
                }}
                placeholder="Folder name..."
                className="bg-base-700 text-base-100 text-xs px-2 py-1.5 rounded border border-base-600 focus:border-accent-blue focus:outline-none placeholder-base-500 w-32"
              />
              <button
                className="px-2 py-1.5 bg-accent-blue/20 hover:bg-accent-blue/30 text-accent-blue text-xs rounded border border-accent-blue/30 transition-colors"
                onClick={handleCreateGroup}
              >
                OK
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
