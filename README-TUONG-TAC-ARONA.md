# Tương tác với Arona (3D) — bản kế hoạch task

Tài liệu này là danh sách task cho **từng tương tác với Arona** trong tab 3D (Nhân vật).
Viết trước khi làm, để chốt phạm vi rồi mới code từng task.

Bối cảnh hiện tại:

- Nhân vật: Arona (`blue-archive-arona_shadeless.glb`, CC-BY-4.0), 6 lưới skinned: thân `Object_7` (9809 đỉnh),
  tóc/áo/váy `Object_15` (3939), `Object_13` (2292), `Object_9` (306), `Object_11` (114), hào quang `Object_17` (548).
- Model **không có morph target / blendshape**. Mọi biểu cảm phải làm bằng xương (mắt, mí, miệng, lông mày).
- Bộ xương có sẵn các nhóm cần cho tương tác:
  - Chân: `Left_leg_11`, `Left_knee_7`, `Left_ankle_3`, `Left_toe_2` (+ `L_/R_ Calf/Thigh_Twist`), bản phải `Right_*`.
  - Tay: `Left_shoulder_93`, `Left_arm_92`, `Left_elbow_88`, `Left_wrist_84`, `Thumb0..2_L`, `IndexFinger1..3_L`,
    `MiddleFinger1..3_L`, `RingFinger1..3_L`, `LittleFinger1..3_L` (và bản `_R`).
  - Đầu/mặt: `Neck_167`, `Head_166`, `Eye_L_154`, `Eye_R_155` (mắt), `EyeLU/LL/LD`, `EyeRU/RL/RD` (mí, tròng),
    `UpL_152`, `UpC_153`, `UpR_156`, `DownL_97`, `DownC_98`, `DownR_100`, `TeethUp_159`, `TeethDown_102` (miệng).
  - Tóc: các chuỗi `Bone052..Bone088` (các bím/lọn tóc), `Bone034..Bone040` (mái phụ), `Bone042..Bone051`.
  - Váy: `SkirtF00..03`, `SkirtB00..03`, `SkirtL00..03`, `SkirtR00..03`, nhánh `SkirtF_L/R`, `SkirtB_L/R`.
- Giầy nằm chung lưới thân `Object_7`, gắn xương bàn chân/ngón (`*_ankle_*`, `*_toe_*`), **không có lưới da bàn chân bên trong**.
- Chạm vào nhân vật đang xoay camera: mọi tương tác chạm dùng raycast; trúng vùng nhân vật thì không xoay camera.

## Nguyên tắc chung (làm 1 lần, dùng cho mọi task)

| Mã | Việc | Chi tiết | Ưu tiên |
|----|------|----------|---------|
| T0.1 | Tab "Tương tác" | Thêm mục `touch` vào `.a3d-tabs` (cạnh Nhân vật, Xé tất, Súng & Bắn, Đấu Boss, Đấu Rank). Chỉ bật trong chế độ này để không đụng các chế độ khác. | Cao |
| T0.2 | Dò vùng chạm | Raycast vào các `SkinnedMesh` của Arona (bỏ hào quang, bỏ tất). Lấy tam giác trúng → đỉnh gần nhất → xương có trọng số lớn nhất → ánh xạ tên xương sang **vùng** (đầu, tóc, mặt, tay, vai, váy, đùi/gối, bàn chân/giầy). Trả `{vung, xuong, diem, chuan}`. | Cao |
| T0.3 | Khung hoạt ảnh | Mỗi vùng có trạng thái riêng `A.touch[ten] = {t, tu, tv, ...}`. Trong `tick` cộng dao động xoay/quay vào xương gốc (lưu góc gốc 1 lần lúc load, không ghi đè animation thở). Dùng lò xo tắt dần (bật nhanh, về chậm ~0,6–1,2 s). | Cao |
| T0.4 | Ưu tiên con trỏ | Thứ tự: HUD/chip → tương tác chạm (nếu trúng nhân vật) → xé tất (khi ở chế độ Xé tất) → xoay camera. Trúng nhân vật thì không xoay camera. | Cao |
| T0.5 | Âm thanh | Thêm vào `sfx()`: tiếng vải/da chạm nhẹ (nhiễu lọc mềm, ngắn 60–90 ms, âm lượng nhỏ ~0,05), tiếng "hự"/cười ngắn tổng hợp, tiếng giầy chạm đất. Tôn trọng `isMuted()`. | Trung bình |
| T0.6 | HUD gợi ý | Dòng `#a3d-hint` đổi theo chế độ: "Chạm: đầu • tóc mái • tay • vai • váy • giầy". Panel liệt kê nút thao tác nhanh (giống "Xé thử") cho từng tương tác, để test không cần chạm chính xác. | Cao |
| T0.7 | Nghiệm thu | Mỗi task phải: `node --check arcana/web/arena3d.js`; xem trên preview (Arona + Vivi); không vỡ chế độ Xé tất / Súng / Đấu Boss / Đấu Rank; `pytest tests/test_arcana.py -k web` qua. | Cao |

## Danh sách tương tác

### 1. Tháo / đi giầy — `giay`
- **Vùng chạm:** bàn chân, giầy (xương `Left_ankle_3`, `Right_ankle_13`, `Left_toe_2`, `Right_toe_12`).
- **Vì sao giầy xấu hiện tại:** (đã sửa phần tất trùm giầy) tất không còn lấy đỉnh gắn xương bàn chân/ngón nên không trùm lên giầy. Khi tháo giầy: giầy nằm chung lưới thân, không có da bàn chân bên trong → không thể chỉ ẩn giầy.
- **Cách làm:**
  1. Tách lưới giầy: lọc tam giác của `Object_7` có đỉnh thuộc xương bàn chân/ngón (dưới `ankle`) → `shoeGeo`; phần thân còn lại (bỏ đỉnh chân) giữ nguyên. Ẩn/hiện `shoeMesh` là xong "tháo giầy".
  2. Vì không có da bàn chân: tạo `footGeo` đơn giản cùng chỗ từ các đỉnh cổ chân (nối vòng cổ chân, bo tròn mũi chân, UV phẳng, cùng UV da) hoặc dùng lại màu da; chỉ hiện khi đã tháo giầy. Nếu màu da lệch, lấy mẫu màu từ đỉnh mắt cá.
  3. Hoạt ảnh: giầy rơi xuống đất cạnh chân (cong theo đường rơi 0,3 s, xoay nhẹ), có tiếng "cộp"; Arona nhấc chân lên rồi đặt xuống (xoay `knee`/`ankle` ~12° trong 0,4 s). "Đi giầy lại": giầy bay về chân, tiếng "sột".
  4. Chạm vào giầy lần nữa = đi lại giầy.
- **Trạng thái:** `A.touch.shoes = { off: false, anim: 0 }`. Nút HUD: "Tháo giầy / Đi giầy".
- **Tiêu chí đạt:** giầy sạch đẹp khi đi; khi tháo thấy bàn chân (da) không thấy giầy cũ; giầy nằm dưới sàn không bay lơ lửng; bật lại đúng vị trí gốc; chạy được với cả Vivi (VRM có lưới giầy riêng → ẩn/hiện lưới đó) và Base_Female.
- **Rủi ro:** giầy dính xương. Kiểm tra giầy không bị kéo giãn khi tách lưới (dùng `SkinnedMesh` chung `skeleton`, `bindMatrix` giống thân).

### 2. Tay — `tay`
- **Vùng chạm:** `Left_wrist_84` / `Right_wrist_183` và các ngón (`*Finger*`, `Thumb*`).
- **Hoạt ảnh:** chạm tay → các ngón co nhẹ rồi mở (0,5 s); kéo tay → tay đi theo con trỏ (xoay `shoulder`/`arm`/`elbow` theo hướng kéo, giới hạn ±35°); "vẫy tay" từ nút HUD → `arm`/`elbow` lắc ±18° 2 lần.
- **Âm thanh:** tiếng chạm da nhẹ.
- **Ghi chú:** không dùng IK xương sống; chỉ con lắc lò xo theo hướng kéo để đơn giản, có giới hạn góc.

### 3. Tóc mái — `maitoc`
- **Vùng chạm:** các lọn phía trước trán (`Bone034..Bone040`, `Bone042..Bone051`, nhóm `Bone052..` gần `Head_166`).
- **Hoạt ảnh:** vuốt ngang qua tóc mái → lọn tóc xoay theo hướng vuốt (lò xo, rung ±10° rồi về), rối 1 chút (lệch ngẫu nhiên ±4° giữ lại vài giây). Kéo xuống → tóc mái rủ xuống rồi bật lại.
- **Âm thanh:** tiếng sột soạt tóc (nhiễu lọc mềm, cao hơn tiếng vải 1 chút, rất nhỏ).
- **Rủi ro:** xác định đúng nhóm xương tóc mái: test bằng cách xoay thử từng chuỗi `Bone0xx` rồi xem lọn nào động, ghi lại bảng "chuỗi → vùng".

### 4. Xoa đầu — `daut`
- **Vùng chạm:** đỉnh đầu (`Head_166` phía trên).
- **Hoạt ảnh:** `Head_166` nghiêng ±8°, cúi nhẹ; mí mắt `Eye_L_154`/`Eye_R_155` nhắm hờ (xoay ~25°) rồi mở; miệng cười (nhếch `UpL_152`/`UpR_156` lên ~6°); thân `Chest_196` nhún nhẹ.
- **Âm thanh:** tiếng "hmm" ngắn (tổng hợp sine có rung nhẹ) hoặc tiếng cười khẽ 2 nhịp.
- **Nút HUD:** "Xoa đầu".

### 5. Má — `ma`
- **Vùng chạm:** hai bên má (đỉnh gần `Head_166`, hai bên trục dọc).
- **Hoạt ảnh:** véo/kéo má → đầu nghiêng theo hướng kéo ±10°, mắt nhíu (`EyeLU/LL`), miệng méo nhẹ (`UpL`/`DownL` lệch nhau), giật về khi thả.
- **Âm thanh:** tiếng "ui" ngắn (tam giác trượt xuống, nhỏ).

### 6. Vai — `vai`
- **Vùng chạm:** `Left_shoulder_93` / `Right_shoulder_192`.
- **Hoạt ảnh:** chọc vai → giật mình: vai nhấc lên (`shoulder` xoay ±10°), `Spine_209` xoay né 8° rồi về, đầu quay ngoái lại 15°.
- **Âm thanh:** tiếng "ớ" ngắn (2 xung, nhỏ) + tiếng vải khẽ.

### 7. Đùi / đầu gối — `chan`
- **Vùng chạm:** `Left_leg_11`, `Left_knee_7` (+ bản phải).
- **Hoạt ảnh:** chạm đùi → co chân (gối gập ~20°, đùi nâng ~10°) 0,35 s rồi hạ; chạm đầu gối → rung nhẹ; kéo chân → chân bay theo con trỏ trong giới hạn ±15°.
- **Ghi chú:** vùng đùi có thể trùng vùng tất khi ở chế độ Xé tất → chỉ bật ở chế độ Tương tác.

### 8. Váy — `vay`
- **Vùng chạm:** `SkirtF00..`, `SkirtB00..`, `SkirtL00..`, `SkirtR00..`.
- **Hoạt ảnh:** kéo/vuốt váy → váy vung theo (xoay các xương váy theo hướng kéo ±15°), trả về theo lò xo + giảm chấn; "nhảy nhẹ" từ nút HUD → váy tung lên rồi rơi.
- **Âm thanh:** tiếng vải sột soạt (dùng lại `rustle`, âm lượng nhỏ hơn).

### 9. Ngực / thắt lưng (tuỳ chọn, sau)
- Chạm `Chest_196` → lùi nhẹ, tay đưa lên che (0,6 s). Chỉ làm nếu 1–8 ổn.

## Thứ tự làm đề xuất

1. T0.1–T0.4, T0.6 (hạ tầng chạm + đổi hint + nút thao tác).
2. Task 1 (giầy — người dùng đang yêu cầu, ưu tiên số 1).
3. Task 4 (xoa đầu — dễ thấy hiệu quả nhất), Task 2 (tay), Task 3 (tóc mái).
4. Task 5 (má), Task 6 (vai), Task 8 (váy), Task 7 (chân).
5. T0.5 (âm thanh cho từng loại chạm).
6. Task 9 (tuỳ chọn).

## Kiểm thử (chung cho mỗi task)

- `node --check arcana/web/arena3d.js`
- Mở preview: tab 3D → Tương tác → thử chạm vùng đó; kiểm tra nút HUD; kiểm tra xoay camera khi thả ra ngoài nhân vật; kiểm tra khi tắt tiếng (🔇) không phát gì.
- Thử đổi nhân vật (Arona, Vivi, Base_Female): tương tác nào không có xương phải tự ẩn nút.
- Chuyển qua Xé tất, Súng & Bắn, Đấu Boss, Đấu Rank rồi quay lại: không rò rỉ trạng thái, không lỗi console.
- `.venv/Scripts/python.exe -m pytest tests/test_arcana.py -k web -q`

## Trạng thái

- [x] Sửa lỗi tất trùm lên giầy (giầy hiện sạch, tất dừng ở mắt cá).
- [x] T0.1–T0.7 (tab Tương tác, raycast theo xương, lò xo tắt dần, ưu tiên con trỏ, âm thanh, HUD).
- [x] Task 1–8 (giầy + bàn chân da, tay, tóc mái, xoa đầu, má, vai, chân, váy).
- [x] Tất ôm sát đùi (offset nhỏ + dải chun trên đùi) và shader nhân vật/tất đẹp hơn.
