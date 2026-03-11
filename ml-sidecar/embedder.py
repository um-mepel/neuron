"""Sentence-transformers embedding generation."""

import numpy as np
from sentence_transformers import SentenceTransformer

MODEL_NAME = "all-MiniLM-L6-v2"
EMBEDDING_DIM = 384


class Embedder:
    def __init__(self):
        self.model: SentenceTransformer | None = None

    def ensure_loaded(self):
        if self.model is None:
            self.model = SentenceTransformer(MODEL_NAME)

    def embed(self, text: str) -> np.ndarray:
        self.ensure_loaded()
        embedding = self.model.encode(text, normalize_embeddings=True)
        return np.array(embedding, dtype=np.float32)

    def embed_batch(self, texts: list[str]) -> np.ndarray:
        self.ensure_loaded()
        embeddings = self.model.encode(
            texts, normalize_embeddings=True, show_progress_bar=False, batch_size=32
        )
        return np.array(embeddings, dtype=np.float32)

    def get_model(self) -> SentenceTransformer:
        self.ensure_loaded()
        return self.model
