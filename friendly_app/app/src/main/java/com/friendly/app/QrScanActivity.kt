package com.friendly.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.view.View
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.friendly.app.databinding.ActivityQrScanBinding
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Tách mã mời 6 số từ nội dung QR (dạng ...?invite=123456 hoặc 123456). */
object InviteQr {
    private val inviteParam = Regex("(?i)[?&#]invite=(\\d{6})(?:\\D|$)")
    private val sixDigits = Regex("^\\d{6}$")

    fun parse(payload: String?): String? {
        val text = payload?.trim().orEmpty()
        if (text.isEmpty()) return null
        inviteParam.find(text)?.let { return it.groupValues[1] }
        return if (sixDigits.matches(text)) text else null
    }
}

/** Quét QR mã mời bằng camera (chạy offline bằng ML Kit). */
class QrScanActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_CODE = "code"
    }

    private lateinit var b: ActivityQrScanBinding
    private var cameraProvider: ProcessCameraProvider? = null
    private var analysisExecutor: ExecutorService? = null
    private val scanner by lazy { BarcodeScanning.getClient() }
    private val handled = AtomicBoolean(false)

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) startCamera() else showPermissionDenied()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        b = ActivityQrScanBinding.inflate(layoutInflater)
        setContentView(b.root)

        b.btnCloseScan.setOnClickListener { it.haptic(); finish() }
        b.btnGrantCamera.setOnClickListener {
            it.haptic()
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera()
        } else {
            b.tvScanStatus.text = "Cần quyền camera để quét mã QR mời."
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun showPermissionDenied() {
        b.tvScanStatus.text = "Bạn chưa cấp quyền camera. Hãy cấp quyền để quét mã QR mời."
        b.btnGrantCamera.visibility = View.VISIBLE
    }

    private fun startCamera() {
        b.btnGrantCamera.visibility = View.GONE
        b.tvScanStatus.text = "Đưa mã QR trong mục “Mời” của bạn bè vào khung."
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            try {
                val provider = future.get()
                cameraProvider = provider

                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(b.qrPreview.surfaceProvider)
                }
                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()

                val executor = analysisExecutor ?: Executors.newSingleThreadExecutor().also {
                    analysisExecutor = it
                }
                analysis.setAnalyzer(executor) { proxy ->
                    val media = proxy.image
                    if (media == null || handled.get()) {
                        proxy.close()
                        return@setAnalyzer
                    }
                    val image = InputImage.fromMediaImage(media, proxy.imageInfo.rotationDegrees)
                    scanner.process(image)
                        .addOnSuccessListener { barcodes -> onBarcodes(barcodes) }
                        .addOnCompleteListener { proxy.close() }
                }

                provider.unbindAll()
                provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
            } catch (e: Exception) {
                b.tvScanStatus.text = "Không mở được camera: ${e.message ?: "lỗi không xác định"}"
                b.btnGrantCamera.visibility = View.VISIBLE
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun onBarcodes(barcodes: List<Barcode>) {
        if (handled.get()) return
        for (barcode in barcodes) {
            val code = InviteQr.parse(barcode.rawValue) ?: continue
            if (handled.compareAndSet(false, true)) {
                runOnUiThread { deliver(code) }
                return
            }
        }
    }

    private fun deliver(code: String) {
        b.root.haptic()
        b.tvScanStatus.text = "Đã đọc mã mời $code"
        setResult(RESULT_OK, Intent().putExtra(EXTRA_CODE, code))
        finish()
    }

    override fun onDestroy() {
        runCatching {
            cameraProvider?.unbindAll()
            scanner.close()
        }
        analysisExecutor?.shutdown()
        super.onDestroy()
    }
}
