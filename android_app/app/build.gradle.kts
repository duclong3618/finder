import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Thông tin ký release + cấu hình server: KHÔNG commit (xem .gitignore)
val releaseProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.autocore.app"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.autocore.app"
        minSdk = 26
        targetSdk = 34
        versionCode = 4
        versionName = "2.2.0"

        val serverUrl = releaseProps.getProperty("serverUrl", "http://192.168.1.10:8000")
        val hmacSecret = releaseProps.getProperty("hmacSecret", "CHANGE_ME_HMAC_SIGNING_KEY_999")
        buildConfigField("String", "BASE_SERVER_URL", "\"$serverUrl\"")
        buildConfigField("String", "HMAC_SECRET", "\"$hmacSecret\"")
    }

    buildFeatures {
        buildConfig = true
    }

    signingConfigs {
        create("release") {
            val storePath = releaseProps.getProperty("storeFile")
            if (storePath != null) {
                storeFile = rootProject.file(storePath)
                storePassword = releaseProps.getProperty("storePassword")
                keyAlias = releaseProps.getProperty("keyAlias")
                keyPassword = releaseProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // Tắt rút gọn để bản release chạy ổn định ngay, không cần giữ rule phức tạp
            isMinifyEnabled = false
            isShrinkResources = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            signingConfig = signingConfigs.getByName("release")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")

    // Quét QR bằng camera cho mã mời Friendly
    implementation("androidx.camera:camera-core:1.3.4")
    implementation("androidx.camera:camera-camera2:1.3.4")
    implementation("androidx.camera:camera-lifecycle:1.3.4")
    implementation("androidx.camera:camera-view:1.3.4")
    implementation("com.google.mlkit:barcode-scanning:17.2.0")
}
