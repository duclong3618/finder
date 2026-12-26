#!/usr/bin/env bash
# Build APK release da ky bang keystore trong android_app/keystore.properties.
# Chuan bi lan dau: bash scripts/setup_android_sdk.sh
# Chay: bash scripts/build_release.sh
set -euo pipefail

cd "$(dirname "$0")/.."
SDK="${ANDROID_HOME:-C:/Users/DUC LONG/AppData/Local/Android/Sdk}"
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"

cd android_app

# local.properties: dung forward slash de duong dan co dau cach van hop le.
printf 'sdk.dir=%s\n' "$SDK" > local.properties

# Gradle wrapper 8.9 (tu tai neu chua co).
./gradlew --no-daemon assembleRelease

echo "=== APK ==="
ls -l app/build/outputs/apk/release/app-release.apk
