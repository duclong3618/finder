package com.friendly.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.animation.AccelerateDecelerateInterpolator
import kotlin.math.PI
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.sin
import java.util.Random

/** Nền cosmic tối xanh đen, gradient tím/xanh, tinh vân và sao rất nhẹ. */
class CosmicBackgroundView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    private val base = Paint(Paint.ANTI_ALIAS_FLAG)
    private val nebula = Paint(Paint.ANTI_ALIAS_FLAG)
    private val starPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val orbitPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        color = 0x14B9A7FF
    }
    private val stars = ArrayList<FloatArray>()
    private var twinkle = 0f
    private val animator = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 8000
        repeatMode = ValueAnimator.REVERSE
        repeatCount = ValueAnimator.INFINITE
        interpolator = AccelerateDecelerateInterpolator()
        addUpdateListener {
            twinkle = it.animatedValue as Float
            invalidate()
        }
    }

    init {
        setWillNotDraw(false)
        val rnd = Random(42)
        repeat(42) {
            stars.add(
                floatArrayOf(
                    rnd.nextFloat(), rnd.nextFloat(),
                    0.55f + rnd.nextFloat() * 1.25f,
                    rnd.nextFloat(),
                    rnd.nextInt(3).toFloat()
                )
            )
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        animator.start()
    }

    override fun onDetachedFromWindow() {
        animator.cancel()
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        base.shader = LinearGradient(
            0f, 0f, w.toFloat(), h.toFloat(),
            intArrayOf(context.color(R.color.bg_0), context.color(R.color.bg_1), context.color(R.color.bg_2)),
            floatArrayOf(0f, 0.55f, 1f),
            Shader.TileMode.CLAMP
        )
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        canvas.drawRect(0f, 0f, w, h, base)

        val span = max(w, h)
        drawNebula(canvas, w * 0.10f, h * 0.06f, span * 0.62f, 0x557C5CFF, 0x007C5CFF)
        drawNebula(canvas, w * 0.94f, h * 0.30f, span * 0.56f, 0x4040C4FF, 0x0040C4FF)
        drawNebula(canvas, w * 0.42f, h * 1.02f, span * 0.58f, 0x33FF7AD9, 0x00FF7AD9)

        // Quỹ đạo mảnh tạo cá tính, rất nhẹ
        orbitPaint.strokeWidth = context.dp(1f)
        canvas.drawCircle(w * 0.86f, h * 0.10f, span * 0.26f, orbitPaint)
        canvas.drawCircle(w * 0.04f, h * 0.88f, span * 0.22f, orbitPaint)

        for (s in stars) {
            val x = s[0] * w
            val y = s[1] * h
            val radius = context.dp(s[2])
            val phase = (twinkle + s[3]) % 1f
            val factor = sin(phase * PI).toFloat().let { if (it < 0) -it else it }
            val alpha = (80 + 130 * factor).toInt()
            val c = when (s[4].toInt()) {
                1 -> context.color(R.color.lavender)
                2 -> context.color(R.color.sky)
                else -> context.color(R.color.white)
            }
            starPaint.color = (c and 0x00FFFFFF) or (alpha shl 24)
            canvas.drawCircle(x, y, radius, starPaint)
        }
    }

    private fun drawNebula(canvas: Canvas, cx: Float, cy: Float, radius: Float, core: Int, edge: Int) {
        nebula.shader = RadialGradient(cx, cy, radius, intArrayOf(core, edge), floatArrayOf(0f, 0.72f), Shader.TileMode.CLAMP)
        canvas.drawCircle(cx, cy, radius, nebula)
    }
}
