package com.friendly.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import kotlin.math.min

/** Minh họa nhỏ cho trạng thái trống: hành tinh có quỹ đạo. */
class EmptyIllustrationView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    private val p = Paint(Paint.ANTI_ALIAS_FLAG)
    private val orbit = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }

    override fun onDraw(canvas: Canvas) {
        val size = min(width, height).toFloat()
        if (size <= 0f) return
        val cx = width / 2f
        val cy = height / 2f
        val r = size * 0.16f

        // Quầng sáng
        p.shader = RadialGradient(
            cx, cy, r * 2.6f,
            intArrayOf(0x557C5CFF, 0x007C5CFF),
            floatArrayOf(0.2f, 1f), Shader.TileMode.CLAMP
        )
        canvas.drawCircle(cx, cy, r * 2.6f, p)

        // Quỹ đạo
        orbit.strokeWidth = context.dp(1.2f)
        orbit.color = 0x4DB9A7FF
        canvas.drawCircle(cx, cy, r * 1.75f, orbit)
        orbit.color = 0x338EF0C0
        canvas.drawCircle(cx, cy, r * 2.35f, orbit)

        // Hành tinh
        p.shader = LinearGradient(
            cx - r, cy - r, cx + r, cy + r,
            context.color(R.color.lavender), context.color(R.color.sky), Shader.TileMode.CLAMP
        )
        canvas.drawCircle(cx, cy, r, p)

        // Vệ tinh nhỏ
        val sat = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.color(R.color.mint) }
        canvas.drawCircle(cx + r * 1.75f, cy, r * 0.2f, sat)
        sat.color = context.color(R.color.peach)
        canvas.drawCircle(cx - r * 2.35f * 0.7f, cy - r * 2.35f * 0.7f, r * 0.14f, sat)

        // Sao lấp lánh
        val star = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0xCC7CD6FF.toInt() }
        canvas.drawCircle(cx - r * 1.5f, cy - r * 1.5f, context.dp(1.6f), star)
        canvas.drawCircle(cx + r * 1.2f, cy - r * 1.9f, context.dp(1.2f), star)
        canvas.drawCircle(cx + r * 2.0f, cy + r * 1.3f, context.dp(1.4f), star)
    }
}
