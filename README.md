# AUTO CORE — Full Android Automation Suite (v1.2)

Hệ thống tự động hóa Android hoàn chỉnh bao gồm Backend xác thực License Key/HWID ký HMAC-SHA256, Telegram Admin Bot, Web Simulator trực quan và **cả 2 phiên bản ứng dụng Android** (AutoX.js APK và Android Native Kotlin Gradle project).

## Cấu trúc dự án

```text
auto-core/
├── .env.example
├── .gitignore
├── requirements.txt
├── Dockerfile
├── docker-compose.yml
├── start_local.ps1
├── README.md
├── server/                 # FastAPI + SQLite WAL + HMAC-SHA256 + Heartbeat
│   ├── __init__.py
│   ├── config.py
│   ├── database.py
│   ├── security.py
│   ├── schemas.py
│   └── main.py
├── bot/                    # Telegram Admin Bot dùng chung SQLite WAL
│   └── telegram_admin.py
├── android_client/         # Phiên bản AutoX.js v6/v7 (Build APK nhanh)
│   ├── project.json
│   └── main.js
├── android_app/            # Phiên bản Android Native Kotlin (Android Studio / Gradle)
│   ├── settings.gradle.kts
│   ├── build.gradle.kts
│   ├── gradle.properties
│   └── app/...
├── scripts/                # Obfuscator cho android_client/main.js
│   ├── package.json
│   └── obfuscate.js
├── simulator/              # Interactive Dark Tactical Web Simulator
│   └── index.html
└── tests/                  # Bộ kiểm thử Pytest E2E (8 kịch bản)
    └── test_e2e.py
```

---

## 1. Chạy Backend + Web Simulator tại máy tính

```bash
pip install -r requirements.txt
cp .env.example .env
uvicorn server.main:app --host 0.0.0.0 --port 8000 --reload
```
*(Trên Windows có thể chạy nhanh: `./start_local.ps1`)*

* **Web Simulator:** `http://127.0.0.1:8000/simulator`
* **Swagger API Docs:** `http://127.0.0.1:8000/docs`

### Chạy kiểm thử tự động Pytest
```bash
pytest -v tests/test_e2e.py
```

### Chạy Telegram Admin Bot
Điền `TELEGRAM_BOT_TOKEN` và `ADMIN_IDS` trong `.env`, sau đó chạy:
```bash
python bot/telegram_admin.py
```

### Triển khai VPS bằng Docker Compose
```bash
docker compose up -d --build
```

---

---

## 1b. Bán key tự động bằng VietQR

Luồng: khách nhắn `/mua` cho bot → bot tạo đơn + gửi ảnh QR VietQR → khách chuyển khoản đúng nội dung (mã đơn) → webhook cổng thanh toán gọi vào server → server khớp đơn, tự sinh License Key, lưu DB và gửi key lại đúng chat của khách.

**Cấu hình `.env`:**
```ini
PAYMENT_PROVIDER=sepay        # sepay | casso | payos
BANK_ID=970436                # 970436 Vietcombank, 970422 MB, 970407 Techcombank...
BANK_ACCOUNT=0123456789
BANK_ACCOUNT_NAME=NGUYEN VAN A
ORDER_PREFIX=FOCA
ORDER_TTL_MINUTES=30
SEPAY_WEBHOOK_API_KEY=...     # hoặc CASSO_SECURE_TOKEN / PAYOS_CHECKSUM_KEY
```

**Khai báo webhook** trên trang quản trị cổng thanh toán trỏ về:
```text
https://ten-mien-cua-ban/webhook/payment            # SePay / PayOS (mặc định theo PAYMENT_PROVIDER)
https://ten-mien-cua-ban/webhook/payment?provider=casso
```
* SePay: bật xác thực `Authorization: Apikey <SEPAY_WEBHOOK_API_KEY>`.
* Casso: header `Secure-Token: <CASSO_SECURE_TOKEN>`.
* PayOS: server tự kiểm tra `signature` bằng HMAC-SHA256 với `PAYOS_CHECKSUM_KEY`.

**API cho web/bot:**
| Method | Endpoint | Mô tả |
|---|---|---|
| GET | `/api/plans` | Bảng giá công khai |
| POST | `/api/orders` | Tạo đơn: `{"plan_id":"thuong","tg_chat_id":123}` → trả `code`, `tier`, `qr_url` (data URI PNG tự render), `qr_payload` (chuỗi EMVCo), `amount` |
| GET | `/api/orders/{code}` | Trạng thái đơn + key nếu đã thanh toán |
| POST | `/webhook/payment` | Cổng thanh toán gọi vào (idempotent theo mã giao dịch) |
| GET | `/admin/orders` | Danh sách đơn gần nhất (cần `X-Admin-Secret`) |

Ghi đè bảng giá bằng `PLANS_JSON`, ví dụ bán 2 bản 5.000đ:
```ini
PLANS_JSON=[{"id":"thuong","name":"Focalors Thường (30 ngày)","days":30,"price":5000,"tier":"std"},{"id":"pro","name":"Focalors Pro (30 ngày)","days":30,"price":5000,"tier":"pro"}]
```

**Hai bản bán song song:** `tier="std"` = bản Thường (profile STEALTH/BALANCED), `tier="pro"` = bản Pro (thêm Visual X Scan + profile TURBO). Tier lưu theo đơn → theo key → `/api/verify` trả về `tier` để app tự mở/khóa tính năng.

---

## 2. Build ứng dụng Android (2 lựa chọn)

### Lựa chọn A: Android Native App (`android_app/` — Khuyên dùng cho bản thương mại)
1. Mở thư mục `auto-core/android_app` bằng **Android Studio** (AGP 8.5, JDK 17).
2. Sửa `BASE_SERVER_URL` và `HMAC_SECRET` trong `app/build.gradle.kts` trùng khớp với `.env` của server.
3. Build file APK bằng menu **Build → Build APK(s)** hoặc chạy `./gradlew assembleRelease` (đã bật sẵn R8/ProGuard).
4. Cài APK lên máy Android → bật **Accessibility Service** + quyền **Overlay** → nhập License Key để mở Floating Panel.

### Lựa chọn B: AutoX.js APK (`android_client/`)
1. Sửa `BASE_SERVER` và `HMAC_SECRET` trong `android_client/main.js`.
2. (Tùy chọn) Làm rối mã trước khi build APK:
   ```bash
   cd scripts && npm install && npm run obfuscate
   ```
3. Mở dự án trong AutoX.js v6/v7 trên điện thoại và chọn **Build APK**.

---

## 3. FRIENDLY — Chia sẻ vị trí bạn bè (MVP)

Module mới, tách riêng khỏi Auto Core: web app responsive + API FastAPI + MongoDB Atlas (gói M0 miễn phí). Riêng phần license của Auto Core vẫn dùng SQLite cũ.

- Giao diện: `http://127.0.0.1:8000/friendly`
- Tài liệu kiến trúc & luồng người dùng: `docs/FRIENDLY_ARCHITECTURE.md`
- Mã nguồn: `friendly/` (db, service, api, web), test: `tests/test_friendly.py`
- Chạy test: `pytest -q tests/test_friendly.py`

Tính năng MVP: tài khoản, mã mời 6 số + QR, lời mời kết bạn có đồng thuận Đồng ý/Từ chối, bản đồ vị trí bạn bè thời gian thực, tạm dừng / thu hồi chia sẻ tức thì, chia sẻ có thời hạn, không lưu lịch sử di chuyển, xử lý mất mạng và dữ liệu cũ.

Nâng cấp đã có: cập nhật thời gian thực bằng SSE (`GET /api/friendly/events`, tự quay về polling khi đứt kết nối), giới hạn tần suất API (429 + `Retry-After`), đổi mật khẩu (thu hồi mọi phiên khác), đăng xuất mọi thiết bị (`POST /api/friendly/auth/logout-all`).

Định vị trên trình duyệt chỉ hoạt động với `localhost` hoặc HTTPS. Khi chạy trong mạng LAN bằng HTTP, hãy dùng HTTPS (hoặc mở trên chính máy chủ) để cấp quyền vị trí.

### Triển khai server lên cloud (không chạy trên máy cá nhân)

Server đã đóng gói bằng `Dockerfile`; cấu hình sẵn cho **Render** gói free trong `render.yaml`. Dữ liệu Friendly lưu trên **MongoDB Atlas** (gói M0 miễn phí) nên không cần ổ đĩa bền.

1. Tạo cluster MongoDB Atlas miễn phí (M0): https://www.mongodb.com/cloud/atlas/register
   - Tạo Database User (username + password).
   - Network Access → thêm `0.0.0.0/0` (cho Render kết nối).
   - Connect → Drivers → chép connection string dạng `mongodb+srv://...`.
2. Đẩy repo lên GitHub.
3. Vào Render → **New → Blueprint** → chọn repo → **Apply**. Khi được hỏi, điền `FRIENDLY_MONGODB_URI` bằng connection string Atlas.
4. Địa chỉ cloud: `https://<ten-service>.onrender.com/friendly` (Friendly), `/simulator` (Auto Core).
5. Cập nhật `serverUrl` trong `android_app/keystore.properties` thành URL cloud rồi build lại APK.

Biến môi trường Friendly: `FRIENDLY_MONGODB_URI` (bắt buộc), `FRIENDLY_MONGODB_DB` (mặc định `friendly`).
Chạy thử trên máy: đặt `FRIENDLY_MONGODB_URI` trong `.env` (hoặc `mongomock://local` để chạy tạm trong bộ nhớ, không cần Atlas).

### Build APK Android

```bash
bash scripts/setup_android_sdk.sh   # cài Android SDK (chỉ lần đầu)
bash scripts/build_release.sh      # build APK đã ký
```

Kết quả: `android_app/app/build/outputs/apk/release/app-release.apk` (ký bằng `android_app/focalors-release.jks`).

App Android có mục **Friendly — mã mời bạn bè**: bấm **QUÉT QR MÃ MỜI FRIENDLY** để mở camera quét QR trong mục “Mời” của bạn bè (cần quyền camera), sau đó sao chép mã hoặc mở trang Friendly kèm mã điền sẵn.

Kiểm tra giao diện web tự động (Chrome headless, chụp ảnh các màn hình):

```bash
node scripts/ui_check.mjs http://127.0.0.1:8000
```

---

## 4. FRIENDLY — App Android chia sẻ vị trí (riêng)

App Android native riêng biệt (package `com.friendly.app`, tên hiển thị **Friendly**) nằm trong `friendly_app/`, dùng chung API chia sẻ vị trí `/api/friendly` của server.

- Thiết kế: Cosmic Glassmorphism + Soft Neo-Brutalism + Minimal Dark UI. Design Tokens dùng chung ở `res/values/colors.xml`, `dimens.xml`, `styles.xml`; thành phần dùng chung: `CosmicBackgroundView`, `GlassCardView`, `AvatarView`, `BottomNavView`, `IconView`, `SkeletonView`, `EmptyIllustrationView`, `XToast`, `CosmicSliderView` (thanh trượt gradient xanh → tím, có sao và nút trắng, dùng để chọn thời hạn chia sẻ).
- 5 mục: **Bản đồ** (OSM/CARTO nền tối, marker theo avatar), **Bạn bè** (thêm bằng mã mời / quét QR, lời mời đã gửi, danh sách), **Mời** (mã 6 số + QR + chia sẻ), **Xác nhận** (đồng ý/từ chối, chọn thời hạn), **Cài đặt** (hồ sơ, tạm dừng toàn bộ, thời hạn mặc định, đổi mật khẩu, đăng xuất mọi thiết bị).
- Chi tiết bạn bè: vị trí trên bản đồ, khoảng cách, dữ liệu cũ, tạm dừng/chia sẻ lại, gia hạn, xoá bạn.
- Vị trí chỉ lấy khi app đang mở; chỉ gửi khi di chuyển > 25 m hoặc sau 30 giây; ẩn khi tạm dừng toàn bộ; lưu vị trí chờ gửi khi mất mạng.
- URL máy chủ mặc định lấy từ `friendly_app/keystore.properties` (`serverUrl`) và có thể sửa ngay ở màn hình đăng nhập.

```bash
bash scripts/build_friendly.sh   # build APK đã ký
# Kết quả: friendly_app/app/build/outputs/apk/release/app-release.apk
```
