"""Vector index using numpy for similarity search."""

import os
import json
import numpy as np
from sklearn.metrics.pairwise import cosine_similarity as sklearn_cosine

from embedder import EMBEDDING_DIM


class VectorIndex:
    """Simple vector store backed by numpy arrays and cosine similarity."""

    def __init__(self):
        self._ids: list[str] = []
        self._embeddings: dict[str, np.ndarray] = {}

    def add(self, doc_id: str, embedding: np.ndarray):
        vec = embedding.flatten().astype(np.float32)
        if doc_id in self._embeddings:
            self._embeddings[doc_id] = vec
        else:
            self._ids.append(doc_id)
            self._embeddings[doc_id] = vec

    def remove(self, doc_id: str):
        if doc_id in self._embeddings:
            del self._embeddings[doc_id]
            self._ids = [i for i in self._ids if i != doc_id]

    def search(self, query_embedding: np.ndarray, k: int = 10) -> list[tuple[str, float]]:
        if not self._embeddings:
            return []

        q = query_embedding.flatten().astype(np.float32).reshape(1, -1)
        ids = list(self._embeddings.keys())
        matrix = np.stack([self._embeddings[i] for i in ids])
        scores = sklearn_cosine(q, matrix)[0]

        k = min(k, len(ids))
        top_k = np.argsort(scores)[::-1][:k]
        return [(ids[i], float(scores[i])) for i in top_k]

    def get_neighbors(self, doc_id: str, k: int = 5) -> list[tuple[str, float]]:
        if doc_id not in self._embeddings or len(self._embeddings) <= 1:
            return []
        results = self.search(self._embeddings[doc_id], k + 1)
        return [(rid, score) for rid, score in results if rid != doc_id][:k]

    def get_all_embeddings(self) -> tuple[list[str], np.ndarray]:
        if not self._embeddings:
            return [], np.array([], dtype=np.float32).reshape(0, EMBEDDING_DIM)
        ids = list(self._ids)
        matrix = np.stack([self._embeddings[i] for i in ids])
        return ids, matrix

    def save(self, path: str):
        os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
        if not self._embeddings:
            return
        ids = list(self._ids)
        arr = np.stack([self._embeddings[i] for i in ids])
        np.save(path, arr)
        with open(path + ".ids.json", "w") as f:
            json.dump(ids, f)

    def load(self, path: str) -> bool:
        ids_path = path + ".ids.json"
        if not os.path.exists(path) or not os.path.exists(ids_path):
            return False
        try:
            arr = np.load(path)
            with open(ids_path) as f:
                ids = json.load(f)
            self._ids = ids
            self._embeddings = {ids[i]: arr[i] for i in range(len(ids))}
            return True
        except Exception:
            return False

    @property
    def size(self) -> int:
        return len(self._embeddings)
