package com.friendly.app

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import android.view.animation.LinearInterpolator
import kotlin.math.min

/** Ô chờ tải (skeleton) có shimmer, dùng chung cho mọi màn hình. */
class SkeletonView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    private var corner = context.dp(12f)
    private var circle = false
    private var phase = 0f
    private val basePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = 0x261E2A5C }
    private val shimmerPaint = Paint(Paint.ANTI_ALIAS_FLAG)
    private val rect = RectF()
    private val clipPath = Path()

    private val animator = ValueAnimator.ofFloat(0f, 1f).apply {
        duration = 1300
        repeatCount = ValueAnimator.INFINITE
        interpolator = LinearInterpolator()
        addUpdateListener {
            phase = it.animatedValue as Float
            invalidate()
        }
    }

    init {
        setWillNotDraw(false)
        val a = context.obtainStyledAttributes(attrs, R.styleable.SkeletonView)
        corner = a.getDimension(R.styleable.SkeletonView_skCorner, corner)
        circle = a.getBoolean(R.styleable.SkeletonView_skCircle, false)
        a.recycle()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        animator.start()
    }

    override fun onDetachedFromWindow() {
        animator.cancel()
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat()
        val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val r = if (circle) min(w, h) / 2f else min(corner, min(w, h) / 2f)
        rect.set(0f, 0f, w, h)
        canvas.drawRoundRect(rect, r, r, basePaint)

        val band = w * 0.55f
        val start = -band + (w + band) * phase
        shimmerPaint.shader = LinearGradient(
            start, 0f, start + band, h * 0.4f,
            intArrayOf(0x00FFFFFF, 0x2EFFFFFF, 0x00FFFFFF),
            floatArrayOf(0f, 0.5f, 1f),
            Shader.TileMode.CLAMP
        )
        clipPath.reset()
        clipPath.addRoundRect(rect, r, r, Path.Direction.CW)
        canvas.save()
        canvas.clipPath(clipPath)
        canvas.drawRect(0f, 0f, w, h, shimmerPaint)
        canvas.restore()
    }
}
