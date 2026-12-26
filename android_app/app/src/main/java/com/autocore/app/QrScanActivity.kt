package com.autocore.app

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/** Tách mã mời Friendly (6 chữ số) từ nội dung QR. */
object FriendlyQr {
    private val inviteParam = Regex("(?i)[?&#]invite=(\\d{6})(?:\\D|$)")
    private val sixDigits = Regex("^\\d{6}$")

    fun parse(payload: String?): String? {
        val text = payload?.trim().orEmpty()
        if (text.isEmpty()) return null
        inviteParam.find(text)?.let { return it.groupValues[1] }
        return if (sixDigits.matches(text)) text else null
    }
}

/**
 * Màn hình quét QR bằng camera để lấy mã mời Friendly.
 * QR do Friendly tạo có dạng https://<server>/friendly?invite=123456.
 * Sau khi quét: sao chép mã hoặc mở trang Friendly kèm mã điền sẵn.
 */
class QrScanActivity : AppCompatActivity() {

    private lateinit var previewView: PreviewView
    private lateinit var tvQrStatus: TextView
    private lateinit var tvQrCode: TextView
    private lateinit var btnCopyCode: Button
    private lateinit var btnOpenFriendly: Button
    private lateinit var btnRescan: Button

    private var cameraProvider: ProcessCameraProvider? = null
    private var analysisExecutor: ExecutorService? = null
    private val scanner by lazy { BarcodeScanning.getClient() }
    private val handled = AtomicBoolean(false)
    private var scannedCode: String? = null

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) startCamera() else showPermissionDenied()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_qr_scan)

        previewView = findViewById(R.id.qrPreview)
        tvQrStatus = findViewById(R.id.tvQrStatus)
        tvQrCode = findViewById(R.id.tvQrCode)
        btnCopyCode = findViewById(R.id.btnCopyCode)
        btnOpenFriendly = findViewById(R.id.btnOpenFriendly)
        btnRescan = findViewById(R.id.btnRescan)

        findViewById<Button>(R.id.btnCloseScan).setOnClickListener { finish() }
        btnRescan.setOnClickListener { rescan() }
        btnCopyCode.setOnClickListener { copyCode() }
        btnOpenFriendly.setOnClickListener { openFriendly() }

        showScanningUi()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera()
        } else {
            tvQrStatus.text = "Cần quyền camera để quét QR mã mời."
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun showScanningUi() {
        scannedCode = null
        tvQrStatus.text = "Đưa mã QR trong mục “Mời” của Friendly vào khung."
        tvQrCode.text = "------"
        tvQrCode.visibility = TextView.VISIBLE
        btnCopyCode.visibility = Button.GONE
        btnOpenFriendly.visibility = Button.GONE
        btnRescan.text = "Quét lại"
    }

    private fun showPermissionDenied() {
        tvQrStatus.text = "Bạn chưa cấp quyền camera. Hãy cấp quyền để quét QR mã mời."
        btnRescan.text = "Cấp quyền camera"
    }

    private fun rescan() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            permissionLauncher.launch(Manifest.permission.CAMERA)
            return
        }
        handled.set(false)
        showScanningUi()
        if (cameraProvider == null) startCamera()
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            try {
                val provider = future.get()
                cameraProvider = provider

                val preview = Preview.Builder().build().also {
                    it.setSurfaceProvider(previewView.surfaceProvider)
                }
                val analysis = ImageAnalysis.Builder()
                    .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                    .build()

                val executor = analysisExecutor ?: Executors.newSingleThreadExecutor().also { analysisExecutor = it }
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
                tvQrStatus.text = "Không mở được camera: ${e.message ?: "lỗi không xác định"}"
            }
        }, ContextCompat.getMainExecutor(this))
    }

    private fun onBarcodes(barcodes: List<Barcode>) {
        if (handled.get()) return
        for (barcode in barcodes) {
            val code = FriendlyQr.parse(barcode.rawValue) ?: continue
            if (handled.compareAndSet(false, true)) {
                runOnUiThread { onCodeScanned(code) }
                return
            }
        }
    }

    private fun onCodeScanned(code: String) {
        scannedCode = code
        vibrate()
        tvQrStatus.text = "Đã đọc mã mời Friendly:"
        tvQrCode.text = code.chunked(1).joinToString(" ")
        tvQrCode.visibility = TextView.VISIBLE
        btnCopyCode.visibility = Button.VISIBLE
        btnOpenFriendly.visibility = Button.VISIBLE
        btnRescan.text = "Quét lại"
    }

    private fun vibrate() {
        try {
            val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            vibrator.vibrate(VibrationEffect.createOneShot(60, VibrationEffect.DEFAULT_AMPLITUDE))
        } catch (e: Exception) {
            // Thiết bị không có rung: bỏ qua
        }
    }

    private fun copyCode() {
        val code = scannedCode ?: return
        val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText("Friendly invite", code))
        Toast.makeText(this, "Đã sao chép mã mời $code", Toast.LENGTH_SHORT).show()
    }

    private fun openFriendly() {
        val code = scannedCode ?: return
        val base = ConfigStore.loadServerUrl(this).trimEnd('/').ifBlank { BuildConfig.BASE_SERVER_URL.trimEnd('/') }
        val url = "$base/friendly?invite=$code"
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (e: Exception) {
            Toast.makeText(this, "Không mở được trình duyệt. Mã mời: $code", Toast.LENGTH_LONG).show()
        }
    }

    override fun onDestroy() {
        try {
            cameraProvider?.unbindAll()
            scanner.close()
        } catch (e: Exception) {
            // bỏ qua khi đóng
        }
        analysisExecutor?.shutdown()
        super.onDestroy()
    }
}
