# Tuần 5 — Cây học phần trên Teams

## Hành vi đã triển khai

- `Vẽ cây IT3030` hoặc `Vẽ cây phụ thuộc IT3030` gọi ToolHub `GET /hust/hocphan/IT3030?type=svg`, sau đó bot gửi link SVG của ToolHub trong cùng một dòng Teams.
- `Vẽ cây phụ thuộc IT3030 và IT4735` gọi ToolHub `POST /hust/nhomhocphan?type=svg`, với body `IT3030,IT4735` và `Content-Type: text/plain`. SVG không được ghi log; API giữ nó trong bộ nhớ 15 phút và gửi một link tạm thời trong cùng một dòng Teams.
- Lỗi 404 từ ToolHub trả lời rằng không tìm thấy cây. Timeout, lỗi mạng và 5xx trả lời minh bạch rằng chưa lấy được dữ liệu; bot không gọi Gemini để đoán.
- Response của `POST /ai/reply` có `intent`, `toolUsed` và `courseLinks` để đối chiếu. Console API cũng log `toolUsed`.

## Cấu hình

Sao chép `.env-example` thành `.env`, rồi điền Gemini và PostgreSQL như các tuần trước. Thêm/sửa URL công khai nếu người nhận Teams không dùng cùng máy với API:

```env
# Demo cùng máy chạy API và Chrome:
AGENT_PUBLIC_BASE_URL=http://localhost:3000

# Demo từ máy khác trong LAN (ví dụ):
# AGENT_PUBLIC_BASE_URL=http://192.168.1.20:3000
```

`AGENT_PUBLIC_BASE_URL` phải là địa chỉ mà người bấm link trên Teams có thể truy cập. Với deploy thực tế, dùng domain HTTPS của API.

## Chạy

Mở hai PowerShell tại thư mục dự án:

```powershell
npm run dev
```

```powershell
npm run bot
```

Sau khi Chrome mở, đăng nhập Teams và mở cuộc chat cần demo. Bot trả lời tự động phải đang bật trong sidebar.

## Kiểm chứng tự động

```powershell
npm test
```

Kết quả phải không có test thất bại. Bộ test bao phủ link cây một môn, POST cây nhóm, 404 không retry và việc tự xoá SVG tạm thời sau 15 phút.

## Kiểm chứng thủ công qua API

Chạy API rồi mở PowerShell khác:

```powershell
$body = @{ source = "api"; userKey = "week-5-check"; text = "Vẽ cây IT3030" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
```

Kết quả mong đợi: `intent = course_dependency_tree`, `toolUsed = course_dependency_tree`; `courseLinks[0]` là `https://api.toolhub.app/hust/hocphan/IT3030?type=svg`. Mở link đó để kiểm tra SVG hiển thị.

```powershell
$body = @{ source = "api"; userKey = "week-5-check"; text = "Vẽ cây phụ thuộc IT3030 và IT4735" } | ConvertTo-Json
$result = Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
$result
Start-Process $result.courseLinks[0]
```

Kết quả mong đợi: `intent = course_group_tree`, `toolUsed = course_group_tree`, và link mở SVG trong vòng 15 phút. Sau 15 phút, link phải trả HTTP 404 — đây là hành vi bảo vệ dữ liệu SVG tạm thời.

Kiểm thử lỗi 404:

```powershell
$body = @{ source = "api"; userKey = "week-5-check"; text = "Vẽ cây ZZ9999" } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri http://localhost:3000/ai/reply -ContentType "application/json" -Body $body
```

Kết quả mong đợi: bot nói không tìm thấy cây hoặc chưa lấy được dữ liệu ToolHub; không có câu trả lời suy đoán từ Gemini.

## Kiểm chứng trên Teams

Gửi lần lượt vào cuộc chat đang mở:

1. `Vẽ cây IT3030`
2. `Vẽ cây phụ thuộc IT3030 và IT4735`
3. `Vẽ cây ZZ9999`

Hai tin đầu phải có link SVG có thể mở; tin cuối minh bạch về việc không lấy được cây. Đồng thời console API phải ghi `toolUsed=course_dependency_tree` và `toolUsed=course_group_tree` tương ứng.
