# Neuron

A local-first desktop note-taking app that uses AI to automatically cluster, connect, and visualize your ideas as a living neural network.

## Architecture

```
┌─────────────────────────────────────────┐
│         React + TypeScript (Vite)       │
│  ┌──────────┐ ┌──────────┐ ┌─────────┐ │
│  │  Editor   │ │ Cluster  │ │ Neural  │ │
│  │(CM6 + MD)│ │  View    │ │  Graph  │ │
│  ├──────────┤ ├──────────┤ │(Three.js│ │
│  │ Search   │ │  Scatter │ │ + Bloom)│ │
│  │ (Modal)  │ │ (UMAP 2D)│ │   3D    │ │
│  └──────────┘ └──────────┘ └─────────┘ │
│               Tauri IPC                 │
├─────────────────────────────────────────┤
│         Rust (Tauri v2)                 │
│  File I/O │ SQLite │ Sidecar Manager   │
├─────────────────────────────────────────┤
│         Python ML Sidecar               │
│  BERTopic │ FAISS │ sentence-transformers│
│  KeyBERT  │ UMAP  │ HDBSCAN            │
└─────────────────────────────────────────┘
```

## Features

- **Markdown Editor** — CodeMirror 6 with syntax highlighting, `[[wiki-links]]`, and live preview
- **AI Clustering** — BERTopic automatically discovers topics across your notes
- **FAISS Search** — Semantic similarity search powered by sentence-transformers embeddings
- **Neural Graph** — 3D force-directed graph styled as a neural network (Three.js + bloom effects)
- **UMAP Scatter Plot** — 2D visualization of your note landscape
- **Backlinks** — Automatic `[[wiki-link]]` detection and bidirectional linking
- **Tag Inference** — KeyBERT extracts keywords as suggested tags
- **Cluster Merge/Split** — Manually reorganize AI-discovered clusters
- **Local-First** — All data stored as `.md` files on disk, all ML runs locally on CPU

## Prerequisites

- [Node.js](https://nodejs.org/) >= 18
- [Rust](https://rustup.rs/) (stable)
- Python >= 3.10 (for the ML sidecar)
- System dependencies for Tauri: see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)

## Setup

```bash
# Install frontend dependencies
npm install

# Install Python ML dependencies
cd ml-sidecar
pip install -e .
cd ..
```

## Development

```bash
# Start the Tauri dev server (runs both frontend + Rust backend)
npm run tauri dev
```

The ML sidecar runs as a separate Python process. In the app:
1. Click "Start" in the ML status panel (bottom of sidebar)
2. The app will launch `python3 ml-sidecar/main.py` as a subprocess
3. Notes are automatically embedded when saved
4. Click "Re-cluster" to run BERTopic clustering

## Building for Production

```bash
# Build the ML sidecar as a standalone binary
cd ml-sidecar
./build.sh
cd ..

# Build the Tauri app
npm run tauri build
```

## Project Structure

```
├── src/                  # React frontend
│   ├── components/
│   │   ├── Editor/       # CodeMirror 6 markdown editor
│   │   ├── NeuralGraph/  # 3D neural network visualization
│   │   ├── ClusterView/  # Topic cluster cards
│   │   ├── ScatterView/  # UMAP 2D scatter plot
│   │   ├── Search/       # Semantic + text search modal
│   │   ├── Sidebar/      # File tree + ML status
│   │   ├── Backlinks/    # Backlink references panel
│   │   ├── RelatedNotes/ # FAISS nearest neighbors
│   │   ├── MergePanel/   # Cluster merge UI
│   │   └── TagBar/       # Auto-inferred tags
│   └── store/            # Zustand state (notes, clusters, ml, ui)
├── src-tauri/            # Rust backend
│   └── src/
│       ├── commands/     # Tauri IPC commands
│       ├── db/           # SQLite schema + queries
│       ├── sidecar/      # Python process manager
│       └── watcher/      # File system watcher
└── ml-sidecar/           # Python ML service
    ├── main.py           # JSON-lines command loop
    ├── embedder.py       # sentence-transformers
    ├── index.py          # FAISS vector index
    ├── clusterer.py      # BERTopic wrapper
    └── tagger.py         # KeyBERT tag extraction
```

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Cmd+S` | Save note |
| `Cmd+P` | Toggle search |
| `Cmd+B` | Toggle sidebar |
| `Cmd+\` | Toggle related notes panel |

## Tech Stack

- **Desktop**: Tauri v2 (Rust)
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS
- **Editor**: CodeMirror 6
- **Graph**: react-force-graph-3d, Three.js
- **ML**: BERTopic, FAISS, sentence-transformers, KeyBERT, UMAP, HDBSCAN
- **Storage**: Markdown files on disk, SQLite for metadata
