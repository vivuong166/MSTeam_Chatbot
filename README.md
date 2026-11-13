# MS Teams Course Advisor Agent

Chatbot tư vấn học phần HUST chạy trên Microsoft Teams Web. Bot đọc message bằng Selenium, gọi Agent API nội bộ, dùng ToolHub cho dữ liệu học phần/cây phụ thuộc, Gemini cho câu trả lời tiếng Việt và PostgreSQL cho memory, audit, quota và KPI.

## Chức năng

- Hỏi thông tin học phần, điều kiện, tín chỉ và nội dung bằng ToolHub.
- Nhận diện câu hỏi mơ hồ, không tự chọn mã môn khi thiếu căn cứ.
- Trả link SVG cho cây phụ thuộc một môn hoặc nhóm môn.
- Lưu conversation, interaction, token, latency, tool usage và trạng thái.
- Chống xử lý trùng theo Teams `messageId` hoặc hash fallback.
- Giới hạn token Gemini hằng ngày theo conversation.
- Cung cấp KPI và interaction list qua Admin API có API key.
- Có control panel bật/dừng auto-reply trên cùng cửa sổ Chrome với Teams.

RAG trong thư mục `rag/` không nằm trong luồng production hiện tại.

## Kiến trúc

```mermaid
flowchart LR
  U[Người dùng Teams] --> T[Teams Web]
  T --> S[Selenium adapter]
  S --> A[POST /ai/reply]
  A --> I[Dedup + interaction audit]
  I --> R[Intent router]
  R -->|Học phần/cây| H[ToolHub]
  R -->|Câu hỏi chung| G[Gemini]
  H --> G
  I --> D[(PostgreSQL)]
  A --> S
  S --> T
  D --> K[Admin KPI API]
```

## Yêu cầu

- Node.js 20+ (Node 18 LTS cũng được hỗ trợ bởi cấu hình hiện tại).
- PostgreSQL đang chạy và có database riêng, ví dụ `chatbot`.
- Google Chrome và tài khoản Microsoft Teams để chạy Selenium bot.
- Gemini API key hợp lệ.

## Cài đặt từ clone mới

```powershell
git clone <repository-url>
cd MSTeam_Chatbot
npm ci
Copy-Item .env-example .env
```

Tạo database nếu chưa có:

```sql
CREATE DATABASE chatbot;
```

Điền `.env`. Các biến tối thiểu:

```env
DATABASE_URL=postgresql://postgres:your_password@127.0.0.1:8888/chatbot
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash
ADMIN_API_KEY=replace_with_a_long_random_secret
```

Các biến có sẵn trong `.env-example`:

| Biến | Mục đích |
| --- | --- |
| `TOOLHUB_BASE_URL` | Base URL ToolHub; mặc định `https://api.toolhub.app`. |
| `AGENT_MAX_OUTPUT_TOKENS` | Giới hạn output cho mỗi lần gọi Gemini. |
| `AGENT_DAILY_TOKEN_LIMIT_PER_USER` | Quota token/ngày cho một conversation. |
| `AGENT_TIMEZONE` | Timezone tính quota/KPI, mặc định `Asia/Ho_Chi_Minh`. |
| `AGENT_API_BASE_URL` | Địa chỉ Selenium gọi Agent API. |
| `AGENT_PUBLIC_BASE_URL` | URL người dùng Teams có thể mở, cần cho link SVG cây nhóm. |
| `ADMIN_API_KEY` | Bắt buộc cho mọi `/admin/*`; không dùng placeholder khi chạy thật. |
| `TEAMS_AUTO_REPLY` | Đặt `false` để bot khởi động ở manual mode. |

Chạy migration theo thứ tự:

```powershell
npm run db:migrate:interactions
npm run db:migrate:bot-control
```

## Chạy ứng dụng

Mở hai PowerShell tại thư mục dự án.

```powershell
npm run dev
```

```powershell
npm run bot
```

Selenium mở Teams và Control Panel trong hai tab cùng một cửa sổ Chrome. Đăng nhập Teams, mở đúng chat thử nghiệm và bật auto-reply trong sidebar nếu cần.

Kiểm tra service:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

Response không chứa secret; `database = connected` và `status = ok` nghĩa là API sẵn sàng.

## API chính

| Method | Endpoint | Mục đích |
| --- | --- | --- |
| `GET` | `/health` | Kiểm tra PostgreSQL và cấu hình Gemini an toàn. |
| `POST` | `/ai/reply` | Nhận một message từ Teams/API. |
| `GET` | `/ai/course-trees/:treeId.svg` | SVG tạm thời cho cây nhóm. |
| `GET` | `/admin/kpi?from=YYYY-MM-DD&to=YYYY-MM-DD` | KPI trong khoảng ngày. |
| `GET` | `/admin/interactions?limit=50&status=success` | Danh sách audit interaction. |

Ví dụ API:

```powershell
$body = @{
  source = "api"
  userKey = "manual-demo"
  messageId = "manual-demo-001"
  text = "Điều kiện để học IT4735 là gì?"
} | ConvertTo-Json

Invoke-RestMethod -Method Post `
  -Uri http://localhost:3000/ai/reply `
  -ContentType "application/json" `
  -Body $body
```

Admin API phải có header:

```powershell
$headers = @{ "x-admin-api-key" = "GIÁ_TRỊ_ADMIN_API_KEY" }
Invoke-RestMethod `
  -Uri "http://localhost:3000/admin/kpi?from=2026-11-13&to=2026-11-13" `
  -Headers $headers
```

## Kiểm thử và kiểm tra bàn giao

```powershell
npm test
npm run test:db:interactions
npm run security:check
```

- `npm test`: unit/integration test không cần Teams.
- `npm run test:db:interactions`: tạo rồi tự xóa data test PostgreSQL UUID riêng.
- `npm run security:check`: kiểm tra `.env` không tracked và phát hiện pattern secret trong file source/docs.

Để kiểm chứng Teams thực tế, gửi 10 câu theo tài liệu Tuần 9, từng câu một và chờ reply. Không gửi dồn vì Selenium quan sát message mới nhất trên UI.

## Demo đề xuất

1. Mở `/health` và cho thấy database connected.
2. Trong Teams hỏi `Điều kiện để học IT4735 là gì?`.
3. Hỏi `Vẽ cây IT3030` và mở link SVG.
4. Hỏi `Vẽ cây phụ thuộc IT3030 và IT4735` và mở link nhóm.
5. Mở `/admin/kpi` với admin key để cho thấy token, latency và tỷ lệ thành công.
6. Mở `/admin/interactions` để đối chiếu tool/status, không hiển thị raw prompt.

Kịch bản nói và bằng chứng cần chụp nằm ở [Week 10 demo script](tai_lieu/WEEK_10_DEMO_SCRIPT.md).

## Tài liệu chi tiết

- [Kế hoạch 10 tuần](tai_lieu/MS_TEAMS_COURSE_AGENT_10_WEEK_PLAN.md)
- [Tuần 5 — Cây học phần](tai_lieu/WEEK_5_COURSE_TREES.md)
- [Tuần 6 — Persistence](tai_lieu/WEEK_6_PERSISTENCE.md)
- [Tuần 7 — Token/quota](tai_lieu/WEEK_7_PROMPT_TOKENS_QUOTA.md)
- [Tuần 8 — KPI/Admin](tai_lieu/WEEK_8_KPI_ADMIN.md)
- [Tuần 9 — E2E testing](tai_lieu/WEEK_9_E2E_TESTING.md)
- [Kiến trúc](tai_lieu/ARCHITECTURE.md)
- [Checklist bàn giao](tai_lieu/WEEK_10_HANDOFF.md)

## Bảo mật và giới hạn vận hành

- Không commit `.env`, API key hoặc database password.
- Không public `/admin/*` nếu chưa cấu hình `ADMIN_API_KEY` và HTTPS/reverse proxy phù hợp.
- `AGENT_PUBLIC_BASE_URL` không được là `localhost` nếu người mở link Teams ở máy khác.
- Selenium phụ thuộc DOM Teams; nếu session/ChromeDriver chết, chạy lại `npm run bot`.
