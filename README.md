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

## Sân 3D Túc Mệnh (tab 3D)

Tab **3D** trong web client thêm năm chế độ, đồng thời model **Arona** đứng trên đảo tinh cầu ở nền 3D của game bài (bật/tắt trong Cài đặt):

- **Nhân vật:** xem 3 nhân vật, xoay/zoom, tự xoay; nhân vật tự thở, nghiêng đầu, tóc và hào quang chuyển động (model không kèm animation). Chọn nhân vật lưu máy (`tm_char3d`):
  - `blue-archive-arona_shadeless.glb` — Blue Archive Arona, tác giả *cataverage8* trên Sketchfab, giấy phép **CC-BY-4.0**.
  - `vivi.vrm` — Vivi (VRoid AvatarSample_E), **CC0**, nguồn: github.com/rehan-remade/open-annie (bản gốc VRoid Project / pixiv).
  - `base-female.vrm` — Base_Female (VRoid Studio), **CC0**, nguồn: handy.moe/3d/base-female (bản gốc VRoid Project / pixiv).
- **Tương tác với Arona (kế hoạch):** xem `README-TUONG-TAC-ARONA.md` — task cho từng tương tác (tháo/đi giầy, tay, tóc mái, xoa đầu, má, vai, váy, chân), hạ tầng chạm theo xương và thứ tự làm.
- **Xé tất:** tất được cắt trực tiếp từ lưới chân nhân vật đang chọn (theo xương chân), nên tất mặc trên chân nhân vật thật. Dùng thuật toán xé tất của repo [LcL-SilkAndShade](https://github.com/csdjk/LcL-SilkAndShade) (MIT, © 2026 Li ChangLong / csdjk) — repo đã clone vào `third_party/LcL-SilkAndShade/`; phần xé được port sang JavaScript tại `arcana/web/silkShade.js` (`TearProfile.cs` + `StockingDamage.cs`: atlas R lỗ thủng, G viền nén, B sợi ngang còn sót, A áp lực vải, nấc thang sợi dọc `RunLength`). Tất được bake thành `SkinnedMesh` dùng chung bộ xương với lưới thân nên bám theo chuyển động của chân, không hở. Tất lụa mỏng theo góc nhìn (fresnel: nhìn thẳng thấy da, nhìn nghiêng đậm dần, đùi đậm hơn cổ chân), có bóng (sheen + spec), hạt vải, viền/ren cổ tất. **7 kiểu tất** (Đen mỏng, Đen dày, Lưới cá, Trắng ren có cổ ren răng cưa, Sọc đôi, Chấm bi, Da mỏng); mỗi kiểu có màu nhuộm/màu viền, độ dày, độ bóng, hệ số co giãn (càng cao càng khó rách → ngưỡng rách và biên độ kéo giãn thay đổi theo kiểu), cỡ vết rách; kiểu được lưu trong `localStorage.tm_stock_style`. Kéo chuột/ngón tay trên mặt tất để kéo giãn, tất phồng lên theo điểm kéo và kêu sột soạt; kéo đủ mạnh sẽ rách thành lỗ theo hướng kéo (mỗi chân một atlas riêng, có hạt vải bắn ra); kéo mép cổ tất xuống để tụt tất (có nếp gấp, cắt phần vải phía trên, kéo lên lại để mặc lại); thả tay thì tất đàn hồi lại. Nút: Xé thử một đường, Vá vết cuối, Kéo tất lên, Vá lại.
- **Súng & Bắn:** xưởng tự chế súng (tên, màu sơn, nòng, băng đạn, ngắm, đầu nòng, báng, laser, giảm thanh — chỉ số sát thương/tốc độ bắn/chính xác/độ giật/nạp đạn đổi theo) và trường bắn 3D 60 giây với bia bài, tinh thể, drone di động, chuỗi điểm, kỷ lục lưu máy, âm thanh tổng hợp WebAudio.
- **Đấu Boss (chế độ bắn 3D riêng):** dùng cây súng đã chế, bắn trùm là nhân vật 3D khác (máu 560, tự bắn đạn cầu lửa về phía bạn). Thắng/thua tính theo thanh máu; thắng lưu tổng số lần hạ boss (`tm_boss_wins`).
- **Đấu Rank 3D (chế độ bắn 3D riêng):** đấu súng với đối thủ ngẫu nhiên (280 máu, 75 giây). Thắng/thua cộng trừ Elo 3D lưu máy (`tm_3d_elo`, K=32), xếp hạng Đồng → Bạc → Vàng → Bạch Kim → Kim Cương → Tinh Anh → Truyền Thuyết.
- **Ánh sáng nhân vật:** model gốc là unlit phẳng, game thay bằng shader có sáng/tối kiểu cel, viền sáng (tóc, da, quần áo), bóng đổ dưới chân và chuyển động thở/nghiêng người nhẹ (như Arona trên nền 3D).
- **Âm thanh:** tiếng bắn, trúng, nạp đạn, xé tất, thắng/thua (WebAudio tổng hợp, không cần file) và nhạc nền 3D tự tổng hợp (êm khi xem nhân vật/xé tất, dồn nhịp khi Đấu Boss/Đấu Rank). Nút 🔊 trong khung 3D bật/tắt tiếng; nếu tiếng tắt, kiểm tra nút 🔊/🔇 trên thanh trên cùng (trạng thái lưu trong `arcana_muted`).
- Thư viện local: `arcana/web/assets/vendor/GLTFLoader.js` (three.js r128), model tại `arcana/web/assets/models/`.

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
│       ├── bg3d.js          # Nền tinh cầu 3D + Arona
│       ├── silkShade.js     # Port JS thuật toán xé tất LcL-SilkAndShade (MIT)
│       ├── arena3d.js       # Sân 3D: Nhân vật, Xé tất, Súng & Bắn, Đấu Boss, Đấu Rank
│       └── assets/
│           ├── cards/       # 40 ảnh lá bài tải về từ YGOPRODeck
│           ├── models/      # Arona GLB (CC-BY-4.0) + Vivi, Base-Female VRM (CC0)
│           └── vendor/      # three.min.js r128 + GLTFLoader.js
├── third_party/
│   └── LcL-SilkAndShade/    # Repo gốc (MIT) dùng cho thuật toán xé tất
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
