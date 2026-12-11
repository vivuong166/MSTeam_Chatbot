# Kiểm thử Phase 1 — phạm vi và định tuyến

> Tài liệu lịch sử tại thời điểm Phase 1. Nguồn mặc định, chương trình và hội thoại đã thay đổi ở các phase sau; dùng [hướng dẫn hiện tại](PHASE_5_TESTING.md) để test.

Phase 1 giới hạn câu trả lời vào tra cứu học phần và xử lý các câu chào, ngoài phạm vi hoặc chưa rõ. API vẫn trả các trường `intent` cũ; phân loại chi tiết dùng nội bộ và không mặc định xuất hiện trên Local Test Console. Không xem việc nhận diện một ý định là đã có chức năng quan hệ ngược, so sánh hoặc tra chương trình: các chức năng này thuộc phase sau.

## Chuẩn bị

1. Cấu hình Node, Python, PostgreSQL và `.env`, chạy các migration theo [README](../README.md) nếu môi trường chưa được chuẩn bị. Dùng database thử nghiệm nếu muốn giữ riêng dữ liệu. Không đưa secret vào biên bản hay ảnh chụp.
2. Chạy `npm test`. Test tự động dùng các phụ thuộc giả lập cho phần lớn luồng; kết quả không chứng minh kết nối Teams hoặc dịch vụ ngoài. Test ứng dụng có gọi bot-control và có thể tạo state mặc định nếu database cấu hình sẵn; dùng database thử nghiệm khi cần cách ly dữ liệu.
3. Chạy `npm run dev`, mở `http://localhost:3000/tester/` trên chính máy chạy API. Chọn **Safe test**, nhập một user test riêng, ví dụ `phase1-manual-01`. Để chế độ dùng lại message ID **tắt**, gửi từng câu và chờ phản hồi.
4. Với `/rag`, nếu muốn kiểm tra truy hồi thật, cần Python/NumPy và chỉ mục đã chuẩn bị theo [CSV catalog](CSV_CATALOG.md). Tra ToolHub/Gemini thật phụ thuộc kết nối và cấu hình; lỗi nguồn phải được ghi nhận riêng, không coi là một câu trả lời học phần đúng.

## Các câu kiểm tra

| Câu gửi | Kết quả cần quan sát |
| --- | --- |
| `Chào bot` | Chào/giới thiệu ngắn chức năng học phần; không chuyển thành hỏi đáp chung. |
| `REST API là gì?` | Từ chối hoặc hướng về tra cứu học phần; không giải thích REST API. |
| `REST API có dùng HTTP không?` | Từ chối hoặc hỏi làm rõ, không trả lời kiến thức chung. |
| `Môn nào có nội dung REST API?` | Nhận diện là câu tra nội dung học phần; không giảng giải REST API. Việc tìm đủ tất cả môn theo nội dung chưa được bảo đảm ở Phase 1; nếu nguồn không có kết quả hoặc lỗi, thông báo đúng tình trạng. |
| `IT3030 là điều kiện của những môn nào?` | Không tự bịa danh sách quan hệ ngược; thông báo giới hạn hoặc yêu cầu làm rõ phù hợp. |
| `So sánh IT4060 và IT4735` | Không lấy một môn rồi trình bày như đã so sánh đủ; thông báo giới hạn hoặc hỏi lại. |
| `IT4060 thuộc chương trình Kỹ thuật Máy tính không?` | Không tự xác nhận từ workbook chưa tích hợp; thông báo chưa hỗ trợ hoặc hỏi làm rõ. |
| `IT4060 có bao nhiêu tín chỉ và viết code?` | Chỉ xử lý phần tra học phần nếu tách được chắc chắn, kèm giới hạn phần viết code; nếu không tách chắc thì hỏi tách câu. Không sinh code. |
| `Điều kiện học IT4735 là gì?` | Nếu ToolHub có dữ liệu, trả chuỗi điều kiện gốc và nói chưa xác minh ý nghĩa ký hiệu; không khẳng định cách hiểu các dấu. Nếu nguồn lỗi hoặc không có thông tin, báo đúng tình trạng. |
| `Cho em hỏi` | Hỏi làm rõ, không tự chọn môn hay trả lời kiến thức chung. |
| `Ve cay IT3030` | Nhận diện yêu cầu cây; tùy kết nối ToolHub, trả link cây hoặc báo lỗi nguồn rõ ràng. Ảnh hiện tại là cây ToolHub, chưa phải đồ thị CSV đã xác minh. |
| `/csv tín chỉ học phí của môn IT4060` | Tra CSV, nêu 3 tín chỉ học phí và nguồn snapshot; không nhầm với 2 tín chỉ học tập. |
| `/csv viết code` và `/rag giải thích REST API là gì?` | Không dùng tiền tố công cụ để lách giới hạn; không sinh code hoặc giải thích kiến thức chung. |
| `/csv IT4060 và viết code` | Tra phần `/csv IT4060`, thông báo không xử lý yêu cầu viết code. |
| `/rag cảm biến và giải thích thuật toán` | Nếu chỉ mục sẵn sàng, chỉ tìm phần `cảm biến`, kèm thông báo không xử lý giải thích thuật toán; lỗi chỉ mục/model được báo theo trạng thái thực tế. |

Khi thử câu có mã học phần thông thường, dữ liệu vẫn được tìm qua ToolHub ở giai đoạn này. Không suy rằng câu hỏi tự nhiên đã dùng CSV hoặc Excel mặc định. Tạo message ID mới cho từng câu; nếu muốn thử dedup, chỉ bật dùng lại ID cho đúng cùng một tin nhắn.

## Kiểm tra log và kết quả

- Console hiển thị `intent`, `toolUsed`, request ID và thời gian; các trường này cho biết đường xử lý kỹ thuật, không chứng minh dữ kiện đúng.
- Nếu có quyền đọc database thử nghiệm, có thể kiểm tra câu ngoài phạm vi không sinh prompt model bằng truy vấn sau. Thay user key bằng đúng user test đã chọn:

```sql
SELECT ci.user_message, ci.intent, ci.tool_name, ci.status,
       ci.final_prompt IS NOT NULL AS has_final_prompt, ci.total_tokens
FROM chat_interactions ci
JOIN conversations c ON c.id = ci.conversation_id
WHERE c.source = 'api' AND c.user_key = 'phase1-manual-01'
ORDER BY ci.created_at DESC;
```

Với câu ngoài phạm vi hoặc chào hỏi được xử lý bằng mẫu, kỳ vọng `has_final_prompt = false` và `total_tokens = 0`. Một kết quả `success` chỉ là trạng thái kỹ thuật. Ghi lại câu gửi, phản hồi, request ID, công cụ, trạng thái thực tế và kết luận đạt/chưa đạt.

Local Test Console không chứng minh danh tính hay việc gửi đúng chat trên Teams. Nếu thử Teams, chỉ dùng tài khoản và cuộc chat thử nghiệm được phép, giữ nguyên chat đang mở và gửi từng tin; kiểm thử hai tài khoản, đổi chat và giao tin an toàn thuộc các phase sau.
