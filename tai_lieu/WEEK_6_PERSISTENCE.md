# Tuần 6 — Lưu vết hội thoại và chống duplicate

> **Tài liệu lịch sử V1:** Mô tả yêu cầu, kết quả hoặc kịch bản tại thời điểm tuần tương ứng; không dùng các ví dụ hành vi V1 làm tiêu chí nghiệm thu V2. Khi có khác biệt, xem [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md) và [kiểm thử Phase 1](PHASE_1_TESTING.md). Các ô checklist là mẫu, không chứng minh kiểm thử thực tế đã đạt.

## Phạm vi đã triển khai

- Migration tạo `conversations`, `chat_interactions` và bảo đảm bảng memory `messages` tồn tại.
- `POST /ai/reply` tạo hoặc tái sử dụng conversation theo `(source, user_key)`. Teams dùng stable ID trên DOM khi có; nếu không có thì dùng display-name được đánh dấu rõ là fallback. API không có `userKey` được cấp `anonymous:<UUID>` và trả lại khóa này trong response để client có thể tái sử dụng phiên.
- Trước khi gọi Agent, API lưu một interaction ở trạng thái `processing`. Khóa duplicate ưu tiên `source + userKey + messageId`; khi thiếu `messageId`, dùng hash của `source + userKey + text + time bucket 5 phút`.
- Gọi lại cùng message đã thành công không gọi Gemini/ToolHub và không thêm memory/log; API trả lại reply, `requestId` đã lưu và `deduplicated = true`. Selenium nhận cờ này sẽ không gửi reply thêm lần nữa.
- Sau khi thành công, interaction lưu reply, intent, tool, link cây và latency; `ChatService` vẫn lưu user/assistant vào `messages` như trước.

## Nâng cấp database

Chạy một lần, sau khi `.env` đã có `DATABASE_URL` hợp lệ:

```powershell
npm run db:migrate:interactions
```

Lệnh này an toàn để chạy lại vì dùng `IF NOT EXISTS`.

### Rollback

Chỉ rollback khi không còn cần dữ liệu audit của Tuần 6. Chạy trong pgAdmin hoặc `psql`:

```sql
DROP TABLE IF EXISTS chat_interactions;
DROP TABLE IF EXISTS conversations;
DROP INDEX IF EXISTS idx_messages_user_created;
```

Không xoá `messages`, vì đây là memory cũ và transcript manual của bot.

## Kiểm chứng tự động

```powershell
npm test
```

Kết quả phải không có test thất bại. Test bao phủ hash duplicate và tình huống duplicate trả reply đã lưu mà không gọi Agent lần nữa.

## Kiểm chứng thủ công qua API

1. Chạy migration, sau đó chạy API:

   ```powershell
   npm run db:migrate:interactions
   npm run dev
   ```

2. Ở PowerShell khác, gửi cùng một `messageId` hai lần:

   ```powershell
   $body = @{
     source = "api"
     userKey = "week6-manual"
     messageId = "week6-duplicate-001"
     text = "Vẽ cây IT3030"
   } | ConvertTo-Json

   $first = Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
   $second = Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
   $first
   $second
   ```

   Kỳ vọng: hai response có cùng `requestId`, cùng `reply`; response thứ hai có `deduplicated = true` và không tạo thêm interaction hoặc message memory.

3. Kiểm tra dữ liệu bằng pgAdmin hoặc `psql`:

   ```sql
   SELECT id, source, user_key, identity_type
   FROM conversations
   WHERE source = 'api' AND user_key = 'week6-manual';

   SELECT request_id, source_message_id, user_message, assistant_answer, intent, tool_name, status, latency_ms
   FROM chat_interactions
   WHERE source_message_id = 'week6-duplicate-001';

   SELECT role, content, created_at
   FROM messages
   WHERE user_id = 'week6-manual'
   ORDER BY created_at DESC
   LIMIT 2;
   ```

   Kỳ vọng: đúng 1 conversation, 1 interaction có `status = success`, và 2 message memory (một `user`, một `assistant`).

4. Kiểm tra anonymous session:

   ```powershell
   $anonymousBody = @{ source = "api"; text = "Vẽ cây IT3030" } | ConvertTo-Json
   $anonymous = Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $anonymousBody
   $anonymous.userKey
   ```

   Kỳ vọng: `userKey` có dạng `anonymous:<UUID>`. Dùng lại giá trị này trong request sau để giữ cùng history/session.

## Kiểm chứng Teams

Teams tạo một `messageId` mới khi người dùng tự gõ lại cùng nội dung, nên không dùng việc gửi hai tin giống nhau để kiểm tra duplicate. Hơn nữa, sau khi bot đã reply, message mới nhất thường là reply của bot, nên restart bot không đảm bảo nó sẽ đọc lại tin gốc.

1. Khởi động API và bot, rồi gửi một tin mới, ví dụ `Vẽ cây IT3030`.
2. Xác nhận bot chỉ gửi một reply và database có một interaction cho nội dung đó.
3. Gửi một tin mới có cùng nội dung. Vì đây là message Teams mới, database **phải tạo interaction thứ hai**; đó là hành vi đúng, không phải duplicate.
4. Dùng kịch bản API ở phần trên với cùng `messageId` để kiểm chứng duplicate chính xác. Response thứ hai phải có `deduplicated = true`. Nếu Selenium gặp lại cùng message do retry/poll bất thường, cờ này khiến bot log `Duplicate Teams message skipped` và không gửi reply thứ hai.

Nếu Selenium đọc được stable Teams ID từ DOM, `conversations.user_key` bắt đầu bằng `teams:`; nếu DOM không công khai ID, giá trị fallback bắt đầu bằng `teams-display:`.
