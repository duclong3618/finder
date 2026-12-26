package com.friendly.app

import android.content.Context
import android.location.Location
import android.os.Handler
import android.os.Looper
import org.json.JSONObject
import java.util.concurrent.Executors

/** Kho trạng thái dùng chung cho toàn app: phiên đăng nhập, bạn bè, lời mời, vị trí. */
object Repo {
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val listeners = mutableListOf<() -> Unit>()

    var token: String = ""
        private set
    var serverUrl: String = ""
        private set

    var me: Me? = null
    val friends = mutableListOf<Friend>()
    var requests = Requests(emptyList(), emptyList())
    var invite: Invite? = null
    var inviteLoading = false

    var loading = false
    var offline = false
    var lastError: String? = null
    var lastSyncAt = 0L
    var myLocation: Loc? = null

    private var lastSentAt = 0L
    private var lastSentLat = 0.0
    private var lastSentLng = 0.0
    private var lastFix: Location? = null

    fun init(ctx: Context) {
        Prefs.init(ctx)
        if (token.isBlank()) token = Prefs.token
        if (serverUrl.isBlank()) {
            serverUrl = Prefs.serverUrl
                .ifBlank { BuildConfig.BASE_SERVER_URL }
                .trim()
                .trimEnd('/')
        }
        if (me == null) loadCache()
    }

    fun normalizeServer(url: String): String =
        url.trim().trimEnd('/').ifBlank { BuildConfig.BASE_SERVER_URL.trim().trimEnd('/') }

    fun setServer(url: String) {
        serverUrl = normalizeServer(url)
        Prefs.serverUrl = serverUrl
    }

    // ------------------------------------------------------------------ listeners

    fun addListener(listener: () -> Unit) {
        if (!listeners.contains(listener)) listeners.add(listener)
    }

    fun removeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    private fun emit() {
        main.post { listeners.toList().forEach { runCatching { it() } } }
    }

    /** Báo các màn hình vẽ lại theo trạng thái hiện tại. */
    fun notifyChanged() = emit()

    fun updateToken(newToken: String) {
        if (newToken.isNotBlank()) {
            token = newToken
            Prefs.token = newToken
        }
    }

    // ------------------------------------------------------------------ cache

    private fun loadCache(): Boolean {
        val raw = Prefs.cache
        if (raw.isBlank()) return false
        return try {
            val o = JSONObject(raw)
            me = parseMe(o.getJSONObject("me"))
            friends.clear()
            friends.addAll(parseFriends(o.getJSONObject("friends")))
            requests = parseRequests(o.getJSONObject("requests"))
            true
        } catch (_: Exception) {
            false
        }
    }

    // ------------------------------------------------------------------ đồng bộ

    fun refresh(showLoading: Boolean = true, done: ((Boolean) -> Unit)? = null) {
        if (token.isBlank()) {
            done?.invoke(false)
            return
        }
        if (showLoading && !loading) {
            loading = true
            emit()
        }
        io.execute {
            try {
                val meJson = Api.get(serverUrl, "/me", token)
                val frJson = Api.get(serverUrl, "/friends", token)
                val rqJson = Api.get(serverUrl, "/requests", token)
                Prefs.cache = JSONObject()
                    .put("me", meJson)
                    .put("friends", frJson)
                    .put("requests", rqJson)
                    .toString()
                main.post {
                    val m = parseMe(meJson)
                    me = m
                    friends.clear()
                    friends.addAll(parseFriends(frJson))
                    requests = parseRequests(rqJson)
                    if (myLocation == null) myLocation = m.location
                    offline = false
                    lastError = null
                    loading = false
                    lastSyncAt = System.currentTimeMillis()
                    emit()
                    done?.invoke(true)
                    flushPending()
                }
            } catch (e: Api.ApiException) {
                main.post {
                    loading = false
                    if (e.status == 401 && !e.network) {
                        expireSession()
                        done?.invoke(false)
                    } else {
                        if (me == null) loadCache()
                        offline = true
                        lastError = e.message
                        emit()
                        done?.invoke(false)
                    }
                }
            }
        }
    }

    fun <T> call(
        task: () -> T,
        expireOn401: Boolean = true,
        done: (T?, Api.ApiException?) -> Unit
    ) {
        io.execute {
            var result: T? = null
            var err: Api.ApiException? = null
            try {
                result = task()
            } catch (e: Api.ApiException) {
                err = e
            } catch (e: Exception) {
                err = Api.ApiException(0, e.message ?: "Lỗi không xác định")
            }
            val finalResult = result
            val finalErr = err
            main.post {
                if (finalErr != null && expireOn401 && finalErr.status == 401 && !finalErr.network) {
                    expireSession()
                }
                done(finalResult, finalErr)
            }
        }
    }

    fun expireSession() {
        token = ""
        Prefs.token = ""
        me = null
        friends.clear()
        requests = Requests(emptyList(), emptyList())
        invite = null
        myLocation = null
        offline = false
        loading = false
        lastError = "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại."
        emit()
    }

    fun onAuthenticated(newToken: String, meJson: JSONObject) {
        token = newToken
        Prefs.token = newToken
        me = parseMe(meJson)
        friends.clear()
        requests = Requests(emptyList(), emptyList())
        invite = null
        myLocation = null
        offline = false
        lastError = null
        emit()
    }

    fun logoutLocal() {
        token = ""
        me = null
        friends.clear()
        requests = Requests(emptyList(), emptyList())
        invite = null
        myLocation = null
        lastFix = null
        lastSentAt = 0L
        offline = false
        loading = false
        lastError = null
        inviteLoading = false
        Prefs.clearSession()
        emit()
    }

    fun findFriend(linkId: Int): Friend? = friends.firstOrNull { it.linkId == linkId }

    // ------------------------------------------------------------------ mã mời

    fun loadInvite(force: Boolean = false, done: ((Api.ApiException?) -> Unit)? = null) {
        if (invite != null && !force) {
            done?.invoke(null)
            return
        }
        inviteLoading = true
        emit()
        call({ Api.get(serverUrl, "/invite", token) }) { res, err ->
            inviteLoading = false
            if (err == null && res != null) invite = parseInvite(res)
            emit()
            done?.invoke(err)
        }
    }

    fun regenerateInvite(done: (Api.ApiException?) -> Unit) {
        call({ Api.post(serverUrl, "/invite/regenerate", token) }) { res, err ->
            if (err == null && res != null) invite = parseInvite(res)
            emit()
            done?.invoke(err)
        }
    }

    // ------------------------------------------------------------------ vị trí

    /** Nhận vị trí mới từ GPS; chỉ gửi lên máy chủ khi đã di chuyển >25m hoặc sau 30 giây. */
    fun submitLocation(loc: Location) {
        lastFix = loc
        val now = System.currentTimeMillis()
        val model = Loc(
            lat = loc.latitude,
            lng = loc.longitude,
            accuracy = if (loc.hasAccuracy()) loc.accuracy.toDouble() else null,
            capturedAt = isoNow(now),
            ageSeconds = 0,
            stale = false
        )
        myLocation = model
        me = me?.copy(location = model)
        emit()

        if (token.isBlank() || me?.sharePaused == true) return
        val moved = if (lastSentAt == 0L) Double.MAX_VALUE
        else haversine(lastSentLat, lastSentLng, loc.latitude, loc.longitude)
        if (now - lastSentAt < 30_000L && moved < 25.0) return
        lastSentAt = now
        lastSentLat = loc.latitude
        lastSentLng = loc.longitude
        queueLocation(loc.latitude, loc.longitude, model.accuracy, model.capturedAt ?: isoNow(now))
    }

    /** Gửi lại vị trí gần nhất (sau khi bỏ tạm dừng hoặc sau khi mất mạng có lại). */
    fun republishLocation() {
        val loc = lastFix ?: return
        if (me?.sharePaused == true || token.isBlank()) return
        lastSentAt = 0L
        submitLocation(loc)
    }

    private fun queueLocation(lat: Double, lng: Double, accuracy: Double?, capturedAt: String) {
        val body = JSONObject().apply {
            put("lat", lat)
            put("lng", lng)
            if (accuracy != null) put("accuracy", accuracy)
            put("captured_at", capturedAt)
        }
        Prefs.pendingLocation = body.toString()
        flushPending()
    }

    fun flushPending() {
        val raw = Prefs.pendingLocation
        if (raw.isBlank() || token.isBlank() || me?.sharePaused == true) return
        io.execute {
            try {
                val res = Api.post(serverUrl, "/location", token, JSONObject(raw))
                val loc = parseLoc(res.optJSONObject("location"))
                main.post {
                    if (Prefs.pendingLocation == raw) Prefs.pendingLocation = ""
                    if (loc != null) {
                        myLocation = loc
                        me = me?.copy(location = loc)
                        emit()
                    }
                }
            } catch (_: Exception) {
                // Giữ lại vị trí chờ, sẽ thử gửi lại ở lần sau.
            }
        }
    }
}
