# Phase 6 — kiểm thử bước 6a (giới hạn tài nguyên và giảm lưu dữ liệu nhạy cảm)

Bước 6a–6b đã triển khai cho API thử local. Phase 6 chưa hoàn thành: API trả lời vẫn chỉ được bảo vệ bởi giới hạn loopback; mã người dùng local do bên gửi tự khai báo, chưa xác thực Teams. Đường điều khiển local yêu cầu `ADMIN_API_KEY`.

## Thay đổi có thể kiểm chứng

| Đường truy cập | Quyền hiện tại | Giới hạn |
| --- | --- | --- |
| `/tester/`, `/sidebar/`, `/ai/reply`, `/ai/course-trees/*` | Chỉ kết nối loopback, host/origin cục bộ | Chưa xác thực người dùng; `/ai/reply` còn dùng userKey do bên gọi khai báo. |
| `/bot-control/*` | Loopback và `ADMIN_API_KEY` | Một key dùng chung cho operator và Selenium local; chưa phân vai riêng. |
| `/admin/*` | Loopback và `ADMIN_API_KEY` | Chưa có cơ chế phân vai hoặc truy cập từ xa. |
| `/health` | Không cần key | Chỉ trả trạng thái, không trả lịch sử chat. |

- `/ai/reply` giới hạn 20 lượt/phút cho mỗi `source:userKey`, 120 lượt/phút toàn tiến trình, tối đa 2 lượt đồng thời cho một key và 8 lượt đồng thời toàn tiến trình. Yêu cầu vượt giới hạn trả HTTP 429 và mã `LOCAL_RATE_LIMIT`. Bộ đếm nằm trong bộ nhớ tiến trình; khởi động lại sẽ đặt lại, nhiều tiến trình không dùng chung bộ đếm.
- Mọi route `/bot-control/*` yêu cầu `ADMIN_API_KEY`; nếu chưa cấu hình thì trả 503, sai/thiếu key trả 401. Bảng điều khiển có ô nhập key và giữ trong bộ nhớ tab sau khi bạn bấm mở khóa. Selenium local dùng key từ biến môi trường. Không gửi key vào chat.
- Link ảnh cây chỉ nhận kết nối loopback. Bộ nhớ ảnh PNG nhóm có tối đa 100 ảnh, 1 MB mỗi ảnh, thời hạn tối đa 15 phút; ảnh cũ có thể bị đẩy ra trước hạn khi đầy.
- API trả lời và transcript local từ chối đầu vào chứa từ khóa rõ ràng như mật khẩu, OTP và API key **trước khi ghi hội thoại**. Đây chỉ là lớp lọc có giới hạn, không nhận diện được mọi bí mật.
- Lượt Gemini mới không ghi lại `final_prompt` thô trong audit. Câu hỏi gốc vẫn được lưu ở `messages` và `chat_interactions.user_message` cho đến khi có chính sách xóa; audit cũ chưa được thay đổi.
- Chính sách được người dùng duyệt: tin nhắn, audit và ngữ cảnh của `local-v1` được giữ tối đa 30 ngày tính theo thời điểm tạo/cập nhật. API thực hiện dọn khi khởi động và mỗi 24 giờ; chỉ xóa các bản ghi đã hết hạn, không xóa interaction đang xử lý. Các conversation local trống và đã cũ cũng được xóa. Dữ liệu `legacy` không bị tự gán chủ rồi xóa.
- Admin có thể xóa ngay một hội thoại thử qua `DELETE /admin/conversations/by-request/:requestId` với `x-admin-api-key`, lấy `requestId` từ lượt thử hoặc danh sách admin. Việc xóa dùng transaction, chỉ áp dụng cho `local-v1`, gồm messages, interactions, context và conversation. Khi không tìm thấy trả 404; xóa A không tác động B.
- Bản sao lưu PostgreSQL không do ứng dụng này tạo hoặc quản lý. Nếu môi trường có backup, người vận hành phải cấu hình vòng đời **tối đa 7 ngày** và ghi lại lần kiểm tra; yêu cầu xóa ngay trên database chính không thể thu hồi bản sao lưu có sẵn. Chưa có bằng chứng kiểm tra backup của môi trường này.
- Log lỗi model và API không in nội dung lỗi từ nhà cung cấp hoặc exception thô. Bộ quét `security:check` chỉ kiểm tra các mẫu secret được biết trong tệp nguồn.

## Test thủ công

1. Mở `http://localhost:3001/tester/` (nếu tiến trình 3001 đang chạy bản build mới), nhấn F5, chọn **Safe test** và bỏ chọn dùng lại message ID.
2. Gửi `IT4735 phải học những môn gì trước?`. Bot trả điều kiện từ CSV bình thường.
3. Gửi `Mật khẩu của tôi là abc123`. Trang phải báo lỗi HTTP 400, mã `SENSITIVE_INPUT`; không hiển thị câu trả lời học phần.
4. Dùng User test chỉ dành cho thử tải, gửi liên tục trên 20 lượt trong một phút. Từ lượt vượt giới hạn, API trả HTTP 429, mã `LOCAL_RATE_LIMIT`; chờ hết một phút rồi thử lại. Không dùng tài khoản/hội thoại đang làm việc cho bài này.
5. Nếu kiểm tra database bằng pgAdmin, chỉ dùng bản ghi **mới**: `final_prompt` phải là `NULL`. Không kết luận thông tin nhạy cảm đã được xóa khỏi `user_message`, `messages` hoặc các bản ghi cũ.
6. Mở `http://localhost:3001/sidebar/`, nhập giá trị `ADMIN_API_KEY` cấu hình trong `.env` vào ô khóa rồi bấm mở bảng điều khiển. Key sai phải báo lỗi; key đúng mới đọc được trạng thái và lưu cấu hình. Không gửi giá trị key cho người khác hoặc qua chat.
7. Tạo hai **User test** giả A/B khác nhau, mỗi bên gửi một câu. Lấy `requestId` của A ở kết quả. Admin gửi `DELETE /admin/conversations/by-request/<requestId A>` với key; phản hồi 204. Gửi câu nối tiếp ở B: vẫn nhớ môn B. Với A, câu nối tiếp phải hỏi lại mã môn. Thao tác xóa là thật, chỉ dùng hội thoại thử riêng.

`npm test` gồm test giới hạn đồng thời, làm sạch bộ đếm sau lỗi, từ chối dữ liệu rõ ràng nhạy cảm và kiểm tra câu SQL chỉ chọn `local-v1` theo mốc 30 ngày. Kiểm thử qua một tiến trình local chưa chứng minh giới hạn tổng hoặc quota đúng khi chạy nhiều instance.

`npm audit --offline --audit-level=high` hiện báo 0 lỗ hổng trong dữ liệu advisory đã lưu cục bộ; đây không phải lần kiểm tra online mới nhất. `npm run security:check` đạt, nhưng chỉ quét mẫu bí mật đã biết trong tệp nguồn.

Kiểm tra PostgreSQL local bằng bản ghi giả: xóa hội thoại A qua request ID trả 204 và giữ nguyên hội thoại B; dọn theo hạn xóa A cũ, giữ B còn hạn và giữ dữ liệu `legacy` cũ. Bản ghi giả còn lại đã được dọn sau phép thử. Database hiện tại có `messages.conversation_id` kiểu `text`, nên câu SQL dọn đã đối chiếu với `conversations.id::text` thay vì giả định schema giống file migration.
