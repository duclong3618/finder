package com.friendly.app

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import com.friendly.app.databinding.FragmentFriendsBinding
import com.friendly.app.databinding.ItemFriendBinding
import com.friendly.app.databinding.ItemRequestBinding
import org.json.JSONObject
import kotlin.math.roundToInt

/** Trang Bạn bè: thêm bằng mã mời / QR, lời mời đã gửi, danh sách bạn bè. */
class FriendsFragment : Fragment(R.layout.fragment_friends) {

    private var _b: FragmentFriendsBinding? = null
    private val b get() = _b!!
    private val repoListener: () -> Unit = { render() }
    private var sending = false

    private val qrLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val code = result.data?.getStringExtra(QrScanActivity.EXTRA_CODE)
        if (!code.isNullOrBlank() && _b != null) {
            b.etCode.setText(code)
            b.etCode.setSelection(b.etCode.text.length)
            XToast.ok(requireContext(), "Đã đọc mã mời $code")
        }
    }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        _b = FragmentFriendsBinding.bind(view)

        b.btnRefresh.setOnClickListener { it.haptic(); Repo.refresh(true) }
        b.btnSendRequest.setOnClickListener { it.haptic(); sendRequest() }
        b.btnScanQr.setOnClickListener {
            it.haptic()
            qrLauncher.launch(Intent(requireContext(), QrScanActivity::class.java))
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
        Repo.refresh(false)
    }

    override fun onStop() {
        super.onStop()
        Repo.removeListener(repoListener)
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }

    private fun render() {
        val bb = _b ?: return
        val ctx = requireContext()

        bb.tvOffline.visibility = if (Repo.offline) View.VISIBLE else View.GONE

        val firstLoading = Repo.loading && Repo.me == null && Repo.friends.isEmpty()
        bb.llSkeleton.visibility = if (firstLoading) View.VISIBLE else View.GONE

        // Lời mời đã gửi
        val outgoing = Repo.requests.outgoing
        bb.llOutgoingSection.visibility = if (outgoing.isEmpty()) View.GONE else View.VISIBLE
        bb.llOutgoing.removeAllViews()
        for (item in outgoing) {
            val row = ItemRequestBinding.inflate(layoutInflater, bb.llOutgoing, false)
            RequestBinder.bindOutgoing(row, item)
            bb.llOutgoing.addView(row.root)
        }

        // Bạn bè
        bb.llFriendsHeader.visibility = if (firstLoading) View.GONE else View.VISIBLE
        bb.tvFriendCount.text = "${Repo.friends.size} người"
        bb.llFriends.removeAllViews()
        val meLoc = Repo.myLocation ?: Repo.me?.location

        for (f in Repo.friends) {
            val name = f.user.displayName.ifBlank { f.user.username }
            val item = ItemFriendBinding.inflate(layoutInflater, bb.llFriends, false)
            item.avFriend.setData(name, f.user.tone, f.user.online)
            item.tvName.text = name
            item.tvSub.text = when {
                f.location != null && f.sharing.theyShare -> {
                    val acc = f.location.accuracy?.let { " • ±${it.roundToInt()} m" } ?: ""
                    "Cập nhật ${ageText(f.location.ageSeconds)}$acc"
                }
                f.sharing.expired -> "Chia sẻ đã hết hạn"
                !f.sharing.theirShareEnabled -> "Người này đã tạm dừng chia sẻ"
                !f.sharing.theyShare -> "Chưa chia sẻ vị trí cho bạn"
                else -> "Chưa có vị trí"
            }

            val loc = f.location
            if (loc != null && f.sharing.theyShare) {
                item.tvDistance.visibility = View.VISIBLE
                item.tvDistance.text = if (meLoc != null) {
                    distanceText(haversine(meLoc.lat, meLoc.lng, loc.lat, loc.lng))
                } else "Có vị trí"
                item.tvStale.visibility = if (loc.stale) View.VISIBLE else View.GONE
            } else {
                item.tvDistance.visibility = View.GONE
                item.tvStale.visibility = View.GONE
            }

            item.tvExpiry.text = when {
                f.sharing.expired -> "Đã hết hạn"
                f.sharing.secondsLeft > 0 -> leftText(f.sharing.secondsLeft)
                else -> "—"
            }
            item.tvExpiry.setTextColor(ctx.color(if (f.sharing.expired) R.color.rose else R.color.muted))
            item.tvExpiry.setBackgroundResource(
                if (f.sharing.expired) R.drawable.bg_chip_rose else R.drawable.bg_chip
            )

            item.root.setOnClickListener {
                it.haptic()
                FriendDetailActivity.start(ctx, f.linkId)
            }
            bb.llFriends.addView(item.root)
        }

        val showEmpty = !firstLoading && Repo.friends.isEmpty()
        bb.emptyFriends.root.visibility = if (showEmpty) View.VISIBLE else View.GONE
        if (showEmpty) {
            bb.emptyFriends.tvEmptyTitle.text = "Chưa có bạn bè"
            bb.emptyFriends.tvEmptySub.text =
                "Chia sẻ mã mời của bạn hoặc nhập mã của bạn bè để bắt đầu."
        }
    }

    private fun sendRequest() {
        if (sending) return
        val ctx = requireContext()
        val code = b.etCode.text.toString().filter { it.isDigit() }
        if (code.length != 6) {
            XToast.error(ctx, "Mã mời phải gồm 6 chữ số.")
            b.etCode.requestFocus()
            return
        }
        sending = true
        b.btnSendRequest.isEnabled = false
        val body = JSONObject().put("code", code)
        Repo.call({ Api.post(Repo.serverUrl, "/requests", Repo.token, body) }) { res, err ->
            sending = false
            if (_b == null || !isAdded) return@call
            b.btnSendRequest.isEnabled = true
            if (err != null || res == null) {
                XToast.error(ctx, err?.message ?: "Không gửi được lời mời.")
                return@call
            }
            b.etCode.setText("")
            if (res.optString("status") == "accepted") {
                XToast.ok(ctx, "Hai bạn đã đồng ý chia sẻ vị trí!")
            } else {
                XToast.ok(ctx, "Đã gửi lời mời, chờ đối phương đồng ý")
            }
            Repo.refresh(false)
        }
    }
}
