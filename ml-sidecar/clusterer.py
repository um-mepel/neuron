"""Clustering pipeline with BERTopic for large sets, cosine fallback for small."""

import numpy as np
from sklearn.metrics.pairwise import cosine_similarity
from sklearn.cluster import AgglomerativeClustering
from collections import Counter

from protocol import ClusterInfo, UmapCoord

SMALL_COLLECTION_THRESHOLD = 15
# More conservative distance threshold: only merge clearly similar notes
COSINE_DISTANCE_THRESHOLD = 0.55
# Minimum similarity required to merge a singleton into an existing cluster
MIN_SINGLETON_MERGE_SIM = 0.7


class Clusterer:
    def __init__(self):
        self.model = None
        self._doc_ids: list[str] = []
        self._doc_texts: list[str] = []
        self._embeddings: np.ndarray | None = None
        self._topics: list[int] = []
        self._umap_coords_2d: np.ndarray | None = None
        self._hierarchy: list[dict] | None = None
        self._topic_keywords: dict[int, list[str]] = {}
        self._used_fallback = False

    def fit(
        self,
        doc_ids: list[str],
        texts: list[str],
        embeddings: np.ndarray,
    ):
        """Full fit on all documents."""
        self._doc_ids = doc_ids
        self._doc_texts = texts
        self._embeddings = embeddings
        self._hierarchy = None
        self._topic_keywords = {}

        if len(texts) < 2:
            self._topics = [-1] * len(texts)
            self.model = None
            self._used_fallback = False
            return

        if len(texts) <= SMALL_COLLECTION_THRESHOLD:
            self._fit_cosine_fallback(doc_ids, texts, embeddings)
        else:
            self._fit_bertopic(doc_ids, texts, embeddings)

        # 2D coords for scatter view
        try:
            from umap import UMAP
            umap_2d = UMAP(
                n_neighbors=min(10, len(texts) - 1),
                n_components=2,
                min_dist=0.1,
                metric="cosine",
                random_state=42,
            )
            self._umap_coords_2d = umap_2d.fit_transform(embeddings)
        except Exception:
            self._umap_coords_2d = None

    def _fit_cosine_fallback(
        self,
        doc_ids: list[str],
        texts: list[str],
        embeddings: np.ndarray,
    ):
        """Cosine similarity + agglomerative clustering for small collections."""
        self._used_fallback = True
        self.model = None

        sim_matrix = cosine_similarity(embeddings)
        distance_matrix = 1 - sim_matrix
        np.fill_diagonal(distance_matrix, 0)

        clustering = AgglomerativeClustering(
            n_clusters=None,
            distance_threshold=COSINE_DISTANCE_THRESHOLD,
            metric="precomputed",
            linkage="average",
        )
        labels = clustering.fit_predict(distance_matrix)
        self._topics = list(int(l) for l in labels)

        self._merge_singletons(embeddings)
        self._generate_simple_keywords(texts)

    def _fit_bertopic(
        self,
        doc_ids: list[str],
        texts: list[str],
        embeddings: np.ndarray,
    ):
        """BERTopic clustering for larger collections."""
        from bertopic import BERTopic
        from umap import UMAP
        from hdbscan import HDBSCAN
        from sklearn.feature_extraction.text import CountVectorizer

        self._used_fallback = False

        umap_model = UMAP(
            n_neighbors=min(10, len(texts) - 1),
            n_components=5,
            min_dist=0.0,
            metric="cosine",
            random_state=42,
        )
        hdbscan_model = HDBSCAN(
            min_cluster_size=2,
            min_samples=1,
            metric="euclidean",
            cluster_selection_method="eom",
            prediction_data=True,
        )
        vectorizer = CountVectorizer(
            stop_words="english",
            ngram_range=(1, 2),
            min_df=1,
            max_features=5000,
        )

        self.model = BERTopic(
            umap_model=umap_model,
            hdbscan_model=hdbscan_model,
            vectorizer_model=vectorizer,
            calculate_probabilities=True,
            verbose=False,
        )

        topics, _probs = self.model.fit_transform(texts, embeddings)
        self._topics = list(topics)

        # If BERTopic produced 0 real topics, fall back
        real_topics = set(self._topics) - {-1}
        if len(real_topics) == 0 and len(texts) >= 2:
            self._fit_cosine_fallback(doc_ids, texts, embeddings)
            return

        self._merge_singletons(embeddings)

        # Build hierarchical topic tree
        try:
            if self.topic_count > 1:
                hier = self.model.hierarchical_topics(texts)
                self._hierarchy = hier.to_dict("records") if len(hier) > 0 else None
        except Exception:
            self._hierarchy = None

        # Extract keywords for each topic from BERTopic
        for topic_id in real_topics:
            topic_words = self.model.get_topic(int(topic_id))
            if topic_words:
                self._topic_keywords[int(topic_id)] = [w for w, _ in topic_words[:5]]

    def _merge_singletons(self, embeddings: np.ndarray):
        """Merge any single-member cluster into a similar multi-member cluster.

        If no reasonably similar cluster exists, mark the note as unassigned (-1)
        so it doesn't get forced into an unrelated group.
        """
        from collections import Counter
        cluster_sizes = Counter(self._topics)
        multi_clusters = {c for c, cnt in cluster_sizes.items() if cnt > 1 and c >= 0}

        if not multi_clusters:
            return

        for i, topic in enumerate(self._topics):
            if topic < 0 or cluster_sizes[topic] > 1:
                continue

            best_cluster = -1
            best_sim = -1.0
            for j, other_topic in enumerate(self._topics):
                if i == j or other_topic not in multi_clusters:
                    continue
                sim = float(cosine_similarity(
                    embeddings[i:i+1], embeddings[j:j+1]
                )[0, 0])
                if sim > best_sim:
                    best_sim = sim
                    best_cluster = other_topic

            # Only merge if similarity is high enough; otherwise drop from any cluster
            if best_cluster >= 0 and best_sim >= MIN_SINGLETON_MERGE_SIM:
                self._topics[i] = best_cluster
            else:
                self._topics[i] = -1

    def _generate_simple_keywords(self, texts: list[str]):
        """Extract simple keywords per cluster by finding common words."""
        from collections import Counter
        import re

        stop_words = {
            "the", "a", "an", "is", "are", "was", "were", "be", "been", "being",
            "have", "has", "had", "do", "does", "did", "will", "would", "could",
            "should", "may", "might", "shall", "can", "to", "of", "in", "for",
            "on", "with", "at", "by", "from", "as", "into", "through", "during",
            "before", "after", "above", "below", "between", "and", "but", "or",
            "not", "no", "so", "if", "then", "than", "that", "this", "it", "i",
            "we", "you", "he", "she", "they", "me", "him", "her", "us", "them",
            "my", "your", "his", "its", "our", "their", "what", "which", "who",
        }

        cluster_ids = set(self._topics) - {-1}
        for cid in cluster_ids:
            cluster_texts = [
                texts[i] for i, t in enumerate(self._topics) if t == cid
            ]
            all_words = []
            for text in cluster_texts:
                words = re.findall(r"[a-z]+", text.lower())
                all_words.extend(w for w in words if w not in stop_words and len(w) > 2)

            word_counts = Counter(all_words)
            top_words = [w for w, _ in word_counts.most_common(5)]
            self._topic_keywords[cid] = top_words

    def transform(
        self,
        doc_ids: list[str],
        texts: list[str],
        embeddings: np.ndarray,
    ) -> list[tuple[str, int, float]]:
        """Assign new documents to existing clusters without full refit."""
        if self._used_fallback:
            # For fallback mode: find most similar existing doc and use its cluster
            if self._embeddings is None or len(self._doc_ids) == 0:
                return [(did, -1, 0.0) for did in doc_ids]

            sims = cosine_similarity(embeddings, self._embeddings)
            results = []
            for i, did in enumerate(doc_ids):
                best_idx = int(np.argmax(sims[i]))
                best_score = float(sims[i][best_idx])
                if best_score > (1 - COSINE_DISTANCE_THRESHOLD):
                    assigned_topic = self._topics[best_idx]
                    results.append((did, assigned_topic, best_score))
                else:
                    results.append((did, -1, 0.0))

                if did not in self._doc_ids:
                    self._doc_ids.append(did)
                    self._doc_texts.append(texts[i])
                    self._topics.append(results[-1][1])

            return results

        if self.model is None:
            return [(did, -1, 0.0) for did in doc_ids]

        try:
            topics, probs = self.model.transform(texts, embeddings)
            results = []
            for i, did in enumerate(doc_ids):
                t = int(topics[i])
                p = 0.0
                if probs is not None:
                    if probs.ndim == 1:
                        p = float(probs[i])
                    else:
                        p = float(max(probs[i]))
                results.append((did, t, p))

                if did not in self._doc_ids:
                    self._doc_ids.append(did)
                    self._doc_texts.append(texts[i])
                    self._topics.append(t)

            return results
        except Exception:
            return [(did, -1, 0.0) for did in doc_ids]

    def get_topics(self) -> list[ClusterInfo]:
        """Get all discovered topics/clusters."""
        cluster_ids = sorted(set(self._topics) - {-1})
        clusters = []

        for cid in cluster_ids:
            keywords_list = self._topic_keywords.get(cid, [])
            keywords = ", ".join(keywords_list)
            topic_label = " ".join(keywords_list[:3]) if keywords_list else f"topic {cid}"

            # Build a short description by taking the first sentence from the most
            # representative note (closest to the cluster centroid in embedding space).
            description = "Cluster of related notes."
            try:
                import re

                idxs = [i for i, t in enumerate(self._topics) if t == cid]
                if idxs and self._embeddings is not None:
                    emb = self._embeddings[idxs]
                    centroid = emb.mean(axis=0, keepdims=True)
                    sims = cosine_similarity(centroid, emb)[0]
                    best_local = int(np.argmax(sims))
                    best_idx = idxs[best_local]
                    text = self._doc_texts[best_idx] if best_idx < len(self._doc_texts) else ""

                    if text:
                        # Take the first non-empty sentence or paragraph as description.
                        parts = re.split(r"(?<=[.!?])\s+|\n+", text.strip())
                        for part in parts:
                            part = part.strip()
                            if len(part) > 25:
                                description = part
                                break
            except Exception:
                # Fallback to keyword-based description if anything fails.
                if keywords_list:
                    description = f"Notes about {', '.join(keywords_list[:3])}"

            note_ids = [
                self._doc_ids[i]
                for i, t in enumerate(self._topics)
                if t == cid
            ]

            clusters.append(ClusterInfo(
                id=cid,
                topic=topic_label,
                keywords=keywords,
                description=description,
                notes=note_ids,
                size=len(note_ids),
            ))
        # Sort by size so the strongest topics appear first
        clusters.sort(key=lambda c: c.size, reverse=True)
        return clusters

    def get_topic_for_doc(self, doc_idx: int) -> int:
        if doc_idx < len(self._topics):
            return self._topics[doc_idx]
        return -1

    def get_all_assignments(self) -> list[tuple[str, int, float]]:
        """Return (doc_id, topic_id, probability) for all documents."""
        results = []
        for i, doc_id in enumerate(self._doc_ids):
            topic = self._topics[i] if i < len(self._topics) else -1
            prob = 1.0 if topic >= 0 else 0.0

            if not self._used_fallback and self.model is not None:
                if hasattr(self.model, "probabilities_") and self.model.probabilities_ is not None:
                    try:
                        if i < len(self.model.probabilities_):
                            if self.model.probabilities_.ndim == 1:
                                prob = float(self.model.probabilities_[i])
                            else:
                                prob = float(max(self.model.probabilities_[i]))
                    except Exception:
                        pass

            results.append((doc_id, topic, prob))
        return results

    def get_umap_coords(self) -> list[UmapCoord]:
        """Get 2D UMAP coordinates for visualization."""
        if self._umap_coords_2d is None or len(self._doc_ids) == 0:
            return []

        coords = []
        for i, doc_id in enumerate(self._doc_ids):
            if i < len(self._umap_coords_2d):
                topic = self._topics[i] if i < len(self._topics) else -1
                coords.append(UmapCoord(
                    id=doc_id,
                    x=float(self._umap_coords_2d[i][0]),
                    y=float(self._umap_coords_2d[i][1]),
                    cluster=topic,
                ))
        return coords

    def get_hierarchy(self) -> list[dict] | None:
        return self._hierarchy

    def merge_topics(self, cluster_ids: list[int]):
        if len(cluster_ids) < 2:
            return

        if self._used_fallback:
            # Simple merge: assign all to the first cluster
            target = cluster_ids[0]
            merge_set = set(cluster_ids[1:])
            self._topics = [
                target if t in merge_set else t
                for t in self._topics
            ]
            # Merge keywords
            merged_kw = []
            for cid in cluster_ids:
                merged_kw.extend(self._topic_keywords.get(cid, []))
            seen = set()
            unique_kw = []
            for w in merged_kw:
                if w not in seen:
                    unique_kw.append(w)
                    seen.add(w)
            self._topic_keywords[target] = unique_kw[:5]
            for cid in merge_set:
                self._topic_keywords.pop(cid, None)
        elif self.model is not None:
            topics_to_merge = [int(c) for c in cluster_ids]
            try:
                self.model.merge_topics(self._doc_texts, topics_to_merge)
                self._topics = list(self.model.topics_)
            except Exception as e:
                raise RuntimeError(f"Failed to merge topics: {e}")

    @property
    def doc_count(self) -> int:
        return len(self._doc_ids)

    @property
    def topic_count(self) -> int:
        return len(set(self._topics) - {-1})
