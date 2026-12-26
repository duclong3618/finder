package com.autocore.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlin.math.abs

class FloatingOverlayService : Service() {

    private lateinit var windowManager: WindowManager
    private var floatingView: View? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startForeground(202, buildNotification())
        SoundManager.init(this)
        setupFloatingHud()
    }

    private fun buildNotification(): Notification {
        val channelId = "auto_core_v2_hud"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val ch = NotificationChannel(
                channelId,
                "Auto Core v2 HUD",
                NotificationManager.IMPORTANCE_LOW
            )
            getSystemService(NotificationManager::class.java).createNotificationChannel(ch)
        }
        return NotificationCompat.Builder(this, channelId)
            .setContentTitle("Auto Core v2 — X-Hunter đang sẵn sàng")
            .setContentText("Bảng điều khiển nổi đang hoạt động")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setOngoing(true)
            .build()
    }

    private fun setupFloatingHud() {
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager
        val view = LayoutInflater.from(this).inflate(R.layout.layout_floating_hud, null)
        floatingView = view

        val layoutType = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        } else {
            @Suppress("DEPRECATION")
            WindowManager.LayoutParams.TYPE_PHONE
        }

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 24
            y = 220
        }

        val hudCollapsed = view.findViewById<LinearLayout>(R.id.hudCollapsed)
        val hudExpanded = view.findViewById<LinearLayout>(R.id.hudExpanded)
        val dragHeader = view.findViewById<LinearLayout>(R.id.hudDragHeader)
        val btnMinimize = view.findViewById<TextView>(R.id.btnHudMinimize)
        val tvPillDot = view.findViewById<TextView>(R.id.tvPillDot)
        val tvExpire = view.findViewById<TextView>(R.id.tvFloatExpire)
        val tvMetrics = view.findViewById<TextView>(R.id.tvFloatMetrics)
        val tvStatus = view.findViewById<TextView>(R.id.tvFloatStatus)
        val btnToggle = view.findViewById<Button>(R.id.btnFloatToggle)
        val btnClose = view.findViewById<Button>(R.id.btnFloatClose)

        tvExpire.text = ConfigStore.expireInfo

        fun renderSnapshot(snap: TelemetrySnapshot) {
            tvStatus.text = "› ${snap.status}"
            tvMetrics.text = "SWP:${snap.swipes}  |  XU:${snap.rewards}  |  X-AD:${snap.adsClosed}"
            btnToggle.text = if (snap.running) "⏸  DỪNG" else "▶  CHẠY"
            val tint = ContextCompat.getColorStateList(
                this,
                if (snap.running) R.color.btn_amber else R.color.btn_green
            )
            btnToggle.backgroundTintList = tint
            tvPillDot.setTextColor(
                ContextCompat.getColor(
                    this,
                    if (snap.running) R.color.accent_green else R.color.accent_amber
                )
            )
        }

        renderSnapshot(ConfigStore.currentSnapshot())

        ConfigStore.telemetryListener = { snap ->
            mainHandler.post { renderSnapshot(snap) }
        }

        fun attachDrag(target: View, onTap: (() -> Unit)? = null) {
            var initX = 0
            var initY = 0
            var touchX = 0f
            var touchY = 0f
            var moved = false
            target.setOnTouchListener { _, event ->
                when (event.action) {
                    MotionEvent.ACTION_DOWN -> {
                        initX = params.x; initY = params.y
                        touchX = event.rawX; touchY = event.rawY
                        moved = false
                        true
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dx = (event.rawX - touchX).toInt()
                        val dy = (event.rawY - touchY).toInt()
                        if (abs(dx) > 6 || abs(dy) > 6) moved = true
                        params.x = initX + dx
                        params.y = initY + dy
                        windowManager.updateViewLayout(view, params)
                        true
                    }
                    MotionEvent.ACTION_UP -> {
                        if (!moved) onTap?.invoke()
                        true
                    }
                    else -> false
                }
            }
        }

        attachDrag(dragHeader)
        attachDrag(hudCollapsed) {
            SoundManager.playPop()
            hudCollapsed.visibility = View.GONE
            hudExpanded.visibility = View.VISIBLE
        }

        btnMinimize.setOnClickListener {
            SoundManager.playWhoosh()
            hudExpanded.visibility = View.GONE
            hudCollapsed.visibility = View.VISIBLE
        }

        btnToggle.setOnClickListener {
            val svc = AutoCoreAccessibilityService.instance
            if (svc == null) {
                SoundManager.playError()
                tvStatus.text = "› Chưa bật Accessibility!"
                return@setOnClickListener
            }
            if (!AutoCoreAccessibilityService.isRunning()) {
                SoundManager.playSuccess()
                svc.startAutomation()
            } else {
                SoundManager.playClick()
                svc.stopAutomation("Đã dừng thủ công")
            }
        }

        btnClose.setOnClickListener {
            SoundManager.playPop()
            AutoCoreAccessibilityService.instance?.stopAutomation("Đã đóng HUD")
            stopSelf()
        }

        windowManager.addView(view, params)
    }

    override fun onDestroy() {
        ConfigStore.telemetryListener = null
        floatingView?.let { windowManager.removeView(it) }
        floatingView = null
        SoundManager.release()
        super.onDestroy()
    }
}
