package com.friendly.app

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.fragment.app.Fragment
import com.friendly.app.databinding.FragmentInviteBinding
import kotlin.math.max

/** Trang Mời: mã 6 số + QR + chia sẻ + tạo mã mới. */
class InviteFragment : Fragment(R.layout.fragment_invite) {

    private var _b: FragmentInviteBinding? = null
    private val b get() = _b!!
    private val repoListener: () -> Unit = { render() }
    private var inviteError: String? = null
    private var renderedCode: String? = null

    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        _b = FragmentInviteBinding.bind(view)

        b.btnRefresh.setOnClickListener { it.haptic(); loadInvite(force = true) }
        b.btnRetryInvite.setOnClickListener { it.haptic(); loadInvite(force = true) }
        b.btnCopy.setOnClickListener {
            it.haptic()
            val inv = Repo.invite ?: return@setOnClickListener
            requireContext().copyText("Friendly invite", inv.code)
            XToast.ok(requireContext(), "Đã sao chép mã mời ${inv.code}")
        }
        b.btnShareText.setOnClickListener {
            it.haptic()
            val inv = Repo.invite ?: return@setOnClickListener
            val text = "Kết nối chia sẻ vị trí với mình trên Friendly bằng mã mời ${inv.code}.\n${inv.qrPayload}"
            runCatching {
                startActivity(
                    Intent.createChooser(
                        Intent(Intent.ACTION_SEND).apply {
                            type = "text/plain"
                            putExtra(Intent.EXTRA_TEXT, text)
                        },
                        "Chia sẻ mã mời"
                    )
                )
            }
        }
        b.btnRegenerate.setOnClickListener {
            it.haptic()
            Dialogs.confirm(
                requireContext(),
                "Tạo mã mời mới?",
                "Mã mời cũ sẽ hết hiệu lực ngay lập tức.",
                confirmLabel = "Tạo mã mới"
            ) {
                val ctx = requireContext().applicationContext
                renderedCode = null
                Repo.regenerateInvite { err ->
                    if (err != null) XToast.error(ctx, err.message ?: "Không tạo được mã mới.")
                    else XToast.ok(ctx, "Đã tạo mã mời mới")
                    if (_b != null) render()
                }
            }
        }
        render()
    }

    override fun onStart() {
        super.onStart()
        Repo.addListener(repoListener)
        render()
        loadInvite(force = false)
    }

    override fun onStop() {
        super.onStop()
        Repo.removeListener(repoListener)
    }

    override fun onDestroyView() {
        _b = null
        super.onDestroyView()
    }

    private fun loadInvite(force: Boolean) {
        if (force) renderedCode = null
        Repo.loadInvite(force = force) { err ->
            inviteError = err?.message
            render()
        }
    }

    private fun render() {
        val bb = _b ?: return
        val ctx = requireContext()
        val inv = Repo.invite
        val loading = inv == null && (Repo.inviteLoading || inviteError == null)
        val failed = inv == null && !loading && inviteError != null

        bb.llInviteSkeleton.visibility = if (loading) View.VISIBLE else View.GONE
        bb.llInviteContent.visibility = if (inv != null) View.VISIBLE else View.GONE
        bb.llInviteError.visibility = if (failed) View.VISIBLE else View.GONE
        if (failed) bb.tvInviteError.text = inviteError ?: "Không tải được mã mời."

        if (inv == null) return

        bb.tvCode.text = inv.code.chunked(1).joinToString(" ")
        val expiresAt = parseIso(inv.expiresAt)
        bb.tvInviteExpiry.text = if (expiresAt != null) {
            val left = max(0, ((expiresAt - System.currentTimeMillis()) / 1000).toInt())
            "Hết hạn ${leftText(left)}"
        } else "Mã có hiệu lực 24 giờ"

        if (renderedCode != inv.code + inv.qrPayload) {
            renderedCode = inv.code + inv.qrPayload
            val qr = renderQr(inv.qrPayload, 640)
            if (qr != null) {
                bb.ivQr.setImageBitmap(qr)
            } else {
                bb.ivQr.setImageDrawable(null)
            }
        }
        bb.btnCopy.isEnabled = true
        bb.btnRegenerate.isEnabled = true
        val unused = ctx
    }
}
