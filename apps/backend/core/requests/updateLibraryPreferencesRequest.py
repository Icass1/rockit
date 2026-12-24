from pydantic import BaseModel

from core.models.libraryPreferences import LibraryFilter, LibrarySort, LibraryView


class UpdateLibraryPreferencesRequest(BaseModel):
    view: LibraryView
    sort: LibrarySort
    filter: LibraryFilter
