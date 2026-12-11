# Kiểm thử Phase 2 — CSV và chương trình Excel

> Tài liệu lịch sử tại thời điểm Phase 2. Các phase sau đã bổ sung quan hệ và ngữ cảnh hội thoại; dùng [hướng dẫn hiện tại](PHASE_5_TESTING.md) để kiểm thử.

Phase 2 đang kiểm chứng. Tra dữ kiện học phần dùng snapshot CSV; tra chương trình/module dùng workbook trong `excel/`. Cây ToolHub cũ chỉ tham khảo; quan hệ ngược và xác thực danh tính chưa thuộc phase này.

## Chuẩn bị

1. Chuẩn bị PostgreSQL và `.env` theo [README](../README.md); dùng database thử nghiệm. Chỉ chạy migration nếu môi trường thử nghiệm chưa có schema.
2. Giữ snapshot `courses.20261026 1.csv` và các workbook trong `excel/`. Tra chương trình cần Python trên PATH hoặc `CATALOG_PYTHON`; bộ đọc Excel dùng thư viện chuẩn Python, không sửa workbook.
3. Chạy `npm test`, `python -B scripts/test_course_catalog.py -v` và `python -B scripts/test_program_catalog.py -v`. Test ứng dụng có thể tạo cấu hình bot mặc định trong database đã cấu hình, nên dùng database thử nghiệm.
4. Chạy `npm run dev`, mở `http://localhost:3000/tester/`, chọn **Safe test**, đặt user test riêng. Tắt dùng lại message ID, gửi từng câu và chờ phản hồi.

## Câu hỏi kiểm tra

| Câu hỏi | Kết quả cần đối chiếu |
| --- | --- |
| `IT4060 có bao nhiêu tín chỉ?` | CSV: 2 tín chỉ học tập, tool `csv_catalog`. |
| `IT4060 có bao nhiêu tín chỉ học phí?` | CSV: 3 tín chỉ học phí. |
| `1DL242 có bao nhiêu tín chỉ học phí?` | CSV: 0 tín chỉ học phí, không coi 0 là thiếu. |
| `Điều kiện của IT4060 là gì?` | CSV: `(IT1110/IT1140/IT1108),IT3080`; không tự khẳng định ý nghĩa ký hiệu. |
| `So sánh tín chỉ và điều kiện IT4060 và IT4735` | Hiển thị dữ kiện của cả hai mã và nguồn CSV; không tự kết luận quan hệ. |
| `IT4060 có trong chương trình Kỹ thuật Máy tính không?` | Tool `program_catalog`; hiện nguồn workbook, sheet `Courses`, dòng 33 và module. |
| `IT3160 thuộc chương trình Kỹ thuật Máy tính module nào?` | Giữ các lần xuất hiện ở các module, gồm các dòng 8, 113 và 118 khi câu hỏi được nhận diện đúng. |
| `IT4060 có thuộc module An toàn thông tin trong chương trình Kỹ thuật Máy tính không?` | Không trả module khác như thể đã khớp; báo không thấy hoặc hỏi làm rõ. |
| `IT4060 học kỳ mấy?` | Báo chưa có dữ liệu xác thực về học kỳ. |
| `IT3030 là điều kiện của những môn nào?` | Báo chưa hỗ trợ quan hệ ngược; không bịa danh sách. |
| `REST API là gì?` | Từ chối hoặc hỏi làm rõ, không giảng giải kiến thức chung. |

Ghi câu hỏi, phản hồi thực tế, tool và request ID. Nếu câu hỏi không được hiểu đúng, ghi nguyên văn để bổ sung bộ kiểm thử; router dựa trên mẫu câu nên chưa bao phủ mọi cách diễn đạt. So sánh bằng tên môn chưa được hỗ trợ đầy đủ, hãy dùng mã.

Để xem báo cáo đối chiếu nguồn, chạy `python -B scripts/program_catalog.py --report`. Báo cáo giữ nguồn và khác biệt theo dòng; workbook trống không xóa điều kiện CSV. Không suy nghĩa vụ sinh viên, lịch mở lớp hoặc ngày hiệu lực từ các workbook này.

Local Test Console không kiểm chứng gửi đúng chat hay danh tính Teams. Kiểm thử Teams thật chỉ dùng tài khoản và chat thử nghiệm được phép; Phase 4, 6 và 7 còn phải hoàn thiện trước khi dùng cho nhiều sinh viên.
