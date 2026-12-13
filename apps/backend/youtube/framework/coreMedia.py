"""Publish this provider's basic media to the core catalog."""

from core.framework.media.writer import MediaPublisher
from youtube.access.mediaDataAccess import MediaDataAccess

core_media = MediaPublisher(business="youtube", reader=MediaDataAccess.get_async)
