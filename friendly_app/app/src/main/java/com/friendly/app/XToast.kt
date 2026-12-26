package com.friendly.app

import android.content.Context
import android.view.LayoutInflater
import android.view.ViewGroup
import android.widget.Toast

/** Toast thông báo theo design system (nền tối, viền sáng, icon màu). */
object XToast {
    fun ok(ctx: Context, message: String) = show(ctx, message, false)
    fun error(ctx: Context, message: String) = show(ctx, message, true)

    private fun show(ctx: Context, message: String, error: Boolean) {
        runCatching {
            val appCtx = ctx.applicationContext
            val view = LayoutInflater.from(appCtx).inflate(R.layout.view_toast, null)
            val tv = view.findViewById<android.widget.TextView>(R.id.tvToast)
            val icon = view.findViewById<IconView>(R.id.ivToast)
            tv.text = message
            icon.setIcon(if (error) XIcon.ALERT else XIcon.CHECK)
            icon.setIconTint(appCtx.color(if (error) R.color.amber else R.color.mint))
            val pad = appCtx.dp(14f).toInt()
            view.setPadding(pad, pad * 3 / 4, pad, pad * 3 / 4)
            if (view.layoutParams == null) {
                view.layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.WRAP_CONTENT,
                    ViewGroup.LayoutParams.WRAP_CONTENT
                )
            }
            Toast(appCtx).apply {
                duration = Toast.LENGTH_SHORT
                this.view = view
                show()
            }
        } ?: runCatching {
            Toast.makeText(ctx.applicationContext, message, Toast.LENGTH_SHORT).show()
        }
    }
}
