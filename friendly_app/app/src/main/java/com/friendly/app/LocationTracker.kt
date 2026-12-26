package com.friendly.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Looper
import androidx.core.content.ContextCompat

/** Lấy vị trí khi app đang mở (GPS + mạng), không theo dõi ngầm để tiết kiệm pin. */
class LocationTracker(private val context: Context) {

    private val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
    private var callback: ((Location) -> Unit)? = null
    private var listening = false

    private val listener = LocationListener { location -> callback?.invoke(location) }

    fun hasPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    @SuppressLint("MissingPermission")
    fun start(onLocation: (Location) -> Unit) {
        callback = onLocation
        if (!hasPermission()) return
        try {
            val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
                .filter { runCatching { lm.isProviderEnabled(it) }.getOrDefault(false) }

            providers.mapNotNull {
                runCatching { lm.getLastKnownLocation(it) }.getOrNull()
            }.maxByOrNull { it.time }?.let { onLocation(it) }

            if (!listening) {
                for (provider in providers) {
                    runCatching {
                        lm.requestLocationUpdates(provider, 20_000L, 25f, listener, Looper.getMainLooper())
                    }
                }
                listening = providers.isNotEmpty()
            }
        } catch (_: SecurityException) {
            // Thiếu quyền: bỏ qua
        }
    }

    fun stop() {
        if (listening) {
            runCatching { lm.removeUpdates(listener) }
            listening = false
        }
    }
}
