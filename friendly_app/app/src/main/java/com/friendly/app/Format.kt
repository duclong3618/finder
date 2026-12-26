package com.friendly.app

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.math.asin
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.math.sqrt

/** Tiện ích thời gian, khoảng cách và hiển thị. */
private val isoOut = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}

fun isoNow(ms: Long = System.currentTimeMillis()): String = synchronized(isoOut) { isoOut.format(Date(ms)) }

fun parseIso(raw: String?): Long? {
    if (raw.isNullOrBlank()) return null
    return try {
        val s = raw.trim().replace("Z", "+00:00")
        val dot = s.indexOf('.')
        val tzStart = max(s.lastIndexOf('+'), s.lastIndexOf('-'))
        val tzPos = if (tzStart > 10) tzStart else s.length
        val main = s.substring(0, if (dot in 0 until tzPos) dot else tzPos)
        val frac = if (dot in 0 until tzPos) {
            s.substring(dot + 1, tzPos).padEnd(3, '0').take(3)
        } else "000"
        val tz = if (tzPos < s.length) {
            val t = s.substring(tzPos)
            if (t == "+00:00") "Z" else t
        } else "Z"
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSSXXX", Locale.US)
        fmt.parse("$main.$frac$tz")?.time
    } catch (_: Exception) {
        null
    }
}

fun ageSeconds(iso: String?): Int {
    val t = parseIso(iso) ?: return 0
    return max(0, ((System.currentTimeMillis() - t) / 1000).toInt())
}

fun ageText(seconds: Int): String {
    val s = max(0, seconds)
    if (s < 45) return "vừa xong"
    val m = s / 60
    if (m < 60) return "$m phút trước"
    val h = m / 60
    if (h < 24) return "$h giờ trước"
    return "${h / 24} ngày trước"
}

fun leftText(seconds: Int): String {
    if (seconds <= 0) return "đã hết hạn"
    val m = max(1, seconds / 60)
    if (m < 60) return "còn $m phút"
    val h = m / 60
    if (h < 24) return "còn $h giờ ${m % 60} phút"
    val d = h / 24
    return "còn $d ngày ${h % 24} giờ"
}

fun lastSeenText(user: User): String {
    if (user.online) return "Đang hoạt động"
    val t = parseIso(user.lastSeenAt) ?: return "Chưa hoạt động"
    val s = max(0, ((System.currentTimeMillis() - t) / 1000).toInt())
    return "Hoạt động ${ageText(s)}"
}

fun haversine(lat1: Double, lng1: Double, lat2: Double, lng2: Double): Double {
    val r = 6_371_000.0
    val dLat = Math.toRadians(lat2 - lat1)
    val dLng = Math.toRadians(lng2 - lng1)
    val a = sin(dLat / 2) * sin(dLat / 2) +
        cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) * sin(dLng / 2) * sin(dLng / 2)
    return 2 * r * asin(min(1.0, sqrt(a)))
}

fun distanceText(meters: Double): String {
    if (meters < 1000) return "${max(1, meters.roundToInt())} m"
    if (meters < 10_000) return String.format(Locale.US, "%.1f km", meters / 1000)
    return "${(meters / 1000).roundToInt()} km"
}

fun hoursLabel(hours: Int): String = when (hours) {
    1 -> "1 giờ"
    8 -> "8 giờ"
    24 -> "24 giờ"
    72 -> "3 ngày"
    168 -> "7 ngày"
    else -> "$hours giờ"
}

val HOUR_OPTIONS = listOf(1, 8, 24, 72, 168)
