# Tra cứu catalog học phần

Tài liệu mô tả CSV/RAG hiện có: câu hỏi dữ kiện dùng CSV mặc định, chương trình/module được tra từ Excel. Ngữ cảnh hội thoại mới nhất được kiểm thử theo [Phase 5](PHASE_5_TESTING.md).

## Tìm môn theo nhu cầu (chặng 3)

Chạy trong PowerShell tại thư mục MSTeam_Chatbot, với PostgreSQL và Gemini cấu hình như README. Nếu đã đặt CATALOG_PYTHON, hãy cài NumPy bằng đúng trình Python đó.

```powershell
python -m pip install -r rag/requirements.txt
npm run rag:ingest
python -B scripts/test_course_discovery.py -v
npm run dev
```

Lần đầu hoặc sau khi cập nhật dữ liệu, lệnh ingest tạo lại chỉ mục trong `build/rag/`. Với snapshot ngày 26/10/2026, chỉ mục gồm 4.338 đoạn từ 1.261 môn. Bộ lọc dùng trường mục tiêu/nội dung có ít nhất 45 ký tự và 8 từ phân biệt trong đoạn, bỏ qua BF1016 do mô tả lệch tên môn. Các tiêu chí tự động chỉ đánh giá được một phần chất lượng. Ngày nguồn và ngoại lệ BF1016 gắn với snapshot này, cần rà soát khi đổi bản CSV.

Embedding được tính trên máy bằng LSA (TF-IDF và SVD 96 chiều). Khi tra cứu, bot chiếu câu hỏi vào cùng không gian, xét cả độ gần chủ đề và từ/cụm từ trong đoạn, rồi gửi tối đa 3 ứng viên cho Gemini. Mỗi lượt chỉ tạo vector câu hỏi. Model chỉ chọn ứng viên; câu trả lời hiển thị tên, mã môn, đoạn trích gốc và nguồn, không hiển thị phần giải thích tự do chưa đối chiếu. Dữ liệu yếu trả về thông báo thiếu căn cứ. Khi model lỗi hoặc hết quota, bot vẫn hiển thị các đoạn trích có nguồn và ghi trạng thái tương ứng.

Trong [Local Test Console](http://localhost:3000/tester/), chọn **Safe test**. Trên Teams, dùng cùng cú pháp trong cuộc chat đã bật bot.

| Tin nhắn | Kiểm tra |
| --- | --- |
| `Tìm môn: Em muốn học cách vi xử lý giao tiếp với cảm biến` | Tool là `course_discovery`. Đọc đoạn trích để kiểm tra mức độ phù hợp với nhu cầu. Gemini có thể chọn một phần ứng viên hoặc trả danh sách rỗng. |
| `/rag lap trinh vi dieu khien` | Tìm theo tiếng Việt không dấu. Kiểm tra nguồn, mã và đoạn trích từ dữ liệu gốc. |
| `Tìm môn: Em muốn học cách bói bài tarot` | Chưa đủ dữ liệu phù hợp, lượt này dùng 0 token. |
| `/rag` | Hướng dẫn nhập kỹ năng muốn học. |
| `CSV: 1DL242` | Tra cứu chặng 2 dùng `csv_catalog`. |

Để xem riêng kết quả truy hồi, chạy `python -B scripts/course_discovery.py search "lap trinh vi dieu khien"`. Chạy `npm test` để kiểm tra luồng chat, quota và xử lý lỗi.

## Chạy qua chatbot (chặng 2)

Bot dùng bản CSV ngày 26/10/2026 cho câu hỏi dữ kiện thông thường; vẫn nhận `CSV: <mã hoặc tên>` và `/csv <mã hoặc tên>`. Tra cứu CSV dùng 0 token Gemini.

Trong PowerShell tại thư mục MSTeam_Chatbot, dùng PostgreSQL và cấu hình API theo README. Chạy `python --version` rồi `npm run dev`. Nếu Python trên máy có tên khác, đặt `CATALOG_PYTHON` trong .env thành đường dẫn tới trình thực thi Python và khởi động lại API.

Mở [Local Test Console](http://localhost:3000/tester/), chọn **Safe test**, gửi lần lượt từng tin và xem trường **Tool**.

| Tin nhắn | Kết quả mong đợi |
| --- | --- |
| `CSV: 1DL242` | Advanced Software Design, 3 tín chỉ, điều kiện ghi “Chưa có thông tin trong CSV”. Tool là `csv_catalog`. |
| `/csv tín chỉ học phí của môn IT4060` | Lập trình mạng có 3 tín chỉ học phí. |
| `Thế còn số tín chỉ?` | Gửi ngay sau câu IT4060 trong cùng phiên. Bot trả 2 tín chỉ học tập. |
| `/csv ky thuat lap trinh` | Tìm thấy 31 học phần, hiện 3 lựa chọn. Gửi tiếp `/csv` kèm một mã trong danh sách để xem chi tiết. |
| `/csv __khong_co_mon_nay__` | Báo chưa tìm thấy trong snapshot. |
| `/csv` | Hiển thị ví dụ cú pháp. |
| `IT4735 học gì?` | Tool là `csv_catalog`, trả nội dung CSV hoặc báo thiếu thông tin. |

Để kiểm tra replay, gửi `CSV: 1DL242` rồi bật **Dùng lại message ID gần nhất** và gửi lại đúng tin đó. Hai lần có cùng request ID. Tắt tùy chọn trước khi thử câu khác.

Để thử Teams, giữ API chạy, mở PowerShell thứ hai tại cùng thư mục và chạy `npm run bot`. Mở chat thử nghiệm trên Teams, bật Automatic trong Control Center và dùng tài khoản khác gửi `CSV: 1DL242`. Để chạy lại test tự động, dùng `npm test` và `python -B scripts/test_course_catalog.py -v`.

## Chạy CLI độc lập (chặng 1)

Mở PowerShell tại thư mục MSTeam_Chatbot. CLI dùng Python 3.8 trở lên và thư viện chuẩn. Mỗi lệnh đọc CSV trên máy và in JSON kèm tên file nguồn.

```powershell
python scripts/course_catalog.py report
python scripts/course_catalog.py search 1DL242
python scripts/course_catalog.py search "ky thuat lap trinh" --limit 3
python scripts/course_catalog.py search "Advanced Software Design"
python scripts/course_catalog.py search "__khong_co_mon_nay__"
python -B scripts/test_course_catalog.py -v
```

Với snapshot 20261026, báo cáo cho 8.331 bản ghi và 8.331 mã riêng biệt. Mã 1DL242 trả về Advanced Software Design, 3 tín chỉ. Truy vấn tiếng Việt chấp nhận chữ thường và chữ không dấu. Với tên gần giống nhau, kiểm tra mã của từng kết quả. Truy vấn cuối trả về danh sách rỗng. Ba test tự động dùng dữ liệu mẫu, gồm ô nhiều dòng, mã trùng và CSV sai cấu trúc.

Để kiểm tra snapshot khác, đặt `--file "đường dẫn.csv"` trước `report` hoặc `search`. Trường trống có nghĩa là snapshot thiếu thông tin. Báo cáo đo độ đầy đủ và trùng mã. Độ chính xác chuyên môn cần đối chiếu riêng, chẳng hạn phần mô tả của BF1016 nói về thiết bị đúc.
