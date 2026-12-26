package com.friendly.app

import android.os.Bundle
import android.view.View
import android.widget.TextView
import androidx.fragment.app.Fragment
import com.friendly.app.databinding.FragmentSettingsBinding
import org.json.JSONObject

/** Trang Cài đặt: hồ sơ, tạm dừng toàn bộ, thời hạn mặc định, mật khẩu, đăng xuất. */
class SettingsFragment : Fragment(R.layout.fragment_settings) {

    private var _b: FragmentSettingsBinding? = null
    private val b get() = _b!!
    private val repoListener: () -> Unit = { render() }
    private var busy = false

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        _b = FragmentSettingsBinding.bind(view)

        b.btnSaveName.setOnClickListener { it.haptic(); saveName() }
        b.swPauseAll.setOnClickListener { it.haptic(); togglePause(b.swPauseAll.isChecked) }
        b.btnDuration.setOnClickListener {
            it.haptic()
            val selected = Repo.me?.shareDurationHours ?: 24
            Dialogs.pickHours(
                requireContext(),
                "Thời hạn chia sẻ mặc định",
                "Dùng khi bạn đồng ý lời mời hoặc bật lại chia sẻ.",
                selected
            ) { hours ->
                patchMe(JSONObject().put("share_duration_hours", hours), "Đã đặt thời hạn ${hoursLabel(hours)}")
            }
        }
        b.btnChangePassword.setOnClickListener {
            it.haptic()
            Dialogs.changePassword(requireContext()) { current, newPw ->
                val ctx = requireContext().applicationContext
                val body = JSONObject().put("current_password", current).put("new_password", newPw)
                Repo.call({ Api.post(Repo.serverUrl, "/auth/change-password", Repo.token, body) }) { res, err ->
                    if (err != null) {
                        XToast.error(ctx, err.message ?: "Không đổi được mật khẩu.")
                    } else {
                        Repo.updateToken(res?.optString("token") ?: "")
                        XToast.ok(ctx, "Đã đổi mật khẩu • các thiết bị khác đã đăng xuất")
                    }
                }
            }
        }
        b.btnLogoutAll.setOnClickListener {
            it.haptic()
            Dialogs.confirm(
                requireContext(),
                "Đăng xuất mọi thiết bị?",
                "Tất cả phiên đăng nhập của tài khoản này sẽ bị thu hồi.",
                confirmLabel = "Đăng xuất tất cả",
                danger = true
            ) {
                val ctx = requireContext().applicationContext
                Repo.call({ Api.post(Repo.serverUrl, "/auth/logout-all", Repo.token) }) { _, _ ->
                    XToast.ok(ctx, "Đã đăng xuất mọi thiết bị")
                    Repo.logoutLocal()
                }
            }
        }
        b.btnLogout.setOnClickListener {
            it.haptic()
            Dialogs.confirm(
                requireContext(),
                "Đăng xuất?",
                "Bạn sẽ cần đăng nhập lại để chia sẻ vị trí.",
                confirmLabel = "Đăng xuất",
                danger = true
            ) {
                val ctx = requireContext().applicationContext
                Repo.call({ Api.post(Repo.serverUrl, "/auth/logout", Repo.token) }) { _, _ ->
                    XToast.ok(ctx, "Đã đăng xuất")
                    Repo.logoutLocal()
                }
            }
        }
        render()
    }

    override fun onStart() {
        super.onStart()
        Repo.addListener(repoListener)
        render()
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
        val me = Repo.me ?: return
        val ctx = requireContext()

        val name = me.displayName.ifBlank { me.username }
        bb.avProfile.setData(name, me.tone, me.online)
        bb.tvProfileName.text = name
        bb.tvProfileUsername.text = "@${me.username}"
        bb.tvProfileOnline.text = if (me.online) "Đang hoạt động" else lastSeenText(me.asUser())
        setChip(bb.tvProfileOnline, me.online)

        if (!bb.etDisplayName.hasFocus() || bb.etDisplayName.text.isBlank()) {
            bb.etDisplayName.setText(me.displayName.ifBlank { me.username })
        }

        bb.swPauseAll.setOnCheckedChangeListener(null)
        bb.swPauseAll.isChecked = me.sharePaused
        bb.tvPauseSub.text = if (me.sharePaused) {
            "Không ai thấy vị trí của bạn"
        } else {
            "Bạn đang chia sẻ theo thời hạn đã chọn"
        }
        bb.tvDurationValue.text = hoursLabel(me.shareDurationHours)
        bb.tvServer.text = "Máy chủ: ${Repo.serverUrl}"
        bb.tvVersion.text = getString(R.string.app_version)
        val unused = ctx
    }

    private fun setChip(tv: TextView, online: Boolean) {
        tv.setBackgroundResource(if (online) R.drawable.bg_chip_mint else R.drawable.bg_chip)
        tv.setTextColor(requireContext().color(if (online) R.color.mint else R.color.muted))
    }

    private fun saveName() {
        if (busy) return
        val name = b.etDisplayName.text.toString().trim()
        if (name.isEmpty()) {
            XToast.error(requireContext(), "Tên hiển thị không được để trống.")
            return
        }
        patchMe(JSONObject().put("display_name", name), "Đã lưu tên hiển thị")
    }

    private fun togglePause(paused: Boolean) {
        if (busy) return
        patchMe(JSONObject().put("share_paused", paused), if (paused) "Đã tạm dừng chia sẻ toàn bộ" else "Đã bật lại chia sẻ vị trí") {
            if (!paused) Repo.republishLocation()
        }
    }

    private fun patchMe(body: JSONObject, successMessage: String, after: (() -> Unit)? = null) {
        if (busy) {
            render()
            return
        }
        busy = true
        val ctx = requireContext().applicationContext
        Repo.call({ Api.patch(Repo.serverUrl, "/me", Repo.token, body) }) { res, err ->
            busy = false
            if (err != null || res == null) {
                XToast.error(ctx, err?.message ?: "Không cập nhật được.")
            } else {
                Repo.me = parseMe(res)
                Repo.notifyChanged()
                XToast.ok(ctx, successMessage)
                after?.invoke()
            }
            if (_b != null) render()
        }
    }
}
