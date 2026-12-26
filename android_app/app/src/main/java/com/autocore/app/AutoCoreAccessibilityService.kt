package com.autocore.app

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.max
import kotlin.random.Random

class AutoCoreAccessibilityService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: AutoCoreAccessibilityService? = null
            private set

        private val running = AtomicBoolean(false)
        fun isRunning(): Boolean = running.get()

        private val IGNORED_TRANSIENT_PACKAGES = setOf(
            "com.autocore.app",
            "com.android.systemui",
            "com.google.android.inputmethod.latin",
            "com.samsung.android.honeyboard",
            "com.touchtype.swiftkey"
        )
    }

    @Volatile
    private var currentPkg: String = ""
    private var workerThread: Thread? = null
    private var heartbeatThread: Thread? = null
    private lateinit var adEngine: AdDismissalEngine

    // Cooldown tránh bấm spam cùng 1 nút nhận thưởng liên tiếp
    private val rewardCooldowns = HashMap<String, Long>()

    override fun onServiceConnected() {
        super.onServiceConnected()
        ConfigStore.loadAllSettings(this)
        adEngine = AdDismissalEngine(this)
        instance = this
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null) return
        if (event.eventType != AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED &&
            event.eventType != AccessibilityEvent.TYPE_WINDOWS_CHANGED
        ) {
            return
        }
        val pkg = event.packageName?.toString() ?: return
        if (pkg.isBlank() || IGNORED_TRANSIENT_PACKAGES.contains(pkg)) return
        if (pkg.contains("inputmethod") || pkg.contains("keyboard")) return
        currentPkg = pkg
    }

    override fun onInterrupt() {
        stopAutomation("Bị gián đoạn hệ thống")
    }

    override fun onDestroy() {
        stopAutomation("Service đã dừng")
        instance = null
        super.onDestroy()
    }

    fun startAutomation() {
        if (!running.compareAndSet(false, true)) return
        if (!ConfigStore.isPro && !ConfigStore.offlineDemoMode) {
            ConfigStore.enableVisualXScan = false
            if (ConfigStore.profile == RunProfile.TURBO) {
                ConfigStore.profile = RunProfile.BALANCED
            }
        }
        adEngine.resetAdSession()
        rewardCooldowns.clear()
        ConfigStore.emitStatus("Đang khởi chạy (${ConfigStore.profile.name})...")

        workerThread = Thread { runLoop() }.apply { start() }
        if (!ConfigStore.offlineDemoMode) {
            heartbeatThread = Thread { runHeartbeatLoop() }.apply { start() }
        }
    }

    fun stopAutomation(reason: String = "Đã dừng") {
        running.set(false)
        workerThread?.interrupt()
        heartbeatThread?.interrupt()
        workerThread = null
        heartbeatThread = null
        ConfigStore.emitStatus(reason)
    }

    private fun runHeartbeatLoop() {
        val intervalMs = 10L * 60L * 1000L
        while (running.get()) {
            try {
                Thread.sleep(intervalMs)
            } catch (_: InterruptedException) {
                break
            }
            if (!running.get()) break
            val res = ApiClient.heartbeat(
                ConfigStore.serverUrl,
                ConfigStore.activeKey,
                ConfigStore.activeHwid
            )
            if (!res.ok) {
                stopAutomation("Bị ngắt: ${res.message}")
                break
            }
        }
    }

    /**
     * Kiểm tra ngay màn hình hiện tại: bẫy redirect -> quảng cáo -> nhận thưởng.
     * Trả về true nếu đã xử lý một hành động (nên skip vuốt video ở lượt này).
     */
    private fun processScreenGuard(cfg: RemoteConfig): Boolean {
        val density = resources.displayMetrics.density

        // 1. Kiểm tra bẫy X giả (CH Play / Browser)
        val trapAction = adEngine.checkTrapRedirect(currentPkg, cfg.targetPackage)
        if (trapAction is DismissalAction.BounceFromTrap) {
            ConfigStore.emitStatus(trapAction.reason)
            performGlobalAction(GLOBAL_ACTION_BACK)
            Thread.sleep(900)
            if (currentPkg != cfg.targetPackage) {
                launchTargetApp(cfg.targetPackage)
                Thread.sleep(2400)
            }
            return true
        }

        // 2. Nếu bị văng khỏi app mục tiêu
        if (currentPkg.isNotEmpty() && currentPkg != cfg.targetPackage) {
            ConfigStore.emitStatus("Mở lại app mục tiêu...")
            launchTargetApp(cfg.targetPackage)
            Thread.sleep(3500)
            return true
        }

        val root = rootInActiveWindow ?: return false
        try {
            // Đảm bảo root thuộc về app mục tiêu (tránh đọc nhầm overlay/systemui)
            val rootPkg = root.packageName?.toString() ?: ""
            if (rootPkg.isNotEmpty() && IGNORED_TRANSIENT_PACKAGES.contains(rootPkg)) {
                return false
            }

            // 3. Chạy X-Hunter Engine
            when (val action = adEngine.analyzeScreen(root, cfg)) {
                is DismissalAction.WaitCountdown -> {
                    ConfigStore.emitStatus(action.reason)
                    Thread.sleep(action.waitMs)
                    return true
                }
                is DismissalAction.ClickPoint -> {
                    ConfigStore.emitStatus("X-Hunter: ${action.label}")
                    humanClickPoint(action.x, action.y)
                    adEngine.recordClick(action.x, action.y, density)
                    if (action.countsAsAdClose) {
                        ConfigStore.adClosedCount.incrementAndGet()
                    }
                    Thread.sleep(Random.nextLong(850, 1400))
                    return true
                }
                is DismissalAction.PressBack -> {
                    ConfigStore.emitStatus(action.reason)
                    performGlobalAction(GLOBAL_ACTION_BACK)
                    Thread.sleep(1200)
                    return true
                }
                is DismissalAction.BounceFromTrap -> {
                    ConfigStore.emitStatus(action.reason)
                    launchTargetApp(cfg.targetPackage)
                    Thread.sleep(2400)
                    return true
                }
                DismissalAction.None -> Unit
            }

            // 4. Quét nút nhận thưởng / điểm danh
            val claimed = tryClickReward(root, cfg)
            if (claimed != null) {
                ConfigStore.rewardCount.incrementAndGet()
                ConfigStore.emitStatus("Nhận thưởng: $claimed")
                Thread.sleep(Random.nextLong(850, 1400))
                return true
            }
        } finally {
            @Suppress("DEPRECATION")
            root.recycle()
        }
        return false
    }

    private fun runLoop() {
        var errorStreak = 0
        while (running.get()) {
            try {
                val cfg = ConfigStore.remoteConfig

                // Nếu chưa biết currentPkg -> mở app mục tiêu luôn
                if (currentPkg.isEmpty()) {
                    ConfigStore.emitStatus("Đang mở app mục tiêu...")
                    launchTargetApp(cfg.targetPackage)
                    Thread.sleep(3500)
                    continue
                }

                // Kiểm tra ad / trap / reward trước khi xem video
                if (processScreenGuard(cfg)) {
                    errorStreak = 0
                    continue
                }

                // Xem video theo profile, nhưng vẫn quét ad/reward mỗi ~900ms (không ngủ chết!)
                val prof = ConfigStore.profile
                val minMs = max(1500L, minOf(prof.minWatchMs, cfg.maxWatchMs))
                val maxMs = max(minMs + 500L, prof.maxWatchMs)
                val waitMs = Random.nextLong(minMs, maxMs)

                var elapsed = 0L
                var interruptedByGuard = false
                while (elapsed < waitMs && running.get()) {
                    val remainingSec = ((waitMs - elapsed) / 1000L) + 1
                    ConfigStore.emitStatus("Đang xem (${remainingSec}s)...")
                    val step = minOf(900L, waitMs - elapsed)
                    Thread.sleep(step)
                    elapsed += step

                    if (elapsed < waitMs && running.get()) {
                        if (processScreenGuard(cfg)) {
                            interruptedByGuard = true
                            errorStreak = 0
                            break
                        }
                    }
                }

                if (interruptedByGuard || !running.get()) continue

                // Vuốt cong Bezier chuyển video
                performBezierSwipeUp(prof.swipeMinDurationMs, prof.swipeMaxDurationMs)
                ConfigStore.swipeCount.incrementAndGet()
                adEngine.resetAdSession()
                errorStreak = 0

                val extraPause = if (Random.nextDouble() < prof.humanPauseChance) {
                    Random.nextLong(1000, 2200)
                } else {
                    Random.nextLong(450, 900)
                }
                Thread.sleep(extraPause)

            } catch (_: InterruptedException) {
                break
            } catch (_: Exception) {
                errorStreak++
                ConfigStore.emitStatus("Lỗi ($errorStreak/3), tự khôi phục...")
                if (errorStreak >= 3) {
                    performGlobalAction(GLOBAL_ACTION_BACK)
                    errorStreak = 0
                }
                try {
                    Thread.sleep(1800)
                } catch (_: InterruptedException) {
                    break
                }
            }
        }
    }

    private fun launchTargetApp(pkg: String) {
        val intent = packageManager.getLaunchIntentForPackage(pkg) ?: return
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        startActivity(intent)
    }

    private fun tryClickReward(root: AccessibilityNodeInfo, cfg: RemoteConfig): String? {
        val now = System.currentTimeMillis()

        for (idName in cfg.rewardIds) {
            val key = "ID:$idName"
            if (now - (rewardCooldowns[key] ?: 0L) < 6000L) continue
            val fullId = if (idName.contains(":id/")) idName else "${cfg.targetPackage}:id/$idName"
            val target = root.findAccessibilityNodeInfosByViewId(fullId)?.firstOrNull { it.isVisibleToUser }
            if (target != null && clickClickableTarget(target)) {
                rewardCooldowns[key] = now
                return key
            }
        }

        for (txt in cfg.rewardTexts) {
            if (now - (rewardCooldowns[txt] ?: 0L) < 6000L) continue
            val nodes = root.findAccessibilityNodeInfosByText(txt) ?: continue
            val target = nodes.firstOrNull { n ->
                if (!n.isVisibleToUser) return@firstOrNull false
                val t = n.text?.toString()?.trim() ?: ""
                val d = n.contentDescription?.toString()?.trim() ?: ""
                t.equals(txt, ignoreCase = true) || d.equals(txt, ignoreCase = true)
            }
            if (target != null && clickClickableTarget(target)) {
                rewardCooldowns[txt] = now
                return txt
            }
        }
        return null
    }

    /**
     * Tìm chính node hoặc parent clickable gần nhất (tối đa 3 cấp) để bấm chính xác nút.
     */
    private fun clickClickableTarget(node: AccessibilityNodeInfo): Boolean {
        var curr: AccessibilityNodeInfo? = node
        var depth = 0
        var clickableNode: AccessibilityNodeInfo? = null
        while (curr != null && depth <= 3) {
            if (curr.isClickable && curr.isEnabled && curr.isVisibleToUser) {
                clickableNode = curr
                break
            }
            curr = curr.parent
            depth++
        }
        val target = clickableNode ?: return false
        val rect = Rect()
        target.getBoundsInScreen(rect)
        if (rect.width() <= 0 || rect.height() <= 0) return false

        val dm = resources.displayMetrics
        if (rect.top < 0 || rect.bottom > dm.heightPixels || rect.left < 0 || rect.right > dm.widthPixels) {
            return false
        }

        val padX = (rect.width() * 0.2f).toInt()
        val padY = (rect.height() * 0.2f).toInt()
        val tx = Random.nextInt(rect.left + padX, max(rect.left + padX + 1, rect.right - padX)).toFloat()
        val ty = Random.nextInt(rect.top + padY, max(rect.top + padY + 1, rect.bottom - padY)).toFloat()
        humanClickPoint(tx, ty)
        return true
    }

    private fun dispatchAndAwait(gesture: GestureDescription, timeoutMs: Long = 1200L) {
        val latch = CountDownLatch(1)
        val dispatched = dispatchGesture(
            gesture,
            object : GestureResultCallback() {
                override fun onCompleted(gestureDescription: GestureDescription?) {
                    latch.countDown()
                }
                override fun onCancelled(gestureDescription: GestureDescription?) {
                    latch.countDown()
                }
            },
            null
        )
        if (dispatched) {
            latch.await(timeoutMs, TimeUnit.MILLISECONDS)
        }
    }

    private fun humanClickPoint(x: Float, y: Float) {
        val dm = resources.displayMetrics
        val jitterX = (x + Random.nextInt(-4, 5)).coerceIn(2f, dm.widthPixels - 2f)
        val jitterY = (y + Random.nextInt(-4, 5)).coerceIn(2f, dm.heightPixels - 2f)
        val path = Path().apply { moveTo(jitterX, jitterY) }
        val duration = Random.nextLong(45, 105)
        val stroke = GestureDescription.StrokeDescription(path, 0, duration)
        dispatchAndAwait(GestureDescription.Builder().addStroke(stroke).build(), 800L)
    }

    private fun performBezierSwipeUp(minDur: Long, maxDur: Long) {
        val dm = resources.displayMetrics
        val w = dm.widthPixels.toFloat()
        val h = dm.heightPixels.toFloat()

        val x0 = Random.nextDouble(w * 0.40, w * 0.62).toFloat()
        val y0 = Random.nextDouble(h * 0.72, h * 0.83).toFloat()
        val x2 = x0 + Random.nextInt(-65, 65).toFloat()
        val y2 = Random.nextDouble(h * 0.16, h * 0.28).toFloat()
        val cx = (x0 + x2) / 2f + Random.nextInt(-95, 95).toFloat()
        val cy = (y0 + y2) / 2f + Random.nextInt(-45, 45).toFloat()

        val path = Path().apply {
            moveTo(x0, y0)
            quadTo(cx, cy, x2, y2)
        }
        val duration = Random.nextLong(minDur, max(minDur + 1, maxDur))
        val stroke = GestureDescription.StrokeDescription(path, 0, duration)
        dispatchAndAwait(GestureDescription.Builder().addStroke(stroke).build(), duration + 500L)
    }
}
