# Arcana Duel — Game Đấu Bài Đối Kháng (Yu-Gi-Oh! Style)

Ứng dụng đấu bài đối kháng 1v1 lấy cảm hứng từ Yu-Gi-Oh!, đã loại bỏ hoàn toàn phần định vị cũ. Tích hợp sẵn **40 lá bài kèm ảnh thật tải về local**, **Deck Builder**, **phòng mã đấu 6 ký tự**, **Rank Elo**, **AI Bot**, **SSE realtime bằng ticket ngắn hạn**, và **CAPTCHA toán học tự chế**.

## Tính năng nổi bật

- **Đấu bài 1v1 kiểu Yu-Gi-Oh!:**
  - 8000 LP, 5 ô Quái thú, 5 ô Phép/Bẫy, Mộ bài, Phase `Main → Battle → End`.
  - Triệu hồi thường (ATK/DEF), hiến tế (cấp 5–6 cần 1, cấp 7+ cần 2), đổi tư thế.
  - 10 lá Phép (`Pot of Greed`, `Raigeki`, `Dark Hole`, `Monster Reborn`, `MST`, `Axe of Despair`, `Fissure`, `Dian Keto`, `Ookazi`, `Swords of Revealing Light`).
  - 6 lá Bẫy tự kích hoạt khi bị tấn công (`Mirror Force`, `Magic Cylinder`, `Sakuretsu Armor`, `Trap Hole`, `Draining Shield`, `Ring of Destruction`).
  - Chống gian lận phía server: đối thủ không bao giờ nhận được dữ liệu bài trên tay hoặc lá úp.
- **3 chế độ chơi:**
  - **Đấu luyện với AI Bot** (vào trận ngay).
  - **Phòng Mã Đấu 6 ký tự** để rủ bạn bè chơi trực tiếp.
  - **Đấu Rank (Elo)** tự động ghép cặp + Bảng xếp hạng (Bronze → Silver → Gold → Platinum → Legend → King of Games).
- **Custom bộ bài (Deck Builder):** tạo/sửa/xóa/chọn bộ bài 20–40 lá (tối đa 3 bản mỗi lá), tìm kiếm & lọc theo loại Quái/Phép/Bẫy.
- **CAPTCHA toán học tự chế (xác thực server-side, dùng 1 lần):**
  - **Đăng nhập:** bắt buộc giải **phương trình bậc 2** ($ax^2 + bx + c = 0$, nghiệm nguyên đẹp).
  - **Nhập sai mật khẩu 3 lần:** tự động bật khóa bảo mật bắt giải **bài vi tích phân** (tích phân xác định hoặc đạo hàm tại điểm) trước khi cho đăng nhập tiếp.
- **Bảo mật & hạ tầng đã nâng cấp:**
  - **SSE ticket ngắn hạn** (`POST /api/events/ticket`, TTL 60s, dùng 1 lần) — không truyền Bearer token trên URL query.
  - **MongoDB TTL index** tự động dọn `sessions`, `challenges`, `rooms` hết hạn.
  - **Quản lý tài khoản:** đổi mật khẩu, đăng xuất mọi thiết bị, xóa tài khoản (`DELETE /api/me`).
  - **Rate limit** theo IP / tài khoản.
  - **GitHub Actions CI** tự chạy bộ test Pytest.

## Cấu trúc dự án

```text
├── arcana/
│   ├── main.py              # Entrypoint FastAPI (arcana.main:app)
│   ├── api.py               # REST API + SSE ticket stream
│   ├── service.py           # Nghiệp vụ tài khoản, bộ bài, phòng đấu, Elo
│   ├── duel_engine.py       # Engine đấu bài 1v1 + Bot AI
│   ├── captcha.py           # Sinh & kiểm tra phương trình bậc 2 / vi tích phân
│   ├── cards.py             # Đọc catalog & kiểm tra tính hợp lệ của bộ bài
│   ├── db.py                # MongoDB Atlas + TTL indexes (hỗ trợ mongomock://)
│   ├── events.py            # Kênh SSE + ticket dùng 1 lần
│   ├── ratelimit.py         # Giới hạn tần suất API
│   ├── data/
│   │   └── cards_catalog.json
│   └── web/
│       ├── index.html
│       ├── styles.css
│       ├── app.js
│       └── assets/cards/    # 40 ảnh lá bài tải về từ YGOPRODeck
├── friendly_app/            # App Android (đã dọn sạch code định vị, đổi tên Arcana Duel)
├── scripts/
│   ├── fetch_cards.py       # Script tải lại ảnh & metadata bài
│   ├── check_mongo.py       # Kiểm tra kết nối MongoDB Atlas
│   ├── build_friendly.sh    # Build APK Android
│   └── setup_android_sdk.sh
├── tests/
│   └── test_arcana.py       # Bộ test tự động Pytest
├── .github/workflows/ci.yml
├── Dockerfile
├── docker-compose.yml
├── render.yaml
├── requirements.txt
└── .env.example
```

## Chạy tại máy

```bash
pip install -r requirements.txt
cp .env.example .env
# Điền ARCANA_MONGODB_URI (hoặc mongomock://local để chạy tạm trong bộ nhớ)
uvicorn arcana.main:app --host 0.0.0.0 --port 8000 --reload
```

- Giao diện game: `http://127.0.0.1:8000/`
- Health check: `http://127.0.0.1:8000/health`
- Swagger API Docs: `http://127.0.0.1:8000/docs`

### Tải lại asset bài từ mạng

```bash
python scripts/fetch_cards.py
```

### Chạy kiểm thử tự động

```bash
pytest -v tests/test_arcana.py
```

## Triển khai Docker / Render

```bash
docker compose up -d --build
```

Trên Render: tạo Blueprint từ `render.yaml`, khai báo `ARCANA_MONGODB_URI` (hỗ trợ fallback sang `FRIENDLY_MONGODB_URI`).
