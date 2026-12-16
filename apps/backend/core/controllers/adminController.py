import shutil
from logging import Logger

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.background import BackgroundTask

from core.framework.admin.androidBuildDownload import AndroidBuildDownloads
from core.framework.admin.androidBuilds import AndroidBuilds
from core.framework.admin.androidBuildShare import create_share_async
from core.framework.admin.build import AdminBuild
from core.framework.admin.mediaSearch import AdminMediaSearch
from core.framework.admin.requestLogStats import RequestLogStats
from core.framework.admin.userRequest import UserRequest as UserRequestFramework
from core.framework.sync.syncHub import sync_hub
from core.framework.sync.syncMetrics import sync_metrics
from core.middlewares.authMiddleware import AuthMiddleware
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from core.requests.addVersionRequest import AddVersionRequest
from core.requests.completeChunkedUploadRequest import (
    CompleteChunkedUploadRequest,
)
from core.requests.startChunkedUploadRequest import StartChunkedUploadRequest
from core.requests.uploadApkRequest import UploadApkRequest
from core.requests.uploadChunkRequest import UploadChunkRequest
from core.requests.userRequestRequest import (
    GetAllRequestsRequest,
    ReviewUserRequestRequest,
)
from core.responses.adminSearchResponse import AdminSearchResponse
from core.responses.androidBuildResponse import (
    AndroidBuildHistoryResponse,
    AndroidBuildShareResponse,
)
from core.responses.buildResponse import AllBuildsResponse, BuildResponse
from core.responses.okResponse import OkResponse
from core.responses.requestLogStatsResponse import RequestLogStatsResponse
from core.responses.startChunkedUploadResponse import StartChunkedUploadResponse
from core.responses.sync.syncMetricsResponse import SyncMetricsResponse
from core.responses.uploadApkResponse import UploadApkResponse
from core.responses.uploadChunkResponse import UploadChunkResponse
from core.responses.userRequestResponse import (
    AdminRequestStatsResponse,
    UserRequestListResponse,
    UserRequestResponse,
)
from logger import getLogger

logger: Logger = getLogger(__name__)

router = APIRouter(
    prefix="/admin",
    tags=["Admin"],
    dependencies=[Depends(dependency=AuthMiddleware.admin_dependency)],
)


@router.get("/builds/android/{run_id}/download")
async def download_android_build(run_id: int = Path(ge=1)) -> FileResponse:
    result = await AndroidBuildDownloads.create_async(run_id=run_id)
    if result.is_not_ok():
        logger.warning("Android build download failed: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    artifact = result.result()
    return FileResponse(
        path=artifact.path,
        filename=artifact.filename,
        media_type="application/vnd.android.package-archive",
        background=BackgroundTask(shutil.rmtree, artifact.directory, ignore_errors=True),
    )


@router.post("/builds/android/{run_id}/share")
async def share_android_build(run_id: int = Path(ge=1)) -> AndroidBuildShareResponse:
    result = await create_share_async(run_id=run_id)
    if result.is_not_ok():
        logger.warning("Android build share failed: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/builds/android-history")
async def get_android_build_history() -> AndroidBuildHistoryResponse:
    result = await AndroidBuilds.history_async()
    if result.is_not_ok():
        logger.warning("Cannot load Android build history: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/builds")
async def get_all_builds(request: Request) -> AllBuildsResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result = await AdminBuild.get_all_versions_async(session=session)

    if a_result.is_not_ok():
        logger.error(f"Error fetching builds. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    builds = [
        BuildResponse(
            publicId=row.public_id,
            version=row.version,
            apkFilename=row.apk_filename,
            description=row.description,
            downloads=row.downloads,
            dateAdded=row.date_added,
        )
        for row in a_result.result()
    ]
    return AllBuildsResponse(builds=builds)


@router.post("/builds")
async def add_build(request: Request, payload: AddVersionRequest) -> OkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result = await AdminBuild.add_version_async(
        session=session,
        version=payload.version,
        apk_filename=payload.apkFilename,
        description=payload.description,
    )

    if a_result.is_not_ok():
        logger.error(f"Error adding build. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/builds/upload")
async def upload_apk(request: Request, payload: UploadApkRequest) -> UploadApkResponse:
    if not payload.fileName.endswith(".apk"):
        raise HTTPException(status_code=400, detail="Only .apk files are allowed.")

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result_user = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        raise HTTPException(status_code=401, detail=a_result_user.message())

    a_result = await AdminBuild.upload_apk_single_async(
        session=session,
        user_id=a_result_user.result().id,
        file_name=payload.fileName,
        file_content=payload.fileContent,
        version=payload.version,
        description=payload.description,
    )

    if a_result.is_not_ok():
        logger.error(f"Error uploading build. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    result = a_result.result()
    return UploadApkResponse(
        message=result.message,
        publicId=result.publicId,
        filename=result.filename,
    )


@router.post("/builds/upload/start")
async def start_chunked_upload(
    request: Request, payload: StartChunkedUploadRequest
) -> StartChunkedUploadResponse:
    if not payload.fileName.endswith(".apk"):
        raise HTTPException(status_code=400, detail="Only .apk files are allowed.")

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result_user = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        raise HTTPException(status_code=401, detail=a_result_user.message())

    a_result = await AdminBuild.start_chunked_upload_async(
        session=session,
        user_id=a_result_user.result().id,
        file_name=payload.fileName,
        total_size=payload.totalSize,
        version=payload.version,
        description=payload.description,
    )

    if a_result.is_not_ok():
        logger.error(f"Error starting chunked upload. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    result = a_result.result()
    return StartChunkedUploadResponse(
        uploadId=result.uploadId,
        chunkSize=result.chunkSize,
        totalChunks=result.totalChunks,
    )


@router.post("/builds/upload/chunk")
async def upload_chunk(request: Request, payload: UploadChunkRequest) -> UploadChunkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)

    a_result = await AdminBuild.upload_chunk_async(
        session=session,
        upload_id=payload.uploadId,
        chunk_index=payload.chunkIndex,
        chunk_data=payload.chunkData,
        total_chunks=payload.totalChunks,
    )

    if a_result.is_not_ok():
        logger.error(f"Error uploading chunk. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    result = a_result.result()
    return UploadChunkResponse(
        uploadId=result.uploadId,
        chunkIndex=result.chunkIndex,
        chunksReceived=result.chunksReceived,
        totalChunks=result.totalChunks,
    )


@router.post("/builds/upload/complete")
async def complete_chunked_upload(
    request: Request, payload: CompleteChunkedUploadRequest
) -> UploadApkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)

    a_result = await AdminBuild.complete_chunked_upload_async(
        session=session, upload_id=payload.uploadId
    )

    if a_result.is_not_ok():
        logger.error(f"Error completing chunked upload. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    result = a_result.result()
    return UploadApkResponse(
        message=result.message,
        publicId=result.publicId,
        filename=result.filename,
    )


@router.get("/request-logs/stats")
async def get_request_log_stats(request: Request) -> RequestLogStatsResponse:
    """Get request log statistics for admin dashboard."""

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result = await RequestLogStats.get_stats_async(session=session)

    if a_result.is_not_ok():
        logger.error(f"Error getting request log stats. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.get("/sync/metrics")
async def get_sync_metrics(request: Request) -> SyncMetricsResponse:
    """Sync engine counters of this server process, with the change log's length."""

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result = await sync_metrics.snapshot_async(
        session=session, open_connections=sync_hub.connection_count
    )
    if a_result.is_not_ok():
        logger.error(f"Error getting sync metrics. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())
    return a_result.result()


@router.get("/media/search")
async def search_media(request: Request, q: str, limit: int = 50) -> AdminSearchResponse:
    """Fuzzy, typo-tolerant search across all media types and providers."""

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result = await AdminMediaSearch.search_async(session=session, query=q, limit=limit)

    if a_result.is_not_ok():
        logger.error(f"Error searching media. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.post("/requests")
async def get_all_requests(
    request: Request,
    payload: GetAllRequestsRequest,
) -> UserRequestListResponse:
    """Get all user requests (with optional status filter)."""

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)

    a_result = await UserRequestFramework.get_all_requests_async(
        session=session,
        status=payload.status,
        limit=payload.limit,
        offset=payload.offset,
    )

    if a_result.is_not_ok():
        logger.error(f"Error fetching requests. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.get("/requests/stats")
async def get_request_stats(request: Request) -> AdminRequestStatsResponse:
    """Get user request statistics."""

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result = await UserRequestFramework.get_stats_async(session=session)

    if a_result.is_not_ok():
        logger.error(f"Error fetching request stats. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.post("/requests/{public_id}/review")
async def review_request(
    request: Request,
    public_id: str,
    payload: ReviewUserRequestRequest,
) -> UserRequestResponse:
    """Accept or reject a user request."""

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result_user = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(),
            detail=a_result_user.message(),
        )

    a_result = await UserRequestFramework.review_request_async(
        session=session,
        public_id=public_id,
        reviewer_id=a_result_user.result().id,
        status=payload.status,
        review_comment=payload.reviewComment,
    )

    if a_result.is_not_ok():
        logger.error(f"Error reviewing request. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()
