package com.friendly.app

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.core.content.ContextCompat
import android.view.HapticFeedbackConstants
import android.view.View
import kotlin.math.roundToInt

fun Context.dp(value: Float): Float = value * resources.displayMetrics.density

fun Context.sp(value: Float): Float = value * resources.displayMetrics.scaledDensity

fun Context.color(colorRes: Int): Int = ContextCompat.getColor(this, colorRes)

fun View.haptic() {
    runCatching { performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP) }
}

fun Context.copyText(label: String, text: String) {
    val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText(label, text))
}

fun Float.toDp(context: Context): Int = (this / context.resources.displayMetrics.density).roundToInt()
