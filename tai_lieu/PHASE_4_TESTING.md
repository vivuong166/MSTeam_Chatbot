# Kiểm thử Phase 4 — danh tính và cô lập dữ liệu

Phase 4 **chưa hoàn thành xác thực Teams**. Người dùng xác nhận môi trường hiện chỉ dùng Selenium và không có quyền đăng ký/cài bot trong tenant. Phần đã triển khai và kiểm thử là cách ly các phiên thử nghiệm cục bộ, không phải chứng minh danh tính sinh viên hay gửi đúng chat Teams.

Mã hiện tại còn cần migration ngữ cảnh Phase 5; xem [kiểm thử Phase 5](PHASE_5_TESTING.md) trước khi chạy Local Test Console.

## Hành vi hiện tại

- `/ai/reply`, Control Center và Local Test Console chỉ nhận kết nối loopback, host/origin cục bộ và từ chối các header chuyển tiếp thông dụng. Đây là giới hạn đường truy cập, không phải xác thực người dùng: tiến trình khác trên cùng máy vẫn có thể tự gửi user key thử nghiệm. Không public các đường này qua proxy.
- `source=teams`, tên hiển thị và mã đọc từ DOM Selenium không được coi là danh tính Teams đã xác thực. Selenium chỉ dùng Agent API cục bộ; khi không đọc được mã người gửi thì bỏ qua tin, không gom vào `unknown` và không tự thay bằng tên hiển thị. Không tự gắn tin operator gửi với người đã gặp trước vì chưa xác minh được chat hiện tại.
- Với source và key thử nghiệm, server tạo conversation ID; message, interaction, ngữ cảnh môn, quota theo conversation và dedup đều dùng ID này. Console thêm tiền tố riêng vào key test, transcript manual có conversation riêng. Đây chỉ là cách tránh trộn dữ liệu thử nghiệm; không bảo vệ khỏi một chương trình local cố ý giả mạo key.
- Migration `004_local_identity_scope.sql` thêm `identity_scope` và `messages.conversation_id`; conversation cũ mặc định `legacy`, message cũ không được tự gán conversation. Dữ liệu cũ không bị xóa, nhưng phiên local mới không tự tiếp tục lịch sử, ngữ cảnh môn, dedup hay quota theo conversation cũ. Quota tổng vẫn tính theo dữ liệu interaction hiện có.
- Mô hình `tenant + accountObjectId + conversationId` trong `src/identity/teamsIdentityKeys.ts` chỉ tạo khóa từ dữ liệu đầu vào. Nó **không kiểm tra chữ ký hay xác thực request**, không được nối với endpoint công khai và không chứng minh tài khoản là sinh viên.

## Chuẩn bị chạy thủ công

1. Dùng database PostgreSQL thử nghiệm riêng, không dùng dữ liệu sinh viên thật. Nếu database đã có dữ liệu cần giữ, sao lưu và kiểm tra cấu hình trước khi tự chạy migration. Agent chưa tự chạy migration; những lệnh dưới đây thay đổi database được `DATABASE_URL` trỏ tới.
2. Sau khi cấu hình `.env` theo [README](../README.md), chạy theo thứ tự:

   ```powershell
   npm run db:migrate:interactions
   npm run db:migrate:bot-control
   npm run db:migrate:identity
   npm run db:migrate:context
   npm run dev
   ```

3. Mở `http://localhost:3000/tester/` trên cùng máy. Dùng các user key tổng hợp, không dùng mã hoặc nội dung thật. Khởi động lại `npm run dev` sau khi đổi mã hoặc cấu hình nếu tiến trình không tự reload.

## Các bài test trên Local Test Console

| Thao tác | Kết quả cần quan sát |
| --- | --- |
| Safe test, key `phase4-a`: hỏi `CSV: IT4060`. Đổi sang `phase4-b`: hỏi `CSV: IT4735`. | Hai câu trả đúng môn tương ứng. |
| Đổi lại `phase4-a`, hỏi `Thế còn tín chỉ học tập?`; sau đó đổi `phase4-b` và hỏi lại. | Mỗi key chỉ tiếp tục môn mình vừa hỏi: A là IT4060, B là IT4735. Đây là kiểm thử key tổng hợp, không chứng minh danh tính thật. |
| Giữ key `phase4-a`, chuyển từ Safe test sang Mirror Teams rồi hỏi `Thế còn tín chỉ học tập?`. | Phải hỏi lại môn cần tra vì source khác có conversation thử nghiệm khác; Mirror Teams không đại diện cho tài khoản Microsoft. |
| Trong cùng chế độ, gửi một câu với key `phase4-a`. Đổi sang `phase4-b`, bật **Dùng lại message ID gần nhất**, gửi cùng câu. Sau đó gửi lại lần nữa với `phase4-b`. | Lần của B được xử lý mới; lần gửi lại của chính B được nhận là duplicate. |
| Với Selenium và chat thử nghiệm được phép, quan sát tin đến không có mã người gửi đọc được từ DOM. | Bot bỏ qua tin và không dùng chung tài khoản `unknown`; nếu DOM không cung cấp mã, bot sẽ không trả lời tin đó. Không chuyển sang chat sinh viên thật để kiểm thử. |

Có thể kiểm tra trường hợp giả mạo `unknown` từ PowerShell; API phải trả HTTP 400:

```powershell
$testBody = @{ source = 'teams'; userKey = 'teams:unknown'; text = 'Chao' } | ConvertTo-Json
try {
  Invoke-WebRequest -Uri 'http://localhost:3000/ai/reply' -Method Post -ContentType 'application/json' -Body $testBody
} catch {
  $_.Exception.Response.StatusCode.value__
}
```

## Kiểm thử tự động

`npm test` kiểm tra các trường hợp định tuyến, source tự khai, host/origin/header chuyển tiếp, namespace local, bỏ fallback tên hiển thị, hai key trùng message ID và các chức năng trước đó. Test dùng mock không chứng minh xác thực Microsoft.

Để kiểm thử SQL, chuẩn bị riêng một database local có tên bắt đầu `phase4_test_`; chỉ định URL của database đó bằng biến **`PHASE4_TEST_DATABASE_URL`** rồi chạy:

```powershell
npm run test:db:identity
```

Script từ chối chạy nếu URL không phải PostgreSQL local hoặc tên database không khớp `phase4_test_*`. Nó áp dụng migration Phase 4 và 5 vào database thử nghiệm, tạo dữ liệu tổng hợp và kiểm tra cách ly, lịch sử cũ, dedup, quota và hỏi tiếp; các bản ghi test được rollback hoặc xóa theo ID test. Không đưa URL có mật khẩu vào ảnh chụp hoặc báo cáo. Test đã được chạy trên một PostgreSQL tạm riêng và đã dừng sau khi hoàn tất; database được cấu hình trong `.env` không được migration tự động trong lượt này.

## Cách quay lui

Migration chỉ thêm cột và index, không xóa hay tự ghép dữ liệu cũ. Khi cần dừng thay đổi, dừng API/Selenium, sao lưu database và trở về phiên bản mã trước; có thể giữ các cột mới để tránh làm mất liên kết message mới. Mã cũ có thể đọc lại dữ liệu legacy và không có cách ly mới, vì vậy chỉ chạy lại trong môi trường test hạn chế. Không xóa cột hoặc trộn dữ liệu legacy vào tài khoản mới nếu chưa có phương án đối chiếu và sao lưu.

## Phần cần điều kiện bên ngoài

Microsoft hiện hướng dẫn [Teams SDK kiểm tra token request trước khi gọi activity handler](https://learn.microsoft.com/en-us/microsoftteams/platform/agents-in-teams/incoming-request-authentication) và [tích hợp SDK vào Express](https://learn.microsoft.com/en-us/microsoftteams/platform/agents-in-teams/host-agent-server); [Bot Framework SDK cũ đã ngừng hỗ trợ](https://learn.microsoft.com/en-us/microsoftteams/platform/deprecated-tools-sdks). Dự án hiện **chưa cài hoặc nối Teams SDK**. Khi có quyền tenant, cần thiết lập app/agent, cấu hình thông tin xác thực và HTTPS, kiểm thử request thật cùng hai tài khoản thử nghiệm, rồi mới đánh giá hoàn thành Phase 4. Không gửi secret vào hội thoại.

Theo kết quả kiểm tra npm trong lượt này, `@microsoft/teams.apps` 2.2.2 yêu cầu Node `>=22.12.0`, trong khi máy hiện chạy Node 18.20.8. Việc nâng Node và lựa chọn/cấu hình SDK cần được kiểm tra khi triển khai đường Teams thật; không tự xem Selenium hay khóa adapter là thay thế cho xác thực Microsoft.
