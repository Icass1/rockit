import pytest
from pydantic import ValidationError

from core.responses.libraryOrganizationResponse import LibraryOrganizationResponse


def test_library_organization_accepts_subfolders_and_one_location_per_item() -> None:
    state = LibraryOrganizationResponse.model_validate(
        {
            "folders": [
                {"id": "live", "name": " Live "},
                {"id": "acoustic", "name": "Acoustic", "color": "#ec167d", "parentId": "live"},
            ],
            "locations": {"song": "acoustic", "playlist": "live"},
        }
    )
    assert state.folders[0].name == "Live"
    assert state.folders[0].color is None
    assert (
        LibraryOrganizationResponse.model_validate_json(state.model_dump_json()).folders[1].color
        == "#ec167d"
    )
    assert state.locations == {"song": "acoustic", "playlist": "live"}


@pytest.mark.parametrize(
    "folders,locations",
    [
        ([{"id": "a", "name": "A", "parentId": "a"}], {}),
        (
            [
                {"id": "a", "name": "A", "parentId": "b"},
                {"id": "b", "name": "B", "parentId": "a"},
            ],
            {},
        ),
        ([{"id": "a", "name": "A", "parentId": "missing"}], {}),
        ([{"id": "a", "name": "A"}, {"id": "a", "name": "B"}], {}),
        ([], {"song": "missing"}),
        ([{"id": "a", "name": "A", "color": "invalid"}], {}),
    ],
)
def test_library_organization_rejects_invalid_trees(
    folders: list[dict[str, str]], locations: dict[str, str]
) -> None:
    with pytest.raises(ValidationError):
        LibraryOrganizationResponse.model_validate({"folders": folders, "locations": locations})
