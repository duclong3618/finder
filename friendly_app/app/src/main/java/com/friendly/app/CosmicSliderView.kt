package com.friendly.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.util.AttributeSet
import android.view.MotionEvent
import android.view.View
import java.util.Random

/**
 * Thanh trượt cosmic: rãnh gradient xanh → tím, sao lấp lánh, nút trắng bo góc.
 * Dùng cho việc chọn thời hạn chia sẻ (5 mốc: 1 giờ … 7 ngày).
 */
class CosmicSliderView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    var stopCount: Int = 5
        set(value) {
            field = value.coerceAtLeast(2)
            index = index.coerceIn(0, field - 1)
            invalidate()
        }

    var index: Int = 2
        set(value) {
            val v = value.coerceIn(0, stopCount - 1)
            if (field != v) {
                field = v
                invalidate()
            }
        }

    var onChange: ((Int) -> Unit)? = null

    private val frame = Paint(Paint.ANTI_ALIAS_FLAG)
    private val frameStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    private val track = Paint(Paint.ANTI_ALIAS_FLAG)
    private val starPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val knobShadow = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x66000000 }
    private val knob = Paint(Paint.ANTI_ALIAS_FLAG)
    private val knobStroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = 0x33FFFFFF
    }
    private val trackPath = Path()
    private val trackRect = RectF()
    private val knobRect = RectF()
    private val stars = ArrayList<FloatArray>()
    private var dragging = false

    init {
        setWillNotDraw(false)
        isClickable = true
        val rnd = Random(7)
        repeat(18) {
            stars.add(
                floatArrayOf(
                    0.02f + rnd.nextFloat() * 0.96f,   // x theo chiều rộng rãnh
                    0.18f + rnd.nextFloat() * 0.64f,   // y theo chiều cao rãnh
                    0.8f + rnd.nextFloat() * 1.5f,     // bán kính (dp)
                    0.35f + rnd.nextFloat() * 0.55f    // độ đậm
                )
            )
        }
        updateContentDescription()
    }

    private fun framePadding(): Float = context.dp(5f)

    private fun knobWidth(): Float = context.dp(42f)

    private fun trackBounds(out: RectF) {
        val pad = framePadding()
        out.set(pad, pad, width - pad, height - pad)
    }

    private fun knobCenterX(): Float {
        val pad = framePadding()
        val kw = knobWidth()
        val left = pad + kw / 2f
        val right = width - pad - kw / 2f
        val fraction = if (stopCount <= 1) 0f else index.toFloat() / (stopCount - 1)
        return left + (right - left) * fraction
    }

    private fun indexForX(x: Float): Int {
        val pad = framePadding()
        val kw = knobWidth()
        val left = pad + kw / 2f
        val right = width - pad - kw / 2f
        if (right <= left) return 0
        val fraction = ((x - left) / (right - left)).coerceIn(0f, 1f)
        return (Math.round(fraction * (stopCount - 1))).coerceIn(0, stopCount - 1)
    }

    private fun setIndexFromTouch(x: Float) {
        val next = indexForX(x)
        if (next != index) {
            index = next
            updateContentDescription()
            haptic()
            onChange?.invoke(index)
        }
    }

    private fun updateContentDescription() {
        contentDescription = "Thời hạn chia sẻ: mức ${index + 1}/$stopCount"
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return

        val frameRadius = context.dp(16f)
        // Khung tối bo góc
        frame.color = 0xFF0C1224.toInt()
        canvas.drawRoundRect(0f, 0f, w, h, frameRadius, frameRadius, frame)
        frameStroke.strokeWidth = context.dp(1.2f)
        frameStroke.color = 0x4DBEC8FF
        canvas.drawRoundRect(
            frameStroke.strokeWidth / 2f, frameStroke.strokeWidth / 2f,
            w - frameStroke.strokeWidth / 2f, h - frameStroke.strokeWidth / 2f,
            frameRadius, frameRadius, frameStroke
        )

        // Rãnh gradient xanh → tím
        trackBounds(trackRect)
        val radius = context.dp(11f)
        track.shader = LinearGradient(
            trackRect.left, trackRect.top, trackRect.right, trackRect.bottom,
            intArrayOf(
                context.color(R.color.grad_start),
                context.color(R.color.grad_teal),
                context.color(R.color.grad_blue),
                context.color(R.color.grad_end)
            ),
            floatArrayOf(0f, 0.34f, 0.68f, 1f),
            Shader.TileMode.CLAMP
        )
        canvas.drawRoundRect(trackRect, radius, radius, track)

        // Sao lấp lánh bên trong rãnh
        trackPath.reset()
        trackPath.addRoundRect(trackRect, radius, radius, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(trackPath)
        val tw = trackRect.width()
        val th = trackRect.height()
        for (s in stars) {
            val sx = trackRect.left + s[0] * tw
            val sy = trackRect.top + s[1] * th
            val alpha = (s[3] * 255).toInt().coerceIn(0, 255)
            starPaint.color = (0x00FFFFFF) or (alpha shl 24)
            canvas.drawCircle(sx, sy, context.dp(s[2]), starPaint)
        }
        // Hai đốm sáng vuông nhỏ giống ảnh mẫu
        starPaint.color = 0xB3FFFFFF.toInt()
        val sq = context.dp(2.4f)
        canvas.drawRect(trackRect.left + tw * 0.16f, trackRect.top + th * 0.34f, trackRect.left + tw * 0.16f + sq, trackRect.top + th * 0.34f + sq, starPaint)
        canvas.drawRect(trackRect.left + tw * 0.52f, trackRect.top + th * 0.56f, trackRect.left + tw * 0.52f + sq, trackRect.top + th * 0.56f + sq, starPaint)
        canvas.restore()

        // Nút trắng bo góc
        val kw = knobWidth()
        val kh = th - context.dp(8f)
        val cx = knobCenterX()
        val cy = trackRect.centerY()
        knobRect.set(cx - kw / 2f, cy - kh / 2f, cx + kw / 2f, cy + kh / 2f)
        val knobRadius = context.dp(11f)

        canvas.drawRoundRect(
            knobRect.left + context.dp(1.5f), knobRect.top + context.dp(2.5f),
            knobRect.right + context.dp(1.5f), knobRect.bottom + context.dp(2.5f),
            knobRadius, knobRadius, knobShadow
        )
        knob.shader = LinearGradient(
            knobRect.left, knobRect.top, knobRect.left, knobRect.bottom,
            0xFFFFFFFF.toInt(), 0xFFEFF1FB.toInt(), Shader.TileMode.CLAMP
        )
        canvas.drawRoundRect(knobRect, knobRadius, knobRadius, knob)
        knobStroke.strokeWidth = context.dp(1f)
        canvas.drawRoundRect(knobRect, knobRadius, knobRadius, knobStroke)

        // Quầng sáng nhẹ quanh nút khi đang kéo
        if (dragging) {
            val glow = Paint(Paint.ANTI_ALIAS_FLAG)
            glow.shader = RadialGradient(
                cx, cy, kw * 1.2f,
                intArrayOf(0x55FFFFFF, 0x00FFFFFF),
                floatArrayOf(0.4f, 1f), Shader.TileMode.CLAMP
            )
            canvas.drawCircle(cx, cy, kw * 1.2f, glow)
        }
    }

    override fun onTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> {
                dragging = true
                parent?.requestDisallowInterceptTouchEvent(true)
                setIndexFromTouch(event.x)
                invalidate()
                return true
            }
            MotionEvent.ACTION_MOVE -> {
                if (dragging) setIndexFromTouch(event.x)
                return true
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                if (dragging) {
                    dragging = false
                    if (event.actionMasked == MotionEvent.ACTION_UP) performClick()
                    invalidate()
                }
                return true
            }
        }
        return super.onTouchEvent(event)
    }

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }
}
