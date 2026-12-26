#!/usr/bin/env bash
# Build APK release cho Friendly (ky bang keystore trong friendly_app/keystore.properties).
# Chay: bash scripts/build_friendly.sh
set -euo pipefail

cd "$(dirname "$0")/.."
SDK="${ANDROID_HOME:-C:/Users/DUC LONG/AppData/Local/Android/Sdk}"
export ANDROID_HOME="$SDK"
export ANDROID_SDK_ROOT="$SDK"

cd friendly_app
printf 'sdk.dir=%s\n' "$SDK" > local.properties
./gradlew --no-daemon assembleRelease

echo "=== APK ==="
ls -l app/build/outputs/apk/release/app-release.apk
