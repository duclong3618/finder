package com.friendly.app

import android.content.Context
import android.content.SharedPreferences

/** Lưu trữ cục bộ: token, URL máy chủ, bản dữ liệu gần nhất (xem offline), vị trí chờ gửi. */
object Prefs {
    private lateinit var sp: SharedPreferences

    fun init(context: Context) {
        if (!::sp.isInitialized) {
            sp = context.applicationContext.getSharedPreferences("friendly", Context.MODE_PRIVATE)
        }
    }

    var token: String
        get() = sp.getString("token", "") ?: ""
        set(value) = sp.edit().putString("token", value).apply()

    var serverUrl: String
        get() = sp.getString("server_url", "") ?: ""
        set(value) = sp.edit().putString("server_url", value).apply()

    var cache: String
        get() = sp.getString("cache", "") ?: ""
        set(value) = sp.edit().putString("cache", value).apply()

    var pendingLocation: String
        get() = sp.getString("pending_location", "") ?: ""
        set(value) = sp.edit().putString("pending_location", value).apply()

    /** Xoá phiên đăng nhập + dữ liệu tạm, giữ lại URL máy chủ. */
    fun clearSession() {
        sp.edit().remove("token").remove("cache").remove("pending_location").apply()
    }
}
