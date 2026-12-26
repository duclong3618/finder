package com.autocore.app

import android.annotation.SuppressLint
import android.content.Context
import android.os.Build
import android.provider.Settings
import org.json.JSONArray
import org.json.JSONObject
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.math.abs

object SecurityUtils {

    @SuppressLint("HardwareIds")
    fun getDeviceHwid(context: Context): String {
        val androidId = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ANDROID_ID
        ) ?: "unknown"
        val raw = "$androidId|${Build.BRAND}|${Build.MODEL}"
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(raw.toByteArray(StandardCharsets.UTF_8))
        return bytesToHex(digest).substring(0, 16).uppercase()
    }

    fun bytesToHex(bytes: ByteArray): String {
        val sb = StringBuilder(bytes.size * 2)
        for (b in bytes) {
            sb.append(String.format("%02x", b.toInt() and 0xFF))
        }
        return sb.toString()
    }

    private fun escapeJsonString(input: String): String {
        val sb = StringBuilder(input.length + 2)
        sb.append('"')
        for (ch in input) {
            when (ch) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\b' -> sb.append("\\b")
                '\u000C' -> sb.append("\\f")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                else -> {
                    if (ch.code < 0x20) sb.append(String.format("\\u%04x", ch.code))
                    else sb.append(ch)
                }
            }
        }
        sb.append('"')
        return sb.toString()
    }

    fun canonicalJson(value: Any?): String {
        return when (value) {
            null, JSONObject.NULL -> "null"
            is Boolean -> value.toString()
            is Number -> value.toString()
            is String -> escapeJsonString(value)
            is JSONArray -> {
                val items = (0 until value.length()).map { canonicalJson(value.get(it)) }
                "[${items.joinToString(",")}]"
            }
            is JSONObject -> {
                val keys = mutableListOf<String>()
                val iter = value.keys()
                while (iter.hasNext()) keys.add(iter.next())
                keys.sort()
                val pairs = keys.map { k ->
                    "${escapeJsonString(k)}:${canonicalJson(value.get(k))}"
                }
                "{${pairs.joinToString(",")}}"
            }
            else -> escapeJsonString(value.toString())
        }
    }

    fun verifySignedResponse(
        json: JSONObject,
        secret: String = BuildConfig.HMAC_SECRET,
        maxSkewSeconds: Long = 300L
    ): Boolean {
        return try {
            val receivedSig = json.optString("sig", "").lowercase()
            if (receivedSig.isEmpty() || !json.has("ts")) return false
            val ts = json.getLong("ts")
            val nowSec = System.currentTimeMillis() / 1000L
            if (abs(nowSec - ts) > maxSkewSeconds) return false

            val clone = JSONObject()
            val iter = json.keys()
            while (iter.hasNext()) {
                val k = iter.next()
                if (k != "sig") clone.put(k, json.get(k))
            }

            val raw = canonicalJson(clone)
            val mac = Mac.getInstance("HmacSHA256")
            mac.init(SecretKeySpec(secret.toByteArray(StandardCharsets.UTF_8), "HmacSHA256"))
            val expected = bytesToHex(mac.doFinal(raw.toByteArray(StandardCharsets.UTF_8)))
            MessageDigest.isEqual(
                expected.toByteArray(StandardCharsets.UTF_8),
                receivedSig.toByteArray(StandardCharsets.UTF_8)
            )
        } catch (_: Exception) {
            false
        }
    }
}
