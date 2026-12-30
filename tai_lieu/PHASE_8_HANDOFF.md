# Phase 8 — bàn giao vận hành và cập nhật dữ liệu

## Cấu hình và khởi động

- Từ clone mới: `npm ci`, sao chép `.env-example` thành `.env` rồi điền `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `ADMIN_API_KEY`. Không đưa `.env` vào Git hoặc biên bản. Giữ `/sidebar`, `/tester`, `/admin` trên loopback; Selenium chỉ dùng cho thử nghiệm local được phép.
- Chuẩn bị PostgreSQL và chạy migration **trên database thử trước**, theo thứ tự `db:migrate:interactions`, `db:migrate:bot-control`, `db:migrate:identity`, `db:migrate:context`. Trên dữ liệu đang phục vụ, lưu bản sao database và thử đường quay lui trước khi chạy migration. Migration không xác thực danh tính Teams cũ.
- `npm run dev` chạy Agent API. `GET /health` xác nhận kết nối PostgreSQL; `geminiConfigured=true` chỉ nghĩa là đã cấu hình khóa, không chứng minh Gemini trả lời. `npm run bot` mở Selenium; kiểm tra Test-only và [giới hạn Phase 7](PHASE_7_TESTING.md) trước khi cho gửi thật.
- `TEAMS_ANCHOR_TARGET_SEND_ENABLED=false` là mặc định. Chỉ bật cho chat riêng thử nghiệm theo Phase 7. Control Center lưu Automatic/Manual/Test-only trong PostgreSQL; kiểm tra trạng thái đã lưu sau khởi động lại.

## Làm mới dữ liệu

1. Giữ bản gốc, tên file, ngày nhận và nguồn của CSV/8 workbook; không ghi đè bản cũ khi chưa đối chiếu. Snapshot hiện hành là `courses.20261026 1.csv`; workbook là các file `.xlsx` trong `excel/`. Không suy phiên bản tên file là khóa tuyển sinh của người hỏi.
2. Đưa bản mới vào môi trường thử, kiểm tra cấu trúc bằng `python -B -X utf8 scripts/test_course_catalog.py -v`, `python -B -X utf8 scripts/test_program_catalog.py -v` và `python -B -X utf8 scripts/program_catalog.py --report`. Báo cáo cần giữ dòng nguồn và khác biệt CSV–Excel, nhất là điều kiện Excel trống, module trùng, học kỳ lỗi, nhãn Bắt buộc trong khối tự chọn và thời lượng `EM1170`.
3. Chạy `python -B -X utf8 scripts/phase8_acceptance.py validate`. Khi giá trị đối chứng đổi, tra tài liệu nguồn rồi sửa ca tương ứng sau khi được duyệt nghiệp vụ. Không sửa parser để che lỗi nguồn; không dùng phản hồi Gemini làm nguồn.
4. Chỉ mục tìm môn theo nội dung cần tạo lại bằng `npm run rag:ingest` sau khi cập nhật CSV. Chạy `python -B -X utf8 scripts/test_course_discovery.py -v`. Dừng API đang dùng chỉ mục cũ và khởi động lại sau khi ingest xong. Cây SVG điều kiện đọc CSV qua cache tiến trình; khởi động lại API để bỏ cache và link cây tạm cũ.
5. Chạy lại `npm test` và các ca dữ kiện/quan hệ/chương trình trong [bộ nghiệm thu](PHASE_8_TESTING.md). Ghi ngày nguồn, số dòng, khác biệt và kết quả thực tế vào biên bản triển khai. Nếu lỗi, phục hồi CSV/workbook/chỉ mục từ bản đã lưu, khởi động lại API và kiểm tra cùng ca trước khi mở thử nghiệm lại.

## Vận hành, dữ liệu và sự cố

- [Phase 6](PHASE_6_TESTING.md) quy định xóa dữ liệu hội thoại local sau 30 ngày và giữ backup tối đa 7 ngày theo quy trình vận hành. Ứng dụng không tự xóa backup bên ngoài; người vận hành phải kiểm tra việc đó. Xóa một cuộc hội thoại local qua Admin API dùng API key và chỉ loopback. Quota nhiều tiến trình chưa hoàn thiện.
- Khi `/health` báo database degraded, dừng thử gửi, kiểm tra PostgreSQL và connection string trong môi trường vận hành; không dán giá trị bí mật vào log/yêu cầu hỗ trợ. Khi Gemini lỗi/quota, phản hồi cần nêu giới hạn và không bịa; kiểm tra `understandingMode`, `understandingReason`, `status` và `requestId`.
- Khi CSV/Excel không đọc được, giữ nguyên bản nguồn để so sánh, kiểm tra cấu trúc và đường dẫn; không lấy câu trả lời Gemini bù dữ kiện thiếu. Khi Selenium báo thiếu chat ID, thiếu mã người gửi hoặc chat đổi, giữ Test-only/tắt gửi và đối chiếu [Phase 7](PHASE_7_TESTING.md).
- `GET /admin/kpi` là số liệu kỹ thuật (lượt, token, độ trễ, trạng thái). Tỷ lệ câu trả lời đúng chỉ lấy từ biên bản Phase 8 đã chấm; không đổi tên `status=success` thành chất lượng. Không chia sẻ `userMessage`, `assistantAnswer` hay API key trong ảnh chụp báo cáo.

## Trạng thái bàn giao

Bộ nguồn/kiểm thử local có thể bàn giao để tiếp tục nghiệm thu. Chưa bàn giao để phục vụ nhiều sinh viên thật: Phase 4 chưa xác thực danh tính và loại chat Teams, Phase 6 còn quota đa tiến trình/backup vận hành, Phase 7 chưa có bằng chứng giao tin đúng hai tài khoản. Các mục này là điều kiện chặn nghiệm thu V2, không phải lỗi đã được kiểm thử đạt.
