package com.friendly.app

import android.content.Context
import android.view.LayoutInflater
import android.view.View
import com.google.android.material.bottomsheet.BottomSheetDialog
import com.friendly.app.databinding.DialogChangePasswordBinding
import com.friendly.app.databinding.DialogConfirmBinding
import com.friendly.app.databinding.DialogHoursBinding

/** Hộp thoại dạng bottom sheet: xác nhận, chọn thời hạn, đổi mật khẩu. */
object Dialogs {

    fun confirm(
        ctx: Context,
        title: String,
        message: String,
        confirmLabel: String = "Đồng ý",
        danger: Boolean = false,
        onConfirm: () -> Unit
    ) {
        val dialog = BottomSheetDialog(ctx, R.style.Friendly_BottomSheetDialog)
        val b = DialogConfirmBinding.inflate(LayoutInflater.from(ctx))
        b.tvTitle.text = title
        b.tvMessage.text = message
        b.btnConfirm.text = confirmLabel
        if (danger) {
            b.btnConfirm.setBackgroundResource(R.drawable.btn_danger)
            b.btnConfirm.setTextColor(ctx.color(R.color.danger_text))
        }
        b.btnConfirm.setOnClickListener {
            dialog.dismiss()
            onConfirm()
        }
        b.btnCancel.setOnClickListener { dialog.dismiss() }
        dialog.setContentView(b.root)
        dialog.show()
    }

    fun pickHours(
        ctx: Context,
        title: String,
        subtitle: String,
        selected: Int,
        onPick: (Int) -> Unit
    ) {
        val dialog = BottomSheetDialog(ctx, R.style.Friendly_BottomSheetDialog)
        val b = DialogHoursBinding.inflate(LayoutInflater.from(ctx))
        b.tvTitle.text = title
        b.tvSubtitle.text = subtitle

        val selectedIndex = HOUR_OPTIONS.indexOf(selected).let { if (it < 0) 2 else it }
        b.slider.stopCount = HOUR_OPTIONS.size
        b.slider.index = selectedIndex
        b.tvSliderValue.text = hoursLabel(HOUR_OPTIONS[selectedIndex])
        b.slider.onChange = { i ->
            b.tvSliderValue.text = hoursLabel(HOUR_OPTIONS[i])
        }

        b.btnConfirm.setOnClickListener {
            it.haptic()
            val hours = HOUR_OPTIONS[b.slider.index]
            dialog.dismiss()
            onPick(hours)
        }
        b.btnCancel.setOnClickListener { dialog.dismiss() }
        dialog.setContentView(b.root)
        dialog.show()
    }

    fun changePassword(ctx: Context, onSubmit: (current: String, newPassword: String) -> Unit) {
        val dialog = BottomSheetDialog(ctx, R.style.Friendly_BottomSheetDialog)
        val b = DialogChangePasswordBinding.inflate(LayoutInflater.from(ctx))
        fun submit() {
            val current = b.etCurrent.text.toString()
            val newPw = b.etNew.text.toString()
            val confirmPw = b.etConfirm.text.toString()
            val error = when {
                current.isEmpty() -> "Nhập mật khẩu hiện tại."
                newPw.length < 6 -> "Mật khẩu mới cần ít nhất 6 ký tự."
                newPw != confirmPw -> "Mật khẩu xác nhận chưa khớp."
                else -> null
            }
            if (error != null) {
                b.tvError.text = error
                b.tvError.visibility = View.VISIBLE
                return
            }
            dialog.dismiss()
            onSubmit(current, newPw)
        }
        b.btnSave.setOnClickListener { submit() }
        b.btnCancel.setOnClickListener { dialog.dismiss() }
        dialog.setContentView(b.root)
        dialog.show()
    }
}
