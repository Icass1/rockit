package com.rockit.mobile

import android.bluetooth.BluetoothA2dp
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothProfile
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BluetoothConnectionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!BluetoothAutoplay.hasPermission(context)) return
        @Suppress("DEPRECATION")
        val device = intent.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE) ?: return
        when (intent.action) {
            BluetoothA2dp.ACTION_CONNECTION_STATE_CHANGED -> {
                val state = intent.getIntExtra(BluetoothProfile.EXTRA_STATE, -1)
                when (state) {
                    BluetoothProfile.STATE_CONNECTED -> {
                        if (!BluetoothAutoplay.connected(context, device)) return
                        // The headless task plays without an Activity, so it works while locked.
                        // If Android blocks it, a running app can still play.
                        if (!RockItAutoMediaService.startBluetoothAutoplay(context)) {
                            RockItMediaModule.emitEvent("bluetoothConnected", null)
                        }
                        if (BluetoothAutoplay.preferences(context).getBoolean("openOnConnect", false)) {
                            tryLaunchApp(context)
                        }
                    }
                    BluetoothProfile.STATE_DISCONNECTED -> {
                        BluetoothAutoplay.clear(context, device.address)
                        RockItMediaModule.emitEvent("bluetoothDisconnected", null)
                    }
                }
            }
        }
    }

    // Android may block background activity starts unless the user grants
    // "Display over other apps". A media foreground service alone is insufficient.
    private fun tryLaunchApp(context: Context) {
        try {
            val launchIntent = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                action = Intent.ACTION_MAIN
                addCategory(Intent.CATEGORY_LAUNCHER)
            }
            context.startActivity(launchIntent)
        } catch (_: Exception) {}
    }
}
