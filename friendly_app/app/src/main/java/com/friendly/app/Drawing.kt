package com.friendly.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RadialGradient
import android.graphics.Shader
import android.graphics.SweepGradient
import android.graphics.Typeface
import android.util.AttributeSet
import android.view.View
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlin.math.max

private fun withAlpha(color: Int, alpha: Int): Int =
    (color and 0x00FFFFFF) or ((alpha.coerceIn(0, 255)) shl 24)

fun renderQr(payload: String, sizePx: Int): Bitmap? = try {
    val matrix = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, sizePx, sizePx)
    val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
    val dark = 0xFF0C1230.toInt()
    val light = 0xFFFFFFFF.toInt()
    for (x in 0 until sizePx) {
        for (y in 0 until sizePx) {
            bmp.setPixel(x, y, if (matrix[x, y]) dark else light)
        }
    }
    bmp
} catch (_: Exception) {
    null
}

/** Vẽ avatar (vòng sáng + gradient + chữ cái) cho cả View lẫn marker bản đồ. */
object AvatarArt {
    fun toneColors(ctx: Context, tone: Int): Pair<Int, Int> = when (Math.floorMod(tone, 3)) {
        1 -> ctx.color(R.color.mint) to ctx.color(R.color.sky)
        2 -> ctx.color(R.color.peach) to ctx.color(R.color.rose)
        else -> ctx.color(R.color.lavender) to ctx.color(R.color.sky)
    }

    private fun initial(name: String): String =
        (name.trim().firstOrNull() ?: '?').uppercase()

    fun draw(
        canvas: Canvas,
        cx: Float,
        cy: Float,
        radius: Float,
        name: String,
        tone: Int,
        ring: Boolean,
        online: Boolean,
        ctx: Context
    ) {
        val (c1, c2) = toneColors(ctx, tone)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)

        if (ring) {
            val glow = radius * 0.36f
            p.shader = RadialGradient(
                cx, cy, radius + glow,
                intArrayOf(withAlpha(c1, 110), withAlpha(c2, 40), withAlpha(c2, 0)),
                floatArrayOf(0.66f, 0.84f, 1f),
                Shader.TileMode.CLAMP
            )
            canvas.drawCircle(cx, cy, radius + glow, p)
        }

        val ringW = max(ctx.dp(1.8f), radius * 0.075f)
        if (ring) {
            p.shader = SweepGradient(
                cx, cy,
                intArrayOf(
                    ctx.color(R.color.mint), ctx.color(R.color.sky),
                    ctx.color(R.color.lavender), c1, ctx.color(R.color.mint)
                ),
                floatArrayOf(0f, 0.3f, 0.55f, 0.8f, 1f)
            )
            p.style = Paint.Style.STROKE
            p.strokeWidth = ringW
            canvas.drawCircle(cx, cy, radius - ringW * 0.5f, p)
        }

        val body = if (ring) radius - ringW - max(ctx.dp(1.5f), radius * 0.06f) else radius
        p.style = Paint.Style.FILL
        p.shader = LinearGradient(
            cx - body, cy - body, cx + body, cy + body,
            c1, c2, Shader.TileMode.CLAMP
        )
        canvas.drawCircle(cx, cy, body, p)

        val tp = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = ctx.color(R.color.avatar_ink)
            textAlign = Paint.Align.CENTER
            typeface = Typeface.create("sans-serif", Typeface.BOLD)
            textSize = body * 0.86f
        }
        val fm = tp.fontMetrics
        canvas.drawText(initial(name), cx, cy - (fm.ascent + fm.descent) / 2f, tp)

        if (online) {
            val dotR = radius * 0.18f
            val dx = cx + radius * 0.66f
            val dy = cy + radius * 0.66f
            val dp = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ctx.color(R.color.bg_0) }
            canvas.drawCircle(dx, dy, dotR + ctx.dp(1.8f), dp)
            dp.color = ctx.color(R.color.mint)
            canvas.drawCircle(dx, dy, dotR, dp)
        }
    }

    /** Bitmap marker ghim cho bản đồ: avatar + đuôi ghim. */
    fun markerBitmap(ctx: Context, name: String, tone: Int, self: Boolean, sizePx: Int): Bitmap {
        val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        val (c1, _) = toneColors(ctx, tone)
        val cx = sizePx / 2f
        val cy = sizePx * 0.45f
        val r = sizePx * 0.27f

        val tailColor = if (self) ctx.color(R.color.mint) else c1
        val tail = Path().apply {
            moveTo(cx - r * 0.55f, cy + r * 0.72f)
            lineTo(cx, sizePx * 0.97f)
            lineTo(cx + r * 0.55f, cy + r * 0.72f)
            close()
        }
        c.drawPath(tail, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = tailColor })

        draw(c, cx, cy, r, name, tone, true, false, ctx)

        if (self) {
            c.drawCircle(
                cx, cy, r - ctx.dp(0.8f),
                Paint(Paint.ANTI_ALIAS_FLAG).apply {
                    style = Paint.Style.STROKE
                    strokeWidth = ctx.dp(2.2f)
                    color = ctx.color(R.color.mint)
                }
            )
        }
        return bmp
    }
}

class AvatarView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    private var name: String = "?"
    private var tone: Int = 0
    private var online: Boolean = false
    private var ring: Boolean = true

    init {
        val a = context.obtainStyledAttributes(attrs, R.styleable.AvatarView)
        name = a.getString(R.styleable.AvatarView_avName) ?: "?"
        tone = a.getInt(R.styleable.AvatarView_avTone, 0)
        online = a.getBoolean(R.styleable.AvatarView_avOnline, false)
        ring = a.getBoolean(R.styleable.AvatarView_avRing, true)
        a.recycle()
    }

    fun setData(name: String, tone: Int, online: Boolean = false, ring: Boolean = true) {
        this.name = name
        this.tone = tone
        this.online = online
        this.ring = ring
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        val size = minOf(width, height).toFloat()
        if (size <= 0f) return
        val radius = size / 2f * 0.72f
        AvatarArt.draw(canvas, width / 2f, height / 2f, radius, name, tone, ring, online, context)
    }
}
