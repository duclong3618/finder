package com.friendly.app

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.util.AttributeSet
import android.view.View
import androidx.core.graphics.PathParser
import kotlin.math.max

/** Bộ biểu tượng nét mảnh dùng chung cho toàn app (cùng phong cách). */
enum class XIcon(val key: String, val paths: List<String>) {
    MAP("map", listOf(
        "M12 21 C12 21 19 15.6 19 10 a7 7 0 1 0 -14 0 C5 15.6 12 21 12 21 Z",
        "M14.5 10 a2.5 2.5 0 1 1 -5 0 a2.5 2.5 0 1 1 5 0"
    )),
    USERS("users", listOf(
        "M16 21v-2a4 4 0 0 0 -4 -4H6a4 4 0 0 0 -4 4v2",
        "M13 7a4 4 0 1 1 -8 0a4 4 0 1 1 8 0",
        "M22 21v-2a4 4 0 0 0 -3 -3.87",
        "M16 3.13a4 4 0 0 1 0 7.75"
    )),
    QR("qr", listOf(
        "M3 3h7v7h-7z", "M14 3h7v7h-7z", "M3 14h7v7h-7z", "M14 14h3v3h-3z",
        "M20 14v0.01", "M14 20v0.01", "M20 20v0.01", "M20 17v0.01", "M17 20v0.01"
    )),
    SHIELD("shield", listOf(
        "M12 22s8 -4 8 -10V5l-8 -3 -8 3v7c0 6 8 10 8 10z",
        "M9 12l2 2 4 -4"
    )),
    SETTINGS("settings", listOf(
        "M15 12a3 3 0 1 1 -6 0a3 3 0 1 1 6 0",
        "M19.4 15a1.7 1.7 0 0 0 0.34 1.87l0.06 0.06a2 2 0 1 1 -2.83 2.83l-0.06 -0.06a1.7 1.7 0 0 0 -1.87 -0.34 1.7 1.7 0 0 0 -1 1.55V21a2 2 0 1 1 -4 0v-0.09a1.7 1.7 0 0 0 -1 -1.55 1.7 1.7 0 0 0 -1.87 0.34l-0.06 0.06a2 2 0 1 1 -2.83 -2.83l0.06 -0.06a1.7 1.7 0 0 0 0.34 -1.87 1.7 1.7 0 0 0 -1.55 -1H3a2 2 0 1 1 0 -4h0.09a1.7 1.7 0 0 0 1.55 -1 1.7 1.7 0 0 0 -0.34 -1.87l-0.06 -0.06a2 2 0 1 1 2.83 -2.83l0.06 0.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1 -1.55V3a2 2 0 1 1 4 0v0.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87 -0.34l0.06 -0.06a2 2 0 1 1 2.83 2.83l-0.06 0.06A1.7 1.7 0 0 0 19.4 9c0.14 0.6 0.67 1.03 1.29 1.03H21a2 2 0 1 1 0 4h-0.09a1.7 1.7 0 0 0 -1.51 1z"
    )),
    COPY("copy", listOf(
        "M11 9h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-8a2 2 0 0 1 2 -2z",
        "M5 15H4a2 2 0 0 1 -2 -2V4a2 2 0 0 1 2 -2h9a2 2 0 0 1 2 2v1"
    )),
    REFRESH("refresh", listOf(
        "M21 12a9 9 0 1 1 -2.64 -6.36",
        "M21 3v6h-6"
    )),
    TRASH("trash", listOf(
        "M3 6h18",
        "M8 6V4a2 2 0 0 1 2 -2h4a2 2 0 0 1 2 2v2",
        "M19 6l-1 14a2 2 0 0 1 -2 2H8a2 2 0 0 1 -2 -2L5 6",
        "M10 11v6", "M14 11v6"
    )),
    PAUSE("pause", listOf("M6 4h4v16H6z", "M14 4h4v16h-4z")),
    PLAY("play", listOf("M7 4l13 8 -13 8z")),
    CHECK("check", listOf("M20 6L9 17l-5 -5")),
    X("x", listOf("M18 6L6 18", "M6 6l12 12")),
    LOGOUT("logout", listOf(
        "M9 21H5a2 2 0 0 1 -2 -2V5a2 2 0 0 1 2 -2h4",
        "M16 17l5 -5 -5 -5",
        "M21 12H9"
    )),
    LOCATE("locate", listOf(
        "M15 12a3 3 0 1 1 -6 0a3 3 0 1 1 6 0",
        "M12 2v3", "M12 19v3", "M2 12h3", "M19 12h3",
        "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0 -16"
    )),
    ARROW_LEFT("arrow_left", listOf("M12 19l-7 -7 7 -7", "M19 12H5")),
    CHEVRON("chevron", listOf("M9 18l6 -6 -6 -6")),
    WIFI_OFF("wifi_off", listOf(
        "M2 2l20 20",
        "M8.5 16.5a5 5 0 0 1 7 0",
        "M2 8.82a15 15 0 0 1 4.17 -2.65",
        "M10.66 5c4.01 -0.36 8.14 0.9 11.34 3.76",
        "M16.85 11.25a10 10 0 0 1 2.22 1.68",
        "M5 12.86a10 10 0 0 1 5.17 -2.69",
        "M12 20h0.01"
    )),
    ALERT("alert", listOf(
        "M12 9v4", "M12 17h0.01",
        "M10.3 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71 -3L13.7 3.86a2 2 0 0 0 -3.4 0z"
    )),
    INFO("info", listOf(
        "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0 -20",
        "M12 16v-4", "M12 8h0.01"
    )),
    CLOCK("clock", listOf(
        "M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0 -20",
        "M12 6v6l4 2"
    )),
    LOCK("lock", listOf(
        "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1 -2 2H5a2 2 0 0 1 -2 -2v-7a2 2 0 0 1 2 -2z",
        "M7 11V7a5 5 0 0 1 10 0v4"
    )),
    USER("user", listOf(
        "M20 21v-2a4 4 0 0 0 -4 -4H8a4 4 0 0 0 -4 4v2",
        "M16 7a4 4 0 1 1 -8 0a4 4 0 1 1 8 0"
    )),
    SEND("send", listOf("M22 2l-7 20 -4 -9 -9 -4 20 -7z")),
    SCAN("scan", listOf(
        "M3 7V5a2 2 0 0 1 2 -2h2",
        "M17 3h2a2 2 0 0 1 2 2v2",
        "M21 17v2a2 2 0 0 1 -2 2h-2",
        "M7 21H5a2 2 0 0 1 -2 -2v-2",
        "M7 12h10"
    )),
    USER_PLUS("user_plus", listOf(
        "M16 21v-2a4 4 0 0 0 -4 -4H6a4 4 0 0 0 -4 4v2",
        "M13 7a4 4 0 1 1 -8 0a4 4 0 1 1 8 0",
        "M19 8v6", "M22 11h-6"
    )),
    EDIT("edit", listOf(
        "M12 20h9",
        "M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1 -4z"
    )),
    SPARKLE("sparkle", listOf(
        "M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2 -6.8L3 11l6.8 -2.2z"
    ));

    companion object {
        fun fromKey(key: String?): XIcon = values().firstOrNull { it.key == key } ?: LOCATE
    }
}

object IconRenderer {
    private val cache = HashMap<XIcon, List<android.graphics.Path>>()

    private fun paths(icon: XIcon): List<android.graphics.Path> =
        cache.getOrPut(icon) {
            icon.paths.mapNotNull { data ->
                runCatching { PathParser.createPathFromPathData(data) }.getOrNull()
            }
        }

    fun draw(canvas: Canvas, icon: XIcon, color: Int, strokePx: Float, left: Float, top: Float, sizePx: Float) {
        val s = sizePx / 24f
        val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
            this.color = color
            strokeWidth = max(0.8f, strokePx / s)
        }
        canvas.save()
        canvas.translate(left, top)
        canvas.scale(s, s)
        for (path in paths(icon)) canvas.drawPath(path, paint)
        canvas.restore()
    }
}

class IconView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null
) : View(context, attrs) {

    private var icon: XIcon = XIcon.LOCATE
    private var tint: Int = context.color(R.color.text)
    private var strokeDp: Float = 1.9f

    init {
        val a = context.obtainStyledAttributes(attrs, R.styleable.IconView)
        icon = XIcon.fromKey(a.getString(R.styleable.IconView_iconName))
        tint = a.getColor(R.styleable.IconView_iconTint, tint)
        strokeDp = a.getDimension(R.styleable.IconView_iconStroke, context.dp(1.9f)) / context.resources.displayMetrics.density
        a.recycle()
    }

    fun setIcon(icon: XIcon) {
        this.icon = icon
        invalidate()
    }

    fun setIconTint(color: Int) {
        if (tint != color) {
            tint = color
            invalidate()
        }
    }

    override fun onDraw(canvas: Canvas) {
        val size = minOf(width, height).toFloat()
        if (size <= 0f) return
        val pad = size * 0.08f
        IconRenderer.draw(
            canvas, icon, tint, context.dp(strokeDp),
            (width - size) / 2f + pad, (height - size) / 2f + pad, size - pad * 2
        )
    }
}
