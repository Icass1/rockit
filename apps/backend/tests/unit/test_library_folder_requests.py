"""Folder and preference payloads accept only values the library can show."""

import pytest
from pydantic import ValidationError

from core.requests.libraryFolderRequest import LibraryFolderRequest
from core.requests.updateLibraryPreferencesRequest import UpdateLibraryPreferencesRequest


def test_folder_name_is_trimmed() -> None:
    assert LibraryFolderRequest(name=" Live ").name == "Live"


@pytest.mark.parametrize(
    "payload",
    [{"name": "  "}, {"name": "a" * 81}, {"name": "Live", "color": "red"}],
)
def test_folder_rejects_invalid_values(payload: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        LibraryFolderRequest.model_validate(payload)


@pytest.mark.parametrize("field", ["view", "sort", "filter"])
def test_preferences_reject_unknown_values(field: str) -> None:
    payload = {"view": "grid", "sort": "asc", "filter": "songs", field: "unknown"}
    with pytest.raises(ValidationError):
        UpdateLibraryPreferencesRequest.model_validate(payload)


@pytest.mark.parametrize("color", ["#ec167d", "#ec167d80", "#ff0000:#ffff00:#ff0000:90"])
def test_accepts_folder_colors(color: str) -> None:
    assert LibraryFolderRequest(name="Live", color=color).color == color


@pytest.mark.parametrize("color", ["#abcdef:#abcdef:0", "#000000:#111111:#222222:360", "url(x)"])
def test_rejects_malformed_gradients(color: str) -> None:
    with pytest.raises(ValidationError):
        LibraryFolderRequest(name="Live", color=color)
