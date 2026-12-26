# AUTO CORE v2.0 — Android Native App (X-Hunter AdBuster + Tactical HUD)

Ứng dụng Android Native viết bằng **Kotlin** (không phụ thuộc AutoX.js), tích hợp bộ động cơ **X-Hunter (`AdDismissalEngine.kt`)** xử lý toàn bộ 8 nhóm tình huống dấu X và bẫy quảng cáo trên di động, cùng giao diện Dark Tactical và Floating HUD dạng viên thuốc thu gọn/mở rộng.

## 8 lớp xử lý dấu X trong `AdDismissalEngine.kt`
1. **Countdown Lock**: Nhận diện regex đồng hồ đếm ngược (`5s`, `00:14`, `Nhận thưởng sau 12s`, `Reward in 8s`) để chờ đủ thời gian, tránh bấm sớm mất xu.
2. **Trap Guard & Coordinate Blacklist**: Nếu bấm vào X giả bị nhảy sang CH Play / Chrome trong 3.5 giây → tự động đưa tọa độ đó vào danh sách đen (bán kính 40dp) và bật ngược lại app mục tiêu.
3. **Multi-SDK & Unicode X Matcher**: Khớp ký tự `X`, `×`, `✕`, `✖`, `✗`, từ khóa VI/EN và Resource ID của các SDK quảng cáo phổ biến (AdMob, Pangle/TikTok, Mintegral, AppLovin, Unity Ads, Vungle, Meta) + danh sách Remote Config.
4. **Quảng cáo 2 tầng (`>>`)**: Tự bấm nút chuyển tiếp tầng 1 rồi chờ X thật ở màn hình End-Card.
5. **Hộp thoại giữ chân**: Tự chọn *Tiếp tục xem* nếu chưa đủ thời gian thưởng, hoặc *Thoát/Đóng* nếu bị kẹt quá lâu.
6. **Corner Geometry Heuristic**: Tìm nút X chỉ là icon không chữ/không ID ở góc trên-phải & trên-trái (18dp–64dp, tỷ lệ gần vuông), tự động loại trừ nút loa (Mute), AdChoices, Info (`i`, `?`).
7. **Visual Screenshot X-Detector (Android 11+ / API 30+)**: Dùng `AccessibilityService.takeScreenshot()` chụp 2 vùng góc nhỏ (110dp×110dp) tìm cụm dấu X vẽ bằng WebView/OpenGL Canvas mà cây Accessibility không đọc được, sau đó giải phóng `Bitmap` ngay lập tức để giữ RAM dưới 60MB.
8. **Anti-Stuck Escalation**: Theo dõi mã băm giao diện (`fingerprint`); nếu kẹt quá lâu sẽ leo thang `GLOBAL_ACTION_BACK` → Safe Corner Fallback (né điểm blacklist) → mở lại app.

## Friendly — quét QR mã mời bạn bè (v2.2.0)
- Nút **QUÉT QR MÃ MỜI FRIENDLY** ở cuối màn hình chính mở `QrScanActivity` (CameraX + ML Kit, nhận dạng offline).
- QR hợp lệ: `https://<server>/friendly?invite=123456` hoặc chuỗi 6 chữ số.
- Sau khi quét: **SAO CHÉP MÃ** hoặc **MỞ FRIENDLY** (mở trình duyệt tới `<server>/friendly?invite=<mã>`).
- Cần quyền CAMERA (xin khi mở màn hình quét).

## Cách build file APK (2 cách)
* **Cách 1 — Cloud miễn phí (không tốn RAM PC):** Đẩy thư mục này lên GitHub repo → vào tab **Actions** → chạy workflow `Build Auto Core v2 APK` → tải file `.apk` trong mục Artifacts.
* **Cách 2 — Android Studio / CLI:** Mở thư mục `auto-core-android-v2` trong Android Studio (JDK 17) → sửa `BASE_SERVER_URL` và `HMAC_SECRET` trong `app/build.gradle.kts` → **Build → Build APK(s)**.
