package com.autocore.app

import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

data class AuthResult(
    val ok: Boolean,
    val message: String,
    val expiredAt: String = ""
)

object ApiClient {

    fun verify(baseUrl: String, key: String, hwid: String): AuthResult {
        val body = JSONObject().apply {
            put("key", key)
            put("hwid", hwid)
            put("version", BuildConfig.VERSION_NAME)
        }
        return postSigned("${baseUrl.trimEnd('/')}/api/verify", body)
    }

    fun heartbeat(baseUrl: String, key: String, hwid: String): AuthResult {
        val body = JSONObject().apply {
            put("key", key)
            put("hwid", hwid)
        }
        return postSigned("${baseUrl.trimEnd('/')}/api/heartbeat", body)
    }

    private fun postSigned(endpoint: String, payload: JSONObject): AuthResult {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 8000
                readTimeout = 8000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=UTF-8")
            }
            OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use {
                it.write(payload.toString())
                it.flush()
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = BufferedReader(InputStreamReader(stream, StandardCharsets.UTF_8)).use { it.readText() }
            if (code != 200) return AuthResult(false, "Lỗi HTTP $code")

            val json = JSONObject(raw)
            if (!SecurityUtils.verifySignedResponse(json)) {
                return AuthResult(false, "Sai chữ ký HMAC — phát hiện giả mạo gói tin!")
            }
            if (json.optBoolean("valid", false)) {
                ConfigStore.licenseTier = json.optString("tier", "std").lowercase()
                ConfigStore.updateRemoteConfigFromJson(json.optJSONObject("config"))
                val exp = json.optString("expired_at", "OK")
                AuthResult(true, "HSD: $exp", exp)
            } else {
                AuthResult(false, json.optString("message", "License Key không hợp lệ"))
            }
        } catch (e: Exception) {
            AuthResult(false, "Lỗi kết nối: ${e.message ?: e.javaClass.simpleName}")
        } finally {
            conn?.disconnect()
        }
    }
}
