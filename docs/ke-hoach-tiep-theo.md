# Kế hoạch tiếp theo

Cập nhật: 30/12/2026. Bản 2D giữ nguyên. Chế độ 3D tách riêng, mở từ nút đầu sảnh.

## Đã xong

- 10 tính năng 2D: âm thanh + nhạc nền theo màn, 2 bản đồ mới (Hang Băng, Núi Lửa), thời tiết, mèo nhỏ, nhiệm vụ hằng ngày, đổi màu áo, xếp hạng RP, 2 người cùng máy, xem lại trận online, chế độ Sinh tồn.
- Chế độ 3D riêng (Three.js): vũ khí tự vẽ, bản đồ đang chọn, thời tiết, vật cản, bụi cỏ, hình nộm 320 máu, 4 chiêu, 3 đạo cụ, mèo nhỏ, âm thanh, thưởng offline như bản 2D.
- Kiểm thử: `npm test` qua 56/56 bài; `npm run build` qua.
- Đã đẩy mã lên `origin/main` ở commit `e644e81` (Render tự build lại khi thấy mã mới trên `main`).

## Việc trước mắt (người chơi thử)

1. Mở game trên trình duyệt, vào bằng nút **🧊 Chơi chế độ 3D** ở đầu sảnh.
2. Xem 3D ở cả máy tính và điện thoại: sân, nhân vật, vũ khí, hình nộm, hiệu ứng chiêu, HUD, bảng kết quả.
3. Ghi lại lỗi cần sửa: giao diện lệch, hiệu ứng xấu, điều khiển khó, chiêu không khớp bản 2D.

## Bước sửa 3D (sau khi có góp ý)

- Sửa lỗi hiển thị và điều khiển theo danh sách góp ý.
- Chỉnh sáng, màu, kích thước nhân vật và vũ khí cho giống phong cách 2D.
- So lại sát thương, tầm đánh, hồi chiêu với `ArenaScene.ts` (bản 2D là chuẩn).
- Chạy lại `npm test` và `npm run build`, rồi đẩy lên `origin/main`.

## Việc làm sau (khi 3D đã ổn)

- Thêm vào 3D: phòng online 1v1 / 2v2 / hỗn chiến, đấu 2 người cùng máy, chế độ Đánh quái.
- Chỉ thay bản 2D bằng 3D khi người chơi đồng ý.

## Kiểm tra triển khai

- Máy chủ Render: `https://san-dau-4-nut.onrender.com/health` trả `{"ok":true}`. Đối chiếu tên tệp JS trong trang với `dist/index.html` sau khi build để biết bản mới đã lên chưa.
- Giao diện Vercel: đặt `VITE_SERVER_URL` trỏ về Render nếu chưa có, rồi Redeploy.
- Hồ sơ người chơi trên Render gói free mất khi triển khai lại nếu chưa gắn ổ đĩa vào `/app/data` với `DATA_DIR=/app/data`.

## Ghi chú kỹ thuật

- Không đưa tệp `.codex-mage.patch` vào git.
- Nhánh `main` đang theo dõi `origin/friendly-app`; khi đẩy dùng `git push origin main:main`.
- Three.js chỉ tải khi bấm nút 3D (tệp riêng khoảng 137 kB nén).
