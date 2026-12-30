# Sidebar điều khiển trả lời tự động

Tài liệu này mô tả chế độ điều khiển local hiện có. Phạm vi sản phẩm và các giới hạn chưa hoàn thiện được xác định ở [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md).

Control Panel mở trong **một tab thứ hai** của cùng cửa sổ Chrome với Teams. Nó không là Chrome extension và không tạo cửa sổ Chrome thứ hai.

## Hành vi

- **Bật bot trả lời**: Selenium gọi `POST /ai/reply` và gửi câu trả lời của Agent vào Teams như trước.
- **Dừng bot trả lời**: Selenium không gọi Gemini/ToolHub, không gửi phản hồi tự động. Tin đến có mã người gửi đọc được từ DOM được lưu trong transcript thử nghiệm riêng với `role = 'user'`.
- Tin đến không có mã người gửi bị bỏ qua. Phản hồi do operator tự gửi không tự được gắn với người gửi trước đó, vì Selenium chưa xác minh được chat hiện tại; transcript manual không được nhập vào memory Agent.

Bot chỉ theo dõi giao diện Teams đang mở. Mã DOM không phải danh tính đã xác thực, và việc gửi đúng chat chưa được bảo đảm; chỉ dùng chat thử nghiệm được phép.

Theo thiết lập bạn đã xác nhận, Enter gửi tin và Shift+Enter xuống dòng. Selenium nhập từng dòng bằng Shift+Enter rồi nhấn Enter một lần; hành vi này vẫn cần kiểm chứng trong chat thử nghiệm nếu cấu hình Teams thay đổi.

## Cách hoạt động

Khi chạy `npm run bot`, Selenium mở Teams ở tab đầu và `CONTROL_PANEL_URL` ở tab kế bên, rồi tự chuyển lại tab Teams để bot tiếp tục hoạt động. Bạn có thể chuyển tab Control Panel bất cứ lúc nào để dừng/bật bot.

Local mặc định dùng `http://localhost:3000/sidebar/`. Trang và endpoint điều khiển chỉ nhận kết nối loopback trong triển khai hiện tại. Mọi yêu cầu `/bot-control/*` còn cần `ADMIN_API_KEY`; bạn nhập key vào trang khi sử dụng, trang chỉ giữ trong bộ nhớ tab.

## Chạy và sử dụng

1. Chạy migration một lần để trạng thái dừng/bật tồn tại sau khi API restart:

   ```powershell
   npm run db:migrate:bot-control
   npm run db:migrate:identity
   npm run db:migrate:context
   ```

2. Thêm vào `.env` để cấu hình phiên bot local:

   ```env
   TEAMS_AUTO_REPLY=true
   BOT_INSTANCE_ID=teams-local
   ADMIN_API_KEY=replace_with_long_random_value
   ```

   Dùng `false` nếu muốn bot luôn khởi động ở trạng thái dừng. `BOT_INSTANCE_ID` tách trạng thái khi chạy nhiều bot/VM.

3. Chạy API và Selenium bot ở hai PowerShell riêng:

   ```powershell
   npm run dev
   npm run bot
   ```

4. Chỉ một cửa sổ Chrome mở ra với hai tab: Teams và Control Panel. Chuyển sang tab Control Panel, nhập `ADMIN_API_KEY` khi được hỏi rồi chọn **Dừng bot trả lời**. Selenium local đọc cùng key từ môi trường.
5. Sidebar chuyển sang trạng thái manual; người thật có thể trả lời trong Teams.
6. Chọn **Bật bot trả lời** khi muốn trao quyền lại cho bot.

## Kiểm tra thủ công

1. Mở sidebar, nhấn **Dừng bot trả lời** và kiểm tra trạng thái hiện `Bot đang tạm dừng`.
2. Với chat thử nghiệm được phép, gửi một tin nhắn từ người còn lại. Nếu đọc được mã DOM, bot không tự trả lời và console ghi `Manual-mode Teams message recorded`; nếu không đọc được mã, bot bỏ qua tin.
3. Phản hồi thủ công từ tài khoản operator không được tự gắn vào transcript vì chưa xác minh được đích chat.
4. Kiểm tra PostgreSQL:

   ```sql
   SELECT m.conversation_id, m.role, m.content, m.created_at
   FROM messages m
   JOIN conversations c ON c.id = m.conversation_id
   WHERE c.identity_scope = 'local-v1'
   ORDER BY m.created_at DESC
   LIMIT 20;
   ```

   Tin đến có mã DOM xuất hiện với `role = 'user'` trong conversation transcript riêng; không dùng dữ liệu thật trong kiểm thử này.
5. Nhấn **Bật bot trả lời**, gửi tin nhắn mới; bot phải trả lời lại như trước.

## Giới hạn triển khai

Không thể dùng hướng dẫn trỏ trực tiếp control panel sang một máy khác với giới hạn loopback hiện tại. Admin key local chưa phải cơ chế phân vai hoặc xác thực Teams để mở rộng truy cập. State được lưu theo `BOT_INSTANCE_ID` trong PostgreSQL khi kết nối và migration sẵn sàng; nếu lưu trữ không khả dụng, service có thể dùng memory.

## Lưu ý vận hành

- Trang điều khiển và `/ai/reply` chỉ nhận loopback; endpoint control yêu cầu admin key, còn `/ai/reply` không xác thực người dùng local. Không coi reverse proxy là bằng chứng đã bảo vệ truy cập; cần đường Teams xác thực trước khi mở rộng sử dụng.
