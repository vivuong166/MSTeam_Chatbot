# Tuần 7 — Prompt log, token và quota

> **Tài liệu lịch sử V1:** Mô tả yêu cầu, kết quả hoặc kịch bản tại thời điểm tuần tương ứng; không dùng các ví dụ hành vi V1 làm tiêu chí nghiệm thu V2. Khi có khác biệt, xem [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md) và [kiểm thử Phase 1](PHASE_1_TESTING.md). Các ô checklist là mẫu, không chứng minh kiểm thử thực tế đã đạt.

## Phạm vi đã triển khai

- Mỗi interaction ghi `final_prompt`, `tool_request`, `tool_response_summary`, `model_name`, token usage, latency và status vào `chat_interactions`.
- `final_prompt` chỉ là system instruction, history và nội dung cuối gửi Gemini; không chứa `GEMINI_API_KEY`, header HTTP hoặc biến môi trường thô.
- Gemini đọc `usageMetadata` để lưu `prompt_tokens`, `completion_tokens`, `total_tokens`. Nếu provider không trả usage, các cột token là `0` thay vì bịa số liệu.
- `AGENT_MAX_OUTPUT_TOKENS` được gửi vào Gemini qua `generationConfig.maxOutputTokens`.
- Trước mỗi lần gọi Gemini, bot cộng `total_tokens` của conversation trong ngày theo `AGENT_TIMEZONE`. Nếu đã chạm `AGENT_DAILY_TOKEN_LIMIT_PER_USER`, Gemini không được gọi; reply trả thông báo ngắn và interaction có `status = rate_limited`.
- Cây học phần và câu hỏi mơ hồ không gọi Gemini nên không bị quota chặn. ToolHub error ghi `tool_error`; Gemini error ghi `model_error`.

## Cấu hình

Thêm hoặc giữ các dòng này trong `.env`, rồi khởi động lại API:

```env
AGENT_MAX_OUTPUT_TOKENS=600
AGENT_DAILY_TOKEN_LIMIT_PER_USER=20000
AGENT_TIMEZONE=Asia/Ho_Chi_Minh
```

Tuần 7 dùng các cột đã được tạo bởi migration Tuần 6. Nếu máy chưa chạy migration đó:

```powershell
npm run db:migrate:interactions
```

## Kiểm chứng tự động

```powershell
npm test
```

Test phải pass, gồm kiểm tra quota chặn trước khi gọi Gemini và persistence của prompt/tool summary/token/status.

## Kiểm chứng thủ công — prompt, token và tool log

1. Chạy API:

   ```powershell
   npm run dev
   ```

2. Ở PowerShell khác gửi một câu hỏi chung có Gemini:

   ```powershell
   $body = @{
     source = "api"
     userKey = "week7-audit"
     messageId = "week7-audit-001"
     text = "Giải thích REST API là gì?"
   } | ConvertTo-Json

   Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
   ```

3. Mở pgAdmin hoặc `psql`, chạy:

   ```sql
   SELECT
     status,
     model_name,
     prompt_tokens,
     completion_tokens,
     total_tokens,
     latency_ms,
     final_prompt IS NOT NULL AS has_final_prompt,
     tool_request,
     tool_response_summary
   FROM chat_interactions
   WHERE source_message_id = 'week7-audit-001';
   ```

   Kỳ vọng: `status = success`, `model_name` có giá trị, `has_final_prompt = true`, `latency_ms` có giá trị. Token thường lớn hơn 0 nếu Gemini trả `usageMetadata`; nếu không, token là 0 một cách minh bạch.

4. Gửi một câu hỏi học phần có mã rõ ràng, rồi kiểm tra `tool_request` và `tool_response_summary` có dữ liệu ToolHub đã rút gọn, không có PNG binary hoặc secret:

   ```powershell
   $body = @{
     source = "api"
     userKey = "week7-audit"
     messageId = "week7-audit-002"
     text = "Điều kiện để học IT4735 là gì?"
   } | ConvertTo-Json

   Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
   ```

5. Xem `final_prompt` trong pgAdmin và xác nhận chỉ có system instruction/nội dung chat/dữ liệu ToolHub; không được có header `x-goog-api-key` hay giá trị API key.

## Kiểm chứng quota thủ công

Để tạo quota test có thể lặp lại mà không cần tiêu nhiều token:

1. Tạo một interaction test cho user quota:

   ```powershell
   $body = @{
     source = "api"
     userKey = "week7-quota"
     messageId = "week7-quota-seed"
     text = "Vẽ cây IT3030"
   } | ConvertTo-Json

   Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
   ```

2. Trong pgAdmin/psql, đặt usage test đúng bằng quota mặc định cho conversation đó:

   ```sql
   UPDATE chat_interactions
   SET total_tokens = 20000
   WHERE conversation_id = (
     SELECT id
     FROM conversations
     WHERE source = 'api' AND user_key = 'week7-quota'
   );
   ```

3. Gửi câu hỏi Gemini mới với `messageId` khác:

   ```powershell
   $body = @{
     source = "api"
     userKey = "week7-quota"
     messageId = "week7-quota-limited"
     text = "Giải thích REST API là gì?"
   } | ConvertTo-Json

   Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
   ```

   Kỳ vọng: reply thông báo hết giới hạn token; Gemini không bị gọi. Query `chat_interactions` theo `source_message_id = 'week7-quota-limited'` phải cho `status = rate_limited`, token bằng 0, và `model_name` là `NULL`.

Sau khi demo, có thể xoá riêng dữ liệu test bằng `user_key = 'week7-quota'` nếu không cần giữ lại.
