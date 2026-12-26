package com.friendly.app

import android.content.Intent
import android.os.Bundle
import android.view.View
import androidx.appcompat.app.AppCompatActivity
import com.friendly.app.databinding.ActivityAuthBinding
import org.json.JSONObject

/** Màn hình đăng nhập / tạo tài khoản. */
class AuthActivity : AppCompatActivity() {

    private lateinit var b: ActivityAuthBinding
    private var registerMode = false
    private var busy = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Repo.init(applicationContext)
        if (Repo.token.isNotBlank()) {
            startActivity(Intent(this, MainActivity::class.java))
            finish()
            return
        }
        b = ActivityAuthBinding.inflate(layoutInflater)
        setContentView(b.root)

        b.etServer.setText(Repo.serverUrl)
        b.tabLogin.setOnClickListener { it.haptic(); setMode(false) }
        b.tabRegister.setOnClickListener { it.haptic(); setMode(true) }
        b.btnSubmit.setOnClickListener { it.haptic(); submit() }
        setMode(false)

        Repo.lastError?.let {
            b.tvAuthError.text = it
            b.tvAuthError.visibility = View.VISIBLE
            Repo.lastError = null
        }
    }

    private fun setMode(register: Boolean) {
        registerMode = register
        b.llDisplayName.visibility = if (register) View.VISIBLE else View.GONE
        b.btnSubmit.text = if (register) "Tạo tài khoản" else "Đăng nhập"
        b.tabLogin.setBackgroundResource(if (register) R.drawable.bg_chip else R.drawable.bg_chip_mint)
        b.tabLogin.setTextColor(color(if (register) R.color.muted else R.color.mint))
        b.tabRegister.setBackgroundResource(if (register) R.drawable.bg_chip_mint else R.drawable.bg_chip)
        b.tabRegister.setTextColor(color(if (register) R.color.mint else R.color.muted))
        if (!busy) b.tvAuthError.visibility = View.GONE
    }

    private fun showError(message: String) {
        b.tvAuthError.text = message
        b.tvAuthError.visibility = View.VISIBLE
        b.btnSubmit.haptic()
    }

    private fun submit() {
        if (busy) return
        val username = b.etUsername.text.toString().trim()
        val displayName = b.etDisplayName.text.toString().trim()
        val password = b.etPassword.text.toString()
        val server = b.etServer.text.toString()

        when {
            username.length < 3 -> {
                showError("Tên đăng nhập cần ít nhất 3 ký tự.")
                return
            }
            !Regex("^[A-Za-z0-9_.]+$").matches(username) -> {
                showError("Tên đăng nhập chỉ gồm chữ, số, dấu chấm hoặc gạch dưới.")
                return
            }
            password.isEmpty() -> {
                showError("Nhập mật khẩu.")
                return
            }
            registerMode && password.length < 6 -> {
                showError("Mật khẩu cần ít nhất 6 ký tự.")
                return
            }
        }

        Repo.setServer(server)
        busy = true
        b.btnSubmit.isEnabled = false
        b.btnSubmit.text = if (registerMode) "Đang tạo tài khoản…" else "Đang đăng nhập…"
        b.tvAuthError.visibility = View.GONE

        val path = if (registerMode) "/auth/register" else "/auth/login"
        val body = JSONObject().apply {
            put("username", username)
            put("password", password)
            if (registerMode) put("display_name", displayName.ifBlank { username })
        }

        Repo.call(expireOn401 = false, task = { Api.post(Repo.serverUrl, path, null, body) }) { res, err ->
            busy = false
            if (isFinishing || isDestroyed) return@call
            b.btnSubmit.isEnabled = true
            if (err != null || res == null) {
                b.btnSubmit.text = if (registerMode) "Tạo tài khoản" else "Đăng nhập"
                showError(err?.message ?: "Không thể đăng nhập.")
                return@call
            }
            val token = res.optString("token")
            if (token.isBlank()) {
                b.btnSubmit.text = if (registerMode) "Tạo tài khoản" else "Đăng nhập"
                showError("Máy chủ trả về dữ liệu không hợp lệ.")
                return@call
            }
            Repo.onAuthenticated(token, res.optJSONObject("user") ?: JSONObject())
            startActivity(Intent(this, MainActivity::class.java))
            finish()
        }
    }
}
