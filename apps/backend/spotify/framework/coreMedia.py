"""Publish this provider's basic media to the core catalog."""

from core.framework.media.writer import MediaPublisher
from spotify.access.mediaDataAccess import MediaDataAccess

core_media = MediaPublisher(business="spotify", reader=MediaDataAccess.get_async)
