export { BaseHttp } from "@/http/baseHttp";

export * from "@/lib/store";
export * from "@/lib/discover";

export { AUTH_ENDPOINTS } from "@/auth/authEndpoints";
export * from "@/environment";

export * from "@/dto";
export * from "@/utils/dateUtils";
export * from "@/utils/mediaInfo";
export * from "@/utils/liveStream";
export * from "@/utils/filterUtils";
export { groupSearchResults } from "@/utils/searchResultGroups";
export type { SearchResultGroup } from "@/models/interfaces/searchResultGroup";

export * from "@/audio/queueLogic";
export * from "@/audio/loudnessNormalization";
export { type Station } from "@/models/types/station";
export { type Vocabulary } from "@/models/types/vocabulary";

export * from "@/models/types/api";
export * from "@/models/types/httpTypes";
export * from "@/models/types/media";
export * from "@/models/types/webSocketMessages";

export * from "@/models/enums/events";
export * from "@/models/enums/mediaContextAction";
export * from "@/models/enums/mediaContextLocation";
export * from "@/models/enums/mediaType";
export * from "@/models/enums/platform";
export * from "@/models/enums/providers";
export * from "@/models/enums/queueAction";
export * from "@/models/enums/queueType";
export * from "@/models/enums/repeatMode";

export * from "@/models/interfaces/events/mediaAddedToLibrary";
export * from "@/models/interfaces/events/mediaAddedToPlaylist";
export * from "@/models/interfaces/events/mediaDownloaded";
export * from "@/models/interfaces/events/mediaDownloadStatus";
export * from "@/models/interfaces/events/mediaRemovedFromLibrary";
export * from "@/models/interfaces/events/mediaRemovedFromPlaylist";
export * from "@/models/interfaces/events/playlistCreated";
export * from "@/models/interfaces/events/playlistRenamed";
export * from "@/models/interfaces/events/playlistDeleted";
export * from "@/models/interfaces/events/songFinished";
export * from "@/models/interfaces/events/userLogin";
export * from "@/models/interfaces/events/volumeChanged";

export * from "@/managers/eventManager";

export * from "@/utils/arrayTools";
export {
    getQueueItemDuration,
    type QueueMediaItem,
} from "@/models/interfaces/queue";

export * from "@/rockit/rockitRef";
export * from "@/managers/baseUserManager";
export * from "@/managers/baseQueueManager";
export { LibraryPlaybackManager } from "@/managers/libraryPlaybackManager";
export * from "@/managers/baseMediaPlayerManager";

export { CollectionPager } from "@/managers/collectionPager";
export { CollectionTree } from "@/managers/collectionTree";
export { VirtualRowLayout } from "@/managers/virtualRowLayout";
export type { CollectionTreeRow } from "@/models/interfaces/collectionTree";

export * from "@/models/enums/friendTab";

export type { AutoplayRecommendation } from "@/models/types/autoplayRecommendation";

export { mixHomeRecommendations } from "@/lib/homeRecommendations";

export * from "@/utils/lyricsTiming";

export {
    completeVocabulary,
    fallbackVocabulary,
    preferredLanguage,
    vocabularyText,
} from "./i18n/vocabulary";
export type {
    PagedSearchRequest,
    PagedSearchResult,
    PagedSearchState,
} from "@/models/interfaces/pagedSearch";
export { validateUsername } from "@/auth/validation";
export {
    OFFLINE_METADATA_POLICY,
    isOfflineMetadataPath,
} from "@/utils/offlineMetadataPolicy";

export type {
    ArtworkResolver,
    RecommendationArtworkCacheEntry,
} from "@/models/interfaces/artworkResolver";
export { RecommendationArtworkManager } from "@/managers/recommendationArtworkManager";

export { buildRecommendationQueue } from "@/audio/recommendationQueue";

export type { CollectionPageState } from "@/models/interfaces/collectionPageState";
export type { FeaturedCollectionKey } from "@/models/interfaces/featuredCollection";
export {
    loadFeaturedCollection,
    featuredCollectionSeed,
    chartPlaylistReference,
    featuredPlaylistReference,
    getRockitListName,
    homeFeaturedCollectionKeys,
} from "@/managers/featuredCollections";
export { copyFeaturedCollectionToPlaylist } from "@/utils/copyFeaturedCollectionToPlaylist";

export { StationManager } from "@/managers/stationManager";

export { FriendManager } from "@/managers/friendManager";
export { ListenTogetherManager } from "@/managers/listenTogetherManager";
export type { ListenTogetherQueueSnapshot } from "@/models/interfaces/listeningQueueSnapshot";

export { SharingManager } from "@/managers/sharingManager";

export { NavigationPinsManager } from "@/managers/navigationPinsManager";

export type {
    StatsRange,
    StatsRangeOption,
} from "@/models/interfaces/statsPresentation";
export {
    statsRangeOptions,
    formatStatsRange,
    statsDateBoundary,
    formatListeningDuration,
    statsInsightMetrics,
} from "@/utils/statsPresentation";

export { NotificationInbox } from "@/managers/notificationInbox";
export {
    notificationVocabularyText,
    replaceNotificationGaps,
    notificationPageHref,
    unreadNotifications,
} from "@/utils/notifications";

export { redownloadMedia } from "@/utils/redownloadMedia";

export {
    CONTENT_RATING_OPTIONS,
    getContentRatingValue,
    type ContentRatingValue,
} from "@/models/contentRating";

export { shouldKeepVinyl } from "@/utils/vinylIdentity";

export { downloadCollectionOffline } from "./utils/downloadCollectionOffline";

export * from "@/utils/radioMap";

export type { Friend } from "@/models/interfaces/friend";

export {
    annualRecapRange,
    buildAnnualRecap,
    loadAnnualRecap,
} from "@/utils/annualRecap";
export type {
    AnnualRecap,
    AnnualRecapSlide,
} from "@/models/interfaces/annualRecap";

export {
    getCollectionSongIds,
    setCollectionSongsLiked,
} from "@/utils/collectionLikes";

export { CollectionHttp, isFeaturedCollectionId } from "@/http/collectionHttp";
export { parseLyricsSourceId } from "@/utils/lyricsSource";

export type { OfflineCollectionReference } from "@/models/interfaces/offlineCollection";
export type { BinaryDownload } from "@/models/interfaces/binaryDownload";
export { exportFilename, resolveExportIds } from "@/utils/downloadExport";

export * from "@/lib/friendListeningComparison";
export * from "@/lib/homeMix";
export { getSpotifyChartTitle, spotifyChartKeys } from "@/lib/spotifyCharts";

export {
    openPublicMediaLink,
    parsePublicMediaTimestamp,
    publicMediaPath,
} from "@/utils/publicMediaLink";
export type {
    PublicMediaLink,
    PublicMediaLinkHost,
} from "@/models/interfaces/publicMediaLink";
