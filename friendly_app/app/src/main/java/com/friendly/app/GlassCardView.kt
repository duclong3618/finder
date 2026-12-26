package com.friendly.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.ViewOutlineProvider
import android.widget.LinearLayout

/** Thẻ kính dùng chung: nền gradient mờ, viền sáng mảnh, bóng mềm, bo góc theo token. */
class GlassCardView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : LinearLayout(context, attrs) {

    private var radius = context.dp(22f)
    private var clipChildrenToCard = false
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val border = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val highlight = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = 0x22FFFFFF
    }
    private val rect = RectF()

    init {
        orientation = VERTICAL
        setWillNotDraw(false)
        val a = context.obtainStyledAttributes(attrs, R.styleable.GlassCardView)
        radius = a.getDimension(R.styleable.GlassCardView_gcRadius, radius)
        clipChildrenToCard = a.getBoolean(R.styleable.GlassCardView_gcClip, false)
        a.recycle()

        outlineProvider = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                outline.setRoundRect(0, 0, view.width, view.height, radius)
            }
        }
        if (clipChildrenToCard) clipToOutline = true
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        fill.shader = LinearGradient(
            0f, 0f, w, h,
            intArrayOf(0x2694A3FF, 0x1294A3FF, 0x0A94A3FF),
            floatArrayOf(0f, 0.5f, 1f),
            Shader.TileMode.CLAMP
        )
        canvas.drawRoundRect(0f, 0f, w, h, radius, radius, fill)

        val stroke = context.dp(1f)
        border.strokeWidth = stroke
        border.shader = LinearGradient(
            0f, 0f, w, h,
            intArrayOf(0x70BEC8FF.toInt(), 0x38BEC8FF, 0x48B9A7FF),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP
        )
        rect.set(stroke / 2f, stroke / 2f, w - stroke / 2f, h - stroke / 2f)
        canvas.drawRoundRect(rect, radius - stroke / 2f, radius - stroke / 2f, border)

        // Điểm sáng mảnh ở cạnh trên
        highlight.strokeWidth = context.dp(1f)
        val inset = context.dp(16f)
        canvas.drawLine(inset, stroke * 1.5f, minOf(w - inset, inset + context.dp(70f)), stroke * 1.5f, highlight)

        super.onDraw(canvas)
    }
}
