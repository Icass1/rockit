package com.rockit.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.support.v4.media.MediaBrowserCompat
import android.support.v4.media.MediaDescriptionCompat
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.media.MediaBrowserServiceCompat
import androidx.media.app.NotificationCompat as MediaNotificationCompat
import androidx.media.session.MediaButtonReceiver
import java.net.URL
import java.util.concurrent.Executors

class RockItAutoMediaService : MediaBrowserServiceCompat() {

    private lateinit var mediaSession: MediaSessionCompat
    private val notificationManager by lazy {
        getSystemService(NOTIFICATION_SERVICE) as NotificationManager
    }
    private val audioManager by lazy {
        getSystemService(AUDIO_SERVICE) as AudioManager
    }
    private val executor = Executors.newSingleThreadExecutor()
    private var currentArtwork: Bitmap? = null
    private var lastArtworkUrl: String? = null

    @Volatile
    private var isForeground = false
        set(value) {
            field = value
            isRunningInForeground = value
        }

    // Set once the user hits the notification's Stop action or removes the
    // app task. Guards against a late, in-flight
    // MediaStateManager change (e.g. the JS round-trip from safeEmit("stop"))
    // resurrecting the notification while the service is tearing down.
    @Volatile
    private var isStopped = false

    private val stateChangeListener: () -> Unit = { updateSession() }
    private val knownOutputIds = mutableSetOf<Int>()

    private fun pauseForOutputChange() {
        if (MediaStateManager.isPlaying) {
            RockItMediaModule.emitEvent("audioOutputChanged", null)
        }
    }

    // AudioDeviceCallback first reports devices that were already connected.
    // Seed their IDs before registering so startup does not pause playback.
    private val audioDeviceCallback = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(addedDevices: Array<AudioDeviceInfo>) {
            var changed = false
            addedDevices.filter { it.isSink }.forEach {
                if (knownOutputIds.add(it.id)) changed = true
            }
            if (changed) pauseForOutputChange()
        }

        override fun onAudioDevicesRemoved(removedDevices: Array<AudioDeviceInfo>) {
            var changed = false
            removedDevices.filter { it.isSink }.forEach {
                if (knownOutputIds.remove(it.id)) changed = true
            }
            if (changed) pauseForOutputChange()
        }
    }

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                pauseForOutputChange()
            }
        }
    }

    companion object {
        private const val TAG = "RockItAutoMediaService"
        private const val ROOT_ID = "root"
        private const val QUEUE_ID = "queue"
        const val CHANNEL_ID = "rockit_playback"
        const val NOTIFICATION_ID = 42
        private const val ACTION_BLUETOOTH_AUTOPLAY = "com.rockit.mobile.BLUETOOTH_AUTOPLAY"

        /** Lets JS skip redundant service starts, which Android 12+ may reject in the background. */
        @Volatile
        var isRunningInForeground = false
            private set

        /**
         * Starts playback from a Bluetooth broadcast without opening the Activity, so it also
         * works while the device is locked. Returns false when Android blocks the start.
         */
        fun startBluetoothAutoplay(context: Context): Boolean = try {
            val intent = Intent(context, RockItAutoMediaService::class.java)
                .setAction(ACTION_BLUETOOTH_AUTOPLAY)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
            true
        } catch (e: Exception) {
            Log.w(TAG, "Bluetooth autoplay could not start in the background", e)
            false
        }
    }

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()

        mediaSession = MediaSessionCompat(this, "RockItAuto").apply {
            setCallback(SessionCallback())
            setFlags(
                MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS or
                MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS or
                MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS
            )
            isActive = true
        }
        sessionToken = mediaSession.sessionToken

        MediaStateManager.addChangeListener(stateChangeListener)
        registerReceiver(noisyReceiver, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            knownOutputIds.addAll(
                audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.id }
            )
            audioManager.registerAudioDeviceCallback(audioDeviceCallback, null)
        }
        updateSession()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_BLUETOOTH_AUTOPLAY) {
            startBluetoothAutoplayTask()
            return START_NOT_STICKY
        }
        MediaButtonReceiver.handleIntent(mediaSession, intent)
        return START_NOT_STICKY
    }

    // startForegroundService requires startForeground within seconds, before JS has
    // restored the queue, so show a placeholder until the real track is known.
    private fun startBluetoothAutoplayTask() {
        if (isStopped) return
        try {
            if (!isForeground) {
                startForeground(NOTIFICATION_ID, buildNotification())
                isForeground = true
            }
        } catch (e: Exception) {
            Log.w(TAG, "Bluetooth autoplay could not enter the foreground", e)
            stopSelf()
            return
        }
        BluetoothAutoplayTask.start(this) {
            // Keep the service only if the task actually started playback.
            if (!MediaStateManager.isPlaying && !isStopped) {
                stopForeground(true)
                isForeground = false
                stopSelf()
            }
        }
    }

    // The service is only ever started when playback begins (see
    // RockItMediaModule.startMediaService) and previously had no way to stop
    // itself: swiping the app from recents doesn't kill a foreground
    // service's process, so playback (and the notification) would run
    // forever with no stop control once the app was closed. Tapping the
    // notification's Stop action, or removing the app while already paused,
    // now tears the service down.
    private fun stopPlaybackAndService() {
        if (isStopped) return
        isStopped = true
        MediaStateManager.clear()
        mediaSession.setMetadata(null)
        mediaSession.setQueue(null)
        mediaSession.isActive = false
        stopForeground(true)
        notificationManager.cancel(NOTIFICATION_ID)
        isForeground = false
        stopSelf()
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        // Backgrounding the app does not remove its task, so playback keeps
        // running when the user merely switches apps or locks the device.
        // Swiping the task away is an explicit close: tell the JS player to
        // release its audio/video sources, then clear the native media session.
        SessionCallback().emitStop()
        stopPlaybackAndService()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Media Playback",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Music playback controls"
                setShowBadge(false)
            }
            notificationManager.createNotificationChannel(channel)
        }
    }

    private fun applyMetadata() {
        val builder = MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, MediaStateManager.title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, MediaStateManager.artist)
            .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, MediaStateManager.album)
            .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, MediaStateManager.duration)
        MediaStateManager.artworkUrl?.let {
            builder.putString(MediaMetadataCompat.METADATA_KEY_ART_URI, it)
            builder.putString(MediaMetadataCompat.METADATA_KEY_ALBUM_ART_URI, it)
        }
        currentArtwork?.let {
            builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ART, it)
            builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, it)
        }
        mediaSession.setMetadata(builder.build())
    }

    // Wrapped defensively: this runs on every MediaStateManager change (including
    // ones triggered directly by OS/Bluetooth transport controls), so an
    // unexpected exception here would otherwise crash the whole app process.
    private fun updateSession() {
        try {
            updateSessionInternal()
        } catch (e: Exception) {
            Log.e(TAG, "Failed to update media session", e)
        }
    }

    private fun updateSessionInternal() {
        applyMetadata()

        val stateCode = if (MediaStateManager.isPlaying)
            PlaybackStateCompat.STATE_PLAYING
        else
            PlaybackStateCompat.STATE_PAUSED

        val playbackState = PlaybackStateCompat.Builder()
            .setState(stateCode, MediaStateManager.position, if (MediaStateManager.isPlaying) 1f else 0f)
            .setActions(
                PlaybackStateCompat.ACTION_PLAY or
                PlaybackStateCompat.ACTION_PAUSE or
                PlaybackStateCompat.ACTION_PLAY_PAUSE or
                PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
                PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
                PlaybackStateCompat.ACTION_SEEK_TO or
                PlaybackStateCompat.ACTION_SKIP_TO_QUEUE_ITEM or
                PlaybackStateCompat.ACTION_STOP
            )
            .build()
        mediaSession.setPlaybackState(playbackState)

        val queueItems = MediaStateManager.queue.mapIndexed { index, item ->
            val desc = MediaDescriptionCompat.Builder()
                .setMediaId(item.mediaId)
                .setTitle(item.title)
                .setSubtitle(item.artist)
                .build()
            MediaSessionCompat.QueueItem(desc, index.toLong())
        }
        mediaSession.setQueue(queueItems)
        if (MediaStateManager.queue.isNotEmpty()) {
            mediaSession.setQueueTitle("Queue")
        }

        val artworkUrl = MediaStateManager.artworkUrl
        if (artworkUrl != lastArtworkUrl) {
            lastArtworkUrl = artworkUrl
            if (artworkUrl != null) {
                executor.submit {
                    try {
                        currentArtwork = BitmapFactory.decodeStream(URL(artworkUrl).openStream())
                    } catch (_: Exception) {
                        currentArtwork = null
                    }
                    try {
                        applyMetadata()
                        postNotification()
                    } catch (e: Exception) {
                        Log.e(TAG, "Failed to apply artwork metadata", e)
                    }
                }
            } else {
                currentArtwork = null
                applyMetadata()
                postNotification()
            }
        } else {
            postNotification()
        }
    }

    private fun postNotification() {
        if (isStopped) return
        if (MediaStateManager.title.isEmpty()) return

        val notification = buildNotification()
        if (!isForeground) {
            startForeground(NOTIFICATION_ID, notification)
            isForeground = true
        } else {
            notificationManager.notify(NOTIFICATION_ID, notification)
        }
    }

    private fun buildNotification(): Notification {
        val isPlaying = MediaStateManager.isPlaying

        val openAppIntent = packageManager.getLaunchIntentForPackage(packageName)?.let {
            PendingIntent.getActivity(
                this, 0, it,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val prevIntent = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS
        )
        val playPauseIntent = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, PlaybackStateCompat.ACTION_PLAY_PAUSE
        )
        val nextIntent = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, PlaybackStateCompat.ACTION_SKIP_TO_NEXT
        )
        val stopIntent = MediaButtonReceiver.buildMediaButtonPendingIntent(
            this, PlaybackStateCompat.ACTION_STOP
        )

        val playPauseIcon = if (isPlaying)
            android.R.drawable.ic_media_pause
        else
            android.R.drawable.ic_media_play

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle(MediaStateManager.title.ifEmpty { getString(R.string.app_name) })
            .setContentText(MediaStateManager.artist.ifEmpty { null })
            .setSmallIcon(R.mipmap.ic_launcher)
            .setLargeIcon(currentArtwork)
            .setContentIntent(openAppIntent)
            .setStyle(
                MediaNotificationCompat.MediaStyle()
                    .setMediaSession(mediaSession.sessionToken)
                    .setShowActionsInCompactView(0, 1, 2)
            )
            .addAction(android.R.drawable.ic_media_previous, "Previous", prevIntent)
            .addAction(playPauseIcon, if (isPlaying) "Pause" else "Play", playPauseIntent)
            .addAction(android.R.drawable.ic_media_next, "Next", nextIntent)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopIntent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .build()
    }

    override fun onGetRoot(
        clientPackageName: String,
        clientUid: Int,
        rootHints: Bundle?
    ): BrowserRoot = BrowserRoot(ROOT_ID, null)

    override fun onLoadChildren(
        parentId: String,
        result: Result<MutableList<MediaBrowserCompat.MediaItem>>
    ) {
        when (parentId) {
            ROOT_ID -> result.sendResult(
                mutableListOf(
                    MediaBrowserCompat.MediaItem(
                        MediaDescriptionCompat.Builder()
                            .setMediaId(QUEUE_ID)
                            .setTitle("Queue")
                            .build(),
                        MediaBrowserCompat.MediaItem.FLAG_BROWSABLE
                    )
                )
            )
            QUEUE_ID -> result.sendResult(
                MediaStateManager.queue.map { item ->
                    MediaBrowserCompat.MediaItem(
                        MediaDescriptionCompat.Builder()
                            .setMediaId(item.mediaId)
                            .setTitle(item.title)
                            .setSubtitle(item.artist)
                            .build(),
                        MediaBrowserCompat.MediaItem.FLAG_PLAYABLE
                    )
                }.toMutableList()
            )
            else -> result.sendResult(mutableListOf())
        }
    }

    inner class SessionCallback : MediaSessionCompat.Callback() {
        override fun onPlay() = safeEmit("play", null)
        override fun onPause() = safeEmit("pause", null)
        override fun onSkipToNext() = safeEmit("next", null)
        override fun onSkipToPrevious() = safeEmit("previous", null)
        override fun onSeekTo(pos: Long) = safeEmit("seekTo", pos.toDouble() / 1000.0)

        override fun onSkipToQueueItem(id: Long) {
            safeEmit("skipToIndex", id.toInt())
        }

        override fun onStop() {
            emitStop()
            stopPlaybackAndService()
        }

        fun emitStop() = safeEmit("stop", null)

        // Invoked directly by the OS (lock screen, notification, Bluetooth AVRCP,
        // and the Quick Settings expanded media panel) via Binder, on the app's
        // main process — an uncaught exception here crashes the whole app, not
        // just the calling UI, so every command is defensively caught and logged.
        private fun safeEmit(command: String, data: Any?) {
            try {
                RockItMediaModule.emitEvent("autoCommand", command)
                if (data != null) RockItMediaModule.emitEvent("autoCommandData_$command", data)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to handle media session command: $command", e)
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        isForeground = false
        executor.shutdownNow()
        MediaStateManager.removeChangeListener(stateChangeListener)
        unregisterReceiver(noisyReceiver)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            audioManager.unregisterAudioDeviceCallback(audioDeviceCallback)
        }
        mediaSession.release()
    }
}
