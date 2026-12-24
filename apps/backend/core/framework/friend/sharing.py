from sqlalchemy.ext.asyncio import AsyncSession

from core.access.collectionAccess import CollectionAccess
from core.access.db.ormModels.friend.sharedMedia import SharedMediaRow
from core.access.friend.mediaSummaryAccess import MediaSummaryAccess
from core.access.friend.shareAccess import ShareAccess
from core.enums.mediaTypeEnum import MEDIA_TYPE_NAMES
from core.framework.contentRating import ContentRatings
from core.framework.friend.friend import Friend
from core.framework.friend.notifications import (
    notify_after_commit,
    notify_notifications_after_commit,
)
from core.framework.media.image import Image
from core.framework.media.media import Media
from core.framework.media.mediaBatch import MediaBatch
from core.framework.notification import Notification
from core.responses.friend.sharedMediaResponse import SharedMediaItem
from core.responses.friend.sharedMediasResponse import SharedMediasResponse
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class Sharing:
    @staticmethod
    async def share_media_async(
        session: AsyncSession,
        sender_user_id: int,
        recipient_user_id: int,
        media_public_id: str,
        message: str | None,
    ) -> Result[SharedMediaRow]:
        if sender_user_id == recipient_user_id:
            return Result(code=ResultCode.BAD_REQUEST, message="Cannot share media with yourself")
        allowed = await Friend.require_friend_async(session, sender_user_id, recipient_user_id)
        if allowed.is_not_ok():
            logger.error(f"Share denied. {allowed.info()}")
            return Result(code=allowed.code(), message=allowed.message())
        for viewer in (sender_user_id, recipient_user_id):
            visible = await Media.get_media_async(session, media_public_id, viewer)
            if visible.is_not_ok():
                logger.error(f"Shared media is inaccessible. {visible.info()}")
                return Result(code=visible.code(), message=visible.message())
        a_media = await ShareAccess.get_media_by_public_id_async(
            session=session, media_public_id=media_public_id
        )
        if a_media.is_not_ok():
            return Result(code=a_media.code(), message=a_media.message())
        a_result = await ShareAccess.create_share_async(
            session=session,
            sender_user_id=sender_user_id,
            recipient_user_id=recipient_user_id,
            media_id=a_media.result().id,
            message=message,
        )
        if a_result.is_not_ok():
            logger.error(f"Error sharing media. {a_result.info()}", exc_info=True)
            return Result(code=a_result.code(), message=a_result.message())
        from core.framework.friend.listeningBadges import ListeningBadges

        rewards = await ListeningBadges.refresh_user_async(session=session, user_id=sender_user_id)
        if rewards.is_not_ok():
            logger.error("Error awarding sharing emblems: %s", rewards.info())
            return Result(code=rewards.code(), message=rewards.message())
        notify_after_commit(session, [sender_user_id, recipient_user_id])
        share = a_result.result()
        notification = await Notification.social_async(
            session=session,
            user_id=recipient_user_id,
            event_key=f"media_share:{share.public_id}",
            message="A friend shared media with you",
            detail=message,
        )
        if notification.is_ok() and notification.result():
            notify_notifications_after_commit(session, recipient_user_id)
        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def get_inbox_async(session: AsyncSession, user_id: int) -> Result[list[SharedMediaRow]]:
        a_result = await ShareAccess.get_inbox_async(session=session, user_id=user_id)
        if a_result.is_not_ok():
            logger.error(f"Error getting inbox. {a_result.info()}", exc_info=True)
            return Result(code=a_result.code(), message=a_result.message())
        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def get_inbox_medias_async(
        session: AsyncSession, user_id: int
    ) -> Result[SharedMediasResponse]:
        """The media behind the inbox, of any type, each one once."""
        shares = await Sharing.get_inbox_async(session=session, user_id=user_id)
        if shares.is_not_ok():
            logger.error(f"Error getting shared media. {shares.info()}")
            return Result(code=shares.code(), message=shares.message())
        medias = await MediaBatch.hydrate_async(
            session=session,
            user_id=user_id,
            types_by_id={
                share.media.public_id: share.media.media_type_key for share in shares.result()
            },
        )
        if medias.is_not_ok():
            logger.error(f"Error loading shared media. {medias.info()}")
            return Result(code=medias.code(), message=medias.message())
        return await ContentRatings.enrich_async(
            session=session, response=SharedMediasResponse(medias=medias.result())
        )

    @staticmethod
    async def get_sent_async(session: AsyncSession, user_id: int) -> Result[list[SharedMediaRow]]:
        a_result = await ShareAccess.get_sent_async(session=session, user_id=user_id)
        if a_result.is_not_ok():
            logger.error(f"Error getting sent shares. {a_result.info()}", exc_info=True)
            return Result(code=a_result.code(), message=a_result.message())
        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def mark_as_seen_async(
        session: AsyncSession, user_id: int, share_public_id: str
    ) -> Result[SharedMediaRow]:
        a_share = await ShareAccess.get_share_by_public_id_async(
            session=session, public_id=share_public_id
        )
        if a_share.is_not_ok():
            return Result(code=a_share.code(), message=a_share.message())
        share_row = a_share.result()
        if share_row.recipient_user_id != user_id:
            return Result(code=ResultCode.BAD_REQUEST, message="This share was not sent to you")
        a_result = await ShareAccess.mark_as_seen_async(session=session, share_row=share_row)
        if a_result.is_not_ok():
            logger.error(f"Error marking share as seen. {a_result.info()}", exc_info=True)
            return Result(code=a_result.code(), message=a_result.message())
        notify_after_commit(session, [share_row.sender_user_id, share_row.recipient_user_id])
        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def delete_share_async(
        session: AsyncSession, user_id: int, share_public_id: str
    ) -> ResultCode:
        a_share = await ShareAccess.get_share_by_public_id_async(
            session=session, public_id=share_public_id
        )
        if a_share.is_not_ok():
            return ResultCode(code=a_share.code(), message=a_share.message())
        share_row = a_share.result()
        if share_row.sender_user_id != user_id and share_row.recipient_user_id != user_id:
            return ResultCode(
                code=ResultCode.BAD_REQUEST,
                message="Not authorized to delete this share",
            )
        a_result = await ShareAccess.delete_share_async(session=session, share_row=share_row)
        if a_result.is_not_ok():
            logger.error(f"Error deleting share. {a_result.info()}", exc_info=True)
            return ResultCode(code=a_result.code(), message=a_result.message())
        notify_after_commit(session, [share_row.sender_user_id, share_row.recipient_user_id])
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def present_async(
        session: AsyncSession, user_id: int, shares: list[SharedMediaRow]
    ) -> Result[list[SharedMediaItem]]:
        if not shares:
            return Result(code=ResultCode.OK, message="OK", result=[])
        public_ids = [share.media.public_id for share in shares]
        records = await CollectionAccess.records_async(session, public_ids, user_id)
        images = await MediaSummaryAccess.images_async(session, public_ids)
        for result in (records, images):
            if result.is_not_ok():
                logger.error(f"Error resolving shared media. {result.info()}")
                return Result(code=result.code(), message=result.message())
        by_id = {record.public_id: record for record in records.result()}
        items: list[SharedMediaItem] = []
        for share in shares:
            record = by_id.get(share.media.public_id)
            if record is None:
                continue
            image_id = record.data.get("image_public_id")
            image_url = await Image.get_internal_image_url_by_public_id_async(
                session=session, public_id=image_id
            )
            if image_url is None:
                image_url = images.result().get(record.public_id)
            a_result_sender_image_url: Result[str] = await Image.get_internal_image_url_async(
                image=share.sender.image
            )
            if a_result_sender_image_url.is_not_ok():
                logger.error(f"Error getting sender image URL. {a_result_sender_image_url.info()}")
                return Result[list[SharedMediaItem]].from_result(a_result_sender_image_url)
            sender_image_url: str = a_result_sender_image_url.result()

            items.append(
                SharedMediaItem(
                    publicId=share.public_id,
                    senderPublicId=share.sender.public_id,
                    senderUsername=share.sender.username,
                    senderImageUrl=sender_image_url,
                    recipientPublicId=share.recipient.public_id,
                    recipientUsername=share.recipient.username,
                    mediaPublicId=record.public_id,
                    mediaName=record.name,
                    mediaImageUrl=image_url,
                    mediaType=MEDIA_TYPE_NAMES[record.media_type_key],
                    message=share.message,
                    seen=share.seen,
                    dateAdded=share.date_added,
                )
            )
        return Result(code=ResultCode.OK, message="OK", result=items)
