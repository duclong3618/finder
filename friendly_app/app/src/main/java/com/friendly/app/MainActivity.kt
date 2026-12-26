package com.friendly.app

import android.Manifest
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.fragment.app.Fragment
import com.friendly.app.databinding.ActivityMainBinding

/** Khung app chính: điều hướng 5 mục + lấy vị trí khi app đang mở + đồng bộ định kỳ. */
class MainActivity : AppCompatActivity() {

    private lateinit var b: ActivityMainBinding
    private val factories = listOf<() -> Fragment>(
        { HomeFragment() },
        { FriendsFragment() },
        { InviteFragment() },
        { RequestsFragment() },
        { SettingsFragment() }
    )
    private val fragments = arrayOfNulls<Fragment>(5)
    private var current = -1
    private lateinit var tracker: LocationTracker
    private val handler = Handler(Looper.getMainLooper())
    private val repoListener: () -> Unit = { onRepoChanged() }
    private val tick = object : Runnable {
        override fun run() {
            Repo.refresh(false)
            handler.postDelayed(this, 15_000L)
        }
    }
    private val permLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { result ->
        val granted = result.values.any { it } || tracker.hasPermission()
        if (granted) {
            startTracking()
            XToast.ok(this, "Đã cấp quyền vị trí")
        } else {
            XToast.error(this, "Bạn chưa cấp quyền vị trí.")
        }
        Repo.notifyChanged()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Repo.init(applicationContext)
        if (Repo.token.isBlank()) {
            goAuth()
            return
        }
        b = ActivityMainBinding.inflate(layoutInflater)
        setContentView(b.root)
        tracker = LocationTracker(this)

        b.bottomNav.onSelect = { index -> showTab(index) }
        showTab(0)
        Repo.refresh(true)
    }

    override fun onStart() {
        super.onStart()
        if (!::b.isInitialized) return
        Repo.addListener(repoListener)
        handler.postDelayed(tick, 15_000L)
        if (tracker.hasPermission()) startTracking()
    }

    override fun onStop() {
        super.onStop()
        if (!::b.isInitialized) return
        Repo.removeListener(repoListener)
        handler.removeCallbacks(tick)
        tracker.stop()
    }

    override fun onDestroy() {
        handler.removeCallbacks(tick)
        super.onDestroy()
    }

    fun hasLocationPermission(): Boolean = ::tracker.isInitialized && tracker.hasPermission()

    fun requestLocationPermission() {
        permLauncher.launch(
            arrayOf(
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            )
        )
    }

    private fun startTracking() {
        tracker.start { loc -> Repo.submitLocation(loc) }
    }

    private fun goAuth() {
        startActivity(
            Intent(this, AuthActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        )
        finish()
    }

    private fun onRepoChanged() {
        if (!::b.isInitialized) return
        if (Repo.token.isBlank()) {
            goAuth()
            return
        }
        b.bottomNav.badgeOnRequests = Repo.requests.incoming.isNotEmpty()
    }

    private fun showTab(index: Int) {
        if (index == current) return
        val fm = supportFragmentManager
        val tx = fm.beginTransaction().setCustomAnimations(android.R.anim.fade_in, android.R.anim.fade_out)
        current = index
        b.bottomNav.active = index
        val existing = fragments[index]
        if (existing == null) {
            val fragment = factories[index]()
            fragments[index] = fragment
            tx.add(R.id.fragmentContainer, fragment, "tab$index")
        } else {
            tx.show(existing)
        }
        for (i in fragments.indices) {
            if (i == index) continue
            fragments[i]?.let { if (it.isAdded && !it.isHidden) tx.hide(it) }
        }
        tx.commitAllowingStateLoss()
    }
}
