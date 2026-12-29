# Kế hoạch game đấu phòng 4 nút trên web

*Bản nháp, ngày 29/12/2026*

## Ý tưởng

Game 2D pixel nhìn từ trên xuống, chơi trên trình duyệt iOS và Android, màn hình ngang. Người chơi tạo phòng, gửi mã cho bạn bè và đấu với nhau. Mỗi trận dài 2–3 phút.

## Điều khiển

| Nút | Vị trí | Chức năng |
| --- | --- | --- |
| Di chuyển | Trái | Cần ảo 8 hướng hoặc tự do |
| Kỹ năng 1 | Phải | Đánh thường, hồi chiêu ngắn |
| Kỹ năng 2 | Phải | Lướt né hoặc khống chế |
| Kỹ năng 3 | Phải | Chiêu mạnh, hồi chiêu dài |

Chiêu tự nhắm vào địch gần nhất trong tầm. Nếu không có ai, chiêu đánh theo hướng đang di chuyển.

## Chức nghiệp và kỹ năng

Người chơi chọn chức nghiệp trước, rồi vẽ vũ khí cho chức nghiệp đó. Chức nghiệp quyết định bộ chiêu và máu; hình vẽ chỉ tinh chỉnh vũ khí.

| Chức nghiệp | Vẽ gì | Máu | Nội tại | Kỹ năng 1 | Kỹ năng 2 | Kỹ năng 3 |
| --- | --- | --- | --- | --- | --- | --- |
| Kiếm sĩ | Kiếm, rìu, búa | Cao | Giảm sát thương khi áp sát | Chém | Lướt chém | Xoáy kiếm |
| Cung thủ | Cung, nỏ | Thấp | Đứng xa thì đau hơn | Bắn tên | Lộn né | Mưa tên |
| Pháp sư | Trượng, sách phép | Trung bình | Chiêu trúng làm chậm nhẹ | Cầu lửa | Vòng băng | Thiên thạch |

Hiệu ứng lấy từ pixelfx, cần kiểm tra giấy phép trước khi phát hành.

## Cơ chế vẽ vũ khí

Mỗi người vẽ vũ khí ngay trong sảnh chờ, và nét vẽ đó xuất hiện trên tay nhân vật khi đấu.

1. Khung vẽ có sẵn điểm cầm và hình mờ gợi ý theo chức nghiệp.
2. Người chơi vẽ bằng ngón tay, có giới hạn mực, bảng màu, nút hoàn tác.
3. Máy chủ nhận các nét vẽ, tính chỉ số và gửi cho cả phòng.
4. Game xoay và vung hình quanh điểm cầm, nên không cần vẽ từng khung hoạt ảnh.

| Đặc điểm hình vẽ | Được | Mất |
| --- | --- | --- |
| Dài | Tầm đánh xa | Ra đòn chậm |
| Ngắn | Ra đòn nhanh | Phải áp sát |
| Nhiều mực (to, dày) | Sát thương và đẩy lùi cao | Đi chậm hơn |
| Ít mực (mảnh) | Đi nhanh hơn | Sát thương thấp |

Với cung và trượng, chiều dài chỉnh tầm bay và tốc độ bắn. Màu chủ đạo chỉ đổi màu hiệu ứng, không đổi sức mạnh.

- **Cân bằng:** mọi chỉ số chỉ lệch trong khoảng ±20% so với mức chuẩn, và được cái này thì mất cái kia.
- **Vùng trúng đòn:** dùng hình đơn giản theo chiều dài, không theo từng nét, để công bằng và nhẹ máy.
- **Lưu vũ khí:** giữ vài mẫu trên máy để không phải vẽ lại mỗi trận.
- **Hình phản cảm:** bản đầu chỉ chơi phòng riêng với bạn bè, có nút ẩn hình của người khác.

## Phòng chơi

- Tạo phòng, nhận mã 4–6 ký tự hoặc link mời.
- Chọn chế độ: 1v1, 2v2 hoặc hỗn chiến 4 người.
- Sảnh chờ: chọn chức nghiệp, vẽ vũ khí, bấm sẵn sàng, chủ phòng bắt đầu.
- Mất mạng thì có một khoảng thời gian ngắn để vào lại.
- Hết trận: xem kết quả, đấu lại hoặc về sảnh.

## Công nghệ

- **Game:** Phaser với TypeScript.
- **Máy chủ phòng:** Node.js với Colyseus.
- **Nguyên tắc:** máy chủ quyết định vị trí, sát thương và hồi chiêu; máy người chơi chỉ gửi thao tác. Cách này hạn chế gian lận.
- **Đưa lên store (sau này):** đóng gói bằng Capacitor.

## Các giai đoạn

Thời gian là ước tính thô cho một người biết JavaScript, làm buổi tối và cuối tuần.

| Giai đoạn | Việc làm | Xong khi | Thời gian |
| --- | --- | --- | --- |
| 1. Bản thử offline | Di chuyển, vẽ kiếm, 3 chiêu Kiếm sĩ, hình nộm | Bấm mượt trên điện thoại thật | 1–2 tuần |
| 2. Online 1v1 | Tạo phòng, mã mời, đồng bộ | Hai điện thoại đấu được | 2–4 tuần |
| 3. Đủ nội dung | Cung thủ, Pháp sư, 2v2, hỗn chiến | 4 người chơi hết một trận | 3–4 tuần |
| 4. Hoàn thiện | Âm thanh, cân bằng, xử lý lag | Bạn bè chơi thử không lỗi lớn | 2–3 tuần |

## Rủi ro chính

- **Lag:** thử trên mạng 4G ngay từ giai đoạn 2, đặt máy chủ gần người chơi.
- **Ôm quá nhiều:** chưa làm đăng nhập, cửa hàng hay xếp hạng ở bản đầu.
- **Safari trên iPhone:** kiểm tra cảm ứng đa điểm, âm thanh và toàn màn hình sớm.
