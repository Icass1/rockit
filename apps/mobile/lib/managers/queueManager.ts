import { BaseQueueManager } from "@rockit/shared";

/**
 * The shared queue manager. Queues, offline ones included, are built by the
 * shared queue generation; this platform answers through ``queuePlatform``.
 */
export class QueueManager extends BaseQueueManager {}
