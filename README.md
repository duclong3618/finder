# Combat Master

Game 2D pixel nhìn từ trên xuống, chơi trên trình duyệt điện thoại và máy tính. Người chơi vẽ vũ khí bằng ngón tay, chọn loại vũ khí và đấu với nhau.

Tài liệu kế hoạch: `docs/ke-hoach-game-dau-phong-4-nut.md`.

## Trạng thái: Giai đoạn 2 — phòng online 1v1 / 2v2 / hỗn chiến + 8 loại vũ khí

Đã có:

- **Mới:** 2 bản đồ Hang Băng / Núi Lửa; thời tiết theo bản đồ (lá rơi, tuyết, tro lửa); mèo nhỏ đi theo; nhiệm vụ hằng ngày (thắng online/offline, rèn) tự thưởng xu; đổi màu áo trong cửa hàng; xếp hạng online (RP, top 10 trên máy chủ); chế độ **Sinh tồn** trong phòng online (bão giáng máu mỗi 3,5 giây); **2 người cùng máy**; **xem lại trận online** (~20 giây cuối); thêm tiếng bước chân, lướt, trúng đòn nặng.
- **Chơi 3D (tách riêng):** nút "🧊 Chơi chế độ 3D" đứng đầu sảnh mở bản chơi 3D bằng Three.js ở lớp riêng: dùng vũ khí tự vẽ (hình vẽ, chỉ số, phù phép, cấp), bản đồ đang chọn (vật cản, bụi cỏ, thời tiết), 4 chiêu, 3 đạo cụ, mèo nhỏ, âm thanh và nhận thưởng khi hạ hình nộm như bản offline 2D. Chế độ 2D không đổi; Three.js chỉ tải khi bấm nút. Máy tính WASD + chuột (Space/J đòn thường, K L U chiêu, Z X C đạo cụ); điện thoại chạm nửa trái để đi, nút chiêu ở nửa phải.
- **Âm thanh:** tiếng chiêu, trúng đòn, đạo cụ, thắng/thua tổng hợp bằng WebAudio (`client/src/game/sound.ts`); có **nhạc nền** lặp lại (giai điệu + nốt trầm) tự phát sau lần chạm đầu tiên, mỗi màn một bản riêng: **sảnh** nhẹ chậm, **sân đấu** nhanh dồn dập, **đánh quái** lạ mắt. Góc dưới giữa có nút 🔊 để tắt/bật và **thanh trượt âm lượng** 0–100%; cả hai lựa chọn lưu trên máy (`sd4n_mute_v1`, `sd4n_vol_v1`).

- **8 loại vũ khí, mỗi loại 4 chiêu (3 chiêu thường + 1 chiêu cuối):**

  | Loại | Chức nghiệp | Nội tại | Chiêu thường (J / K / L) | Chiêu cuối (U) |
  |---|---|---|---|---|
  | Kiếm | Kiếm sĩ | Áp sát: giảm 20% sát thương chịu | Chém · Lướt chém · Xoáy kiếm | **Thiên Kiếm Trảm** — quét khổng lồ |
  | Cung | Cung thủ (máu thấp) | Đứng xa tăng sát thương, tối đa +25% | Bắn tên (tầm trung ~125–160 px) · Lộn né · Mưa tên | **Xuyên Vân Tiễn** — tên xuyên qua, tầm 330 px |
  | Rìu | Chiến binh rìu (máu cao) | Đẩy lùi mạnh hơn 20% | Bổ rìu · Lao bổ · Xoay rìu | **Địa Chấn Bổ** — đập đất, nứt sàn |
  | Giáo | Thương sĩ | Tầm đánh xa hơn 12% | Đâm giáo · Lướt đâm · Quét giáo | **Bách Xuyên Thích** — 5 đường đâm xuyên |
  | Đinh ba | Hải vương | Mọi đòn gây thêm 8% sát thương | Đâm ba mũi · Lướt sóng · Xoáy nước | **Hải Triều Nộ** — sóng lớn quanh người |
  | Ngựa đồng | Kỵ sĩ đồng | Tốc chạy +12% | Húc đồng · Phi nước đại · Vó ngựa sắt | **Vạn Mã Bôn Đằng** — lao xuyên 210 px |
  | Trọng kích | Trọng binh (máu cao nhất) | Bỏ qua giảm sát thương áp sát của Kiếm sĩ, +10% sát thương | Đập búa · Xung kích · Bão sắt | **Thiên Thạch Kích** — đập đất cực mạnh |
  | Trượng phép | Pháp sư (máu thấp) | Cầu lửa xuyên mục tiêu, trúng làm chậm nhẹ; tự nhắm xa | Cầu lửa · Dịch chuyển · Vòng băng | **Thiên Thạch** — sao lửa rơi xuống chỗ đối thủ |

  Chiêu cuối hồi 22 giây, hiệu ứng lớn (vòng xung kích, tia lửa, quầng sáng, rung màn hình, vệt tên, mưa tên rơi…).
  Phím máy tính: WASD / mũi tên để đi, **J K L U** hoặc **1 2 3 4** để đánh, **Z X C** dùng đạo cụ. Điện thoại: chạm nửa trái màn hình để đi (cần ảo hiện ngay chỗ ngón tay), 4 nút chiêu ở nửa phải (nút to nhất là đòn thường), 3 nút đạo cụ ở hàng trên; có rung phản hồi, vòng sáng khi bấm trúng nút và nút toàn màn hình ở góc phải trên.

- **Sảnh chọn loại vũ khí:** 8 thẻ (Kiếm, Cung, Rìu, Giáo, Đinh ba, Ngựa đồng, Trọng kích, Trượng phép) kèm mô tả chiêu và nội tại. Lựa chọn lưu trên máy (`localStorage`, khóa `sd4n_kind_v1`).
- **Vẽ vũ khí:** khung vẽ 128×128 có điểm cầm, hình mờ gợi ý theo loại, 8 màu, 3 cỡ nét, tẩy, hoàn tác, xóa hết, **mẫu vẽ theo loại đang chọn**, mực không giới hạn. Bản vẽ lưu trên máy (`sd4n_weapon_v1`).
- **Chỉ số tính từ hình vẽ** (lệch ±20% so với mức chuẩn, riêng sát thương tối đa +40%):
  - Dài → tầm đánh xa hơn, hồi đòn lâu hơn.
  - Vẽ càng đẹp (nhiều màu, đối xứng, liền nét, có hình dáng) → sát thương (-20%..+40%) và đẩy lùi cao hơn.
  - Màu chủ đạo chỉ đổi màu hiệu ứng chiêu.
  - Máu tối đa theo loại (Cung 102, Kiếm/Giáo/Ngựa đồng 120, Đinh ba 126, Rìu 132, Trọng kích 138, Pháp sư 108).
- **Cấp độ nhân vật + cửa hàng + đạo cụ:**
  - **Hồ sơ lưu trên máy chủ:** lần đầu mở game, máy khách xin máy chủ cấp **mã người chơi** (lưu trên máy ở `sd4n_account_v1`) và một hồ sơ mới: Lv.1, 70 xu, Né 1, Núp 1, Thuốc 1. Hồ sơ (XP, xu, túi đạo cụ, phù phép) nằm ở `data/profiles.json` trên máy chủ (đổi thư mục bằng biến `DATA_DIR`). Máy chủ tự kiểm tra xu và túi khi mua đồ, tự trừ 40 xu và quay phù phép khi rèn, tự cộng thưởng và trừ đạo cụ đã dùng sau trận online, và dùng cấp + phù phép trong hồ sơ khi tính trận (bỏ qua số máy khách gửi lên). Mua đồ, rèn và thưởng trận offline đi qua API `/api/profile`, `/api/profile/buy`, `/api/profile/forge`, `/api/profile/reward`. Hồ sơ vẫn được lưu tạm trên máy (`sd4n_profile_v1`) để phòng mất mạng; nếu không gọi được máy chủ, game tạm chạy bằng hồ sơ trên máy như trước (chơi khách).
  - Thắng online +50 XP, +35 xu; thua +18 XP, +12 xu; hòa +30 XP, +22 xu; hạ hình nộm offline +22 XP, +10 xu (thua offline +8 XP, +3 xu). Cấp tối đa 10; ngưỡng lên cấp `50 + 30 × cấp` XP (Lv.1→2: 80 XP, Lv.9→10: 320 XP, tổng Lv.1→10: 1800 XP); mỗi cấp +2% máu tối đa, +1% sát thương (máy chủ tự tính lại máu và sát thương theo cấp gửi lên, kẹp 1..10).
  - **Mực đặc biệt (trong màn vẽ):** Thường, Phát sáng, Cầu vồng, Lửa, Băng, Điện. Mực đổi màu nét vẽ và đổi hiệu ứng chiêu thức (màu nhấn, hạt lửa, mảnh băng, tia chớp, sao lấp lánh, vòng cung cầu vồng). Để "Thường" thì chiêu tự đổi theo màu chủ đạo của vũ khí: đỏ/cam → lửa, vàng → phát sáng, xanh lam/ngọc → băng, tím → điện; màu xám/khác giữ hiệu ứng gốc. Mực được lưu trên máy, gửi lên máy chủ khi đấu online và hiện ở sảnh chờ.
  - **Cửa hàng:** mua đạo cụ bằng xu (túi tối đa 9 mỗi loại).
  - **3 đạo cụ dùng trong trận** (mỗi lần dùng mất 1 cái; online máy chủ tự kiểm tra túi, hồi chiêu và giới hạn mang theo mỗi trận; offline dùng thử miễn phí):
    - **Né (Z)** — 35 xu, hồi 6 giây, mang tối đa **1**/trận: lộn nhanh 64 px, bất tử 0,25 giây, tránh mọi đòn.
    - **Núp (X)** — 50 xu, hồi 10 giây, mang tối đa **1**/trận: ẩn mình 1,2 giây, đối thủ mất tự nhắm (kể cả mưa tên), đi chậm hơn (55%); ra chiêu thì hiện hình.
    - **Thuốc (C)** — 40 xu, hồi 5 giây, mang tối đa **2**/trận: hồi ngay 25% máu tối đa.
    - Đạo cụ không mang theo vẫn nằm trong túi; sau trận chỉ trừ đúng số đã dùng.
  - **Rèn phù phép vũ khí:** 40 xu một lần rèn, ra ngẫu nhiên 1 dòng phù phép gắn vào vũ khí (rèn lại thay dòng cũ). 5 dòng: Sắc bén (+sát thương), Trường khí (+tầm đánh), Nhanh tay (-hồi chiêu), Phong hành (+tốc chạy), Bền bỉ (+máu tối đa). Bậc: 60% Thường (+3–4%), 30% Hiếm (+5–7%), 10% Cực phẩm (+8–10%). Dùng cả offline lẫn online; máy chủ tự kẹp mã lạ về không có và cộng lại chỉ số khi đấu.
- **Chơi thử offline:** hình nộm 320 máu, đủ 4 chiêu của loại đang chọn, chiêu tự nhắm vào địch gần nhất trong tầm (Cung thủ nhắm xa hơn).
- **Đánh quái (offline, nút ở sảnh):** chọn 1 trong 4 chức nghiệp (Kiếm sĩ, Cung thủ, Pháp sư, Sát thủ) và 15 vũ khí, gồm Trượng phép cho Pháp sư; sống qua các đợt quái trên bản đồ Đảo Dung Nham, gặp trùm mỗi 3 đợt. Đứng lên hố lửa sẽ mất máu.
- **Bảng xếp hạng (nút ở sảnh):** lưu top 10 trận Đánh quái tốt nhất trên máy (`sd4n_rank_v1`): tên, nghề, vũ khí, đợt, số quái hạ, ngày.
- **Giao diện điện thoại:** menu chơi được ở cả chiều dọc (chỉ nhắc xoay ngang khi vào trận), khu vực chạm lớn, ô nhập chữ 16px, sảnh/cửa hàng/phòng chờ/vẽ vũ khí xếp gọn theo bề ngang; có bảng **? Cách chơi**, nút **Chép mã** phòng và nút toàn màn hình.
  - **Phòng online 1v1 / 2v2 / hỗn chiến (Colyseus):**
    - **Chủ phòng chọn chế độ:** trong sảnh chờ, chủ phòng chọn **Đấu đội** (2 người là 1v1, 4 người là 2v2: ghế chẵn đội Xanh, ghế lẻ đội Đỏ) hoặc **Hỗn chiến** (2–4 người, mỗi người một phe riêng, mỗi phe một màu vòng sáng; ai còn sống cuối cùng thắng, hết giờ thì ai nhiều máu nhất thắng). Hỗn chiến dùng đủ 8 loại vũ khí, đạo cụ và phù phép như trận đội.
  - Tạo phòng → nhận **mã phòng 5 ký tự**, **link mời** (`?phong=CODE`) và **mã QR** (vẽ ngay trên máy) + nút chép link. Vẫn nhập mã tay ở màn "Vào phòng bằng mã".
  - Mở link mời hoặc quét QR sẽ tự điền mã và vào phòng (nếu đã có tên trên máy).
  - Sảnh chờ hiện vũ khí, loại và chỉ số từng người; chủ phòng bấm "Bắt đầu trận" khi cả hai đã vẽ vũ khí và bấm Sẵn sàng.
  - **Máy chủ quyết định tất cả:** vị trí, sát thương, hồi chiêu, đạn, mưa tên, nội tại. Máy khách chỉ gửi hướng đi và chỉ số chiêu. Ảnh vũ khí 128×128 được nén theo đoạn màu trước khi gửi (giới hạn gói tin WebSocket).
  - Mô phỏng 30 Hz, trận 2 phút; hết giờ ai nhiều máu hơn thắng. Hạ gục nhau hoặc đối thủ rời phòng cũng kết thúc trận.
  - Sau trận: **Đấu lại** (về sảnh, chủ phòng bắt đầu ván mới) hoặc **Về sảnh chờ**.
  - **Vào lại khi mất mạng:** mất kết nối được giữ ghế 12 giây; tự vào lại và nhận lại trạng thái trận (`resume`), tải lại trang giữa trận cũng tự vào lại nhờ mã phiên trong `sessionStorage`.

Chưa có (các giai đoạn sau): hiệu ứng hạt ngoài (pixelfx — cần kiểm tra giấy phép trước khi dùng).

## Công nghệ

- **Máy khách (game):** Phaser 3 + TypeScript + Vite. Đồ họa pixel vẽ bằng mã (không cần tệp ảnh ngoài). `qrcode` để vẽ mã QR.
- **Dùng chung (`shared/`):** `weapon.ts` (loại vũ khí, bộ chiêu, nội tại, chỉ số), `items.ts` (cấp độ, đạo cụ, thưởng trận), `pvp.ts` (giao thức phòng, nén ảnh vũ khí, luật va chạm). Chạy chung ở máy khách và máy chủ.
- **Máy chủ:** Node.js + Express (tĩnh, `/health`, `/api/rooms/:code`, API hồ sơ `/api/profile*`) + Colyseus 0.18 (`DuelRoom`, tối đa 4 người/phòng: 1v1, 2v2 hoặc hỗn chiến). Hồ sơ người chơi lưu trong `server/src/profiles.ts` (tệp JSON, không cần cơ sở dữ liệu ngoài). Đóng gói bằng esbuild thành `server/dist/index.mjs`.
- **Sân đấu:** nền đá kiểu bàn cờ có huy hiệu rune giữa sân, quầng sáng, cờ treo tường, bốn cột lửa có quầng ấm và hạt than bay.
- **Kiểm thử:** Vitest (52 bài) + kịch bản e2e 2 máy khách tự động (`scripts/e2e-pvp.mjs`).

## Cấu trúc dự án

```text
├── client/
│   ├── index.html
│   └── src/
│       ├── main.ts            # Màn hình, chọn loại vũ khí, phòng online, QR, khung vẽ, cửa hàng
│       ├── profile.ts        # Hồ sơ trên máy: XP, cấp, xu, túi đạo cụ
│   ├── style.css
│       ├── net/online.ts      # Bọc Colyseus SDK: tạo/vào phòng, vào lại
│       ├── net/profileApi.ts  # Gọi API hồ sơ máy chủ: lấy hồ sơ, mua đồ, rèn, thưởng offline
│   ├── game/
│   │   ├── ArenaScene.ts  # Sân offline: hình nộm, 4 chiêu, đạn/mưa tên
│   │   ├── PvpScene.ts    # Sân online 1v1 theo gói tin máy chủ
│   │   ├── adventure.ts   # Chế độ Đánh quái: nghề, vũ khí, đợt quái, trùm
│   │   ├── rank.ts        # Bảng xếp hạng Đánh quái trên máy
│   │   ├── vfx.ts         # Hiệu ứng và bản đồ Đảo Dung Nham cho Đánh quái
│   │   ├── touch.ts       # Bố cục nút cảm ứng, cần ảo bám ngón tay, rung
│   │   ├── fx.ts          # Hiệu ứng chiêu dùng chung (quét, đâm, xoáy, đập đất, tên, mưa tên)
│   │   └── pixelArt.ts    # Sinh texture pixel: sàn, nhân vật, hình nộm, cột lửa
│       └── ui/drawEditor.ts   # Khung vẽ theo loại, mẫu vẽ, giới hạn mực, chỉ số
├── shared/
│   ├── weapon.ts              # Loại vũ khí, bộ chiêu, nội tại, chỉ số
│   └── pvp.ts                 # Tin nhắn phòng, nén ảnh vũ khí, hình học va chạm
├── server/src/
│   ├── index.ts               # HTTP + API hồ sơ + Colyseus + phục vụ dist/
│   ├── DuelRoom.ts            # Phòng 1v1/2v2/hỗn chiến: sảnh chờ, mô phỏng 30 Hz, vào lại, cộng thưởng
│   ├── profiles.ts            # Hồ sơ người chơi trên máy chủ (tệp JSON trong DATA_DIR)
│   └── registry.ts            # Mã phòng → roomId
├── scripts/
│   ├── build-server.mjs       # esbuild → server/dist/index.mjs
│   └── e2e-pvp.mjs            # Kiểm thử đầu-cuối 2 máy khách
├── tests/
├── Dockerfile
├── docker-compose.yml
├── render.yaml
└── .github/workflows/ci.yml
```

## Chạy tại máy

```bash
npm install
npm run build          # kiểm tra kiểu + build máy khách và máy chủ
npm start              # http://127.0.0.1:8000  (cổng theo biến PORT)
npm test               # chạy kiểm thử
```

Chơi online ở máy cần chạy bản build rồi `npm start` (chưa cấu hình proxy WebSocket cho `npm run dev`). Mở 2 tab cùng `http://127.0.0.1:8000`, tạo phòng ở tab 1, nhập mã / mở link mời / quét QR ở tab 2.

Kiểm thử nhanh máy chủ phòng (2 máy khách tự động, gồm cả cung thủ, mưa tên, chiêu cuối, đấu lại, bỏ trận):

```bash
npm start              # cửa sổ khác
npm run e2e            # hoặc: node scripts/e2e-pvp.mjs http://127.0.0.1:8000
```

## Triển khai lên Vercel (giao diện) + Render (máy chủ game)

Vercel chỉ chạy được phần web tĩnh. Phòng online dùng WebSocket giữ kết nối lâu dài nên máy chủ Colyseus cần chạy trên dịch vụ có tiến trình Node thường trực (ví dụ Render với `render.yaml` có sẵn). Cách làm:

1. **Máy chủ game lên Render:** đưa mã lên GitHub rồi tạo dịch vụ Blueprint từ `render.yaml` (hoặc dùng dịch vụ `arcana-duel` đang có). Ghi lại địa chỉ HTTPS của dịch vụ, ví dụ `https://ten-dich-vu.onrender.com`. Có thể đặt biến môi trường `CORS_ORIGIN` bằng địa chỉ Vercel nếu muốn chặn tên miền lạ (mặc định đang mở `*`).
2. **Giao diện lên Vercel:** nhập repo vào Vercel (hoặc chạy `npx vercel`). File `vercel.json` đã đặt sẵn lệnh build `npm run build:client` và thư mục xuất `dist`.
3. Trong **Settings → Environment Variables** của Vercel, thêm:
   - `VITE_SERVER_URL` = địa chỉ máy chủ Render ở bước 1 (không có dấu `/` cuối).
4. Bấm **Redeploy**. Giao diện sẽ chạy trên tên miền Vercel, còn tạo phòng / vào phòng / đấu online gọi sang máy chủ Render.

Không đặt `VITE_SERVER_URL` thì game tự gọi cùng tên miền như cũ (dùng khi chạy chung một máy chủ). Link mời vẫn trỏ về tên miền đang mở game (Vercel).

## Triển khai (máy chủ trên Render)

`render.yaml` tạo service `san-dau-4-nut` (Docker, gói free, kiểm tra `/health`). Bấm nút Blueprint `https://render.com/deploy?repo=https://github.com/duclong3618/finder` để tạo service, sau đó lấy URL HTTPS dạng `https://san-dau-4-nut.onrender.com`. Khi đẩy mã mới lên nhánh `main`, Render tự build lại.

```bash
docker compose up -d --build
```

Máy chủ nghe theo biến `PORT` (mặc định 8000). Colyseus dùng chung cổng HTTP nên không cần mở thêm cổng.

**Lưu hồ sơ người chơi:** hồ sơ nằm trong thư mục `DATA_DIR` (mặc định `data/`, tệp `profiles.json`). Docker Compose đã gắn volume `game-data` vào `/app/data`. Trên Render, gói free không có ổ đĩa lâu dài: muốn giữ hồ sơ qua các lần triển khai lại thì gắn ổ đĩa (Disk) vào `/app/data` và đặt biến `DATA_DIR=/app/data`; nếu không, hồ sơ sẽ về mặc định mỗi lần triển khai lại (dữ liệu vẫn giữ khi máy chủ chỉ khởi động lại trong cùng bản triển khai).

## Bản đồ & vật cản

Có 5 sân đấu trong `shared/maps.ts`, chọn ở sảnh chính (offline) hoặc trong sảnh chờ phòng (chủ phòng chọn, cả hai dùng chung):

- **Sân Cổ**: hai tường đá thấp trên dưới, giữa sân thoáng.
- **Rừng Sương**: cây, đá và hàng rào gỗ chắn sân.
- **Hang Lửa**: tinh thạch, tường dung nham và đá đỏ giữa hang.
- **Thành Cổ**: hai tường đá dài chắn trên dưới, mở lối giữa và hai bên.
- **Mê Cung Đá**: tường xếp lệch tạo lối đi zíc zắc, có khối giữa chặn đường thẳng.

Vật cản gồm cây/đá/tinh thạch (hình tròn) và tường (hình chữ nhật). Chúng chặn đường đi, cú lướt, đòn đẩy lùi và tên bay. Sân và vật cản vẽ theo phối cảnh 2.5D (mặt trên, mặt trước, bóng đổ) với màu riêng cho từng bản đồ.
