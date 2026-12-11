# Tuần 9 — Kiểm thử end-to-end và độ bền

> **Tài liệu lịch sử V1:** Mô tả yêu cầu, kết quả hoặc kịch bản tại thời điểm tuần tương ứng; không dùng các ví dụ hành vi V1 làm tiêu chí nghiệm thu V2. Khi có khác biệt, xem [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md) và [kiểm thử Phase 1](PHASE_1_TESTING.md). Các ô checklist là mẫu, không chứng minh kiểm thử thực tế đã đạt.

## Phạm vi đã triển khai

- Bổ sung test cho 10 message liên tiếp, replay duplicate, persistence interaction, quota, ToolHub, intent router, KPI và admin auth.
- Selenium selectors được gom vào `src/teams/selectors.ts`.
- Adapter bỏ qua message DOM bị render dở/stale thay vì làm chết vòng lặp; lỗi selector/composer có error code rõ ràng.
- Sau 3 lỗi Selenium liên tiếp, bot refresh tab Teams một lần. Nếu driver thật sự đã chết, log hướng dẫn operator restart `npm run bot`.
- Deduplicator phía Selenium lưu tối đa 500 message trong 10 phút thay vì chỉ nhớ đúng một text gần nhất.

## Kiểm chứng tự động

```powershell
npm test
npm run test:db:interactions
```

Điều kiện đạt:

- `npm test` pass toàn bộ (hiện có 46 test), gồm 10 message liên tiếp và replay không gọi Agent lần hai.
- `npm run test:db:interactions` in `Week 9 database integration test passed`. Script tạo dữ liệu test UUID riêng và tự xoá sau khi xong.

## Chuẩn bị kiểm chứng Teams

1. Đảm bảo migration Tuần 6 đã chạy:

   ```powershell
   npm run db:migrate:interactions
   ```

2. Chạy API và bot ở hai PowerShell:

   ```powershell
   npm run dev
   ```

   ```powershell
   npm run bot
   ```

3. Đăng nhập Teams, mở đúng một cuộc chat thử nghiệm và bật auto-reply ở sidebar.

## Kịch bản 10 câu hỏi liên tiếp

Gửi **từng câu một và chờ bot trả lời xong** trước khi gửi câu kế tiếp. Không gửi dồn 10 câu vì adapter Selenium chỉ quan sát message mới nhất trên UI.

| # | Tin nhắn Teams | Kỳ vọng tối thiểu |
| --- | --- | --- |
| 1 | `Giải thích REST API là gì?` | Reply Gemini, `toolUsed=none` |
| 2 | `IT4735 học gì?` | ToolHub search, có dữ liệu môn hoặc thông báo ToolHub lỗi minh bạch |
| 3 | `Kiến trúc máy tính học gì?` | Tối đa 3 lựa chọn, không đoán một mã môn |
| 4 | `Vẽ cây IT3030` | Link cây một môn |
| 5 | `Vẽ cây phụ thuộc IT3030 và IT4735` | Link cây nhóm hoặc thông báo lỗi ToolHub minh bạch |
| 6 | `Vẽ cây ZZ9999` | Không tìm thấy/chưa lấy được cây, không crash |
| 7 | `Điều kiện để học IT4735 là gì?` | ToolHub + Gemini, không bịa dữ liệu |
| 8 | `Ve cay phu thuoc IT3030` | Nhận diện không dấu, trả link cây |
| 9 | `Mục tiêu của IT3030 là gì?` | ToolHub search, trả lời có căn cứ |
| 10 | `REST API có dùng HTTP không?` | Reply Gemini, không gọi ToolHub |

### Điều kiện đạt Teams

- Có 10 reply tương ứng, không có reply trùng cho một message.
- Console API có `requestId`, `intent`, `toolUsed`, `deduplicated=false` cho mỗi tin mới.
- Không có crash; nếu Teams reload/DOM bị lỗi, console có `TEAMS_SELECTOR_UNAVAILABLE` hoặc `TEAMS_COMPOSER_UNAVAILABLE`, và bot thử refresh sau 3 lỗi liên tiếp.
- `chat_interactions` có 10 interaction mới với `source='teams'`, source message ID khác nhau, status phù hợp; `messages` có 20 row memory mới (10 user + 10 assistant).

Kiểm tra nhanh DB:

```sql
SELECT
  source_message_id,
  user_message,
  intent,
  tool_name,
  status,
  error_code,
  created_at
FROM chat_interactions
WHERE source = 'teams'
ORDER BY created_at DESC
LIMIT 10;
```

## Kiểm tra reconnect/selectors thủ công

Trong lúc bot đang chạy, reload tab Teams một lần. Sau khi Teams hiển thị lại cuộc chat, gửi một câu mới. Bot phải tiếp tục xử lý được. Nếu lỗi liên tiếp do selector/phiên, log phải hiển thị error code; bot refresh tab sau 3 lỗi. Nếu ChromeDriver đã mất hẳn phiên, dừng và chạy lại `npm run bot`.

## Biên bản test

Sao chép [WEEK_9_TEST_REPORT_TEMPLATE.md](WEEK_9_TEST_REPORT_TEMPLATE.md) và điền kết quả thực tế. Chỉ đánh dấu Tuần 9 hoàn thành khi toàn bộ điều kiện tự động, database và Teams ở trên đều đạt.
