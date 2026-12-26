package com.friendly.app

import android.content.Context
import android.content.Intent
import android.graphics.drawable.BitmapDrawable
import android.os.Bundle
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import com.friendly.app.databinding.ActivityFriendDetailBinding
import org.json.JSONArray
import org.json.JSONObject
import org.osmdroid.tileprovider.tilesource.XYTileSource
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.CustomZoomButtonsController
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import kotlin.math.roundToInt

/** Chi tiết một người bạn: vị trí, trạng thái chia sẻ hai chiều, gia hạn, tạm dừng, xoá bạn. */
class FriendDetailActivity : AppCompatActivity() {

    companion object {
        private const val EXTRA_LINK_ID = "link_id"

        fun start(ctx: Context, linkId: Int) {
            ctx.startActivity(Intent(ctx, FriendDetailActivity::class.java).putExtra(EXTRA_LINK_ID, linkId))
        }
    }

    private lateinit var b: ActivityFriendDetailBinding
    private var linkId = 0
    private var mapView: MapView? = null
    private var mapCentered = false
    private var shareBusy = false
    private val repoListener: () -> Unit = {
        if (Repo.token.isBlank()) {
            startActivity(
                Intent(this, AuthActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            )
            finish()
        } else {
            render()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Repo.init(applicationContext)
        linkId = intent.getIntExtra(EXTRA_LINK_ID, 0)
        if (linkId == 0 || Repo.token.isBlank()) {
            finish()
            return
        }
        b = ActivityFriendDetailBinding.inflate(layoutInflater)
        setContentView(b.root)

        setupMap()
        b.btnBack.setOnClickListener { it.haptic(); finish() }
        b.btnRefresh.setOnClickListener {
            it.haptic()
            Repo.refresh(false)
            loadFriend()
        }
        b.swMyShare.setOnClickListener { it.haptic(); setShare(b.swMyShare.isChecked) }
        b.btnExtend.setOnClickListener {
            it.haptic()
            val selected = Repo.me?.shareDurationHours ?: 24
            Dialogs.pickHours(
                this,
                "Gia hạn chia sẻ trong bao lâu?",
                "Thời hạn mới bắt đầu tính từ bây giờ.",
                selected
            ) { hours -> setShare(true, hours) }
        }
        b.btnRemove.setOnClickListener {
            it.haptic()
            Dialogs.confirm(
                this,
                "Xoá bạn?",
                "Chia sẻ vị trí sẽ bị cắt ở cả hai chiều ngay lập tức.",
                confirmLabel = "Xoá bạn",
                danger = true
            ) { removeFriend() }
        }
        render()
    }

    override fun onStart() {
        super.onStart()
        Repo.addListener(repoListener)
        render()
    }

    override fun onResume() {
        super.onResume()
        mapView?.onResume()
        Repo.refresh(false)
        loadFriend()
    }

    override fun onPause() {
        mapView?.onPause()
        super.onPause()
    }

    override fun onStop() {
        super.onStop()
        Repo.removeListener(repoListener)
    }

    override fun onDestroy() {
        mapView?.onDetach()
        mapView = null
        super.onDestroy()
    }

    private fun setupMap() {
        val map = b.mapView
        mapView = map
        val tiles = XYTileSource(
            "carto-dark", 0, 19, 256, ".png",
            arrayOf(
                "https://a.basemaps.cartocdn.com/dark_all/",
                "https://b.basemaps.cartocdn.com/dark_all/",
                "https://c.basemaps.cartocdn.com/dark_all/"
            )
        )
        map.setTileSource(tiles)
        map.setMultiTouchControls(true)
        map.minZoomLevel = 2.5
        map.maxZoomLevel = 19.0
        map.zoomController.setVisibility(CustomZoomButtonsController.Visibility.NEVER)
        map.setBackgroundColor(0xFF0A1026.toInt())
        map.controller.setZoom(15.5)
        map.controller.setCenter(GeoPoint(21.0285, 105.8542))
    }

    private fun loadFriend() {
        Repo.call({ Api.get(Repo.serverUrl, "/friends/$linkId", Repo.token) }) { res, err ->
            if (isFinishing || isDestroyed) return@call
            if (err != null) {
                if (err.status == 404) {
                    XToast.error(this, "Bạn bè không còn tồn tại.")
                    finish()
                }
                return@call
            }
            if (res == null) return@call
            val parsed = parseFriends(JSONObject().put("friends", JSONArray().put(res))).firstOrNull() ?: return@call
            val idx = Repo.friends.indexOfFirst { it.linkId == parsed.linkId }
            if (idx >= 0) Repo.friends[idx] = parsed else Repo.friends.add(parsed)
            Repo.notifyChanged()
        }
    }

    private fun render() {
        if (!::b.isInitialized) return
        val f = Repo.findFriend(linkId)
        if (f == null) {
            b.tvDetailName.text = "Đang tải…"
            b.swMyShare.isEnabled = false
            b.btnExtend.isEnabled = false
            return
        }
        val name = f.user.displayName.ifBlank { f.user.username }
        b.avDetail.setData(name, f.user.tone, f.user.online)
        b.tvDetailName.text = name
        b.tvDetailUsername.text = "@${f.user.username}"

        b.tvDetailOnline.text = if (f.user.online) "Đang hoạt động" else lastSeenText(f.user)
        b.tvDetailOnline.setBackgroundResource(if (f.user.online) R.drawable.bg_chip_mint else R.drawable.bg_chip)
        b.tvDetailOnline.setTextColor(color(if (f.user.online) R.color.mint else R.color.muted))

        val meLoc = Repo.myLocation ?: Repo.me?.location
        val loc = f.location?.takeIf { f.sharing.theyShare }
        if (loc != null) {
            b.tvDetailDist.visibility = View.VISIBLE
            b.tvDetailDist.text = if (meLoc != null) {
                distanceText(haversine(meLoc.lat, meLoc.lng, loc.lat, loc.lng))
            } else "Đã có vị trí"
            b.tvDetailStale.visibility = if (loc.stale) View.VISIBLE else View.GONE
            val acc = loc.accuracy?.let { " • sai số ±${it.roundToInt()} m" } ?: ""
            b.tvDetailUpdated.text = "Cập nhật ${ageText(loc.ageSeconds)}$acc"
        } else {
            b.tvDetailDist.visibility = View.GONE
            b.tvDetailStale.visibility = View.GONE
            b.tvDetailUpdated.text = when {
                f.sharing.expired -> "Chia sẻ đã hết hạn"
                !f.sharing.theirShareEnabled -> "Người này đã tạm dừng chia sẻ vị trí"
                !f.sharing.theyShare -> "Chưa chia sẻ vị trí cho bạn"
                else -> "Chưa có vị trí"
            }
        }

        val globallyPaused = Repo.me?.sharePaused == true
        b.swMyShare.setOnCheckedChangeListener(null)
        b.swMyShare.isChecked = f.sharing.myShareEnabled && !f.sharing.expired
        b.swMyShare.isEnabled = !globallyPaused && !shareBusy
        b.tvMyShareSub.text = when {
            globallyPaused -> "Bạn đang tạm dừng chia sẻ toàn bộ — bật lại trong Cài đặt"
            f.sharing.myShareEnabled && !f.sharing.expired -> "Đang chia sẻ cho người này"
            f.sharing.expired -> "Chia sẻ đã hết hạn — bật lại để gia hạn"
            else -> "Đã tạm dừng với người này"
        }

        b.tvTheirShare.text = when {
            f.sharing.theyShare -> "Người này đang chia sẻ cho bạn"
            f.sharing.expired -> "Chia sẻ đã hết hạn"
            !f.sharing.theirShareEnabled -> "Người này đã tạm dừng chia sẻ"
            f.sharing.theyPausedGlobal -> "Người này đang tạm dừng chia sẻ toàn bộ"
            else -> "Chưa chia sẻ cho bạn"
        }
        b.tvTheirShare.setBackgroundResource(if (f.sharing.theyShare) R.drawable.bg_chip_lavender else R.drawable.bg_chip)
        b.tvTheirShare.setTextColor(color(if (f.sharing.theyShare) R.color.lavender else R.color.muted))

        b.tvExpiry.text = if (f.sharing.secondsLeft > 0) leftText(f.sharing.secondsLeft) else "Đã hết hạn"
        b.tvExpiry.setBackgroundResource(if (f.sharing.secondsLeft > 0) R.drawable.bg_chip else R.drawable.bg_chip_rose)
        b.tvExpiry.setTextColor(color(if (f.sharing.secondsLeft > 0) R.color.muted else R.color.rose))

        b.btnExtend.isEnabled = !globallyPaused && !shareBusy
        renderMap(f, loc, meLoc)
    }

    private fun renderMap(f: Friend, loc: Loc?, meLoc: Loc?) {
        val map = mapView ?: return
        val ctx = this
        val density = resources.displayMetrics.density
        (map.overlays as MutableList<*>).removeAll { it is Marker }

        if (loc == null) {
            b.mapView.visibility = View.GONE
            b.tvNoLoc.visibility = View.VISIBLE
            return
        }
        b.mapView.visibility = View.VISIBLE
        b.tvNoLoc.visibility = View.GONE

        val friendSize = (62 * density).toInt()
        val friendName = f.user.displayName.ifBlank { f.user.username }
        map.overlays.add(
            Marker(map).apply {
                position = GeoPoint(loc.lat, loc.lng)
                icon = BitmapDrawable(resources, AvatarArt.markerBitmap(ctx, friendName, f.user.tone, false, friendSize))
                setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                title = friendName
            }
        )
        if (meLoc != null) {
            val meSize = (48 * density).toInt()
            map.overlays.add(
                Marker(map).apply {
                    position = GeoPoint(meLoc.lat, meLoc.lng)
                    icon = BitmapDrawable(resources, AvatarArt.markerBitmap(ctx, Repo.me?.displayName ?: "Tôi", Repo.me?.tone ?: 1, true, meSize))
                    setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                    title = "Vị trí của tôi"
                }
            )
        }
        map.invalidate()
        if (!mapCentered) {
            mapCentered = true
            map.controller.setZoom(15.8)
            map.controller.setCenter(GeoPoint(loc.lat, loc.lng))
        }
    }

    private fun setShare(enabled: Boolean, hours: Int? = null) {
        if (shareBusy) return
        shareBusy = true
        b.swMyShare.isEnabled = false
        b.btnExtend.isEnabled = false
        val body = JSONObject().put("enabled", enabled)
        val duration = hours ?: Repo.me?.shareDurationHours
        if (enabled && duration != null) body.put("hours", duration)
        Repo.call({ Api.post(Repo.serverUrl, "/friends/$linkId/share", Repo.token, body) }) { _, err ->
            shareBusy = false
            if (isFinishing || isDestroyed) return@call
            if (err != null) {
                XToast.error(this, err.message ?: "Không cập nhật được.")
                render()
                return@call
            }
            XToast.ok(
                this,
                if (enabled) "Đã chia sẻ • ${hoursLabel(duration ?: 24)}" else "Đã tạm dừng chia sẻ với người này"
            )
            render()
            Repo.refresh(false)
            loadFriend()
        }
    }

    private fun removeFriend() {
        Repo.call({ Api.delete(Repo.serverUrl, "/friends/$linkId", Repo.token) }) { _, err ->
            if (isFinishing || isDestroyed) return@call
            if (err != null) {
                XToast.error(this, err.message ?: "Không xoá được bạn.")
                return@call
            }
            Repo.friends.removeAll { it.linkId == linkId }
            Repo.notifyChanged()
            XToast.ok(this, "Đã xoá bạn • chia sẻ đã bị thu hồi")
            finish()
        }
    }
}
