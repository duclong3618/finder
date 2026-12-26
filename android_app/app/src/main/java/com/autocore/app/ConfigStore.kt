package com.autocore.app

import android.content.Context
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger

enum class RunProfile(
    val minWatchMs: Long,
    val maxWatchMs: Long,
    val swipeMinDurationMs: Long,
    val swipeMaxDurationMs: Long,
    val humanPauseChance: Double
) {
    STEALTH(7000L, 16000L, 320L, 520L, 0.25),
    BALANCED(5000L, 11000L, 260L, 420L, 0.12),
    TURBO(2800L, 5500L, 210L, 320L, 0.03);

    companion object {
        fun fromName(name: String?): RunProfile =
            values().firstOrNull { it.name.equals(name, ignoreCase = true) } ?: STEALTH
    }
}

data class RemoteConfig(
    val targetPackage: String = "com.ss.android.ugc.trill",
    val minWatchMs: Long = 5000L,
    val maxWatchMs: Long = 12000L,
    val rewardIds: List<String> = listOf("btn_claim_coin", "tv_claim_reward"),
    val rewardTexts: List<String> = listOf("Nhận ngay", "Nhận xu", "Mở rương", "Điểm danh"),
    val closeAdIds: List<String> = listOf("iv_close_ad", "btn_skip_ad"),
    val closeAdTexts: List<String> = listOf("Đóng", "Bỏ qua", "Skip", "Không, cảm ơn", "X")
)

data class TelemetrySnapshot(
    val status: String,
    val swipes: Int,
    val rewards: Int,
    val adsClosed: Int,
    val running: Boolean
)

object ConfigStore {
    private const val PREFS_NAME = "auto_core_v2_prefs"
    private const val KEY_LICENSE = "license_key"
    private const val KEY_SERVER_URL = "server_url"
    private const val KEY_TARGET_PKG = "target_pkg"
    private const val KEY_PROFILE = "run_profile"
    private const val KEY_VISUAL_X = "enable_visual_x"
    private const val KEY_TRAP_GUARD = "enable_trap_guard"
    private const val KEY_WAIT_COUNTDOWN = "enable_wait_countdown"
    private const val KEY_OFFLINE_DEMO = "offline_demo_mode"

    @Volatile var activeKey: String = ""
    @Volatile var activeHwid: String = ""
    @Volatile var serverUrl: String = BuildConfig.BASE_SERVER_URL
    @Volatile var expireInfo: String = "Chưa xác thực"
    @Volatile var lastStatus: String = "Sẵn sàng"

    @Volatile var licenseTier: String = "std"
    val isPro: Boolean get() = licenseTier.equals("pro", ignoreCase = true)
    @Volatile var offlineDemoMode: Boolean = false
    @Volatile var profile: RunProfile = RunProfile.STEALTH
    @Volatile var enableVisualXScan: Boolean = true
    @Volatile var enableTrapGuard: Boolean = true
    @Volatile var enableWaitCountdown: Boolean = true
    @Volatile var remoteConfig: RemoteConfig = RemoteConfig()

    val swipeCount = AtomicInteger(0)
    val rewardCount = AtomicInteger(0)
    val adClosedCount = AtomicInteger(0)

    @Volatile var telemetryListener: ((TelemetrySnapshot) -> Unit)? = null

    fun loadAllSettings(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        serverUrl = prefs.getString(KEY_SERVER_URL, BuildConfig.BASE_SERVER_URL) ?: BuildConfig.BASE_SERVER_URL
        val pkg = prefs.getString(KEY_TARGET_PKG, remoteConfig.targetPackage) ?: remoteConfig.targetPackage
        if (pkg.isNotBlank()) {
            remoteConfig = remoteConfig.copy(targetPackage = pkg)
        }
        profile = RunProfile.fromName(prefs.getString(KEY_PROFILE, RunProfile.STEALTH.name))
        enableVisualXScan = prefs.getBoolean(KEY_VISUAL_X, true)
        enableTrapGuard = prefs.getBoolean(KEY_TRAP_GUARD, true)
        enableWaitCountdown = prefs.getBoolean(KEY_WAIT_COUNTDOWN, true)
        offlineDemoMode = prefs.getBoolean(KEY_OFFLINE_DEMO, false)
    }

    fun saveProfile(context: Context, p: RunProfile) {
        profile = p
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString(KEY_PROFILE, p.name).apply()
    }

    fun saveSettings(context: Context) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
            .putString(KEY_PROFILE, profile.name)
            .putBoolean(KEY_VISUAL_X, enableVisualXScan)
            .putBoolean(KEY_TRAP_GUARD, enableTrapGuard)
            .putBoolean(KEY_WAIT_COUNTDOWN, enableWaitCountdown)
            .putBoolean(KEY_OFFLINE_DEMO, offlineDemoMode)
            .apply()
    }

    fun saveToggle(context: Context, key: String, value: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putBoolean(key, value).apply()
    }

    fun saveVisualX(context: Context, enabled: Boolean) {
        enableVisualXScan = enabled
        saveToggle(context, KEY_VISUAL_X, enabled)
    }

    fun saveTrapGuard(context: Context, enabled: Boolean) {
        enableTrapGuard = enabled
        saveToggle(context, KEY_TRAP_GUARD, enabled)
    }

    fun saveWaitCountdown(context: Context, enabled: Boolean) {
        enableWaitCountdown = enabled
        saveToggle(context, KEY_WAIT_COUNTDOWN, enabled)
    }

    fun saveOfflineDemo(context: Context, enabled: Boolean) {
        offlineDemoMode = enabled
        saveToggle(context, KEY_OFFLINE_DEMO, enabled)
    }

    fun resetMetrics() {
        swipeCount.set(0)
        rewardCount.set(0)
        adClosedCount.set(0)
    }

    fun currentSnapshot(): TelemetrySnapshot = TelemetrySnapshot(
        status = lastStatus,
        swipes = swipeCount.get(),
        rewards = rewardCount.get(),
        adsClosed = adClosedCount.get(),
        running = AutoCoreAccessibilityService.isRunning()
    )

    fun emitStatus(status: String) {
        lastStatus = status
        telemetryListener?.invoke(currentSnapshot())
    }

    fun loadSavedKey(context: Context): String =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).getString(KEY_LICENSE, "") ?: ""

    fun saveKey(context: Context, key: String?) {
        val ed = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit()
        if (key.isNullOrBlank()) ed.remove(KEY_LICENSE) else ed.putString(KEY_LICENSE, key.trim().uppercase())
        ed.apply()
    }

    fun loadServerUrl(context: Context): String =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_SERVER_URL, BuildConfig.BASE_SERVER_URL) ?: BuildConfig.BASE_SERVER_URL

    fun saveServerUrl(context: Context, url: String) {
        val clean = url.trim().trimEnd('/')
        serverUrl = clean
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit().putString(KEY_SERVER_URL, clean).apply()
    }

    fun loadTargetPkg(context: Context): String =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_TARGET_PKG, remoteConfig.targetPackage) ?: remoteConfig.targetPackage

    fun saveTargetPkg(context: Context, pkg: String) {
        val clean = pkg.trim()
        if (clean.isNotEmpty()) {
            remoteConfig = remoteConfig.copy(targetPackage = clean)
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit().putString(KEY_TARGET_PKG, clean).apply()
        }
    }

    fun updateRemoteConfigFromJson(obj: JSONObject?) {
        if (obj == null) return
        fun parseList(name: String, fallback: List<String>): List<String> {
            val arr = obj.optJSONArray(name) ?: return fallback
            return (0 until arr.length()).mapNotNull { arr.optString(it).takeIf { s -> s.isNotBlank() } }
        }
        remoteConfig = RemoteConfig(
            targetPackage = obj.optString("targetPackage", remoteConfig.targetPackage),
            minWatchMs = obj.optLong("minWatchMs", remoteConfig.minWatchMs),
            maxWatchMs = obj.optLong("maxWatchMs", remoteConfig.maxWatchMs),
            rewardIds = parseList("rewardIds", remoteConfig.rewardIds),
            rewardTexts = parseList("rewardTexts", remoteConfig.rewardTexts),
            closeAdIds = parseList("closeAdIds", remoteConfig.closeAdIds),
            closeAdTexts = parseList("closeAdTexts", remoteConfig.closeAdTexts)
        )
    }
}
