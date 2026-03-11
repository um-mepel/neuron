export interface NoteRecord {
  id: string;
  title: string;
  path: string;
  content_hash: string;
  created_at: number;
  updated_at: number;
}

export interface NoteEntry {
  id: string;
  title: string;
  path: string;
  is_folder: boolean;
  children: NoteEntry[];
  updated_at: number;
}

export interface ClusterRecord {
  id: string;
  topic_label: string;
  keyword_summary: string;
  is_auto: boolean;
  created_at: number;
}

export interface ClusterWithCount {
  cluster: ClusterRecord;
  note_count: number;
}

export interface Neighbor {
  id: string;
  score: number;
}

export interface UmapCoord {
  id: string;
  x: number;
  y: number;
  cluster: number;
}

export interface TagInfo {
  tag: string;
  score: number;
}

export interface ClusterInfo {
  id: number;
  topic: string;
  keywords: string;
  description: string;
  notes: string[];
  size: number;
}

export type ViewMode = "editor" | "graph" | "clusters" | "scatter" | "canvas";

export const CLUSTER_COLORS = [
  "#00e5ff", // cyan
  "#e040fb", // magenta
  "#ffab00", // amber
  "#76ff03", // lime
  "#ff5252", // rose
  "#b388ff", // purple
  "#64ffda", // teal
  "#ff6e40", // deep orange
  "#448aff", // blue
  "#eeff41", // yellow
] as const;

export const FOLDER_COLORS = [
  "#4fc3f7",
  "#81c784",
  "#ffb74d",
  "#f06292",
  "#ba68c8",
  "#4db6ac",
  "#e57373",
  "#aed581",
] as const;

export interface FolderGroup {
  name: string;
  path: string;
  noteIds: string[];
  color: string;
}

export interface CanvasNode {
  id: string;
  type: "note" | "text";
  x: number;
  y: number;
  width: number;
  height: number;
  noteId?: string;
  notePath?: string;
  content?: string;
}

export interface CanvasEdge {
  id: string;
  from: string;
  to: string;
  label: string;
}

export interface CanvasData {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export interface CanvasEntry {
  name: string;
  path: string;
}
