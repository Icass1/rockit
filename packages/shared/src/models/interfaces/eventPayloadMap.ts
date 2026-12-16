import { EEvent } from "@/models/enums/events";
import { IMediaAddedToLibraryEvent } from "@/models/interfaces/events/mediaAddedToLibrary";
import { IMediaAddedToPlaylistEvent } from "@/models/interfaces/events/mediaAddedToPlaylist";
import { IMediaDownloadedEvent } from "@/models/interfaces/events/mediaDownloaded";
import { IMediaDownloadStatus } from "@/models/interfaces/events/mediaDownloadStatus";
import { IMediaRemovedFromLibraryEvent } from "@/models/interfaces/events/mediaRemovedFromLibrary";
import { IMediaRemovedFromPlaylistEvent } from "@/models/interfaces/events/mediaRemovedFromPlaylist";
import { ISongFinishedEvent } from "@/models/interfaces/events/songFinished";
import { IUserLoginEvent } from "@/models/interfaces/events/userLogin";
import { IVolumeChangedEvent } from "@/models/interfaces/events/volumeChanged";

export interface IEventPayloadMap {
    [EEvent.UserLogin]: IUserLoginEvent;
    [EEvent.SongFinished]: ISongFinishedEvent;
    [EEvent.VolumeChanged]: IVolumeChangedEvent;
    [EEvent.MediaAddedToPlaylist]: IMediaAddedToPlaylistEvent;
    [EEvent.MediaRemovedFromPlaylist]: IMediaRemovedFromPlaylistEvent;
    [EEvent.MediaDownloaded]: IMediaDownloadedEvent;
    [EEvent.MediaDownloadStatus]: IMediaDownloadStatus;
    [EEvent.MediaAddedToLibrary]: IMediaAddedToLibraryEvent;
    [EEvent.MediaRemovedFromLibrary]: IMediaRemovedFromLibraryEvent;
}
