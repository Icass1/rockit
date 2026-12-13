from default.access import collectionCatalog as collectionCatalog
from default.access import collectionSource as collectionSource
from default.access import downloadStorage as downloadStorage
from default.access.db.base import DefaultBase

# Playlists made in Rockit are stored in the core playlist tables. The old
# default_schema tables are only read once by this provider's migration.
schemas = ["default_schema"]
base = DefaultBase

# Register local storage independently of remote provider activation.
