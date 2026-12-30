# MS Teams Course Advisor Agent

Chatbot tư vấn học phần HUST chạy trên Microsoft Teams Web. Bot đọc message bằng Selenium, gọi Agent API nội bộ, tra CSV cho dữ kiện và cây điều kiện học phần, Excel cho chương trình/module và ToolHub cho ảnh cây cũ; PostgreSQL lưu memory, audit, quota và KPI.

[Kế hoạch V2](tai_lieu/MS_TEAMS_COURSE_AGENT_V2.md) là định hướng hiện hành. Phase 5 đang chờ [nghiệm thu thủ công](tai_lieu/PHASE_5_TESTING.md). [Phase 6](tai_lieu/PHASE_6_TESTING.md) đã thêm giới hạn local và chính sách xóa 30 ngày; [Phase 7](tai_lieu/PHASE_7_TESTING.md) đã thêm bước kiểm tra chat gốc trước khi Selenium gửi. [Phase 8](tai_lieu/PHASE_8_TESTING.md) đã chấm 43 ca local cốt lõi (29 đạt, 14 không đạt) và 47 lượt smoke theo test plan mở rộng (8 đạt, 39 không đạt) **trước khi thay luồng lập kế hoạch truy vấn**; kết quả mới cần [nghiệm thu thủ công với Gemini thật](tai_lieu/QUERY_PLANNER_MANUAL_TEST.md). Hai ca Teams chưa chạy. Phase 4 **chưa xác thực được người gửi Teams thật** vì môi trường hiện chỉ dùng Selenium; xem [kiểm thử Phase 4](tai_lieu/PHASE_4_TESTING.md).

## Chức năng

- Tra dữ kiện học phần từ CSV ngày 26/10/2026 bằng câu hỏi tự nhiên hoặc `/csv <mã hoặc tên>`.
- Tra môn theo chương trình/module trong các workbook Excel, có nguồn file, sheet và dòng.
- Phân tích điều kiện CSV, tra trực tiếp và nhiều tầng theo hai chiều; giữ đầy đủ nhánh VÀ/HOẶC và báo khi dữ liệu thiếu hoặc không phân tích được.
- Nhận diện câu hỏi mơ hồ, không tự chọn mã môn khi thiếu căn cứ.
- Dùng Gemini lập kế hoạch truy vấn có cấu trúc từ câu hỏi và ngữ cảnh; code kiểm tra kế hoạch, truy vấn CSV/Excel và tính logic. Gemini diễn đạt từ kết quả đã kiểm tra; khi model không dùng được, câu hỏi tự nhiên nhận thông báo rõ thay vì âm thầm đoán bằng router cũ. Lệnh `/csv` vẫn tra trực tiếp.
- Nhớ môn và chương trình/module đã chọn trong từng hội thoại thử nghiệm; hỏi lại môn hoặc phạm vi khi cần.
- Trả ảnh SVG cây điều kiện từ CSV; khi yêu cầu rõ ToolHub, trả ảnh cũ để tham khảo.
- Lưu conversation, interaction, token, latency, tool usage và trạng thái.
- Chống xử lý trùng theo Teams `messageId` hoặc hash fallback.
- Giới hạn token Gemini hằng ngày theo conversation hoặc toàn bot.
- Cung cấp KPI và interaction list qua Admin API có API key.
- Có Control Center local để bật/dừng bot, chọn độ chi tiết câu trả lời, quota và xem health/KPI ngay khi test.
- Có Local Test Console để test nhanh cùng luồng Agent mà không cần gửi tin qua Teams.

Gửi `Tìm môn: <kỹ năng muốn học>` để tra cứu theo nhu cầu trên bản CSV có trích nguồn. Chuẩn bị chỉ mục bằng `npm run rag:ingest` theo [hướng dẫn chặng 3](tai_lieu/CSV_CATALOG.md).

## Kiến trúc

```mermaid
flowchart LR
  U[Người dùng Teams] --> T[Teams Web]
  T --> S[Selenium adapter]
  S --> A[POST /ai/reply]
  C[Local Test Console] --> A
  A --> I[Dedup + interaction audit]
  I --> N[Gemini lập kế hoạch truy vấn]
  N --> R[Code kiểm tra kế hoạch và ngữ cảnh]
  R -->|Cây cũ| H[ToolHub]
  R -->|Ngoài phạm vi hoặc chưa rõ| F[Từ chối hoặc hỏi lại]
  R -->|Dữ kiện| L[Catalog CSV]
  R -->|Điều kiện và cây| Q[Đồ thị điều kiện CSV]
  R -->|Chương trình| E[Workbook Excel]
  R -->|Tìm môn theo nội dung| G[Chỉ mục CSV]
  L --> V[Kiểm tra dữ kiện]
  Q --> V
  E --> V
  G --> V
  V --> B[Gemini diễn đạt có kiểm tra]
  B --> A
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
| `AGENT_MAX_OUTPUT_TOKENS` | Giá trị khởi tạo cho giới hạn output Gemini; Control Center có thể thay đổi tức thời sau khi database đã sẵn sàng. |
| `AGENT_DAILY_TOKEN_LIMIT_PER_USER` | Giá trị khởi tạo quota token/ngày cho một conversation. |
| `AGENT_TIMEZONE` | Timezone tính quota/KPI, mặc định `Asia/Ho_Chi_Minh`. |
| `AGENT_API_BASE_URL` | Địa chỉ Selenium gọi Agent API. |
| `AGENT_PUBLIC_BASE_URL` | URL người dùng có thể mở, cần cho link SVG cây CSV và PNG cây nhóm cũ. |
| `ADMIN_API_KEY` | Bắt buộc cho mọi `/admin/*`; không dùng placeholder khi chạy thật. |
| `TEAMS_AUTO_REPLY` | Trạng thái auto-reply ban đầu khi Control Center chưa có dữ liệu lưu. |
| `TEAMS_ANCHOR_TARGET_SEND_ENABLED` | Chỉ bật `true` để thử gửi trong chat riêng được phép khi Teams không lộ mã chat; mặc định `false`. Xem [Phase 7](tai_lieu/PHASE_7_TESTING.md). |
| `LOCAL_TEST_CONSOLE_ENABLED` | Bật/tắt Local Test Console; mặc định bật ngoài production. |
| `TEST_CONSOLE_URL` | URL Local Test Console mà Selenium mở cùng Teams. |

Chạy migration theo thứ tự:

```powershell
npm run db:migrate:interactions
npm run db:migrate:bot-control
npm run db:migrate:identity
npm run db:migrate:context
```

Chạy các migration trên database thử nghiệm trước. Migration danh tính giữ nguyên lịch sử cũ, không tự gán chủ sở hữu cho dữ liệu chưa được xác thực. Phiên local mới không tự dùng lại history, ngữ cảnh môn hay quota theo conversation của phiên cũ. Sau khi cập nhật mã, cần chạy cả `db:migrate:identity` và `db:migrate:context` trước khi thử `/ai/reply`.

## Chạy ứng dụng

Mở hai PowerShell tại thư mục dự án.

```powershell
npm run dev
```

```powershell
npm run bot
```

Selenium mở Teams và Control Panel trong hai tab cùng một cửa sổ Chrome. Đăng nhập Teams, mở đúng chat thử nghiệm và bật auto-reply trong sidebar nếu cần.

Khi `LOCAL_TEST_CONSOLE_ENABLED=true`, Selenium cũng mở Local Test Console trong tab thứ ba. Trang này gọi cùng endpoint `/ai/reply` nhưng không cần đăng nhập Teams.

## Control Center local

Mở [http://localhost:3000/sidebar/](http://localhost:3000/sidebar/) để kiểm soát bot trong lúc test. Cấu hình được lưu trong PostgreSQL và được áp dụng cho request kế tiếp, không cần restart bot:

- **Automatic / Manual / Test-only:** test-only chặn gửi tin tự động lên Teams; tin đến có mã DOM được ghi vào transcript thử nghiệm riêng, không nhập vào memory của Agent. Tin không có mã và tin do operator tự gửi không được tự gán vào transcript.
- **Response profile:** Compact, Standard hoặc Detailed; Standard là mặc định để câu trả lời đủ ý thay vì bị cắt ngắn.
- **Max output, quota mỗi user/ngày, quota toàn bot/ngày:** quota toàn bot bằng `0` nghĩa là không giới hạn.
- **Health và KPI hôm nay:** hiển thị kết nối Database, cấu hình Gemini/ToolHub, token, trạng thái xử lý và P95 latency. Cấu hình Gemini/ToolHub không chứng minh dịch vụ ngoài đang hoạt động; tỷ lệ `success` không đo độ đúng nghiệp vụ.

`/sidebar/`, `/tester/` và toàn bộ `/bot-control/*` chỉ chấp nhận truy cập từ máy local (`localhost`/loopback), nên không được public ra Internet.

## Test nhanh không cần Teams

Sau khi chạy `npm run dev`, mở [http://localhost:3000/tester/](http://localhost:3000/tester/).

- `Safe test` dùng source `api` và user test tổng hợp. Console thêm tiền tố riêng vào user key để không vô tình trùng key Selenium.
- `Mirror Teams` gửi payload cùng dạng Teams với user test tổng hợp; dùng khi cần kiểm tra luồng conversation, quota, audit và deduplication sát với bot Selenium.

Local Test Console và `/ai/reply` chỉ phục vụ từ loopback, không xác thực tài khoản; tiến trình khác trên máy vẫn có thể tự khai một user key thử nghiệm. Chúng không thay thế việc kiểm tra đăng nhập, quyền thành viên chat hoặc thao tác DOM Teams thật.

Kiểm tra service:

```powershell
Invoke-RestMethod http://localhost:3000/health
```

Response không chứa secret; `database = connected` và `status = ok` xác nhận kết nối database, không xác nhận Gemini hoặc ToolHub thực sự trả lời.

## API chính

| Method | Endpoint | Mục đích |
| --- | --- | --- |
| `GET` | `/health` | Kiểm tra PostgreSQL và cấu hình Gemini an toàn. |
| `POST` | `/ai/reply` | Nhận message thử nghiệm cục bộ từ Selenium/API; không xác thực người gửi Teams. |
| `GET` | `/ai/course-trees/:treeId.png` | Ảnh PNG tạm thời cho cây nhóm. |
| `GET` | `/ai/course-trees/:treeId.svg` | Ảnh SVG tạm thời của cây điều kiện CSV. |
| `GET` | `/bot-control/overview` | Trạng thái runtime, health và KPI hôm nay; chỉ loopback. |
| `POST` | `/bot-control/settings` | Lưu các control runtime; chỉ loopback. |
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
- `npm run test:db:identity`: kiểm thử migration, cô lập và ngữ cảnh Phase 5 trên database local riêng có tên `phase4_test_*`; cần đặt `PHASE4_TEST_DATABASE_URL` theo [hướng dẫn Phase 4](tai_lieu/PHASE_4_TESTING.md).

Để nghiệm thu V2, dùng [bộ Phase 8](tai_lieu/PHASE_8_TESTING.md) và [bàn giao](tai_lieu/PHASE_8_HANDOFF.md). Kịch bản Tuần 9 là tài liệu lịch sử. Chỉ dùng tài khoản/chat thử nghiệm được phép; Selenium đọc các tin đang hiển thị nhưng chưa xác thực danh tính hoặc bảo đảm giao tin đúng chat Teams thật.

## Demo V1 tham khảo

Các thao tác sau minh họa luồng hiện có, không thay thế kiểm thử Phase 2 hoặc nghiệm thu V2.

1. Mở `/health` và cho thấy database connected.
2. Trong Teams hỏi `Điều kiện để học IT4735 là gì?`.
3. Hỏi `Vẽ cây IT3030` và mở ảnh SVG từ CSV.
4. Hỏi `Vẽ cây phụ thuộc IT3030 và IT4735` và mở link cây nhóm từ CSV. Muốn xem ảnh cũ, hỏi `Vẽ cây ToolHub IT3030`.
5. Mở `/admin/kpi` với admin key để cho thấy token, latency và tỷ lệ thành công.
6. Mở `/admin/interactions` để đối chiếu tool/status, không hiển thị raw prompt.

Kịch bản nói và bằng chứng cần chụp nằm ở [Week 10 demo script](tai_lieu/WEEK_10_DEMO_SCRIPT.md).

## Tài liệu chi tiết

- [Kế hoạch V2 và trạng thái triển khai](tai_lieu/MS_TEAMS_COURSE_AGENT_V2.md)
- [Bộ nghiệm thu Phase 8](tai_lieu/PHASE_8_TESTING.md)
- [Bàn giao Phase 8](tai_lieu/PHASE_8_HANDOFF.md)
- [Hướng dẫn kiểm thử Phase 5](tai_lieu/PHASE_5_TESTING.md)
- [Hướng dẫn kiểm thử Phase 4](tai_lieu/PHASE_4_TESTING.md)
- [Hướng dẫn kiểm thử Phase 3](tai_lieu/PHASE_3_TESTING.md)
- [Kiểm thử Phase 2 (lịch sử)](tai_lieu/PHASE_2_TESTING.md)
- [Kiểm thử Phase 1 (lịch sử)](tai_lieu/PHASE_1_TESTING.md)
- [Kế hoạch 10 tuần V1 — lịch sử](tai_lieu/MS_TEAMS_COURSE_AGENT_10_WEEK_PLAN.md)
- [Tuần 5 — Cây học phần](tai_lieu/WEEK_5_COURSE_TREES.md)
- [Tuần 6 — Persistence](tai_lieu/WEEK_6_PERSISTENCE.md)
- [Tuần 7 — Token/quota](tai_lieu/WEEK_7_PROMPT_TOKENS_QUOTA.md)
- [Tuần 8 — KPI/Admin](tai_lieu/WEEK_8_KPI_ADMIN.md)
- [Tuần 9 — E2E testing V1, tài liệu lịch sử](tai_lieu/WEEK_9_E2E_TESTING.md)
- [Kiến trúc](tai_lieu/ARCHITECTURE.md)
- [Checklist bàn giao](tai_lieu/WEEK_10_HANDOFF.md)

## Bảo mật và giới hạn vận hành

- Không commit `.env`, API key hoặc database password.
- `/ai/reply` chỉ chấp nhận kết nối cục bộ nhưng chưa xác thực người gửi; không triển khai cho nhiều sinh viên dùng thật khi chưa đạt yêu cầu danh tính, bảo mật và giao đúng chat của V2.
- Không public `/admin/*` nếu chưa cấu hình `ADMIN_API_KEY` và HTTPS/reverse proxy phù hợp.
- `AGENT_PUBLIC_BASE_URL` không được là `localhost` nếu người mở link Teams ở máy khác.
- Selenium phụ thuộc DOM Teams; nếu session/ChromeDriver chết, chạy lại `npm run bot`.
