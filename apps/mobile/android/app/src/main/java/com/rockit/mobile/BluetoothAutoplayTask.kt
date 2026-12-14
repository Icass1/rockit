package com.rockit.mobile

import android.app.Application
import android.content.Context
import android.os.PowerManager
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.bridge.UiThreadUtil
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.jstasks.HeadlessJsTaskEventListener

/**
 * Runs the JavaScript Bluetooth autoplay task without an Activity, so playback
 * can start while the device is locked. The caller must already hold a
 * foreground service; this only boots React (if needed) and tracks the task.
 */
object BluetoothAutoplayTask {
    private const val TASK_KEY = "RockItBluetoothAutoplay"
    // The native pending connection expires after 60s; leave room for login and queue restore.
    private const val TIMEOUT_MS = 90_000L

    fun start(context: Context, onFinish: () -> Unit) {
        val application = context.applicationContext as Application
        val wakeLock = (context.getSystemService(Context.POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "RockIt:BluetoothAutoplay")
            .apply {
                setReferenceCounted(false)
                acquire(TIMEOUT_MS + 5_000L)
            }
        val finish = {
            if (wakeLock.isHeld) wakeLock.release()
            onFinish()
        }
        UiThreadUtil.runOnUiThread {
            try {
                val host = (application as ReactApplication).reactHost
                    ?: throw IllegalStateException("ReactHost unavailable")
                val current = host.currentReactContext
                if (current != null) {
                    run(current, finish)
                } else {
                    host.addReactInstanceEventListener(object : ReactInstanceEventListener {
                        override fun onReactContextInitialized(context: ReactContext) {
                            host.removeReactInstanceEventListener(this)
                            UiThreadUtil.runOnUiThread { run(context, finish) }
                        }
                    })
                    host.start()
                }
            } catch (_: Exception) {
                finish()
            }
        }
    }

    private fun run(reactContext: ReactContext, finish: () -> Unit) {
        try {
            val tasks = HeadlessJsTaskContext.getInstance(reactContext)
            var taskId = -1
            val listener = object : HeadlessJsTaskEventListener {
                override fun onHeadlessJsTaskStart(id: Int) = Unit
                override fun onHeadlessJsTaskFinish(id: Int) {
                    if (id != taskId) return
                    tasks.removeTaskEventListener(this)
                    finish()
                }
            }
            tasks.addTaskEventListener(listener)
            taskId = tasks.startTask(
                HeadlessJsTaskConfig(TASK_KEY, Arguments.createMap(), TIMEOUT_MS, true)
            )
        } catch (_: Exception) {
            finish()
        }
    }
}
