package com.friendly.app

import android.graphics.drawable.BitmapDrawable
import android.os.Bundle
import android.view.View
import android.widget.TextView
import androidx.fragment.app.Fragment
import com.friendly.app.databinding.FragmentHomeBinding
import com.friendly.app.databinding.ItemNearbyBinding
import org.json.JSONObject
import org.osmdroid.tileprovider.tilesource.XYTileSource
import org.osmdroid.util.GeoPoint
import org.osmdroid.views.CustomZoomButtonsController
import org.osmdroid.views.MapView
import org.osmdroid.views.overlay.Marker
import kotlin.math.roundToInt

/** Trang Bản đồ: vị trí của tôi, bạn bè, tạm dừng toàn bộ, lối tắt bạn bè quanh đây. */
class HomeFragment : Fragment(R.layout.fragment_home) {

    private var _b: FragmentHomeBinding? = null
    private val b get() = _b!!
    private val repoListener: () -> Unit = { render() }

    private var mapView: MapView? = null
    private var centered = false
    private var pauseBusy = false
    private var markerSig = ""
    private var nearbySig = ""

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        _b = FragmentHomeBinding.bind(view)
        setupMap()

        b.btnRefresh.setOnClickListener { it.haptic(); Repo.refresh(true) }
        b.btnLocate.setOnClickListener { it.haptic(); centerOnMe(true) }
        b.btnGrant.setOnClickListener { it.haptic(); (activity as? MainActivity)?.requestLocationPermission() }
        b.swPause.setOnClickListener { it.haptic(); togglePause(b.swPause.isChecked) }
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
    }

    override fun onPause() {
        mapView?.onPause()
        super.onPause()
    }

    override fun onStop() {
        super.onStop()
        Repo.removeListener(repoListener)
    }

    override fun onDestroyView() {
        mapView?.onDetach()
        mapView = null
        _b = null
        super.onDestroyView()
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

    private fun render() {
        val bb = _b ?: return
        val ctx = requireContext()
        val me = Repo.me

        bb.swPause.setOnCheckedChangeListener(null)
        bb.swPause.isChecked = me?.sharePaused == true
        bb.avMe.setData(me?.displayName?.ifBlank { me.username } ?: "?", me?.tone ?: 0, me?.online == true)
        bb.tvMeName.text = me?.displayName?.ifBlank { me?.username } ?: "Friendly"
        bb.tvMeStatus.text = when {
            me == null -> "Đang tải hồ sơ…"
            me.sharePaused -> "Đã tạm dừng chia sẻ — không ai thấy vị trí của bạn"
            else -> "Đang chia sẻ • thời hạn mặc định ${hoursLabel(me.shareDurationHours)}"
        }
        bb.tvOffline.visibility = if (Repo.offline) View.VISIBLE else View.GONE

        val loc = Repo.myLocation ?: me?.location
        val hasPerm = (activity as? MainActivity)?.hasLocationPermission() ?: false
        bb.llPermCta.visibility = if (hasPerm) View.GONE else View.VISIBLE

        when {
            !hasPerm -> setChip(bb.tvLocChip, "Chưa có quyền vị trí", 2)
            loc != null -> {
                val acc = loc.accuracy?.let { " ±${it.roundToInt()} m" } ?: ""
                setChip(bb.tvLocChip, "Đang định vị$acc", 1)
            }
            else -> setChip(bb.tvLocChip, "Đang tìm vị trí…", 0)
        }

        bb.tvSyncChip.text = when {
            Repo.lastSyncAt == 0L -> if (Repo.loading) "Đang đồng bộ…" else "Chưa đồng bộ"
            else -> "Đồng bộ ${ageText(((System.currentTimeMillis() - Repo.lastSyncAt) / 1000).toInt())}"
        }

        syncMarkers(loc)
        renderNearby(loc)
    }

    private fun setChip(tv: TextView, text: String, style: Int) {
        tv.text = text
        tv.setBackgroundResource(
            when (style) {
                1 -> R.drawable.bg_chip_mint
                2 -> R.drawable.bg_chip_amber
                else -> R.drawable.bg_chip
            }
        )
        tv.setTextColor(
            requireContext().color(
                when (style) {
                    1 -> R.color.mint
                    2 -> R.color.amber
                    else -> R.color.muted
                }
            )
        )
    }

    private fun visibleFriends(): List<Friend> =
        Repo.friends.filter { it.sharing.theyShare && it.location != null }

    private fun syncMarkers(myLoc: Loc?) {
        val map = mapView ?: return
        val visible = visibleFriends()
        val sig = buildString {
            append(myLoc?.lat).append(',').append(myLoc?.lng).append(';')
            append(Repo.me?.displayName).append(';')
            for (f in visible) {
                append(f.linkId).append(':').append(f.location?.lat).append(',').append(f.location?.lng)
                    .append(f.user.tone).append(f.user.displayName).append(';')
            }
        }
        if (sig == markerSig) return
        markerSig = sig

        val ctx = requireContext()
        val density = resources.displayMetrics.density
        val size = (58 * density).toInt()
        (map.overlays as MutableList<*>).removeAll { it is Marker }

        if (myLoc != null) {
            val me = Repo.me
            val marker = Marker(map).apply {
                position = GeoPoint(myLoc.lat, myLoc.lng)
                icon = BitmapDrawable(resources, AvatarArt.markerBitmap(ctx, me?.displayName ?: "Tôi", me?.tone ?: 1, true, size))
                setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                title = "Vị trí của tôi"
            }
            map.overlays.add(marker)
        }
        for (f in visible) {
            val fl = f.location ?: continue
            val name = f.user.displayName.ifBlank { f.user.username }
            val marker = Marker(map).apply {
                position = GeoPoint(fl.lat, fl.lng)
                icon = BitmapDrawable(resources, AvatarArt.markerBitmap(ctx, name, f.user.tone, false, size))
                setAnchor(Marker.ANCHOR_CENTER, Marker.ANCHOR_BOTTOM)
                title = name
                relatedObject = f.linkId
            }
            marker.setOnMarkerClickListener { m, _ ->
                (m.relatedObject as? Int)?.let { FriendDetailActivity.start(requireContext(), it) }
                true
            }
            map.overlays.add(marker)
        }
        map.invalidate()

        if (!centered && myLoc != null) {
            centered = true
            map.controller.setZoom(15.5)
            map.controller.setCenter(GeoPoint(myLoc.lat, myLoc.lng))
        }
    }

    private fun renderNearby(myLoc: Loc?) {
        val bb = _b ?: return
        val visible = visibleFriends()
        val sig = buildString {
            append(myLoc?.lat).append(',').append(myLoc?.lng).append(';')
            for (f in visible) {
                append(f.linkId).append(':').append(f.location?.lat).append(',').append(f.location?.lng)
                    .append(f.location?.ageSeconds?.div(30)).append(f.location?.stale).append(f.user.online).append(';')
            }
        }
        if (sig == nearbySig) return
        nearbySig = sig

        val ctx = requireContext()
        bb.llNearby.removeAllViews()
        bb.tvNearbyCount.text = "${visible.size} bạn"
        bb.hsNearby.visibility = if (visible.isEmpty()) View.GONE else View.VISIBLE
        bb.tvNearbyEmpty.visibility = if (visible.isEmpty()) View.VISIBLE else View.GONE

        for (f in visible) {
            val loc = f.location ?: continue
            val name = f.user.displayName.ifBlank { f.user.username }
            val item = ItemNearbyBinding.inflate(layoutInflater, bb.llNearby, false)
            item.avNear.setData(name, f.user.tone, f.user.online)
            item.tvNearName.text = name
            item.tvNearDist.text = if (myLoc != null) {
                distanceText(haversine(myLoc.lat, myLoc.lng, loc.lat, loc.lng))
            } else "—"
            item.tvNearStatus.text = if (loc.stale) "Dữ liệu cũ • ${ageText(loc.ageSeconds)}"
            else "Cập nhật ${ageText(loc.ageSeconds)}"
            item.tvNearStatus.setTextColor(ctx.color(if (loc.stale) R.color.amber else R.color.muted))
            item.root.setOnClickListener {
                it.haptic()
                FriendDetailActivity.start(ctx, f.linkId)
            }
            bb.llNearby.addView(item.root)
        }
    }

    private fun centerOnMe(animate: Boolean) {
        val loc = Repo.myLocation ?: Repo.me?.location
        if (loc == null) {
            XToast.error(requireContext(), "Chưa có vị trí của bạn. Hãy cấp quyền vị trí và thử lại.")
            return
        }
        val map = mapView ?: return
        centered = true
        val point = GeoPoint(loc.lat, loc.lng)
        if (animate) {
            map.controller.animateTo(point, 16.0, 600L)
        } else {
            map.controller.setZoom(15.5)
            map.controller.setCenter(point)
        }
        map.invalidate()
    }

    private fun togglePause(paused: Boolean) {
        if (pauseBusy) return
        pauseBusy = true
        b.swPause.isEnabled = false
        val body = JSONObject().put("share_paused", paused)
        Repo.call({ Api.patch(Repo.serverUrl, "/me", Repo.token, body) }) { res, err ->
            pauseBusy = false
            if (_b == null || !isAdded) return@call
            b.swPause.isEnabled = true
            if (err != null || res == null) {
                XToast.error(requireContext(), err?.message ?: "Không cập nhật được.")
                render()
                return@call
            }
            Repo.me = parseMe(res)
            Repo.notifyChanged()
            XToast.ok(
                requireContext(),
                if (paused) "Đã tạm dừng chia sẻ toàn bộ" else "Đã bật lại chia sẻ vị trí"
            )
            if (!paused) Repo.republishLocation()
        }
    }
}
