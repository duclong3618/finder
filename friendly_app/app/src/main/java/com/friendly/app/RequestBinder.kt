package com.friendly.app

import android.view.View
import com.friendly.app.databinding.ItemRequestBinding

/** Gán dữ liệu cho thẻ lời mời kết bạn (dùng ở mục Bạn bè và Xác nhận). */
object RequestBinder {

    fun bindOutgoing(b: ItemRequestBinding, item: RequestItem) {
        val name = item.user.displayName.ifBlank { item.user.username }
        b.avRequest.setData(name, item.user.tone, item.user.online)
        b.tvReqName.text = name
        b.tvReqSub.text = "@${item.user.username} • Đang chờ xác nhận"
        b.tvReqChip.visibility = View.VISIBLE
        b.llActions.visibility = View.GONE
        b.btnAccept.setOnClickListener(null)
        b.btnDecline.setOnClickListener(null)
    }

    fun bindIncoming(
        b: ItemRequestBinding,
        item: RequestItem,
        onAccept: (RequestItem) -> Unit,
        onDecline: (RequestItem) -> Unit
    ) {
        val name = item.user.displayName.ifBlank { item.user.username }
        b.avRequest.setData(name, item.user.tone, item.user.online)
        b.tvReqName.text = name
        b.tvReqSub.text = "@${item.user.username} muốn kết nối và chia sẻ vị trí"
        b.tvReqChip.visibility = View.GONE
        b.llActions.visibility = View.VISIBLE
        b.btnAccept.setOnClickListener { it.haptic(); onAccept(item) }
        b.btnDecline.setOnClickListener { it.haptic(); onDecline(item) }
    }
}
