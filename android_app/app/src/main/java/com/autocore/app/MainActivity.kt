package com.autocore.app

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.view.View
import android.view.animation.AnimationUtils
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.RadioButton
import android.widget.RadioGroup
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat

class MainActivity : AppCompatActivity() {

    private lateinit var tvModeBadge: TextView
    private lateinit var tvAccessStatus: TextView
    private lateinit var tvOverlayStatus: TextView
    private lateinit var tvBatteryStatus: TextView
    private lateinit var tvHwid: TextView
    private lateinit var tvLog: TextView
    private lateinit var etServerUrl: EditText
    private lateinit var etTargetPkg: EditText
    private lateinit var etLicenseKey: EditText
    private lateinit var cbRemember: CheckBox
    private lateinit var cbVisualXScan: CheckBox
    private lateinit var cbTrapGuard: CheckBox
    private lateinit var cbWaitCountdown: CheckBox
    private lateinit var cbOfflineDemo: CheckBox
    private lateinit var rgProfile: RadioGroup
    private lateinit var btnActivate: Button

    private lateinit var deviceHwid: String

    @SuppressLint("BatteryLife")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        // Init sound engine & load saved settings
        SoundManager.init(this)
        ConfigStore.loadAllSettings(this)

        // Bind views
        tvModeBadge    = findViewById(R.id.tvModeBadge)
        tvAccessStatus = findViewById(R.id.tvAccessStatus)
        tvOverlayStatus = findViewById(R.id.tvOverlayStatus)
        tvBatteryStatus = findViewById(R.id.tvBatteryStatus)
        tvHwid         = findViewById(R.id.tvHwid)
        tvLog          = findViewById(R.id.tvLog)
        etServerUrl    = findViewById(R.id.etServerUrl)
        etTargetPkg    = findViewById(R.id.etTargetPkg)
        etLicenseKey   = findViewById(R.id.etLicenseKey)
        cbRemember     = findViewById(R.id.cbRemember)
        cbVisualXScan  = findViewById(R.id.cbVisualXScan)
        cbTrapGuard    = findViewById(R.id.cbTrapGuard)
        cbWaitCountdown = findViewById(R.id.cbWaitCountdown)
        cbOfflineDemo  = findViewById(R.id.cbOfflineDemo)
        rgProfile      = findViewById(R.id.rgProfile)
        btnActivate    = findViewById(R.id.btnActivate)

        deviceHwid = SecurityUtils.getDeviceHwid(this)
        ConfigStore.activeHwid = deviceHwid
        tvHwid.text = "HWID: $deviceHwid"

        etServerUrl.setText(ConfigStore.loadServerUrl(this))
        etTargetPkg.setText(ConfigStore.loadTargetPkg(this))
        val savedKey = ConfigStore.loadSavedKey(this)
        if (savedKey.isNotBlank()) {
            etLicenseKey.setText(savedKey)
            setLog("💾 Đã tải Key đã lưu.", LogState.IDLE)
        }

        // Sync UI controls với settings đã lưu
        rgProfile.check(
            when (ConfigStore.profile) {
                RunProfile.BALANCED -> R.id.rbBalanced
                RunProfile.TURBO    -> R.id.rbTurbo
                RunProfile.STEALTH  -> R.id.rbStealth
            }
        )
        cbVisualXScan.isChecked   = ConfigStore.enableVisualXScan
        cbTrapGuard.isChecked     = ConfigStore.enableTrapGuard
        cbWaitCountdown.isChecked = ConfigStore.enableWaitCountdown
        cbOfflineDemo.isChecked   = ConfigStore.offlineDemoMode
        applyTierGates()

        // ── Animate content in ──
        animateIn()

        // ── Button click handlers with sound + haptic ──
        setupClickSound(findViewById(R.id.btnOpenAccessibility)) {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }

        setupClickSound(findViewById(R.id.btnOpenOverlay)) {
            if (!Settings.canDrawOverlays(this)) {
                startActivity(
                    Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:$packageName")
                    )
                )
            } else {
                showToast("✓ Quyền Floating HUD đã được cấp!")
            }
        }

        setupClickSound(findViewById(R.id.btnIgnoreBattery)) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            if (!pm.isIgnoringBatteryOptimizations(packageName)) {
                startActivity(
                    Intent(
                        Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:$packageName")
                    )
                )
            } else {
                showToast("✓ Đã tắt tối ưu pin cho app!")
            }
        }

        setupClickSound(findViewById(R.id.btnScanFriendlyQr)) {
            startActivity(Intent(this, QrScanActivity::class.java))
        }

        setupClickSound(findViewById(R.id.btnCopyHwid)) {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            cm.setPrimaryClip(ClipData.newPlainText("HWID", deviceHwid))
            SoundManager.playPop()
            showToast("📋 Đã sao chép HWID!")
        }

        rgProfile.setOnCheckedChangeListener { _, checkedId ->
            SoundManager.playClick()
            val selected = when (checkedId) {
                R.id.rbBalanced -> RunProfile.BALANCED
                R.id.rbTurbo    -> RunProfile.TURBO
                else            -> RunProfile.STEALTH
            }
            ConfigStore.saveProfile(this, selected)
        }

        cbVisualXScan.setOnCheckedChangeListener { _, c ->
            SoundManager.playPop()
            ConfigStore.saveVisualX(this, c)
        }
        cbTrapGuard.setOnCheckedChangeListener { _, c ->
            SoundManager.playPop()
            ConfigStore.saveTrapGuard(this, c)
        }
        cbWaitCountdown.setOnCheckedChangeListener { _, c ->
            SoundManager.playPop()
            ConfigStore.saveWaitCountdown(this, c)
        }
        cbOfflineDemo.setOnCheckedChangeListener { _, c ->
            SoundManager.playPop()
            ConfigStore.saveOfflineDemo(this, c)
            applyTierGates()
        }

        // Activate button — special sound + pulse animation
        btnActivate.setOnClickListener {
            animateBtnPress(btnActivate)
            handleActivate()
        }
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionIndicators()
    }

    override fun onDestroy() {
        SoundManager.release()
        super.onDestroy()
    }

    // ── UI helpers ──────────────────────────────────────────

    /** Slide-up animate all cards on first launch */
    private fun animateIn() {
        val anim = AnimationUtils.loadAnimation(this, R.anim.slide_up_fade)
        val delay = Handler(Looper.getMainLooper())
        listOf<Int>(
            R.id.tvModeBadge
        ).forEachIndexed { i, id ->
            delay.postDelayed({ findViewById<View>(id)?.startAnimation(anim) }, i * 60L)
        }
    }

    /** Scale press animation for a button */
    private fun animateBtnPress(view: View) {
        val press   = AnimationUtils.loadAnimation(this, R.anim.btn_press)
        val release = AnimationUtils.loadAnimation(this, R.anim.btn_release)
        press.setAnimationListener(object : android.view.animation.Animation.AnimationListener {
            override fun onAnimationStart(a: android.view.animation.Animation?) {}
            override fun onAnimationRepeat(a: android.view.animation.Animation?) {}
            override fun onAnimationEnd(a: android.view.animation.Animation?) {
                view.startAnimation(release)
            }
        })
        view.startAnimation(press)
    }

    /** Generic: play click sound + run action */
    private fun setupClickSound(view: View, action: () -> Unit) {
        view.setOnClickListener {
            SoundManager.playClick()
            animateBtnPress(view)
            action()
        }
    }

    private fun showToast(msg: String) =
        Toast.makeText(this, msg, Toast.LENGTH_SHORT).show()

    enum class LogState { IDLE, LOADING, OK, ERROR }

    private fun setLog(msg: String, state: LogState) {
        tvLog.text = msg
        tvLog.setTextColor(
            ContextCompat.getColor(
                this, when (state) {
                    LogState.OK      -> R.color.accent_green
                    LogState.ERROR   -> R.color.accent_red
                    LogState.LOADING -> R.color.accent_cyan
                    LogState.IDLE    -> R.color.text_muted
                }
            )
        )
    }

    // ── Permission indicators ────────────────────────────────

    private fun refreshPermissionIndicators() {
        val hasAccess  = AutoCoreAccessibilityService.instance != null
        val hasOverlay = Settings.canDrawOverlays(this)
        val pm         = getSystemService(Context.POWER_SERVICE) as PowerManager
        val hasBattery = pm.isIgnoringBatteryOptimizations(packageName)

        // Access
        tvAccessStatus.text = if (hasAccess) "● SẴN SÀNG" else "● CHƯA BẬT"
        tvAccessStatus.setTextColor(
            ContextCompat.getColor(this, if (hasAccess) R.color.accent_green else R.color.accent_red)
        )

        // Overlay
        tvOverlayStatus.text = if (hasOverlay) "● SẴN SÀNG" else "● CHƯA CẤP"
        tvOverlayStatus.setTextColor(
            ContextCompat.getColor(this, if (hasOverlay) R.color.accent_green else R.color.accent_red)
        )

        // Battery
        tvBatteryStatus.text = if (hasBattery) "✓ KHÔNG GIỚI HẠN" else "⚠ CHƯA TỐI ƯU"
        tvBatteryStatus.setTextColor(
            ContextCompat.getColor(this, if (hasBattery) R.color.accent_green else R.color.accent_amber)
        )
    }

    // ── Tier gates ───────────────────────────────────────────

    private fun applyTierGates() {
        val pro = ConfigStore.isPro || ConfigStore.offlineDemoMode
        cbVisualXScan.isEnabled = pro
        findViewById<RadioButton>(R.id.rbTurbo).isEnabled = pro
        if (!pro) {
            if (cbVisualXScan.isChecked) cbVisualXScan.isChecked = false
            ConfigStore.enableVisualXScan = false
            if (rgProfile.checkedRadioButtonId == R.id.rbTurbo) rgProfile.check(R.id.rbBalanced)
        }
    }

    // ── Activation ───────────────────────────────────────────

    private fun handleActivate() {
        if (AutoCoreAccessibilityService.instance == null) {
            SoundManager.playError()
            setLog("⚠ Hãy bật Accessibility Engine trước!", LogState.ERROR)
            showToast("⚠ Hãy bật Accessibility Engine trước!")
            return
        }
        if (!Settings.canDrawOverlays(this)) {
            SoundManager.playError()
            setLog("⚠ Hãy cấp quyền Floating HUD Overlay!", LogState.ERROR)
            showToast("⚠ Hãy cấp quyền Floating HUD!")
            return
        }

        val targetPkg = etTargetPkg.text.toString().trim()
        if (targetPkg.isNotEmpty()) ConfigStore.saveTargetPkg(this, targetPkg)

        // Offline / Test Local mode
        if (cbOfflineDemo.isChecked) {
            ConfigStore.offlineDemoMode  = true
            ConfigStore.licenseTier      = "pro"
            ConfigStore.expireInfo       = "LOCAL TEST (${ConfigStore.profile.name})"
            tvModeBadge.text             = "🧪 LOCAL"
            tvModeBadge.setTextColor(ContextCompat.getColor(this, R.color.accent_amber))
            setLog("🧪 Test Local: Mở HUD không cần Server.", LogState.OK)
            SoundManager.playSuccess()
            launchOverlayAndBackground()
            return
        }

        val key    = etLicenseKey.text.toString().trim().uppercase()
        val server = etServerUrl.text.toString().trim().ifBlank { BuildConfig.BASE_SERVER_URL }
        if (key.isEmpty()) {
            SoundManager.playError()
            setLog("⚠ Nhập License Key (hoặc bật Test Local)!", LogState.ERROR)
            showToast("Vui lòng nhập License Key!")
            return
        }

        ConfigStore.offlineDemoMode = false
        ConfigStore.saveServerUrl(this, server)
        btnActivate.isEnabled = false
        setLog("⏳ Đang xác thực Key & chữ ký HMAC-SHA256...", LogState.LOADING)

        Thread {
            val res = ApiClient.verify(server, key, deviceHwid)
            runOnUiThread {
                btnActivate.isEnabled = true
                if (!res.ok) {
                    SoundManager.playError()
                    tvModeBadge.text = "🔒 DENIED"
                    tvModeBadge.setTextColor(ContextCompat.getColor(this, R.color.accent_red))
                    setLog("✕ Lỗi: ${res.message}", LogState.ERROR)
                    return@runOnUiThread
                }

                ConfigStore.activeKey  = key
                ConfigStore.expireInfo = "${if (ConfigStore.isPro) "PRO" else "THƯỜNG"} • ${res.message}"
                if (cbRemember.isChecked) ConfigStore.saveKey(this, key)
                else ConfigStore.saveKey(this, null)

                applyTierGates()
                val isPro = ConfigStore.isPro
                tvModeBadge.text = if (isPro) "⚡ PRO" else "✓ THƯỜNG"
                tvModeBadge.setTextColor(ContextCompat.getColor(this, R.color.accent_green))
                setLog(
                    "✓ Kích hoạt thành công! ${if (isPro) "Bản PRO" else "Bản THƯỜNG"} • ${res.message}",
                    LogState.OK
                )
                SoundManager.playSuccess()
                launchOverlayAndBackground()
            }
        }.start()
    }

    private fun launchOverlayAndBackground() {
        val svcIntent = Intent(this, FloatingOverlayService::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            startForegroundService(svcIntent)
        } else {
            startService(svcIntent)
        }
        moveTaskToBack(true)
    }
}
