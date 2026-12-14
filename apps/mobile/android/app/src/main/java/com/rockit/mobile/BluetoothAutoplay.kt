package com.rockit.mobile

import android.Manifest
import android.bluetooth.BluetoothDevice
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings

/** Device-local preferences must be available before React or the player starts. */
object BluetoothAutoplay {
    private const val PREFERENCES = "rockit_bluetooth_autoplay"
    private const val PENDING_DEVICE = "pendingDevice"
    private const val PENDING_AT = "pendingAt"
    private const val MAX_PENDING_AGE_MS = 60_000L

    fun preferences(context: Context) =
        context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)

    fun hasPermission(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.S ||
            context.checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED

    /**
     * Android 12+ blocks foreground service starts from the background. Turning off battery
     * optimization exempts the app; before Android 15, "Display over other apps" also does.
     */
    fun canStartInBackground(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        return power.isIgnoringBatteryOptimizations(context.packageName) ||
            (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM &&
                Settings.canDrawOverlays(context))
    }

    fun allows(context: Context, address: String): Boolean {
        val settings = preferences(context)
        return hasPermission(context) && settings.getBoolean("enabled", false) &&
            (!settings.getBoolean("selectedOnly", true) ||
                settings.getStringSet("devices", emptySet())!!.contains(address))
    }

    @Synchronized
    fun connected(context: Context, device: BluetoothDevice): Boolean {
        if (!allows(context, device.address)) return false
        preferences(context).edit()
            .putString(PENDING_DEVICE, device.address)
            .putLong(PENDING_AT, SystemClock.elapsedRealtime())
            .apply()
        return true
    }

    @Synchronized
    fun clear(context: Context, address: String? = null) {
        val settings = preferences(context)
        if (address == null || settings.getString(PENDING_DEVICE, null) == address) {
            settings.edit().remove(PENDING_DEVICE).remove(PENDING_AT).apply()
        }
    }

    /** Wait for the matching output before playing, so music cannot start on the speaker. */
    @Synchronized
    fun consume(context: Context): String? {
        val settings = preferences(context)
        val address = settings.getString(PENDING_DEVICE, null) ?: return null
        val age = SystemClock.elapsedRealtime() - settings.getLong(PENDING_AT, 0)
        if (age !in 0L..MAX_PENDING_AGE_MS || !allows(context, address)) {
            clear(context)
            return null
        }
        val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val ready = audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
            val bluetooth = it.type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP ||
                (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                    (it.type == AudioDeviceInfo.TYPE_BLE_HEADSET || it.type == AudioDeviceInfo.TYPE_BLE_SPEAKER))
            // AudioDeviceInfo exposes addresses only from Android 9 onward.
            bluetooth && (Build.VERSION.SDK_INT < Build.VERSION_CODES.P ||
                it.address.equals(address, ignoreCase = true))
        }
        if (!ready) return "waiting"
        clear(context)
        return "play"
    }
}
