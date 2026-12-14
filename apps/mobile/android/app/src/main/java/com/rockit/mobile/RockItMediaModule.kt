package com.rockit.mobile

import android.content.Intent
import android.bluetooth.BluetoothManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.ConcurrentHashMap

class RockItMediaModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    init {
        instance = this
    }

    override fun getName() = "RockItMedia"

    @ReactMethod
    fun getBluetoothSettings(promise: Promise) {
        try {
            val context = reactApplicationContext
            val settings = BluetoothAutoplay.preferences(context)
            val selected = settings.getStringSet("devices", emptySet())!!
            val permitted = BluetoothAutoplay.hasPermission(context)
            val devices = Arguments.createArray()
            if (permitted) {
                val manager = context.getSystemService(BluetoothManager::class.java)
                manager?.adapter?.bondedDevices?.sortedBy { it.name ?: it.address }?.forEach { device ->
                    devices.pushMap(Arguments.createMap().apply {
                        putString("address", device.address)
                        putString("name", device.name ?: device.address)
                    })
                }
            }
            promise.resolve(Arguments.createMap().apply {
                putBoolean("enabled", settings.getBoolean("enabled", false))
                putBoolean("selectedOnly", settings.getBoolean("selectedOnly", true))
                putBoolean("openOnConnect", settings.getBoolean("openOnConnect", false))
                putBoolean("permissionGranted", permitted)
                putBoolean("canOpenAutomatically", Settings.canDrawOverlays(context))
                putBoolean("canStartInBackground", BluetoothAutoplay.canStartInBackground(context))
                putArray("devices", devices)
                putArray("selectedDevices", Arguments.fromList(selected.toList()))
            })
        } catch (error: Exception) {
            promise.reject("BLUETOOTH_SETTINGS", error)
        }
    }

    @ReactMethod
    fun setBluetoothSettings(enabled: Boolean, selectedOnly: Boolean, openOnConnect: Boolean, devices: ReadableArray, promise: Promise) {
        try {
            val selected = (0 until devices.size()).mapNotNull { devices.getString(it) }.toSet()
            BluetoothAutoplay.preferences(reactApplicationContext).edit()
                .putBoolean("enabled", enabled)
                .putBoolean("selectedOnly", selectedOnly)
                .putBoolean("openOnConnect", openOnConnect)
                .putStringSet("devices", selected)
                .apply()
            // A preference change must not replay an earlier connection.
            BluetoothAutoplay.clear(reactApplicationContext)
            promise.resolve(null)
        } catch (error: Exception) {
            promise.reject("BLUETOOTH_SETTINGS", error)
        }
    }

    @ReactMethod
    fun consumeBluetoothAutoplay(promise: Promise) {
        promise.resolve(BluetoothAutoplay.consume(reactApplicationContext))
    }

    @ReactMethod
    fun clearBluetoothAutoplay() {
        BluetoothAutoplay.clear(reactApplicationContext)
    }

    @ReactMethod
    fun openBluetoothLaunchSettings(promise: Promise) {
        try {
            val context = reactApplicationContext
            context.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            promise.resolve(null)
        } catch (error: Exception) {
            promise.reject("BLUETOOTH_SETTINGS", error)
        }
    }

    @ReactMethod
    fun openBluetoothBackgroundSettings(promise: Promise) {
        val context = reactApplicationContext
        try {
            context.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:${context.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            promise.resolve(null)
        } catch (_: Exception) {
            // Some devices hide the direct prompt; fall back to the full list.
            try {
                context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                promise.resolve(null)
            } catch (error: Exception) {
                promise.reject("BLUETOOTH_SETTINGS", error)
            }
        }
    }

    @ReactMethod
    fun updateNowPlaying(title: String, artist: String, album: String, artworkUrl: String, duration: Double) {
        MediaStateManager.title = title
        MediaStateManager.artist = artist
        MediaStateManager.album = album
        MediaStateManager.artworkUrl = artworkUrl.ifEmpty { null }
        MediaStateManager.duration = duration.toLong()
        MediaStateManager.notifyChange()
    }

    @ReactMethod
    fun updatePlaybackState(isPlaying: Boolean, position: Double) {
        MediaStateManager.isPlaying = isPlaying
        MediaStateManager.position = position.toLong()
        MediaStateManager.notifyChange()

        if (isPlaying) {
            startMediaService()
        }
    }

    @ReactMethod
    fun updateQueue(queue: ReadableArray, currentIndex: Int) {
        val items = mutableListOf<AutoQueueItem>()
        for (i in 0 until queue.size()) {
            val item = queue.getMap(i) ?: continue
            items.add(
                AutoQueueItem(
                    mediaId = item.getString("mediaId") ?: "",
                    title = item.getString("title") ?: "",
                    artist = item.getString("artist") ?: "",
                    album = item.getString("album") ?: "",
                    artworkUrl = item.getString("artworkUrl"),
                    duration = (item.getDouble("duration")).toLong()
                )
            )
        }
        MediaStateManager.queue = items
        MediaStateManager.currentQueueIndex = currentIndex
        MediaStateManager.notifyChange()
    }

    private fun startMediaService() {
        // Already foreground (for example after a Bluetooth autoplay start): restarting it from
        // the background can be rejected, and the state listener already updates it.
        if (RockItAutoMediaService.isRunningInForeground) return
        val context = reactApplicationContext
        val intent = Intent(context, RockItAutoMediaService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent)
        } else {
            context.startService(intent)
        }
    }

    // React Native fires JS timers on display frames, which stop while the screen is off.
    // The headless Bluetooth task routes its timers through this Handler instead.
    private val timerHandler = Handler(Looper.getMainLooper())
    private val backgroundTimers = ConcurrentHashMap<Int, Runnable>()

    @ReactMethod
    fun startBackgroundTimer(id: Double, delayMs: Double) {
        val timerId = id.toInt()
        val runnable = Runnable {
            if (backgroundTimers.remove(timerId) != null) emitEvent("backgroundTimer", timerId)
        }
        backgroundTimers.put(timerId, runnable)?.let { timerHandler.removeCallbacks(it) }
        timerHandler.postDelayed(runnable, delayMs.toLong().coerceAtLeast(0L))
    }

    @ReactMethod
    fun clearBackgroundTimer(id: Double) {
        backgroundTimers.remove(id.toInt())?.let { timerHandler.removeCallbacks(it) }
    }

    override fun invalidate() {
        backgroundTimers.values.forEach { timerHandler.removeCallbacks(it) }
        backgroundTimers.clear()
        super.invalidate()
    }

    // Required by NativeEventEmitter on the JS side
    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    companion object {
        private var instance: RockItMediaModule? = null

        fun emitEvent(eventName: String, data: Any?) {
            instance?.reactApplicationContext
                ?.takeIf { it.hasActiveReactInstance() }
                ?.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                ?.emit(eventName, data)
        }
    }
}
