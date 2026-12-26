package com.friendly.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View

/** Bottom navigation hiện đại: thanh kính nổi, mục đang chọn có pill gradient mint. */
class BottomNavView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    private val tabs = listOf(
        "Bản đồ" to XIcon.MAP,
        "Bạn bè" to XIcon.USERS,
        "Mời" to XIcon.QR,
        "Xác nhận" to XIcon.SHIELD,
        "Cài đặt" to XIcon.SETTINGS
    )

    var onSelect: ((Int) -> Unit)? = null
    var active: Int = 0
        set(value) {
            if (field != value) {
                field = value
                invalidate()
            }
        }
    var badgeOnRequests: Boolean = false
        set(value) {
            if (field != value) {
                field = value
                invalidate()
            }
        }

    private var pressedIndex = -1
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val border = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val pill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val shadow = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x66000000 }
    private val textPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        textAlign = Paint.Align.CENTER
        typeface = Typeface.create("sans-serif", Typeface.BOLD)
    }
    private val rect = RectF()

    init {
        setWillNotDraw(false)
        isClickable = true
        contentDescription = "Thanh điều hướng"
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val r = context.dp(28f)
        val bottom = h - context.dp(3f)

        // Bóng mềm kiểu neo-brutalist
        rect.set(0f, context.dp(3f), w, h)
        canvas.drawRoundRect(rect, r, r, shadow)

        fill.shader = LinearGradient(
            0f, 0f, 0f, bottom,
            intArrayOf(0x2E94A3FF, 0x220A1030),
            floatArrayOf(0f, 1f), Shader.TileMode.CLAMP
        )
        rect.set(0f, 0f, w, bottom)
        canvas.drawRoundRect(rect, r, r, fill)

        border.strokeWidth = context.dp(1.2f)
        border.shader = LinearGradient(
            0f, 0f, w, bottom,
            intArrayOf(0x66BEC8FF, 0x30BEC8FF, 0x55B9A7FF),
            floatArrayOf(0f, 0.5f, 1f), Shader.TileMode.CLAMP
        )
        canvas.drawRoundRect(rect, r, r, border)

        val cell = w / tabs.size
        val pillTop = context.dp(7f)
        val pillBottom = bottom - context.dp(7f)
        for (i in tabs.indices) {
            val cx = cell * i + cell / 2f
            val isActive = i == active
            val iconColor = if (isActive) context.color(R.color.ink) else context.color(R.color.muted)
            val labelColor = if (isActive) context.color(R.color.ink) else context.color(R.color.faint)

            if (isActive) {
                rect.set(cx - cell / 2f + context.dp(7f), pillTop, cx + cell / 2f - context.dp(7f), pillBottom)
                pill.shader = LinearGradient(
                    rect.left, rect.top, rect.right, rect.bottom,
                    context.color(R.color.mint), 0xFF7FE5FF.toInt(), Shader.TileMode.CLAMP
                )
                canvas.drawRoundRect(rect, rect.height() / 2f, rect.height() / 2f, pill)
            }

            val iconSize = context.dp(20f)
            val iconTop = pillTop + context.dp(9f)
            IconRenderer.draw(canvas, tabs[i].second, iconColor, context.dp(1.8f), cx - iconSize / 2f, iconTop, iconSize)

            textPaint.textSize = context.sp(10.5f)
            textPaint.color = labelColor
            val labelY = iconTop + iconSize + context.dp(12f)
            canvas.drawText(tabs[i].first, cx, labelY, textPaint)

            if (i == 3 && badgeOnRequests) {
                val bx = cx + context.dp(11f)
                val by = iconTop + context.dp(2f)
                val dot = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = context.color(R.color.rose) }
                canvas.drawCircle(bx, by, context.dp(4.5f), dot)
                dot.color = context.color(R.color.bg_0)
                canvas.drawCircle(bx, by, context.dp(1.6f), dot)
            }
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val idx = ((event.x / width) * tabs.size).toInt().coerceIn(0, tabs.size - 1)
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                pressedIndex = idx
                return true
            }
            MotionEvent.ACTION_UP -> {
                val p = pressedIndex
                pressedIndex = -1
                if (p == idx) {
                    performClick()
                    haptic()
                    onSelect?.invoke(idx)
                }
                return true
            }
            MotionEvent.ACTION_CANCEL -> pressedIndex = -1
        }
        return super.onTouchEvent(event)
    }

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }
}
