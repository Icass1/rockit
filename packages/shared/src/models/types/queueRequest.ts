import type { QueueResponse } from "@/dto";
import type { SyncQueueEntry } from "@/models/interfaces/syncQueue";
import type { TMedia, TPlayableMedia } from "@/models/types/media";

/**
 * What a frontend asks to play. ``BaseQueueManager.startQueue`` is the one
 * place that turns it into a queue, on every platform.
 */
export type QueueRequest =
    /** An album, playlist or featured list, optionally from one of its media. */
    | {
          source: "list";
          publicId: string;
          startPublicId?: string;
          /** Shown as the pending selection while the queue is resolved. */
          preview?: TPlayableMedia;
      }
    /** Several lists one after another (the library's play albums or playlists). */
    | { source: "lists"; publicIds: readonly string[]; listPublicId: string }
    /** Everything downloaded in the library, shuffled. */
    | { source: "library" }
    /** Media the caller already holds: home rows, stats, search, a station. */
    | {
          source: "media";
          media: readonly TMedia[];
          listPublicId?: string | null;
          startPublicId?: string;
          /** Save the queue on the server; false mirrors a remote session. Default true. */
          persist?: boolean;
          /** Start playing at once. Default true. */
          autoplay?: boolean;
      };

/** A request turned into a queue, ready for the queue manager to apply. */
export type ResolvedQueue =
    | {
          kind: "entries";
          entries: SyncQueueEntry[];
          listPublicId: string | null;
          /** The item that starts and leads the random order. */
          startPublicId?: string;
          /** The entries are already shuffled: the random order keeps them. */
          shuffled?: boolean;
          persist: boolean;
          autoplay: boolean;
          /** Record the start as a click, as choosing one media does. */
          recordClick: boolean;
      }
    /** The server built and saved the queue (a list the device cannot build). */
    | { kind: "server"; queue: QueueResponse }
    /** Nothing to play; the message has been shown already. */
    | { kind: "none" };
