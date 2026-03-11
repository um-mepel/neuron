"""JSON-lines IPC protocol definitions for sidecar communication."""

from dataclasses import dataclass, field
from typing import Any


@dataclass
class EmbedCommand:
    id: str
    text: str


@dataclass
class SearchCommand:
    query: str
    k: int = 10


@dataclass
class GetNeighborsCommand:
    id: str
    k: int = 5


@dataclass
class ExtractTagsCommand:
    id: str
    text: str


@dataclass
class MergeClustersCommand:
    cluster_ids: list[str]


@dataclass
class RemoveCommand:
    id: str


@dataclass
class SaveStateCommand:
    path: str


@dataclass
class LoadStateCommand:
    path: str


@dataclass
class Neighbor:
    id: str
    score: float


@dataclass
class ClusterInfo:
    id: int
    topic: str
    keywords: str
    description: str
    notes: list[str]
    size: int


@dataclass
class UmapCoord:
    id: str
    x: float
    y: float
    cluster: int


@dataclass
class TagInfo:
    tag: str
    score: float


def ok_response(**kwargs: Any) -> dict:
    return {"status": "ok", **kwargs}


def error_response(message: str) -> dict:
    return {"status": "error", "message": message}
