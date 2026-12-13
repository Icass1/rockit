"""Publish this provider's basic media to the core catalog."""

from core.framework.media.writer import MediaPublisher
from spotifyScrapper.access.mediaDataAccess import MediaDataAccess

core_media = MediaPublisher(business="spotifyScrapper", reader=MediaDataAccess.get_async)
