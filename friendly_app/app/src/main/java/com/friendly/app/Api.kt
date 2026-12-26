package com.friendly.app

import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.nio.charset.StandardCharsets

/** Gọi API chia sẻ vị trí (/api/friendly/...). */
object Api {
    class ApiException(val status: Int, message: String, val network: Boolean = false) : Exception(message)

    fun get(server: String, path: String, token: String?): JSONObject =
        call("GET", server, path, token, null)

    fun post(server: String, path: String, token: String?, body: JSONObject? = null): JSONObject =
        call("POST", server, path, token, body ?: JSONObject())

    fun patch(server: String, path: String, token: String?, body: JSONObject): JSONObject =
        call("PATCH", server, path, token, body)

    fun delete(server: String, path: String, token: String?): JSONObject =
        call("DELETE", server, path, token, null)

    private fun call(
        method: String,
        server: String,
        path: String,
        token: String?,
        body: JSONObject?
    ): JSONObject {
        val endpoint = server.trimEnd('/') + "/api/friendly" + path
        var conn: HttpURLConnection? = null
        try {
            conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = 10000
                readTimeout = 15000
                setRequestProperty("Accept", "application/json")
                if (!token.isNullOrBlank()) setRequestProperty("Authorization", "Bearer $token")
                if (body != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=UTF-8")
                }
            }
            if (body != null) {
                OutputStreamWriter(conn.outputStream, StandardCharsets.UTF_8).use {
                    it.write(body.toString())
                    it.flush()
                }
            }
            val code = conn.responseCode
            val stream = if (code in 200..299) conn.inputStream else conn.errorStream
            val raw = stream?.let {
                BufferedReader(InputStreamReader(it, StandardCharsets.UTF_8)).use { r -> r.readText() }
            } ?: ""
            val json = runCatching {
                if (raw.isBlank()) JSONObject() else JSONObject(raw)
            }.getOrElse { JSONObject() }

            if (code !in 200..299) {
                val detail = json.opt("detail")
                val msg = when {
                    detail is String && detail.isNotBlank() -> detail
                    detail is JSONArray -> "Dữ liệu nhập chưa hợp lệ. Kiểm tra lại giúp mình."
                    code == 404 -> "Không tìm thấy dữ liệu."
                    code == 429 -> "Bạn thao tác quá nhanh. Hãy thử lại sau ít phút."
                    code >= 500 -> "Máy chủ đang gặp sự cố. Hãy thử lại sau."
                    else -> "Đã có lỗi xảy ra (HTTP $code). Hãy thử lại."
                }
                throw ApiException(code, msg)
            }
            return json
        } catch (e: ApiException) {
            throw e
        } catch (e: Exception) {
            throw ApiException(0, "Không kết nối được máy chủ. Kiểm tra mạng và thử lại.", true)
        } finally {
            conn?.disconnect()
        }
    }
}
