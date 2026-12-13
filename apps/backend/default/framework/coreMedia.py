"""Publish this provider's basic media to the core catalog."""

from core.framework.media.writer import MediaPublisher
from default.access.mediaDataAccess import MediaDataAccess

core_media = MediaPublisher(
    business="default",
    reader=MediaDataAccess.get_async,
    items_reader=MediaDataAccess.get_items_async,
)
