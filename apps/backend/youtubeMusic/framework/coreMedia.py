"""Publish this provider's basic media to the core catalog."""

from core.framework.media.writer import MediaPublisher
from youtubeMusic.access.mediaDataAccess import MediaDataAccess

core_media = MediaPublisher(business="youtubeMusic", reader=MediaDataAccess.get_async)
