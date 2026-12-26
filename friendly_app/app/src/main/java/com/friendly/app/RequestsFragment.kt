package com.friendly.app

import android.os.Bundle
import android.view.View
import androidx.fragment.app.Fragment
import com.friendly.app.databinding.FragmentRequestsBinding
import com.friendly.app.databinding.ItemRequestBinding
import org.json.JSONObject

/** Trang Xác nhận: lời mời đến (Đồng ý / Từ chối) và lời mời đã gửi. */
class RequestsFragment : Fragment(R.layout.fragment_requests) {

    private var _b: FragmentRequestsBinding? = null
    private val b get() = _b!!
    private val repoListener: () -> Unit = { render() }

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        _b = FragmentRequestsBinding.bind(view)
        b.btnRefresh.setOnClickListener { it.haptic(); Repo.refresh(true) }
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

        val incoming = Repo.requests.incoming
        val outgoing = Repo.requests.outgoing

        bb.tvIncomingCount.text = "${incoming.size} lời mời"
        bb.llIncoming.removeAllViews()
        for (item in incoming) {
            val row = ItemRequestBinding.inflate(layoutInflater, bb.llIncoming, false)
            RequestBinder.bindIncoming(
                row, item,
                onAccept = { accept(it) },
                onDecline = { decline(it) }
            )
            bb.llIncoming.addView(row.root)
        }
        val noIncoming = incoming.isEmpty()
        bb.emptyIncoming.root.visibility = if (noIncoming) View.VISIBLE else View.GONE
        if (noIncoming) {
            bb.emptyIncoming.tvEmptyTitle.text = "Chưa có lời mời nào"
            bb.emptyIncoming.tvEmptySub.text =
                "Khi ai đó gửi lời mời kết nối, bạn sẽ thấy ở đây để đồng ý hoặc từ chối."
        }

        bb.tvOutgoingCount.text = "${outgoing.size} lời mời"
        bb.llOutgoing.removeAllViews()
        for (item in outgoing) {
            val row = ItemRequestBinding.inflate(layoutInflater, bb.llOutgoing, false)
            RequestBinder.bindOutgoing(row, item)
            bb.llOutgoing.addView(row.root)
        }
        bb.tvOutgoingEmpty.visibility = if (outgoing.isEmpty()) View.VISIBLE else View.GONE
    }

    private fun accept(item: RequestItem) {
        val ctx = requireContext()
        val defaultHours = Repo.me?.shareDurationHours ?: 24
        Dialogs.pickHours(
            ctx,
            "Đồng ý chia sẻ trong bao lâu?",
            "Cả hai sẽ thấy vị trí của nhau tới khi hết hạn. Bạn có thể tạm dừng bất cứ lúc nào.",
            defaultHours
        ) { hours ->
            val body = JSONObject().put("hours", hours)
            Repo.call({ Api.post(Repo.serverUrl, "/requests/${item.linkId}/accept", Repo.token, body) }) { _, err ->
                if (err != null) XToast.error(ctx, err.message ?: "Không đồng ý được.")
                else {
                    XToast.ok(ctx, "Đã đồng ý • chia sẻ trong ${hoursLabel(hours)}")
                    Repo.refresh(false)
                }
            }
        }
    }

    private fun decline(item: RequestItem) {
        val ctx = requireContext()
        Repo.call({ Api.post(Repo.serverUrl, "/requests/${item.linkId}/decline", Repo.token) }) { _, err ->
            if (err != null) XToast.error(ctx, err.message ?: "Không từ chối được.")
            else {
                XToast.ok(ctx, "Đã từ chối lời mời")
                Repo.refresh(false)
            }
        }
    }
}
