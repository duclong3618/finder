package com.autocore.app

import android.accessibilityservice.AccessibilityService
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.PointF
import android.graphics.Rect
import android.os.Build
import android.view.Display
import android.view.accessibility.AccessibilityNodeInfo
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

sealed class DismissalAction {
    object None : DismissalAction()
    data class WaitCountdown(val reason: String, val waitMs: Long) : DismissalAction()
    data class ClickPoint(val x: Float, val y: Float, val label: String, val countsAsAdClose: Boolean) : DismissalAction()
    data class PressBack(val reason: String) : DismissalAction()
    data class BounceFromTrap(val trappedPackage: String, val reason: String) : DismissalAction()
}

/**
 * X-Hunter AdBuster Engine v2 — Smart & Context-Aware:
 *  1. Chỉ nhận diện countdown khi thực sự ở trong quảng cáo & có đơn vị thời gian rõ ràng (tránh nhầm số like/xu).
 *  2. Phân biệt chặt chẽ giữa màn hình xem video bình thường và màn hình quảng cáo (tránh bấm nhầm nút Hủy/X tìm kiếm).
 *  3. Tự phát hiện click không ăn (UI fingerprint không đổi sau 2 lần bấm cùng chỗ -> tự động blacklist tọa độ đó).
 *  4. Chống bẫy X giả nhảy sang CH Play / Browser + Blacklist bán kính 40dp.
 *  5. Visual X-Detector tối ưu tốc độ bằng getPixels() IntArray (nhanh gấp 50x so với getPixel).
 */
class AdDismissalEngine(private val service: AccessibilityService) {

    private data class FlatNode(
        val rect: Rect,
        val clickRect: Rect,
        val text: String,
        val desc: String,
        val viewId: String,
        val className: String,
        val clickable: Boolean,
        val visible: Boolean
    )

    private data class ScoredCandidate(
        val point: PointF,
        val score: Int,
        val label: String,
        val countsAsAd: Boolean
    )

    private data class BlacklistedSpot(
        val x: Float,
        val y: Float,
        val createdAtMs: Long,
        val ttlMs: Long = 90_000L
    )

    private val blacklistedSpots = mutableListOf<BlacklistedSpot>()
    private var lastClickedSpot: PointF? = null
    private var lastClickTimestampMs: Long = 0L
    private var lastClickFingerprint: Int = 0
    private var sameSpotRetries: Int = 0

    private var adSessionStartMs: Long = 0L
    private var lastUiFingerprint: Int = 0
    private var stuckTicks: Int = 0

    companion object {
        private val TRAP_PACKAGES = setOf(
            "com.android.vending",
            "com.android.chrome",
            "com.sec.android.app.sbrowser",
            "org.mozilla.firefox",
            "com.microsoft.emmx",
            "com.opera.browser",
            "com.xiaomi.mipicks",
            "com.heytap.market",
            "com.vivo.appstore",
            "com.huawei.appmarket"
        )

        private val X_SYMBOLS = setOf(
            "x", "×", "✕", "✖", "✗", "✘", "╳", "⨉", "⨯", "[x]", "(x)"
        )

        // Từ khóa chắc chắn là đóng quảng cáo (an toàn ngay cả khi nhận diện ad chưa chắc chắn)
        private val STRICT_AD_CLOSE_KEYWORDS = setOf(
            "bỏ qua quảng cáo", "tắt quảng cáo", "skip ad", "skip video", "close ad"
        )

        // Từ khóa đóng chung (chỉ dùng khi looksLikeAd == true)
        private val AD_CLOSE_KEYWORDS = setOf(
            "đóng", "bỏ qua", "không, cảm ơn", "để sau",
            "skip", "close", "dismiss", "no thanks", "not now", "later", "got it", "cancel", "hủy", "thoát"
        )

        private val FAST_FORWARD_TOKENS = setOf(
            ">>", "»", "⏭", "next", "continue", "tiếp tục", "chuyển tiếp"
        )

        private val KNOWN_AD_CLOSE_IDS = listOf(
            "tt_video_ad_close",
            "tt_titlebar_close",
            "tt_reward_full_count_down_after_close",
            "tt_insert_dislike_icon_img",
            "mbridge_windwv_close",
            "mbridge_iv_close",
            "mbridge_tv_close",
            "al_close_button",
            "ia_tv_close_button",
            "vungle_close",
            "unityads_close",
            "ksad_end_close_btn",
            "ksad_video_page_close",
            "iv_close_ad",
            "btn_skip_ad",
            "ad_close"
        )

        private val FORBIDDEN_CORNER_TOKENS = listOf(
            "mute", "unmute", "sound", "audio", "volume", "loa", "âm thanh",
            "adchoices", "privacy", "why this ad", "info", "information", "about",
            "report", "feedback", "báo cáo", "more", "menu", "share", "chia sẻ",
            "install", "download", "tải", "cài đặt", "get", "open", "mở", "shop", "mua",
            "search", "tìm kiếm", "profile", "hồ sơ"
        )

        // Countdown có đơn vị thời gian rõ ràng
        private val STRICT_COUNTDOWN_REGEXES = listOf(
            Regex("""^\d{1,2}\s?(s|giây|sec)$""", RegexOption.IGNORE_CASE),
            Regex("""^0?\d:\d{2}$"""),
            Regex("""(còn|sau|in|wait)\s+\d{1,2}\s*(s|giây|sec|seconds?)""", RegexOption.IGNORE_CASE),
            Regex("""reward\s+(granted\s+)?in\s+\d{1,2}""", RegexOption.IGNORE_CASE),
            Regex("""nhận thưởng sau\s+\d{1,2}""", RegexOption.IGNORE_CASE),
            Regex("""bỏ qua sau\s+\d{1,2}""", RegexOption.IGNORE_CASE)
        )

        // Số trần (chỉ dùng khi chắc chắn là ad)
        private val BARE_NUMBER_REGEX = Regex("""^\d{1,2}$""")

        private val RETENTION_PROMPT_HINTS = listOf(
            "mất thưởng", "lose your reward", "forfeit reward", "chưa nhận được xu",
            "tiếp tục xem", "keep watching", "resume video", "close ad?"
        )
        private val RESUME_BUTTON_WORDS = listOf("tiếp tục xem", "resume", "keep watching", "xem tiếp")
        private val FORCE_EXIT_WORDS = listOf("thoát", "đóng", "close", "exit", "skip anyway", "bỏ thưởng")
    }

    fun checkTrapRedirect(currentPkg: String, targetPkg: String): DismissalAction {
        if (currentPkg.isEmpty() || currentPkg == targetPkg) return DismissalAction.None

        val now = System.currentTimeMillis()
        val isKnownTrap = TRAP_PACKAGES.contains(currentPkg) ||
            currentPkg.contains("browser") ||
            currentPkg.contains("vending") ||
            currentPkg.contains("market")

        if (ConfigStore.enableTrapGuard && isKnownTrap) {
            val spot = lastClickedSpot
            if (spot != null && (now - lastClickTimestampMs) <= 4000L) {
                blacklistedSpots.add(BlacklistedSpot(spot.x, spot.y, now, 120_000L))
                lastClickedSpot = null
                sameSpotRetries = 0
                return DismissalAction.BounceFromTrap(
                    trappedPackage = currentPkg,
                    reason = "Bẫy X giả -> chặn (${spot.x.toInt()},${spot.y.toInt()}) & thoát $currentPkg"
                )
            }
            return DismissalAction.BounceFromTrap(
                trappedPackage = currentPkg,
                reason = "Thoát trang đích quảng cáo ($currentPkg)"
            )
        }
        return DismissalAction.None
    }

    fun recordClick(x: Float, y: Float, density: Float) {
        val prev = lastClickedSpot
        if (prev != null && hypot((x - prev.x).toDouble(), (y - prev.y).toDouble()) <= 24f * density) {
            sameSpotRetries++
        } else {
            sameSpotRetries = 1
        }
        lastClickedSpot = PointF(x, y)
        lastClickTimestampMs = System.currentTimeMillis()
        lastClickFingerprint = lastUiFingerprint
    }

    fun resetAdSession() {
        adSessionStartMs = 0L
        stuckTicks = 0
        sameSpotRetries = 0
        val now = System.currentTimeMillis()
        blacklistedSpots.removeAll { now - it.createdAtMs > it.ttlMs }
    }

    fun analyzeScreen(root: AccessibilityNodeInfo?, cfg: RemoteConfig): DismissalAction {
        if (root == null) return DismissalAction.None

        val dm = service.resources.displayMetrics
        val screenW = dm.widthPixels
        val screenH = dm.heightPixels
        val density = dm.density

        val nodes = mutableListOf<FlatNode>()
        flattenTree(root, nodes, 0, null)
        if (nodes.isEmpty()) return DismissalAction.None

        val fingerprint = computeFingerprint(nodes)
        val now = System.currentTimeMillis()

        // Nếu vừa bấm nút đóng mà màn hình đứng im không đổi -> tự blacklist điểm bấm lỗi sau 2 lần thử
        val prevSpot = lastClickedSpot
        if (prevSpot != null &&
            (now - lastClickTimestampMs) < 4000L &&
            fingerprint == lastClickFingerprint &&
            sameSpotRetries >= 2
        ) {
            blacklistedSpots.add(BlacklistedSpot(prevSpot.x, prevSpot.y, now, 45_000L))
            lastClickedSpot = null
            sameSpotRetries = 0
        }

        if (fingerprint == lastUiFingerprint) {
            stuckTicks++
        } else {
            lastUiFingerprint = fingerprint
            stuckTicks = 0
        }

        blacklistedSpots.removeAll { now - it.createdAtMs > it.ttlMs }

        val looksLikeAd = detectAdEnvironment(nodes, screenW, screenH)
        if (looksLikeAd && adSessionStartMs == 0L) {
            adSessionStartMs = now
        } else if (!looksLikeAd && stuckTicks == 0) {
            adSessionStartMs = 0L
        }

        val adElapsedMs = if (adSessionStartMs > 0L) now - adSessionStartMs else 0L

        // --- LỚP 1: HỘP THOẠI GIỮ CHÂN ("Đóng sẽ mất thưởng?") ---
        handleRetentionDialog(nodes, adElapsedMs)?.let { return it }

        // --- LỚP 2: ĐỒNG HỒ ĐẾM NGƯỢC (CHỈ KHI TRONG QUẢNG CÁO) ---
        if (looksLikeAd && ConfigStore.enableWaitCountdown && adElapsedMs < 42_000L) {
            findActiveCountdown(nodes, screenW, screenH)?.let { countdownText ->
                return DismissalAction.WaitCountdown(
                    reason = "Chờ đếm ngược [$countdownText]",
                    waitMs = 1400L
                )
            }
        }

        // --- LỚP 3: KHỚP ID / TEXT / UNICODE X ---
        findExactCloseCandidate(nodes, cfg, screenW, screenH, density, looksLikeAd)?.let { best ->
            return DismissalAction.ClickPoint(best.point.x, best.point.y, best.label, best.countsAsAd)
        }

        // --- LỚP 4: QUẢNG CÁO 2 TẦNG (>> / Fast-Forward) ---
        if (looksLikeAd) {
            findFastForwardCandidate(nodes, screenW, screenH, density)?.let { ff ->
                return DismissalAction.ClickPoint(ff.point.x, ff.point.y, ff.label, false)
            }
        }

        // --- LỚP 5: CORNER GEOMETRY HEURISTIC (CHỈ KHI LÀ QUẢNG CÁO) ---
        if (looksLikeAd) {
            findCornerIconCandidate(nodes, screenW, screenH, density)?.let { corner ->
                return DismissalAction.ClickPoint(corner.point.x, corner.point.y, corner.label, true)
            }
        }

        // --- LỚP 6: VISUAL SCREENSHOT X-DETECTOR (ANDROID 11+, CHỈ KHI LÀ QUẢNG CÁO) ---
        if (ConfigStore.enableVisualXScan && looksLikeAd && adElapsedMs >= 3500L) {
            detectVisualCornerX(screenW, screenH, density)?.let { pt ->
                return DismissalAction.ClickPoint(pt.x, pt.y, "Visual-X Canvas", true)
            }
        }

        // --- LỚP 7: LEO THANG CHỐNG KẸT QUẢNG CÁO ---
        if (looksLikeAd && (adElapsedMs > 28_000L || stuckTicks >= 6)) {
            if (stuckTicks == 6) {
                return DismissalAction.PressBack("Thử Back thoát quảng cáo kẹt")
            }
            val fallbackSpots = listOf(
                PointF(screenW * 0.93f, screenH * 0.068f),
                PointF(screenW * 0.07f, screenH * 0.068f),
                PointF(screenW * 0.92f, screenH * 0.115f)
            )
            for (pt in fallbackSpots) {
                if (!isNearBlacklisted(pt.x, pt.y, density)) {
                    return DismissalAction.ClickPoint(pt.x, pt.y, "Fallback góc X", true)
                }
            }
            return DismissalAction.PressBack("Quá giới hạn chờ quảng cáo")
        }

        return DismissalAction.None
    }

    private fun flattenTree(
        node: AccessibilityNodeInfo?,
        out: MutableList<FlatNode>,
        depth: Int,
        nearestClickableRect: Rect?
    ) {
        if (node == null || depth > 28 || out.size >= 260) return
        val rect = Rect()
        node.getBoundsInScreen(rect)
        val isClickable = node.isClickable
        val currentClickRect = if (isClickable && rect.width() > 0 && rect.height() > 0) rect else nearestClickableRect

        if (rect.width() > 0 && rect.height() > 0 && node.isVisibleToUser) {
            out.add(
                FlatNode(
                    rect = rect,
                    clickRect = currentClickRect ?: rect,
                    text = node.text?.toString()?.trim() ?: "",
                    desc = node.contentDescription?.toString()?.trim() ?: "",
                    viewId = node.viewIdResourceName?.lowercase() ?: "",
                    className = node.className?.toString() ?: "",
                    clickable = isClickable || nearestClickableRect != null,
                    visible = node.isVisibleToUser
                )
            )
        }
        val count = node.childCount
        for (i in 0 until count) {
            val child = node.getChild(i) ?: continue
            flattenTree(child, out, depth + 1, currentClickRect)
            @Suppress("DEPRECATION")
            child.recycle()
        }
    }

    private fun computeFingerprint(nodes: List<FlatNode>): Int {
        var h = 17
        for (n in nodes.take(35)) {
            h = 31 * h + n.viewId.hashCode()
            h = 31 * h + n.text.hashCode()
            h = 31 * h + n.rect.left + n.rect.top
        }
        return h
    }

    private fun detectAdEnvironment(
        nodes: List<FlatNode>,
        screenW: Int,
        screenH: Int
    ): Boolean {
        var hasFullScreenWebOrSurface = false
        for (n in nodes) {
            val combined = "${n.text} ${n.desc} ${n.viewId}".lowercase()
            if (combined.contains("ad_close") ||
                combined.contains("tt_video_ad") ||
                combined.contains("tt_reward") ||
                combined.contains("mbridge_") ||
                combined.contains("al_close") ||
                combined.contains("adchoices") ||
                combined.contains("quảng cáo") ||
                combined.contains("sponsored") ||
                combined.contains("reward granted") ||
                combined.contains("nhận thưởng sau") ||
                combined.contains("bỏ qua quảng cáo") ||
                combined.contains("skip ad")
            ) {
                return true
            }
            if ((n.className.contains("WebView") || n.className.contains("SurfaceView")) &&
                n.rect.width() >= screenW * 0.9 &&
                n.rect.height() >= screenH * 0.78
            ) {
                hasFullScreenWebOrSurface = true
            }
        }
        return hasFullScreenWebOrSurface && nodes.size <= 12
    }

    private fun handleRetentionDialog(nodes: List<FlatNode>, adElapsedMs: Long): DismissalAction? {
        val hasPrompt = nodes.any { n ->
            val t = "${n.text} ${n.desc}".lowercase()
            RETENTION_PROMPT_HINTS.any { t.contains(it) }
        }
        if (!hasPrompt) return null

        val preferResume = ConfigStore.enableWaitCountdown && adSessionStartMs > 0L && adElapsedMs < 35_000L
        val targetWords = if (preferResume) RESUME_BUTTON_WORDS else FORCE_EXIT_WORDS

        for (n in nodes) {
            val t = n.text.lowercase()
            val d = n.desc.lowercase()
            if (targetWords.any { t.contains(it) || d.contains(it) }) {
                val pt = safeCenter(n.clickRect)
                return DismissalAction.ClickPoint(
                    pt.x, pt.y,
                    if (preferResume) "Giữ thưởng: ${n.text}" else "Thoát dialog: ${n.text}",
                    !preferResume
                )
            }
        }
        return null
    }

    private fun findActiveCountdown(nodes: List<FlatNode>, screenW: Int, screenH: Int): String? {
        for (n in nodes) {
            if (n.text.isEmpty() || n.rect.top > screenH * 0.22) continue
            val t = n.text.trim()
            if (t.length > 36) continue
            if (t == "0" || t.equals("0s", ignoreCase = true) || t == "00:00") continue

            val inTopCorner = n.rect.left < screenW * 0.45 || n.rect.right > screenW * 0.55
            if (!inTopCorner) continue

            if (STRICT_COUNTDOWN_REGEXES.any { it.containsMatchIn(t) }) {
                return t
            }
            if (BARE_NUMBER_REGEX.matches(t)) {
                val num = t.toIntOrNull() ?: continue
                if (num in 1..60 && n.rect.width() <= screenW * 0.25) {
                    return "${t}s"
                }
            }
        }
        return null
    }

    private fun findExactCloseCandidate(
        nodes: List<FlatNode>,
        cfg: RemoteConfig,
        screenW: Int,
        screenH: Int,
        density: Float,
        looksLikeAd: Boolean
    ): ScoredCandidate? {
        val customIds = cfg.closeAdIds.map { it.lowercase() }
        val customTexts = cfg.closeAdTexts.map { it.lowercase() }
        var best: ScoredCandidate? = null

        for (n in nodes) {
            val pt = safeCenter(n.clickRect)
            if (isNearBlacklisted(pt.x, pt.y, density)) continue

            val tLow = n.text.lowercase()
            val dLow = n.desc.lowercase()
            if (isForbiddenNode(tLow, dLow, n.viewId)) continue

            var score = 0
            var label = ""

            // 1. Khớp ID SDK quảng cáo hoặc Remote Config (luôn an toàn)
            if (customIds.any { it.isNotEmpty() && n.viewId.endsWith(it) }) {
                score = 100
                label = "Remote-ID:${n.viewId.substringAfterLast('/')}"
            } else if (KNOWN_AD_CLOSE_IDS.any { n.viewId.contains(it) }) {
                score = 95
                label = "SDK-ID:${n.viewId.substringAfterLast('/')}"
            } else if (STRICT_AD_CLOSE_KEYWORDS.any { tLow == it || dLow == it }) {
                score = 93
                label = "AdClose:${n.text.ifEmpty { n.desc }}"
            } else if (looksLikeAd) {
                // Chỉ cho phép khớp X / Đóng / Bỏ qua / Heuristic-ID khi thực sự đang ở màn hình quảng cáo!
                if (X_SYMBOLS.contains(tLow) || X_SYMBOLS.contains(dLow)) {
                    score = 92
                    label = "Unicode-X"
                } else if (customTexts.any { it.isNotEmpty() && (tLow == it || dLow == it) }) {
                    score = 90
                    label = "Config-Text:${n.text.ifEmpty { n.desc }}"
                } else if (AD_CLOSE_KEYWORDS.any { tLow == it || dLow == it }) {
                    score = 86
                    label = "Keyword:${n.text.ifEmpty { n.desc }}"
                } else if (n.viewId.contains("close") || n.viewId.contains("skip") || n.viewId.contains("dismiss")) {
                    if (n.rect.top <= screenH * 0.25 && n.rect.width() <= (90 * density)) {
                        score = 78
                        label = "Heuristic-ID"
                    }
                }
            }

            if (score > 0) {
                if (n.clickable) score += 6
                if (isInTopCornerZone(n.rect, screenW, screenH)) score += 8
                if (best == null || score > best.score) {
                    best = ScoredCandidate(pt, score, label, true)
                }
            }
        }
        return best
    }

    private fun findFastForwardCandidate(
        nodes: List<FlatNode>,
        screenW: Int,
        screenH: Int,
        density: Float
    ): ScoredCandidate? {
        for (n in nodes) {
            if (!isInTopCornerZone(n.rect, screenW, screenH)) continue
            val pt = safeCenter(n.clickRect)
            if (isNearBlacklisted(pt.x, pt.y, density)) continue

            val tLow = n.text.lowercase()
            val dLow = n.desc.lowercase()
            if (FAST_FORWARD_TOKENS.any { tLow == it || dLow == it } ||
                n.viewId.contains("fast_forward") ||
                n.viewId.contains("skip_video")
            ) {
                return ScoredCandidate(pt, 80, "Tầng-1 FastForward", false)
            }
        }
        return null
    }

    private fun findCornerIconCandidate(
        nodes: List<FlatNode>,
        screenW: Int,
        screenH: Int,
        density: Float
    ): ScoredCandidate? {
        val minSizePx = (18 * density).toInt()
        val maxSizePx = (64 * density).toInt()
        val minTopPx = (14 * density).toInt()

        var best: ScoredCandidate? = null

        for (n in nodes) {
            val w = n.rect.width()
            val h = n.rect.height()
            if (w < minSizePx || w > maxSizePx || h < minSizePx || h > maxSizePx) continue
            if (n.rect.top < minTopPx || n.rect.bottom > screenH * 0.18) continue

            val ratio = w.toFloat() / h.toFloat()
            if (ratio < 0.65f || ratio > 1.55f) continue

            val inTopRight = n.rect.left >= screenW * 0.72f
            val inTopLeft = n.rect.right <= screenW * 0.28f
            if (!inTopRight && !inTopLeft) continue

            val tLow = n.text.lowercase()
            val dLow = n.desc.lowercase()
            if (isForbiddenNode(tLow, dLow, n.viewId)) continue
            if (tLow.length > 3) continue

            val pt = safeCenter(n.clickRect)
            if (isNearBlacklisted(pt.x, pt.y, density)) continue

            var score = 50
            if (n.clickable) score += 20
            if (inTopRight) score += 12
            if (n.className.contains("Image") || n.className.contains("Button")) score += 10
            val idealPx = 36 * density
            if (abs(w - idealPx) < 14 * density) score += 6

            if (best == null || score > best.score) {
                val side = if (inTopRight) "Góc-Phải" else "Góc-Trái"
                best = ScoredCandidate(pt, score, "Icon-X ($side)", true)
            }
        }
        return best
    }

    private fun detectVisualCornerX(screenW: Int, screenH: Int, density: Float): PointF? {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return null

        val latch = CountDownLatch(1)
        var capturedBitmap: Bitmap? = null

        try {
            service.takeScreenshot(
                Display.DEFAULT_DISPLAY,
                service.mainExecutor,
                object : AccessibilityService.TakeScreenshotCallback {
                    override fun onSuccess(result: AccessibilityService.ScreenshotResult) {
                        try {
                            val hw = Bitmap.wrapHardwareBuffer(result.hardwareBuffer, result.colorSpace)
                            capturedBitmap = hw?.copy(Bitmap.Config.ARGB_8888, false)
                            hw?.recycle()
                            result.hardwareBuffer.close()
                        } catch (_: Exception) {
                        } finally {
                            latch.countDown()
                        }
                    }

                    override fun onFailure(errorCode: Int) {
                        latch.countDown()
                    }
                }
            )
            latch.await(1200, TimeUnit.MILLISECONDS)
        } catch (_: Exception) {
            return null
        }

        val bmp = capturedBitmap ?: return null
        return try {
            val scaleX = bmp.width.toFloat() / screenW.toFloat()
            val scaleY = bmp.height.toFloat() / screenH.toFloat()
            val roiTop = (24 * density * scaleY).toInt().coerceIn(0, bmp.height - 1)
            val roiH = (110 * density * scaleY).toInt().coerceAtMost(bmp.height - roiTop)
            val roiW = (110 * density * scaleX).toInt().coerceAtMost(bmp.width / 2)

            val regions = listOf(
                Rect(bmp.width - roiW, roiTop, bmp.width, roiTop + roiH),
                Rect(0, roiTop, roiW, roiTop + roiH)
            )

            var bestPoint: PointF? = null
            var bestScore = 0.0

            for (region in regions) {
                val found = scanRoiForXBadge(bmp, region, (14 * density * scaleX).toInt().coerceAtLeast(10))
                if (found != null && found.second > bestScore) {
                    val sx = found.first.x / scaleX
                    val sy = found.first.y / scaleY
                    if (!isNearBlacklisted(sx, sy, density)) {
                        bestScore = found.second
                        bestPoint = PointF(sx, sy)
                    }
                }
            }
            if (bestScore >= 18.0) bestPoint else null
        } finally {
            bmp.recycle()
        }
    }

    private fun scanRoiForXBadge(bmp: Bitmap, region: Rect, radius: Int): Pair<PointF, Double>? {
        val rw = region.width()
        val rh = region.height()
        if (rw <= radius * 2 + 4 || rh <= radius * 2 + 4) return null

        // Đọc toàn bộ ROI 1 lần vào IntArray (nhanh gấp 50x so với gọi bmp.getPixel từng điểm)
        val pixels = IntArray(rw * rh)
        bmp.getPixels(pixels, 0, rw, region.left, region.top, rw, rh)

        fun luma(lx: Int, ly: Int): Int {
            val c = pixels[ly * rw + lx]
            return (Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000
        }

        val step = max(3, radius / 4)
        var bestPt: PointF? = null
        var bestScore = 0.0

        val startX = radius + 2
        val endX = rw - radius - 2
        val startY = radius + 2
        val endY = rh - radius - 2

        var y = startY
        while (y < endY) {
            var x = startX
            while (x < endX) {
                val centerL = luma(x, y)
                val half = radius / 2
                val d1 = luma(x - half, y - half)
                val d2 = luma(x + half, y + half)
                val d3 = luma(x - half, y + half)
                val d4 = luma(x + half, y - half)

                val a1 = luma(x, y - half)
                val a2 = luma(x, y + half)
                val a3 = luma(x - half, y)
                val a4 = luma(x + half, y)

                val diagAvg = (d1 + d2 + d3 + d4) / 4.0
                val axisAvg = (a1 + a2 + a3 + a4) / 4.0
                val diagSpread = max(max(d1, d2), max(d3, d4)) - min(min(d1, d2), min(d3, d4))

                val contrast = abs(diagAvg - axisAvg)
                val centerMatch = abs(centerL - diagAvg)
                if (contrast > 22.0 && centerMatch < 35.0 && diagSpread < 45.0) {
                    val score = contrast - (centerMatch * 0.4) - (diagSpread * 0.2)
                    if (score > bestScore) {
                        bestScore = score
                        bestPt = PointF((region.left + x).toFloat(), (region.top + y).toFloat())
                    }
                }
                x += step
            }
            y += step
        }
        return if (bestPt != null) Pair(bestPt, bestScore) else null
    }

    private fun isInTopCornerZone(rect: Rect, screenW: Int, screenH: Int): Boolean {
        if (rect.top > screenH * 0.20) return false
        return rect.left >= screenW * 0.65 || rect.right <= screenW * 0.35
    }

    private fun isForbiddenNode(tLow: String, dLow: String, idLow: String): Boolean {
        val all = "$tLow $dLow $idLow"
        if (tLow == "i" || tLow == "?" || tLow == "..." || tLow == "⋮") return true
        return FORBIDDEN_CORNER_TOKENS.any { all.contains(it) }
    }

    private fun isNearBlacklisted(x: Float, y: Float, density: Float): Boolean {
        val radiusPx = 40f * density
        return blacklistedSpots.any { hypot((x - it.x).toDouble(), (y - it.y).toDouble()) <= radiusPx }
    }

    private fun safeCenter(rect: Rect): PointF =
        PointF(rect.exactCenterX(), rect.exactCenterY())
}
