package com.rockit.mobile

import android.app.Application
import android.content.Context
import android.os.PowerManager
import android.util.Log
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
    private const val TAG = "RockItBluetoothAutoplay"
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
        var finished = false
        val finish = {
            if (!finished) {
                finished = true
                if (wakeLock.isHeld) wakeLock.release()
                onFinish()
            }
        }
        UiThreadUtil.runOnUiThread {
            try {
                val host = (application as ReactApplication).reactHost
                    ?: throw IllegalStateException("ReactHost unavailable")
                // An Activity launched by "open on connect" creates the context before its
                // JavaScript instance is ready; a task started then is silently dropped.
                val current = host.currentReactContext
                if (current != null && current.hasActiveReactInstance()) {
                    run(current, finish)
                } else {
                    // Listeners run on the UI thread once the instance is active, so this
                    // cannot miss an initialization that completes after the check above.
                    host.addReactInstanceEventListener(object : ReactInstanceEventListener {
                        override fun onReactContextInitialized(context: ReactContext) {
                            host.removeReactInstanceEventListener(this)
                            UiThreadUtil.runOnUiThread { run(context, finish) }
                        }
                    })
                    host.start()
                }
            } catch (e: Exception) {
                Log.w(TAG, "Bluetooth autoplay task could not start", e)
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
            // React Native drops a task it cannot start without throwing; never wait for it.
            if (!tasks.isTaskRunning(taskId)) {
                tasks.removeTaskEventListener(listener)
                Log.w(TAG, "Bluetooth autoplay task was not started")
                finish()
            }
        } catch (e: Exception) {
            Log.w(TAG, "Bluetooth autoplay task failed", e)
            finish()
        }
    }
}
