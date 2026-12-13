"""Publish this provider's basic media to the core catalog."""

from core.framework.media.writer import MediaPublisher
from rockit.access.mediaDataAccess import MediaDataAccess

core_media = MediaPublisher(business="rockit", reader=MediaDataAccess.get_async)
