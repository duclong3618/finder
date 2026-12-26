#!/usr/bin/env bash
# Cai Android SDK (platform-tools + platform 34 + build-tools 34.0.0) de build APK release.
# Chay: bash scripts/setup_android_sdk.sh
# Luu y: thu muc profile co dau cach ("C:\Users\DUC LONG") nen phai goi sdkmanager.bat
# qua duong dan 8.3 (DUCLON~1) va qua file .bat, neu goi truc tiep bang bash se bi cat lam 2.
set -euo pipefail

PY="$(cd "$(dirname "$0")/.." && pwd)/.venv/Scripts/python.exe"
[ -x "$PY" ] || PY=python
SDK="${LOCALAPPDATA}/Android/Sdk"
TMP="/tmp/android_setup"
mkdir -p "$TMP" "$SDK"
cd "$TMP"

SDK_WIN=$(cygpath -w "$SDK")
SDK_SHORT=$(powershell -NoProfile -Command "(New-Object -ComObject Scripting.FileSystemObject).GetFolder('$SDK_WIN').ShortPath" | tr -d '\r')
[ -n "$SDK_SHORT" ] || SDK_SHORT="$SDK_WIN"
echo "SDK: $SDK_SHORT"

echo "[1/3] Tai commandline-tools..."
if [ ! -f "$SDK/cmdline-tools/latest/bin/sdkmanager.bat" ]; then
  curl -fsSL -o tools.zip "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip"
  "$PY" -c "import zipfile; zipfile.ZipFile('tools.zip').extractall('tools_unzip')"
  rm -rf "$SDK/cmdline-tools/latest"
  mkdir -p "$SDK/cmdline-tools"
  mv tools_unzip/cmdline-tools "$SDK/cmdline-tools/latest"
fi

echo "[2/3] Tai platform-tools, android-34, build-tools 34.0.0 (kem chap nhan license)..."
"$PY" -c "open('yes.txt','w').write('y\n'*80+'n\n'*5)"
TMP_WIN=$(cygpath -w "$TMP")
cat > install_sdk.bat <<EOF
@echo off
set "SDK=$SDK_SHORT"
call "%SDK%\\cmdline-tools\\latest\\bin\\sdkmanager.bat" --sdk_root="%SDK%" --licenses < "$TMP_WIN\\yes.txt"
call "%SDK%\\cmdline-tools\\latest\\bin\\sdkmanager.bat" --sdk_root="%SDK%" "platform-tools" "platforms;android-34" "build-tools;34.0.0"
echo SDK_INSTALL_EXIT=%ERRORLEVEL%
EOF
cmd //c "$(cygpath -w "$TMP/install_sdk.bat")"

echo "[3/3] Kiem tra..."
ls -1 "$SDK"
echo "SETUP_OK (Gradle 8.9 se tu tai o lan build dau qua ./gradlew)"
