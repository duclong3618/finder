package com.friendly.app

import android.app.Application
import org.osmdroid.config.Configuration
import java.io.File

class XApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Repo.init(this)
        Configuration.getInstance().apply {
            userAgentValue = packageName
            osmdroidBasePath = File(filesDir, "osmdroid")
            osmdroidTileCache = File(filesDir, "osmdroid/tiles")
        }
    }
}
