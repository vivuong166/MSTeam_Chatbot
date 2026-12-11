# Tuần 8 — KPI và API quản trị

> **Tài liệu lịch sử V1:** Mô tả yêu cầu, kết quả hoặc kịch bản tại thời điểm tuần tương ứng; không dùng các ví dụ hành vi V1 làm tiêu chí nghiệm thu V2. Khi có khác biệt, xem [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md) và [kiểm thử Phase 1](PHASE_1_TESTING.md). Các ô checklist là mẫu, không chứng minh kiểm thử thực tế đã đạt.

## Phạm vi đã triển khai

- `GET /admin/kpi?from=YYYY-MM-DD&to=YYYY-MM-DD` trả KPI trong khoảng ngày theo `AGENT_TIMEZONE`.
- `GET /admin/interactions?limit=50&status=success` trả danh sách interaction mới nhất; `limit` từ 1 đến 100 và `status` là tùy chọn.
- Mọi `/admin/*` yêu cầu header `x-admin-api-key` đúng bằng `ADMIN_API_KEY`. Thiếu/sai key trả `401`; server chưa cấu hình key trả `503` thay vì mở API công khai.
- API list chỉ trả `hasFinalPrompt`, không trả raw prompt, tool summary hoặc secret. Raw audit vẫn có trong PostgreSQL cho người quản trị DB.

## Cấu hình

Thêm một secret riêng vào `.env` trên máy chạy API:

```env
ADMIN_API_KEY=thay_bang_mot_chuoi_dai_ngau_nhien
```

Không commit `.env` và không dùng key này ở frontend/Teams. Sau khi thay đổi `.env`, restart API:

```powershell
npm run dev
```

## Kiểm chứng tự động

```powershell
npm test
```

Test bao phủ parsing khoảng ngày/filter, mapping KPI, không trả raw prompt trong list và kiểm tra key admin chính xác.

## Kiểm chứng thủ công

Trước tiên tạo vài interaction bằng bot Teams hoặc API. Ví dụ:

```powershell
$body = @{
  source = "api"
  userKey = "week8-manual"
  messageId = "week8-001"
  text = "Giải thích REST API là gì?"
} | ConvertTo-Json

Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
```

Trong PowerShell, tạo header bằng đúng giá trị đã đặt trong `.env`:

```powershell
$headers = @{ "x-admin-api-key" = "GIÁ_TRỊ_ADMIN_API_KEY_CỦA_BẠN" }
```

### 1. Kiểm tra xác thực

Không gửi header:

```powershell
Invoke-WebRequest -Uri "http://localhost:3000/admin/kpi?from=2026-11-13&to=2026-11-13"
```

Kỳ vọng: HTTP `401`. Nếu nhận `503`, server chưa nhận `ADMIN_API_KEY`; kiểm tra `.env` và restart API.

### 2. Kiểm tra KPI

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/admin/kpi?from=2026-11-13&to=2026-11-13" `
  -Headers $headers
```

Kết quả có dạng:

```json
{
  "period": { "from": "2026-11-13", "to": "2026-11-13", "timezone": "Asia/Ho_Chi_Minh" },
  "totalInteractions": 1,
  "uniqueUsers": 1,
  "tool": { "calls": 0, "successfulCalls": 0, "successRate": 0 },
  "answers": { "successful": 1, "successRate": 1 },
  "tokens": { "total": 0, "average": 0 },
  "latencyMs": { "p50": 120, "p95": 120 },
  "courseQuestionRate": 0
}
```

Số token có thể là `0` nếu Gemini không trả `usageMetadata`; đây là hành vi minh bạch.

### 3. Kiểm tra danh sách interactions

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/admin/interactions?limit=20&status=success" `
  -Headers $headers
```

Kỳ vọng: item có `requestId`, `userKey`, `intent`, `toolUsed`, token, latency, status, `hasFinalPrompt`; không có field `finalPrompt` hoặc API key.

### 4. So sánh KPI với database

Trong pgAdmin hoặc `psql`:

```sql
SELECT
  COUNT(*) AS total_interactions,
  COUNT(DISTINCT conversation_id) AS unique_users,
  COALESCE(SUM(total_tokens), 0) AS total_tokens,
  COUNT(*) FILTER (WHERE status = 'success') AS successful_answers
FROM chat_interactions
WHERE created_at >= ('2026-11-13'::date::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')
  AND created_at < (('2026-11-13'::date + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh');
```

Các giá trị phải khớp response `/admin/kpi` cho cùng khoảng ngày.
