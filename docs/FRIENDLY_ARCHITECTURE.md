# FRIENDLY — Kiến trúc, luồng người dùng và phạm vi MVP

## 1. Lựa chọn công nghệ cho MVP

| Yêu cầu đề bài | MVP đã chọn | Lý do |
|---|---|---|
| Frontend Kotlin/Flutter | Web app responsive (HTML/CSS/JS thuần) | Repo đã có server FastAPI phục vụ web; không cần thêm SDK để chạy thử ngay. Cùng một bộ API có thể dùng cho app Kotlin/Flutter ở bước sau. |
| Backend Firebase / Auth Firebase / Firestore | FastAPI + MongoDB Atlas (gói M0 miễn phí) + token đăng nhập | Dữ liệu Friendly nằm trên cloud, không cần ổ đĩa bền khi deploy. Module tách riêng, không sửa tính năng Auto Core. |
| Google Maps / Mapbox | Leaflet + OpenStreetMap (bộ lọc CSS tông tối) | Không cần API key. Có thể đổi sang Google Maps/Mapbox sau mà không đổi logic. |
| Fused Location Provider | `navigator.geolocation.watchPosition` | Cùng ý tưởng: chỉ cập nhật khi app mở, tiết kiệm pin, không theo dõi ngầm. Bản Android sẽ dùng Fused Location với cùng API `/api/friendly/location`. |

Toàn bộ mã nguồn mới nằm trong `friendly/`, gắn vào FastAPI hiện có qua `server/main.py`. Dữ liệu nằm ở database MongoDB Atlas riêng (`FRIENDLY_MONGODB_URI`, tên DB `FRIENDLY_MONGODB_DB` mặc định `friendly`).

## 2. Kiến trúc

```text
┌──────────────────────────────────────────────────────────────┐
│  friendly/web  (UI — 6 màn hình, cosmic glassmorphism)       │
│  index.html · styles.css · app.js                            │
│  - router hash: #/home #/friends #/invite #/consent          │
│                 #/friend/:id #/settings                      │
│  - state + render + polling 12s + hàng đợi vị trí offline    │
└───────────────▲──────────────────────────────┬───────────────┘
                │ JSON (Bearer token)          │ Leaflet tiles
┌───────────────┴──────────────────────────────┴───────────────┐
│  friendly/api.py   — HTTP layer (Pydantic schema, auth)      │
├──────────────────────────────────────────────────────────────┤
│  friendly/service.py — business logic                        │
│  tài khoản · mã mời · lời mời/đồng thuận · chia sẻ · vị trí  │
├──────────────────────────────────────────────────────────────┤
│  friendly/db.py — data layer (MongoDB Atlas, tách khỏi licenses)│
└──────────────────────────────────────────────────────────────┘
```

Tách 3 lớp: **UI** (`web/`) — **API** (`api.py`) — **nghiệp vụ** (`service.py`) — **dữ liệu** (`db.py`).

### Mô hình dữ liệu

| Collection | Ý nghĩa |
|---|---|
| `users` | Tài khoản, tên hiển thị, mật khẩu băm PBKDF2, cờ `share_paused`, thời hạn mặc định. |
| `sessions` | Token đăng nhập (lưu băm SHA-256), hạn 30 ngày. |
| `invites` | Mã mời 6 số, mỗi tài khoản 1 mã đang hiệu lực, hạn 24 giờ. |
| `links` | Quan hệ bạn bè + đồng thuận: người gửi, người nhận, trạng thái `pending/accepted/declined`, cờ chia sẻ từng chiều, `expires_at`. |
| `locations` | **Mỗi người dùng tối đa 1 dòng**: vĩ độ, kinh độ, sai số, thời điểm đo. Mỗi lần cập nhật ghi đè dòng cũ → không có lịch sử di chuyển. |

## 3. Luồng người dùng

### 3.1 Kết nối bạn bè và đồng thuận
1. **A** mở **Mời** → nhận mã 6 số + QR (hạn 24 giờ).
2. **B** nhập mã (hoặc quét QR mở web kèm mã điền sẵn) ở **Bạn bè** → gửi lời mời.
3. **A** mở **Xác nhận** → thấy lời mời, chọn thời hạn (1 giờ … 7 ngày) → **Đồng ý** hoặc **Từ chối**.
4. Khi đồng ý: cả hai thấy vị trí của nhau tới khi hết hạn.
5. Nếu cả hai cùng gửi lời mời cho nhau: lời mời thứ hai tự động được chấp nhận (cả hai đã chủ động).

### 3.2 Xem vị trí
- **Bản đồ (Home):** vị trí của bạn + bạn bè còn hiệu lực chia sẻ. Vị trí cũ hơn 5 phút bị làm mờ và gắn nhãn “Dữ liệu cũ”.
- **Bạn bè:** danh sách, trạng thái chia sẻ, khoảng cách, lời mời đã gửi.
- **Chi tiết bạn bè:** thời điểm cập nhật, sai số, trạng thái hai chiều, điều khiển chia sẻ và xoá bạn.

### 3.3 Tạm dừng / thu hồi
- **Tạm dừng với một người bạn:** nút trong Friend Detail → cờ chia sẻ của bạn về phía người đó = 0. Có hiệu lực ngay ở lần đọc kế tiếp.
- **Tạm dừng toàn bộ:** công tắc trong Settings → không ai thấy vị trí của bạn; app cũng ngừng gửi vị trí lên server.
- **Chia sẻ lại / gia hạn:** bật lại cờ chia sẻ và đặt `expires_at` mới.
- **Xoá bạn:** xoá liên kết → cắt chia sẻ cả hai chiều ngay lập tức.

### 3.4 Hết hạn
- `links.expires_at` do người đồng ý chọn (mặc định 24 giờ, tối đa 7 ngày).
- Hết hạn: vẫn giữ quan hệ bạn bè nhưng cả hai chiều đều ẩn vị trí; giao diện hiện “Chia sẻ đã hết hạn” và nút gia hạn.

## 4. Yêu cầu kỹ thuật và cách đáp ứng

| Yêu cầu | Cách làm trong MVP |
|---|---|
| Xử lý dữ liệu vị trí an toàn | Mật khẩu băm PBKDF2; token băm SHA-256; mọi API dữ liệu cần Bearer token. |
| Phân quyền theo tài khoản | Chỉ chủ tài khoản xem/sửa dữ liệu của mình; chỉ bạn bè `accepted` của liên kết mới đọc được vị trí; người ngoài nhận 404. |
| Hết hạn chia sẻ | `expires_at` kiểm tra ở mọi lần đọc; mặc định 24 giờ; gia hạn thủ công. |
| Không lưu lịch sử mặc định | Bảng `locations` có khoá chính `user_id`; mỗi lần ghi đè vị trí cũ. |
| Thu hồi tức thì | Tắt cờ chia sẻ / tạm dừng toàn bộ / xoá liên kết → có hiệu lực ở request kế tiếp. |
| Mất mạng và dữ liệu cũ | Web lưu bản dữ liệu gần nhất vào `localStorage` để xem offline; vị trí chưa gửi được xếp hàng và tự gửi lại khi có mạng; server bỏ qua vị trí cũ gửi muộn hơn; UI đánh dấu “Dữ liệu cũ” sau 5 phút. |
| Tối ưu pin | `watchPosition` độ chính xác thấp, cache 30 giây; chỉ gửi khi di chuyển > 25 m hoặc sau 30 giây; tạm dừng gửi khi tạm dừng chia sẻ; polling 12 giây và dừng khi tab ẩn/offline. |
| Từ chối quyền | Trạng thái rõ ràng khi bị từ chối / không có GPS / hết giờ chờ, kèm nút “Thử lại” và gợi ý HTTPS hoặc localhost. |

### API chính (`/api/friendly`)

| Method | Endpoint | Mục đích |
|---|---|---|
| POST | `/auth/register`, `/auth/login`, `/auth/logout` | Tài khoản |
| POST | `/auth/change-password`, `/auth/logout-all` | Đổi mật khẩu (thu hồi phiên khác), đăng xuất mọi thiết bị |
| GET | `/events?token=...` | Kênh SSE: phát sự kiện `sync` khi dữ liệu của bạn thay đổi |
| GET / PATCH | `/me` | Hồ sơ, tạm dừng toàn bộ, thời hạn mặc định |
| GET | `/invite` · POST `/invite/regenerate` | Mã mời + QR (data URI PNG) |
| POST / GET | `/requests` | Gửi / xem lời mời |
| POST | `/requests/{id}/accept`, `/decline` | Đồng ý / từ chối (nhận `hours`) |
| GET | `/friends`, `/friends/{id}` | Danh sách / chi tiết bạn bè |
| POST | `/friends/{id}/share` | Tạm dừng / chia sẻ lại / gia hạn (`enabled`, `hours`) |
| DELETE | `/friends/{id}` | Xoá bạn, thu hồi ngay |
| POST | `/location` | Gửi vị trí mới nhất (`lat`, `lng`, `accuracy`, `captured_at`) |

## 5. Các trạng thái giao diện
- **Loading:** khung xương (skeleton) cho danh sách, thẻ yêu cầu và màn hình mời.
- **Empty:** chưa có bạn bè, chưa có lời mời, chưa có vị trí.
- **Error:** banner lỗi kết nối, lỗi dữ liệu, lỗi quyền vị trí; nút thử lại; dữ liệu cache khi offline.
- **Toast:** phản hồi sau mỗi hành động (gửi lời mời, đồng ý, tạm dừng, sao chép mã…).

## 6. Kiểm thử
`tests/test_friendly.py` kiểm tra: xác thực, mã mời/QR, đồng thuận/từ chối, phân quyền, tạm dừng, thu hồi, hết hạn/gia hạn, một vị trí mới nhất, dữ liệu cũ, mã lỗi đầu vào và việc phục vụ trang web.

## 7. Việc nâng cao

Đã làm:
- **Realtime SSE** (`friendly/events.py`, `GET /api/friendly/events`): thay polling 12 giây; mỗi thay đổi dữ liệu tăng số phiên bản của người liên quan và đẩy sự kiện `sync`; client tự quay lại polling nếu kết nối đứt.
- **Giới hạn tần suất** (`friendly/ratelimit.py`): cửa sổ trượt theo IP (đăng ký, đăng nhập) và theo tài khoản (gửi lời mời, tạo mã mới, gửi vị trí); vượt hạn mức trả 429 kèm `Retry-After`.
- **Bảo mật tài khoản**: đổi mật khẩu (thu hồi mọi phiên cũ, cấp phiên mới cho thiết bị hiện tại), đăng xuất mọi thiết bị.

Đã bổ sung (hoàn thiện để triển khai):
- **Cloud**: `Dockerfile` + `render.yaml` (Render Blueprint, ổ đĩa bền `/app/data`) để server chạy trên cloud, không phụ thuộc máy cá nhân.
- **APK Android**: build release đã ký bằng `scripts/build_release.sh`; kết quả `android_app/app/build/outputs/apk/release/app-release.apk`.
- **Kiểm thử giao diện**: `scripts/ui_check.mjs` dùng Chrome headless (CDP) đăng ký tài khoản mẫu, tạo bạn bè, chụp ảnh 6 màn hình ở cỡ điện thoại và máy tính; ảnh mẫu ở `docs/screenshots/`.
- **Quét QR mã mời Friendly trong app Android**: `QrScanActivity` (CameraX + ML Kit, chạy offline) quét QR dạng `.../friendly?invite=123456` hoặc mã 6 số; sau khi quét có nút Sao chép mã và Mở Friendly kèm mã điền sẵn.

Còn lại:
1. Đăng nhập Firebase Auth + Firestore / FCM cho app Kotlin hoặc Flutter (dùng cùng hợp đồng API).
2. Thông báo đẩy khi có lời mời hoặc khi bạn bè cập nhật.
3. Định vị nền có kiểm soát (foreground service) trên Android.
4. Chặn người dùng, xác minh email, quên mật khẩu.
5. Nhật ký bảo mật, quản trị và sao lưu; mã hoá cột nhạy cảm.
6. Mã mời dùng một lần, danh bạ bạn bè nhiều nhóm, chế độ bóng (ghost mode) theo lịch.
