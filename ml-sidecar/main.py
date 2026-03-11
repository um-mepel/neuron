#!/usr/bin/env python3
"""
Neuron ML Sidecar - JSON-lines stdin/stdout command loop.

Receives commands as JSON objects (one per line) on stdin,
processes them, and writes JSON responses (one per line) to stdout.
"""

import json
import sys
import traceback
from dataclasses import asdict

from embedder import Embedder
from index import VectorIndex
from clusterer import Clusterer
from tagger import Tagger
from preprocess import clean_markdown
from protocol import ok_response, error_response

AUTO_RECLUSTER_THRESHOLD = 1


class MLService:
    def __init__(self):
        self.embedder = Embedder()
        self.index = VectorIndex()
        self.clusterer = Clusterer()
        self.tagger = Tagger()
        self._doc_texts: dict[str, str] = {}
        self._embeds_since_cluster = 0
        self._total_clustered = 0

    def handle_command(self, cmd: dict) -> dict:
        action = cmd.get("cmd")
        if not action:
            return error_response("Missing 'cmd' field")

        try:
            match action:
                case "embed":
                    return self._handle_embed(cmd)
                case "search":
                    return self._handle_search(cmd)
                case "recluster":
                    return self._handle_recluster()
                case "get_topics":
                    return self._handle_get_topics()
                case "get_neighbors":
                    return self._handle_get_neighbors(cmd)
                case "extract_tags":
                    return self._handle_extract_tags(cmd)
                case "merge_clusters":
                    return self._handle_merge_clusters(cmd)
                case "get_umap_coords":
                    return self._handle_get_umap_coords()
                case "get_hierarchy":
                    return self._handle_get_hierarchy()
                case "remove":
                    return self._handle_remove(cmd)
                case "save_state":
                    return self._handle_save_state(cmd)
                case "load_state":
                    return self._handle_load_state(cmd)
                case "ping":
                    return ok_response(message="pong", index_size=self.index.size)
                case _:
                    return error_response(f"Unknown command: {action}")
        except Exception as e:
            return error_response(f"{action} failed: {str(e)}")

    def _handle_embed(self, cmd: dict) -> dict:
        doc_id = cmd["id"]
        raw_text = cmd["text"]

        cleaned = clean_markdown(raw_text)
        embedding = self.embedder.embed(cleaned)
        self.index.add(doc_id, embedding)
        self._doc_texts[doc_id] = cleaned
        self._embeds_since_cluster += 1

        neighbors = self.index.get_neighbors(doc_id, k=5)
        neighbor_list = [{"id": nid, "score": round(s, 4)} for nid, s in neighbors]

        response = ok_response(
            id=doc_id,
            neighbors=neighbor_list,
            index_size=self.index.size,
        )

        if self.clusterer.topic_count > 0:
            assignments = self.clusterer.transform(
                [doc_id], [cleaned], embedding.reshape(1, -1)
            )
            if assignments:
                _, cluster_id, prob = assignments[0]
                response["assigned_cluster"] = cluster_id
                response["cluster_probability"] = round(prob, 4)
                clusters = self.clusterer.get_topics()
                response["clusters"] = [asdict(c) for c in clusters]

        # Auto-recluster when enough new embeds accumulate
        should_recluster = (
            self._embeds_since_cluster >= AUTO_RECLUSTER_THRESHOLD
            and self.index.size >= 2
        )
        if should_recluster:
            recluster_result = self._do_recluster()
            response["auto_recluster"] = True
            response["clusters"] = recluster_result.get("clusters", [])
            response["assignments"] = recluster_result.get("assignments", [])
            response["topic_count"] = recluster_result.get("topic_count", 0)

        return response

    def _handle_search(self, cmd: dict) -> dict:
        query = cmd["query"]
        k = cmd.get("k", 10)

        cleaned_query = clean_markdown(query)
        query_embedding = self.embedder.embed(cleaned_query)
        results = self.index.search(query_embedding, k)
        result_list = [{"id": rid, "score": round(s, 4)} for rid, s in results]

        return ok_response(results=result_list)

    def _do_recluster(self) -> dict:
        """Internal recluster logic shared by manual and auto triggers."""
        doc_ids, embeddings = self.index.get_all_embeddings()
        if len(doc_ids) == 0:
            return {"clusters": [], "assignments": [], "coords": []}

        texts = [self._doc_texts.get(did, "") for did in doc_ids]
        self.clusterer.fit(doc_ids, texts, embeddings)
        self._embeds_since_cluster = 0
        self._total_clustered = len(doc_ids)

        clusters = self.clusterer.get_topics()
        assignments = self.clusterer.get_all_assignments()
        coords = self.clusterer.get_umap_coords()

        return {
            "clusters": [asdict(c) for c in clusters],
            "assignments": [
                {"note_id": did, "cluster_id": tid, "probability": round(p, 4)}
                for did, tid, p in assignments
            ],
            "coords": [asdict(c) for c in coords],
            "topic_count": self.clusterer.topic_count,
        }

    def _handle_recluster(self) -> dict:
        result = self._do_recluster()
        return ok_response(**result)

    def _handle_get_topics(self) -> dict:
        clusters = self.clusterer.get_topics()
        return ok_response(clusters=[asdict(c) for c in clusters])

    def _handle_get_neighbors(self, cmd: dict) -> dict:
        doc_id = cmd["id"]
        k = cmd.get("k", 5)
        neighbors = self.index.get_neighbors(doc_id, k)
        return ok_response(
            neighbors=[{"id": nid, "score": round(s, 4)} for nid, s in neighbors]
        )

    def _handle_extract_tags(self, cmd: dict) -> dict:
        doc_id = cmd["id"]
        text = cmd["text"]
        cleaned = clean_markdown(text)
        tags = self.tagger.extract_tags(cleaned, sentence_model=self.embedder.get_model())
        return ok_response(
            id=doc_id,
            tags=[asdict(t) for t in tags],
        )

    def _handle_merge_clusters(self, cmd: dict) -> dict:
        cluster_ids = [int(c) for c in cmd["cluster_ids"]]
        self.clusterer.merge_topics(cluster_ids)
        clusters = self.clusterer.get_topics()
        return ok_response(clusters=[asdict(c) for c in clusters])

    def _handle_get_umap_coords(self) -> dict:
        coords = self.clusterer.get_umap_coords()
        return ok_response(coords=[asdict(c) for c in coords])

    def _handle_get_hierarchy(self) -> dict:
        hierarchy = self.clusterer.get_hierarchy()
        return ok_response(hierarchy=hierarchy)

    def _handle_remove(self, cmd: dict) -> dict:
        doc_id = cmd["id"]
        self.index.remove(doc_id)
        self._doc_texts.pop(doc_id, None)
        return ok_response(id=doc_id, index_size=self.index.size)

    def _handle_save_state(self, cmd: dict) -> dict:
        path = cmd["path"]
        self.index.save(f"{path}/faiss.index")

        import pickle
        with open(f"{path}/doc_texts.pkl", "wb") as f:
            pickle.dump(self._doc_texts, f)

        if self.clusterer.model is not None:
            try:
                self.clusterer.model.save(
                    f"{path}/bertopic_model",
                    serialization="pickle",
                    save_ctfidf=True,
                )
            except Exception:
                pass

        return ok_response(path=path)

    def _handle_load_state(self, cmd: dict) -> dict:
        import os
        import pickle

        path = cmd["path"]
        loaded_index = self.index.load(f"{path}/faiss.index")

        texts_path = f"{path}/doc_texts.pkl"
        if os.path.exists(texts_path):
            with open(texts_path, "rb") as f:
                self._doc_texts = pickle.load(f)

        model_path = f"{path}/bertopic_model"
        if os.path.exists(model_path):
            try:
                self.clusterer.model = BERTopic.load(model_path)
            except Exception:
                pass

        self._total_clustered = self.index.size
        self._embeds_since_cluster = 0

        return ok_response(
            loaded=loaded_index,
            index_size=self.index.size,
            doc_count=len(self._doc_texts),
        )


def main():
    sys.stderr.write("Neuron ML Sidecar starting...\n")
    sys.stderr.flush()

    service = MLService()

    sys.stdout.write(json.dumps(ok_response(message="ready")) + "\n")
    sys.stdout.flush()

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue

        try:
            cmd = json.loads(line)
        except json.JSONDecodeError as e:
            response = error_response(f"Invalid JSON: {str(e)}")
            sys.stdout.write(json.dumps(response) + "\n")
            sys.stdout.flush()
            continue

        try:
            response = service.handle_command(cmd)
        except Exception:
            response = error_response(traceback.format_exc())

        sys.stdout.write(json.dumps(response) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
