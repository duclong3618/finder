package com.friendly.app

import org.json.JSONObject

private fun JSONObject.nullableStr(key: String): String? =
    if (isNull(key)) null else optString(key).takeIf { it.isNotEmpty() }

data class Loc(
    val lat: Double,
    val lng: Double,
    val accuracy: Double?,
    val capturedAt: String?,
    val ageSeconds: Int,
    val stale: Boolean
)

data class User(
    val id: Int,
    val username: String,
    val displayName: String,
    val online: Boolean,
    val lastSeenAt: String?
) {
    val initial: String get() = (displayName.ifBlank { username }.trim().firstOrNull() ?: '?').uppercase()
    val tone: Int get() = Math.floorMod(id, 3)
}

data class Me(
    val id: Int,
    val username: String,
    val displayName: String,
    val online: Boolean,
    val lastSeenAt: String?,
    val sharePaused: Boolean,
    val shareDurationHours: Int,
    val location: Loc?
) {
    fun asUser() = User(id, username, displayName, online, lastSeenAt)
    val initial: String get() = (displayName.ifBlank { username }.trim().firstOrNull() ?: '?').uppercase()
    val tone: Int get() = Math.floorMod(id, 3)
}

data class Sharing(
    val iShare: Boolean,
    val theyShare: Boolean,
    val myShareEnabled: Boolean,
    val theirShareEnabled: Boolean,
    val theyPausedGlobal: Boolean,
    val expired: Boolean,
    val expiresAt: String?,
    val secondsLeft: Int
)

data class Friend(
    val linkId: Int,
    val user: User,
    val sharing: Sharing,
    val location: Loc?
)

data class RequestItem(val linkId: Int, val user: User, val createdAt: String?)

data class Requests(val incoming: List<RequestItem>, val outgoing: List<RequestItem>)

data class Invite(val code: String, val expiresAt: String, val qrPayload: String)

fun parseLoc(o: JSONObject?): Loc? {
    if (o == null || o == JSONObject.NULL) return null
    return Loc(
        lat = o.optDouble("lat"),
        lng = o.optDouble("lng"),
        accuracy = if (o.isNull("accuracy")) null else o.optDouble("accuracy"),
        capturedAt = o.nullableStr("captured_at"),
        ageSeconds = o.optInt("age_seconds"),
        stale = o.optBoolean("stale")
    )
}

fun parseUser(o: JSONObject): User = User(
    id = o.optInt("id"),
    username = o.optString("username"),
    displayName = o.optString("display_name"),
    online = o.optBoolean("online"),
    lastSeenAt = o.nullableStr("last_seen_at")
)

fun parseMe(o: JSONObject): Me = Me(
    id = o.optInt("id"),
    username = o.optString("username"),
    displayName = o.optString("display_name"),
    online = o.optBoolean("online"),
    lastSeenAt = o.nullableStr("last_seen_at"),
    sharePaused = o.optBoolean("share_paused"),
    shareDurationHours = o.optInt("share_duration_hours", 24),
    location = parseLoc(o.optJSONObject("location"))
)

fun parseFriends(o: JSONObject): List<Friend> {
    val arr = o.optJSONArray("friends") ?: return emptyList()
    val out = ArrayList<Friend>(arr.length())
    for (i in 0 until arr.length()) {
        val f = arr.optJSONObject(i) ?: continue
        val sh = f.optJSONObject("sharing") ?: JSONObject()
        out.add(
            Friend(
                linkId = f.optInt("link_id"),
                user = parseUser(f.optJSONObject("user") ?: JSONObject()),
                sharing = Sharing(
                    iShare = sh.optBoolean("i_share"),
                    theyShare = sh.optBoolean("they_share"),
                    myShareEnabled = sh.optBoolean("my_share_enabled", true),
                    theirShareEnabled = sh.optBoolean("their_share_enabled", true),
                    theyPausedGlobal = sh.optBoolean("they_paused_global"),
                    expired = sh.optBoolean("expired"),
                    expiresAt = sh.nullableStr("expires_at"),
                    secondsLeft = sh.optInt("seconds_left")
                ),
                location = parseLoc(f.optJSONObject("location"))
            )
        )
    }
    return out
}

private fun parseRequestList(arr: org.json.JSONArray?): List<RequestItem> {
    if (arr == null) return emptyList()
    val out = ArrayList<RequestItem>(arr.length())
    for (i in 0 until arr.length()) {
        val r = arr.optJSONObject(i) ?: continue
        out.add(
            RequestItem(
                linkId = r.optInt("link_id"),
                user = parseUser(r.optJSONObject("user") ?: JSONObject()),
                createdAt = r.nullableStr("created_at")
            )
        )
    }
    return out
}

fun parseRequests(o: JSONObject): Requests = Requests(
    incoming = parseRequestList(o.optJSONArray("incoming")),
    outgoing = parseRequestList(o.optJSONArray("outgoing"))
)

fun parseInvite(o: JSONObject): Invite = Invite(
    code = o.optString("code"),
    expiresAt = o.optString("expires_at"),
    qrPayload = o.optString("qr_payload")
)
