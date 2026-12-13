"""Batched catalog records passed from persistence to response assembly."""

from dataclasses import dataclass, field
from typing import Any


@dataclass
class CatalogBatch:
    media: dict[str, dict[str, Any]] = field(default_factory=lambda: {})
    credits: dict[int, list[dict[str, Any]]] = field(default_factory=lambda: {})
    images: dict[int, dict[str, Any]] = field(default_factory=lambda: {})
    files: dict[int, dict[str, Any]] = field(default_factory=lambda: {})
    image_urls: dict[int, tuple[str, str]] = field(default_factory=lambda: {})
