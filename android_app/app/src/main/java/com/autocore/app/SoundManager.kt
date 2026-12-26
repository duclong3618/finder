package com.autocore.app

import android.content.Context
import android.media.AudioAttributes
import android.media.SoundPool
import android.os.Build

/**
 * SoundManager — Quản lý âm thanh UI cute khi bấm nút.
 * Dùng SoundPool để playback tức thì, không delay.
 */
object SoundManager {

    private var soundPool: SoundPool? = null
    private var soundClick: Int = 0
    private var soundSuccess: Int = 0
    private var soundError: Int = 0
    private var soundPop: Int = 0
    private var soundWhoosh: Int = 0

    private var loaded = false

    fun init(context: Context) {
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        soundPool = SoundPool.Builder()
            .setMaxStreams(5)
            .setAudioAttributes(attrs)
            .build()

        soundPool?.setOnLoadCompleteListener { _, _, status ->
            if (status == 0) loaded = true
        }

        // Load âm thanh từ raw resources
        soundClick  = soundPool?.load(context, R.raw.sound_click,   1) ?: 0
        soundSuccess = soundPool?.load(context, R.raw.sound_success, 1) ?: 0
        soundError  = soundPool?.load(context, R.raw.sound_error,   1) ?: 0
        soundPop    = soundPool?.load(context, R.raw.sound_pop,     1) ?: 0
        soundWhoosh = soundPool?.load(context, R.raw.sound_whoosh,  1) ?: 0
    }

    fun playClick()   = play(soundClick,  0.6f)
    fun playSuccess() = play(soundSuccess, 0.9f)
    fun playError()   = play(soundError,  0.8f)
    fun playPop()     = play(soundPop,    0.5f)
    fun playWhoosh()  = play(soundWhoosh, 0.4f)

    private fun play(soundId: Int, volume: Float) {
        if (!loaded || soundId == 0) return
        soundPool?.play(soundId, volume, volume, 1, 0, 1.0f)
    }

    fun release() {
        soundPool?.release()
        soundPool = null
        loaded = false
    }
}
