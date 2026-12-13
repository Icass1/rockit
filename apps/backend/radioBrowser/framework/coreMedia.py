"""Publish this provider's basic media to the core catalog."""

from core.framework.media.writer import MediaPublisher
from radioBrowser.access.mediaDataAccess import MediaDataAccess

core_media = MediaPublisher(business="radioBrowser", reader=MediaDataAccess.get_async)
