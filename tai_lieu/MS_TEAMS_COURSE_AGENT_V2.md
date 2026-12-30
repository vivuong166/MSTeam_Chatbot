# Kế hoạch hoàn thiện chatbot học phần — Version 2

- Ngày lập: 06/12/2026.
- Trạng thái: **Phase 3 đang chờ nghiệm thu thủ công; Phase 4 chưa hoàn thành xác thực Teams; Phase 5 đã triển khai local và đang chờ nghiệm thu thủ công; Phase 6 đã có giới hạn local và xóa dữ liệu 30 ngày nhưng chưa hoàn thành quota đa tiến trình; Phase 7 có bảo vệ Selenium local nhưng chưa nghiệm thu Teams thật; Phase 8 đã chấm 43 ca local (29 đạt, 14 không đạt), còn 2 ca Teams bị chặn.** Xem [kiểm thử Phase 8](PHASE_8_TESTING.md), [Phase 7](PHASE_7_TESTING.md), [Phase 6](PHASE_6_TESTING.md), [Phase 5](PHASE_5_TESTING.md) và [giới hạn Phase 4](PHASE_4_TESTING.md).
- Cập nhật ngày 06/12/2026: bổ sung phân tích 8 workbook trong `excel/` và kế hoạch sử dụng theo phase.
- Các lượt lập kế hoạch ban đầu chỉ sửa tài liệu; mã Phase 1–3, phần độc lập của Phase 4 và ngữ cảnh local Phase 5 đã được triển khai và đang kiểm chứng.
- Căn cứ: rà soát bản làm việc hiện tại và yêu cầu người dùng đã xác nhận trong cuộc trao đổi.
- Tài liệu liên quan: [kiến trúc hiện tại](ARCHITECTURE.md), [catalog CSV](CSV_CATALOG.md), [kế hoạch V1](MS_TEAMS_COURSE_AGENT_10_WEEK_PLAN.md).

## 1. Mục tiêu và những quyết định đã chốt

V2 phục vụ sinh viên tra cứu thông tin học phần và quan hệ điều kiện giữa các học phần trong cuộc chat riêng với bot trên Teams.

| Chủ đề | Quyết định V2 |
| --- | --- |
| Phạm vi nghiệp vụ | Tra cứu học phần; điều kiện của một môn; các môn mà môn đang hỏi là điều kiện; chuỗi quan hệ và cây học phần khi có dữ liệu. |
| Nguồn ưu tiên | CSV đáng tin cậy hơn dữ liệu cây học phần cũ. |
| Vai trò Excel | Bổ sung môn thuộc chương trình/phiên bản và khối/module nào; không thay CSV làm nguồn điều kiện mặc định. |
| Vai trò cây cũ | Tham khảo và minh họa quan hệ; phải phân biệt với thông tin đã được CSV xác nhận. |
| Kênh phục vụ | Chat riêng từng tài khoản Teams; không triển khai hỏi đáp nhóm trong V2. |
| Danh tính | Phải xác thực và phân biệt tài khoản sinh viên; không dùng tên hiển thị để quyết định quyền truy cập lịch sử. |
| Vai trò Gemini | Hiểu cách diễn đạt và trình bày dữ liệu có căn cứ; không tự bổ sung kiến thức hoặc quan hệ còn thiếu. |
| Ngoài phạm vi | Giải thích REST API, viết code, giải bài tập, hỏi đáp kiến thức chung, tư vấn lộ trình cá nhân, kết luận đủ điều kiện đăng ký từ bảng điểm. |

Các quy tắc trong tài liệu này được dùng cho phần việc V2 khi khác với tài liệu V1. Tài liệu V1 được giữ làm lịch sử. Dữ kiện học phần hiện dùng CSV mặc định; cây cũ vẫn từ ToolHub.

### Phân vai nguồn dữ liệu sau khi bổ sung Excel

| Loại thông tin | Nguồn chính và quy tắc sử dụng |
| --- | --- |
| Tên, tín chỉ, mục tiêu, nội dung và điều kiện môn | CSV theo quyết định đã chốt; thiếu thông tin thì thông báo thiếu, không tự điền bằng suy đoán. |
| Môn thuộc chương trình và khối/module nào | Workbook Excel tương ứng, có dẫn nguồn và phiên bản. Không suy rằng 8 chương trình này bao phủ toàn bộ HUST. |
| Bắt buộc/tự chọn | Đọc cùng chương trình và module; giữ nhãn gốc, chưa kết luận nghĩa vụ của mọi sinh viên khi chưa rõ quy tắc chọn module. |
| Quan hệ điều kiện xuôi/ngược | Phân tích điều kiện CSV có kiểm chứng; đối chiếu giá trị Excel đã điền. Dùng Excel để lọc kết quả theo chương trình, không để ô trống Excel xóa quan hệ CSV. |
| Cây học phần cũ | Minh họa/tham khảo, ghi rõ nguồn và giới hạn như đã chốt. |
| Học kỳ chuẩn, kỳ đang mở lớp | Chưa đủ dữ liệu để kết luận từ Excel hiện có; không dùng danh sách kỳ từng giảng dạy để khẳng định đang mở lớp. |
| Danh tính và chương trình của sinh viên | Danh tính từ Teams đã xác thực; chương trình do sinh viên chọn chỉ là ngữ cảnh tra cứu nếu chưa có nguồn xác minh hồ sơ đào tạo. |

Với các trường trùng nhau nhưng khác giá trị giữa CSV và Excel, ghi nhận khác biệt theo từng trường, giữ nguồn gốc và không tự ghi đè CSV vì file Excel vừa được cập nhật. Ngày sửa file, phiên bản chương trình và thời điểm hiệu lực là những thông tin khác nhau.

### Ví dụ về ranh giới phục vụ

| Câu hỏi | Hành vi mục tiêu |
| --- | --- |
| `IT4060 có bao nhiêu tín chỉ?` | Tra CSV, phân biệt tín chỉ học tập và tín chỉ học phí. |
| `Lập trình mạng học gì?` | Tra tên môn; hỏi lại nếu nhiều kết quả thực sự mơ hồ. |
| `Điều kiện học IT4735 là gì?` | Trả điều kiện trong CSV và chỉ rõ phần chưa có thông tin. |
| `IT3030 là điều kiện của những môn nào?` | Tra quan hệ ngược, ghi nguồn, mức xác minh và giới hạn độ đầy đủ. |
| `Trước môn đó em cần học môn gì?` | Xác định môn từ ngữ cảnh riêng của sinh viên; hỏi lại nếu không rõ. |
| `So sánh tín chỉ và điều kiện của IT4060 với IT4735` | Tra đủ hai môn, so sánh những trường có dữ liệu. |
| `Môn nào có nội dung về REST API?` | Tra nội dung học phần khi có bằng chứng; không chuyển sang giảng giải REST API. |
| `IT4060 có trong chương trình Kỹ thuật Máy tính không?` | Tra quan hệ môn–chương trình trong Excel, ghi phiên bản và nguồn. |
| `IT3030 là điều kiện của môn nào trong chương trình của em?` | Dùng chương trình đã chọn hoặc hỏi làm rõ; tra quan hệ CSV và lọc các môn đích theo Excel. |
| `Môn này bắt buộc hay tự chọn?` | Tra chương trình/module cụ thể; nêu nhãn nguồn và giới hạn khi chưa xác minh quy tắc lựa chọn. |
| `Môn này học kỳ mấy, kỳ này có mở không?` | Thông báo chưa đủ dữ liệu học kỳ chuẩn/lớp mở; không suy từ thứ tự dòng hoặc lịch sử giảng dạy. |
| `REST API là gì?` | Từ chối ngắn và hướng về chức năng tra cứu học phần. |
| `Em đủ điều kiện đăng ký môn này chưa?` | Nêu điều kiện của môn; giải thích chưa có kết quả học tập để kết luận cho sinh viên. |
| `Chào bot` / `Bot làm được gì?` | Giới thiệu ngắn chức năng được hỗ trợ, không mở nhánh hỏi đáp chung. |

## 2. Các điểm cần hoàn thiện từ bản hiện tại

Đây là các phát hiện tại thời điểm lập kế hoạch, trước Phase 1; không dùng bảng này để suy ra trạng thái mã hiện tại. Xem bảng theo dõi ở cuối tài liệu và kết quả kiểm thử thực tế.

| Mã | Điểm cần hoàn thiện | Phase chính |
| --- | --- | --- |
| V2-01 | Nhánh `general` gửi câu ngoài phạm vi cho Gemini; test REST API đang mong đợi hành vi này. | 1 |
| V2-02 | Câu hỏi học phần mặc định vẫn đi ToolHub; CSV cần cú pháp riêng. | 2 |
| V2-03 | Nhận diện mã/tên chưa thống nhất, ví dụ mã bắt đầu bằng số; hỏi theo tên có một kết quả vẫn bị yêu cầu mã. | 2 |
| V2-04 | Chưa có mô hình thống nhất để tra quan hệ xuôi/ngược, nhiều tầng và xử lý nguồn mâu thuẫn. | 3 |
| V2-05 | Đã tách history local theo conversation do server tạo và không coi `source=teams` là xác thực; vẫn thiếu danh tính Teams đã xác thực. | 4 |
| V2-06 | Lịch sử và môn đang hỏi chưa thống nhất giữa CSV, ToolHub, cây và RAG. | 5 |
| V2-07 | Đầu ra Gemini bị xóa xuống dòng; lỗi còn đưa chi tiết vận hành cho sinh viên. | 5 |
| V2-08 | Chưa kiểm soát đủ request đồng thời, quota, timeout, lưu dữ liệu nhạy cảm và thời hạn lưu. | 6 |
| V2-09 | Selenium đọc tin mới nhất, chưa ràng buộc chắc phản hồi vào chat gốc khi đổi chat. | 7 |
| V2-10 | `status=success` chưa phản ánh đúng chất lượng câu trả lời; thiếu nghiệm thu nhiều tài khoản thật. | 8 |
| V2-11 | Chưa nhập và nối dữ liệu chương trình/module trong Excel với catalog CSV. | 2 |
| V2-12 | Cần xử lý trùng mã giữa module, phân loại bắt buộc/tự chọn chưa rõ ngữ nghĩa và dữ liệu học kỳ chưa dùng được. | 2, 8 |
| V2-13 | Tra quan hệ theo chương trình cần giữ các điều kiện ngoài danh sách chương trình và không để ô trống Excel ghi đè CSV. | 3 |
| V2-14 | Chưa có ngữ cảnh chương trình/phiên bản riêng từng sinh viên, tách biệt với danh tính xác thực. | 4, 5 |

Số liệu đã kiểm tra ở snapshot `courses.20261026 1.csv`: 8.331 mã riêng biệt; thiếu mục tiêu ở 7.122 môn, nội dung ở 7.077 môn, điều kiện ở 5.788 môn. Đây là giới hạn dữ liệu, không thể khắc phục bằng cách yêu cầu Gemini trả lời dài hơn.

### Kết quả đọc folder Excel ngày 06/12/2026

Các workbook đều có một sheet `Courses`. Số dòng dưới đây chỉ tính dòng học phần, không tính tiêu đề; một mã có thể thuộc nhiều module nên số dòng không đồng nghĩa số môn riêng biệt.

| Workbook nguồn | Dòng học phần | Mã riêng biệt | Dòng có điều kiện |
| --- | --- | --- | --- |
| [Global ICT v2023](../excel/Cong_nghe_thong_tin_Global_ICT.v2023.VHV.xlsx) | 128 | 124 | 23 |
| [Việt–Nhật v2023](../excel/Cong_nghe_thong_tin_Viet-Nhat.v2023.VHV.xlsx) | 127 | 123 | 23 |
| [Việt–Pháp v2025](../excel/Cong_nghe_thong_tin_Viet-Phap.v2025.VHV.xlsx) | 122 | 117 | 29 |
| [CTTN Khoa học máy tính v2023](../excel/CTTN-Khoa_hoc_may_tinh.v2023.VHV.xlsx) | 103 | 103 | 22 |
| [Cyber Security v2023](../excel/CTTT_An_toan_khong_gian_so_-_Cyber_Security.v2023.VHV.xlsx) | 121 | 121 | 23 |
| [Khoa học dữ liệu và AI v2023](../excel/CTTT_Khoa_hoc_du_lieu_va_Tri_tue_nhan_tao.v2023.VHV.xlsx) | 120 | 120 | 23 |
| [Khoa học Máy tính v2023](../excel/Khoa_hoc_May_tinh.v2023.VHV.xlsx) | 114 | 114 | 22 |
| [Kỹ thuật Máy tính v2023](../excel/Ky_thuat_May_tinh.v2023.VHV.xlsx) | 120 | 110 | 22 |

Các quan sát cần giữ làm căn cứ triển khai:

- Tổng cộng **955 dòng, 284 mã khác nhau**; cả 284 mã đã có trong CSV. Tên và tín chỉ khớp sau khi chuẩn hóa cách viết/kiểu số. Giá trị bổ sung chính của Excel là quan hệ môn–chương trình–module.
- **187 dòng có điều kiện, tương ứng 32 mã**. Trong cùng nhóm 284 mã, CSV có điều kiện cho 111 mã. Có **79 mã sẽ mất thông tin điều kiện nếu thay CSV bằng Excel**; các điều kiện Excel đã điền đều khớp CSV, chưa bổ sung điều kiện mới ngoài CSV.
- Ví dụ `IT4060` tại `Courses!D33:K33` của Kỹ thuật Máy tính: thuộc khối cơ sở/cốt lõi, nhãn `Tự chọn`, ô `J33` trống. CSV có điều kiện `(IT1110/IT1140/IT1108),IT3080`; không được diễn giải ô Excel trống là không có điều kiện.
- Toàn bộ 955 giá trị `Học kỳ chuẩn` là `-`. Có 198 dòng ở cột `Học kỳ giảng dạy` chứa thành phần không đúng dạng mã kỳ 5 chữ số; ví dụ Global ICT `Courses!P37` lẫn `3(2-0-2-6)`. Không suy thứ tự học hoặc lớp đang mở từ các cột này.
- Kỹ thuật Máy tính `Courses!D8`, `D113`, `D118` cùng là `IT3160` nhưng thuộc các module khác nhau. Đây là quan hệ cần bảo toàn, không tự xóa như bản ghi trùng lỗi.
- Kỹ thuật Máy tính `Courses!C8` ghi `Tự chọn định hướng (16TC) (An toàn thông tin)` nhưng `K8` ghi `Bắt buộc`. Cần xác minh nghĩa của nhãn theo cấp module trước khi kết luận sinh viên bắt buộc học.
- Khối `Kiến thức bổ trợ (9TC)` ở Khoa học Máy tính, `Courses!C77:K86`, có 10 dòng với tổng tín chỉ liệt kê là 21. Không cộng toàn bộ dòng thành số tín chỉ sinh viên phải hoàn thành hoặc tự suy quy tắc chọn môn từ tên khối.
- Có khác biệt thời lượng của `EM1170`: Excel ghi `2-1-0-4`, CSV ghi `2(2-0-0-4)`. Cần giữ khác biệt để đối chiếu, không âm thầm hợp nhất hai giá trị.
- Bảy workbook có 19 cột; workbook Khoa học dữ liệu và AI có 17 cột, thiếu hai cột sách/tài liệu tham khảo. Bộ nhập cần nhận diện theo tên cột và cho phép thiếu trường tùy chọn.
- Không có cột mục tiêu/nội dung; sách và tài liệu tham khảo không thay thế mô tả chính thức. Excel chưa giải quyết phần thiếu mô tả trong CSV và không cung cấp danh tính, điểm hoặc tiến độ học của sinh viên.
- `v2023`/`v2025` là nhãn phiên bản trong tên file cần lưu nguồn; chưa đủ để tự gán khóa tuyển sinh hoặc ngày hiệu lực. Khi đổi nguồn, phải chạy lại đối chiếu thay vì giữ số liệu này như hằng số.

Đề xuất ưu tiên: dùng Excel để tra môn thuộc chương trình/module nào và lọc kết quả điều kiện. Tra lịch học, quy tắc tốt nghiệp hoặc lập kế hoạch học cá nhân chưa nằm trong phần mở rộng này.

## 3. Nguyên tắc triển khai theo phase

1. Mỗi lượt triển khai chỉ nhận một phase hoặc một bước nhỏ được nêu rõ trong phase. Không sinh mã cho toàn bộ V2 trong một lượt.
2. Đọc lại mã và các thay đổi đang có trước khi bắt đầu; không ghi đè thay đổi của người dùng.
3. Mỗi phase có một mục tiêu chính, đầu ra kiểm chứng được và tiêu chí kết thúc. Không đánh dấu hoàn thành chỉ vì build hoặc unit test đạt.
4. Nếu phase quá lớn, tách các bước a/b/c bên trong và báo trạng thái từng bước. Chỉ sang phase phụ thuộc khi đầu ra cần thiết đã có.
5. Chạy kiểm tra phù hợp với thay đổi; ưu tiên test hành vi nghiệp vụ, cách ly danh tính và tình huống sai nguồn. Không tạo bộ test chỉ lặp lại chi tiết triển khai.
6. Chỉ chạy migration, đổi dữ liệu, gọi dịch vụ thật hoặc kiểm thử gửi tin Teams khi thuộc phạm vi triển khai đã được giao. Chuẩn bị cách quay lui cho thay đổi dữ liệu.
7. Kết thúc mỗi lượt bằng: đã làm gì, tệp thay đổi, kiểm tra và kết quả, giới hạn còn lại, bước tiếp theo. Không tự gộp phase kế tiếp vào lượt hiện tại.
8. Chưa đưa bot cho nhiều sinh viên dùng thật khi chưa đạt các yêu cầu danh tính, bảo mật và gửi đúng cuộc chat ở Phase 4, 6, 7.

### Thứ tự phụ thuộc

`Phase 1 → Phase 2 → Phase 3 → Phase 4 → Phase 5 → Phase 6 → Phase 7 → Phase 8`

Phase 1–3 kiểm chứng trong môi trường local với người dùng tổng hợp. Đây là thứ tự chia nhỏ công việc, không hàm ý hệ thống đã an toàn để public trước Phase 4–7.

## 4. Phase 1 — Giới hạn phạm vi và chuẩn hóa ý định hỏi

**Mục tiêu:** bỏ hành vi hỏi đáp chung, xác định đúng những gì bot được phục vụ.

### Công việc

- [ ] Lập bộ câu hỏi phân biệt tra cứu môn, điều kiện xuôi, điều kiện ngược, yêu cầu cây, so sánh dữ kiện, hỏi tiếp, chào hỏi và ngoài phạm vi.
- [ ] Thay đường mặc định `general → Gemini` bằng hành vi hỏi làm rõ hoặc từ chối phù hợp.
- [ ] Nhận diện câu hỏi liên quan học phần dù không có tiền tố `/csv`, `/rag` hoặc mã môn.
- [ ] Nhận diện câu tra môn theo chương trình/module và điều kiện trong phạm vi chương trình; phân biệt với yêu cầu lập lộ trình cá nhân hoặc xác nhận lớp đang mở.
- [ ] Phân biệt `REST API là gì?` với `Môn nào có nội dung REST API?`; không dùng sự xuất hiện của từ khóa môn học làm bằng chứng duy nhất.
- [ ] Với câu vừa hỏi học phần vừa yêu cầu viết code/giải thích ngoài phạm vi, chỉ xử lý phần tra cứu được phép và nói rõ giới hạn.
- [ ] Trường hợp không chắc thuộc phạm vi: hỏi ngắn để làm rõ, không tự trả lời bằng kiến thức chung.
- [ ] Sửa các kỳ vọng test V1 cho REST API; cập nhật mô tả hành vi có liên quan khi thực sự triển khai phase.

### Đầu ra và nghiệm thu

- Bảng ý định và bộ câu hỏi có kết quả mong đợi, gồm câu có dấu/không dấu, câu mơ hồ và câu trộn yêu cầu.
- Câu ngoài phạm vi bị chặn trước nhánh sinh câu trả lời kiến thức chung. Câu ngoài phạm vi rõ ràng có thể trả mẫu cố định, không tốn lượt sinh Gemini.
- Nếu dùng mô hình để phân loại câu khó, đầu ra phân loại phải bị giới hạn; mô hình không được trả lời nội dung ngoài phạm vi. Việc phân loại vẫn tính vào ngân sách.
- Test chứng minh quyết định định tuyến và lời từ chối, không chỉ kiểm tra không gọi ToolHub.
- Chưa thay nguồn dữ liệu, schema danh tính hay kênh Teams trong phase này.

**Vùng mã dự kiến:** `src/agent/intentRouter.ts`, `src/agent/chatService.ts`, `src/domain/agent.ts`, các test tương ứng và tài liệu kiểm thử.

## 5. Phase 2 — CSV mặc định và ngữ cảnh chương trình từ Excel

**Mục tiêu:** tra dữ kiện học phần từ CSV và tra chương trình/module từ Excel bằng nguồn có cấu trúc, không bắt sinh viên chọn công cụ. Triển khai lần lượt 2a, 2b, 2c; mỗi bước có thể là một lượt riêng.

### Bước 2a — Hoàn thiện catalog CSV

- [ ] Cho câu hỏi tự nhiên dùng CSV mặc định; giữ `/csv` như cú pháp tiện ích nếu còn cần tương thích.
- [ ] Thống nhất nhận diện mã giữa router, catalog và các công cụ; kiểm chứng mã bắt đầu bằng số như `1DL242`, mã có hậu tố và các mã có thực trong CSV.
- [ ] Tìm theo tên tiếng Việt/tiếng Anh, có dấu/không dấu; xử lý một kết quả rõ ràng và nhiều kết quả mơ hồ khác nhau.
- [ ] Tra đủ các môn trong câu hỏi so sánh; không chỉ đưa dữ liệu môn đầu tiên vào prompt.
- [ ] Chuẩn hóa kết quả tra cứu: mã, tên, từng trường dữ liệu, nguồn, phiên bản/ngày snapshot và trạng thái thiếu dữ liệu.
- [ ] Ghi nguồn CSV bằng chương trình, tránh phụ thuộc Gemini tự nhớ ghi nguồn.
- [ ] Đọc/kiểm tra snapshot và quản lý cache phù hợp; có cách nhận biết dữ liệu đổi. Không đọc lại hoặc tạo tiến trình không giới hạn cho mọi lượt hỏi.
- [ ] Không tự fallback sang ToolHub rồi trình bày như dữ liệu CSV khi CSV lỗi hoặc không có môn.
- [ ] Giữ tra nội dung theo bằng chứng nếu chức năng sẵn có cần dùng; không mở rộng thành tư vấn nghề nghiệp hoặc xếp lộ trình.

### Bước 2b — Kiểm tra và nhập Excel

- [ ] Lập bộ nhập theo header của sheet `Courses`, tách tiêu đề khỏi dữ liệu; hỗ trợ workbook 17/19 cột và phát hiện thiếu trường bắt buộc.
- [ ] Lưu chương trình, nhãn phiên bản, khối/module, mã môn và phân loại gốc cùng file/sheet/dòng nguồn; lưu thời điểm nhập riêng với ngày hiệu lực nếu có bằng chứng.
- [ ] Phân biệt hồ sơ môn với các lần môn xuất hiện trong chương trình/module; không dùng mã môn làm khóa duy nhất cho toàn bộ bảng nhập.
- [ ] Kiểm tra ô trống, giá trị số 0 hợp lệ, mã trùng giữa module, học kỳ lỗi và khác biệt trường dữ liệu. Ghi báo cáo đối chiếu, không tự sửa workbook gốc.
- [ ] Không suy khóa tuyển sinh, tổng tín chỉ phải học hay quy tắc lựa chọn từ tên file, tổng dòng và tên khối. Giữ `Bắt buộc/Tự chọn` là nhãn nguồn khi ngữ nghĩa chưa xác minh.

### Bước 2c — Nối và tra cứu nguồn theo đúng vai trò

- [ ] Nối bằng mã môn đã chuẩn hóa nhưng giữ nguyên mã nguồn, hậu tố và danh tính chương trình/phiên bản/module; không gộp các mã khác nhau chỉ vì tên giống.
- [ ] Cung cấp tra môn thuộc chương trình/module và danh sách môn trong phạm vi chương trình; khi thiếu chương trình mà câu trả lời phụ thuộc chương trình thì hỏi làm rõ.
- [ ] Tra dữ kiện bằng cấu trúc trước khi dùng model trình bày; không đưa toàn bộ workbook vào RAG để suy tín chỉ hoặc nhãn module.
- [ ] Áp dụng bảng phân vai nguồn ở mục 1; ô Excel trống không ghi đè CSV, khác biệt có nguồn để đối chiếu. Chưa dùng sách tham khảo để lấp mục tiêu/nội dung.
- [ ] Không loại môn khỏi catalog toàn cục vì môn không có trong 8 workbook; kết luận môn thuộc chương trình chỉ trong phạm vi file/phiên bản đã nhập.

### Đầu ra và nghiệm thu

- Những trường đơn giản như tín chỉ có thể trả trực tiếp, không bắt buộc gọi Gemini.
- Một mã không tồn tại không được khớp âm thầm sang mã gần giống.
- Kết quả theo tên duy nhất, rõ ràng không bắt người dùng lặp lại mã; nhiều biến thể môn phải được hỏi lại.
- Khi thiếu nội dung/điều kiện, câu trả lời nói thiếu thông tin; không tự suy đoán.
- Test với CSV mẫu có đối chứng và một nhóm mã/tên thực; xác minh tách tín chỉ học tập với tín chỉ học phí.
- Không sửa nội dung snapshot để làm test đạt. Ghi riêng bất thường dữ liệu cần đối chiếu.
- Bước 2b tái lập được thống kê nguồn hiện tại (955 dòng, 284 mã toàn bộ folder) và giữ đủ các lần xuất hiện theo module. Đây là đối chứng cho phiên bản nguồn đã đọc, không hard-code vào bộ nhập.
- Bước 2c trả được chương trình/module của môn với file/sheet/dòng nguồn; xử lý đúng trường hợp nhiều chương trình, module trùng mã và trường tùy chọn bị thiếu.
- Không trả lời chắc học kỳ chuẩn, lớp đang mở hoặc nghĩa vụ tốt nghiệp từ dữ liệu chưa đủ căn cứ.

**Vùng mã dự kiến:** `src/services/csvCatalog.ts`, `scripts/course_catalog.py`, `src/agent/`, bộ nhập Excel và mô hình dữ liệu chương trình/module nếu cần, `rag/` khi liên quan và test catalog. Tài liệu này chưa chọn thư viện đọc Excel hay yêu cầu tạo mã trong lượt cập nhật kế hoạch.

## 6. Phase 3 — Chuẩn hóa điều kiện và tra quan hệ xuôi/ngược

**Mục tiêu:** trả lời đúng chiều quan hệ, giữ ý nghĩa điều kiện và phân biệt mức tin cậy của nguồn.

**Căn cứ đang áp dụng:** người dùng xác nhận `!` là tiên quyết, `=` là song hành, không dấu là học trước cho toàn snapshot CSV; `/` là HOẶC và ưu tiên trước dấu phẩy VÀ, ngoặc dùng để nhóm. `!` hoặc `=` sau nhóm áp dụng cho từng mã trong nhóm và vẫn giữ cấu trúc VÀ/HOẶC. Đây là xác nhận trong trao đổi, chưa phải tài liệu chính thức độc lập của nguồn CSV. Nếu các dấu lồng nhau khác loại, hệ thống giữ nguyên và báo cần đối chiếu; các chuỗi lỗi được giữ nguyên và báo không phân tích được. Hướng dẫn, ví dụ và giới hạn cụ thể ở [kiểm thử Phase 3](PHASE_3_TESTING.md).

### Bước 3a — Xác minh đầu vào và quy ước

- [ ] Khảo sát giá trị thực trong cột `Học phần điều kiện`; xác minh ký hiệu AND/OR, tiên quyết, học trước, song hành từ tài liệu nguồn có thẩm quyền.
- [x] Dùng quy tắc người dùng xác nhận thay vì chỉ dựa vào prompt V1; lưu chuỗi gốc để đối chiếu.
- [x] Đối chiếu điều kiện giữa CSV và Excel, kể cả trường hợp một bên trống. Khảo sát biểu thức có ngoặc lồng, `/`, dấu phẩy và hậu tố `=`; không bỏ ký hiệu chưa rõ nghĩa khi phân tích.
- [x] Ghi giới hạn cây cũ: chưa xác minh dữ liệu cấu trúc, nguồn hoặc phiên bản của ToolHub hiện tại; ảnh cũ chỉ tham khảo.
- [x] Chốt hợp đồng quan hệ và cách hiển thị trường hợp chưa phân tích được.

### Bước 3b — Xây dựng truy vấn có căn cứ

- [x] Tạo quan hệ trong bộ nhớ từ điều kiện CSV phân tích được; giữ loại quan hệ, cấu trúc biểu thức và nguồn, theo quy ước người dùng xác nhận.
- [x] Quy ước nội bộ rõ: `A → B` nghĩa là A xuất hiện trong điều kiện của B. Cạnh riêng lẻ không thay thế toàn bộ biểu thức điều kiện của B.
- [x] Hỗ trợ trực tiếp: các điều kiện của B và các môn có A trong điều kiện.
- [x] Tách kết quả trực tiếp với gián tiếp; giữ các nhánh lựa chọn, không biến `(A OR B) AND C` thành yêu cầu phải học cả ba.
- [x] Giới hạn số tầng/số nút; phát hiện vòng lặp, mã tham chiếu không có trong catalog và biểu thức không hiểu được.
- [ ] Khi CSV và cây cũ khác nhau, ưu tiên CSV, nêu khác biệt khi liên quan; không gộp âm thầm hai nguồn.
- [x] Cây cũ chỉ cung cấp thông tin tham khảo khi chưa được CSV xác nhận. Không dùng LLM/OCR trên PNG làm bằng chứng chắc chắn cho quan hệ.
- [x] Không suy rằng các môn thu được là đầy đủ khi CSV thiếu điều kiện; câu trả lời nêu giới hạn nguồn.
- [x] Lọc các môn đích theo chương trình/phiên bản/module lấy từ Excel khi người dùng yêu cầu; không tạo quan hệ điều kiện chỉ từ việc hai môn cùng module hoặc từ thứ tự dòng.
- [x] Giữ các nút điều kiện/đường dẫn cần thiết dù mã đó nằm ngoài danh sách Excel của chương trình; không cắt cây thành một tập con làm mất điều kiện CSV.

### Bước 3c — Trình bày cây

- [x] Phân biệt cây/đồ thị tạo từ dữ liệu CSV với ảnh cây cũ của ToolHub; hiển thị nhãn nguồn đúng.
- [x] Khi chưa xác minh dữ liệu cấu trúc của cây cũ, chỉ cung cấp ảnh tham khảo và kết quả quan hệ từ CSV; ghi rõ giới hạn, không tuyên bố đã truy vấn được toàn bộ cây cũ.
- [x] Áp dụng dấu của nhóm cho từng mã theo xác nhận, giữ VÀ/HOẶC; các dấu lồng nhau khác loại được báo cần đối chiếu, chuỗi lỗi giữ nguyên và thông báo chưa thể phân tích.

### Đầu ra và nghiệm thu

- Bộ mẫu có kết quả đối chứng cho quan hệ xuôi/ngược, trực tiếp/gián tiếp, AND/OR, chu kỳ, thiếu dữ liệu và nguồn xung đột.
- Khi A là một lựa chọn thay thế của B, bot không nói A là môn bắt buộc duy nhất trước B.
- Không đồng nhất học trước, song hành và tiên quyết khi chưa có bằng chứng.
- Câu trả lời quan hệ có nguồn, mức xác minh và giới hạn độ đầy đủ; ảnh cây không được làm người dùng hiểu nhầm nguồn cũ là thông tin đã được cập nhật.
- Có đối chứng cho quan hệ ngược được lọc theo chương trình, môn điều kiện ngoài danh sách chương trình và ô Excel trống nhưng CSV có quan hệ. Việc môn thuộc chương trình/module nào không được làm thay đổi nghĩa biểu thức điều kiện.

**Mã đã triển khai:** parser/formatter, đồ thị, truy vấn xuôi/ngược, bộ vẽ SVG, `src/agent/` và test. Chưa có đối chiếu tự động khác biệt với ảnh ToolHub hoặc nghiệm thu thủ công.

## 7. Phase 4 — Xác thực và cô lập danh tính sinh viên

**Mục tiêu:** backend xác định được người gửi đáng tin cậy và ngăn sinh viên truy cập ngữ cảnh của nhau.

**Tình trạng:** người dùng xác nhận hiện chỉ có Selenium và không có quyền tenant. Đã triển khai phần độc lập: tách dữ liệu thử nghiệm theo source/key, conversation ID và transcript; cách ly lịch sử cũ; bỏ qua tin không có mã DOM; giới hạn đường local. Đã kiểm tra bằng test tự động và PostgreSQL tạm riêng. Đây không phải xác thực danh tính và chưa đáp ứng nghiệm thu dùng thật. Chi tiết, cách test và cách quay lui ở [kiểm thử Phase 4](PHASE_4_TESTING.md).

### Bước 4a — Chốt đường tích hợp và hợp đồng danh tính

- [x] Khảo sát tài liệu Teams SDK hiện hành và quyền thực tế: người dùng chưa có quyền tenant, hiện chỉ dùng Selenium. Chưa cấu hình hay kiểm thử endpoint Teams SDK thật.
- [x] Tách hai việc: xác thực thành phần gửi request tới backend và xác minh danh tính tài khoản sinh viên. Khóa chung của adapter không tự chứng minh danh tính đọc được từ DOM.
- [x] Đề xuất và test mô hình khóa theo tenant, ID tài khoản và ID chat; đây chỉ là hợp đồng dữ liệu, không tự xác thực request.
- [x] Không dùng tên hiển thị, email tự khai hoặc `source=teams` trong payload làm bằng chứng đăng nhập; local API chỉ tạo danh tính thử nghiệm `anonymous`.
- [x] Giữ Selenium cho thử nghiệm local, bỏ qua tin thiếu mã DOM; không đánh dấu đạt yêu cầu triển khai nhiều sinh viên.

### Bước 4b — Áp dụng cô lập dữ liệu

- [ ] Chuẩn hóa danh tính ở biên tin cậy; không để client tùy chọn người sở hữu lịch sử bằng `userKey`.
- [ ] Ràng buộc messages, interactions, trạng thái môn đang hỏi, quota và dedup vào danh tính/conversation thích hợp.
- [ ] Tách không gian test/anonymous khỏi Teams thật, kể cả khi chuỗi user key giống nhau.
- [x] Selenium bỏ qua tin không có mã DOM; không gom vào tài khoản `unknown`. Đây không chứng minh mã DOM là danh tính xác thực.
- [x] Chuẩn bị migration cộng thêm cột, kiểm thử trên PostgreSQL tạm và ghi cách quay lui. Lịch sử cũ được giữ nguyên, không tự ghép vào tài khoản mới.
- [ ] Tách khóa danh tính xác thực khỏi hồ sơ chương trình/phiên bản/module sinh viên chọn. Nếu chưa có nguồn xác minh học vụ, ghi đây là lựa chọn phục vụ tra cứu; không dùng nó để xác thực, phân quyền hoặc tự kết luận khóa tuyển sinh.

### Đầu ra và nghiệm thu

- Tài liệu quyết định tích hợp, hợp đồng danh tính, các quyền/cấu hình cần có và giới hạn còn lại.
- Test từ chối request không hợp lệ và giả mạo người gửi; kiểm thử hai sinh viên trùng tên, khác tên, đổi tên và ID thiếu/sai.
- Cùng mã tin nhắn hoặc cùng nội dung ở hai sinh viên không làm mất tin hoặc dùng chung kết quả.
- Hai tài khoản không đọc, thay đổi memory hoặc tiêu quota của nhau; kiểm tra cả tầng dịch vụ và database, không chỉ giao diện.
- Hai sinh viên chọn cùng hoặc khác chương trình vẫn được cách ly; thay lựa chọn chương trình không đổi danh tính và không truy cập hồ sơ sinh viên khác.
- Nếu thiếu quyền hoặc thông tin cấu hình Microsoft, ghi chính xác phần chưa thể xác minh; dùng mô phỏng cho phần độc lập nhưng chưa đánh dấu hoàn thành xác thực thật.

**Vùng mã:** `src/identity/`, `src/teams/`, `src/api/`, conversation/message/interaction repositories, migration `004` và test cách ly local. Đường Teams SDK xác thực chưa được triển khai hoặc kiểm thử.

## 8. Phase 5 — Hội thoại tự nhiên và định dạng rõ ràng

**Mục tiêu:** người dùng hỏi tiếp được về cùng môn mà không phải biết công cụ đang chạy phía sau.

**Quy ước người dùng đã xác nhận:** chương trình/module được giữ theo hội thoại cho đến khi đổi hoặc yêu cầu xóa. Nhắc tên chương trình/module trong một câu chỉ lọc câu đó; cần chọn rõ bằng lệnh hoặc trả lời khi bot hỏi để ghi nhớ. Khi câu tra ngược không nêu phạm vi và đã có lựa chọn, bot hỏi lại dùng chương trình/module đã chọn hay toàn CSV trước khi liệt kê; nếu chưa chọn, bot tra toàn CSV và thông báo. `Xóa ngữ cảnh` chỉ xóa lựa chọn đang dùng, không xóa lịch sử đã lưu. Phần này hiện áp dụng cho conversation thử nghiệm local, chưa phải danh tính Teams đã xác thực.

**Bổ sung theo yêu cầu:** Gemini phân loại câu hỏi tự nhiên thành ý định có cấu trúc; mã/điều kiện và nguồn vẫn do CSV/Excel cùng bộ phân tích của ứng dụng quyết định. Khi model lỗi, quá thời gian hoặc vượt hạn mức, ứng dụng thử nhận diện bằng quy tắc. API thử riêng đã nhận diện đúng hai lượt Gemini thật, sau đó nhận HTTP 429 từ nhà cung cấp; API cũ gặp timeout trong môi trường thử. Chưa coi hội thoại dùng Gemini thật là đã nghiệm thu ổn định.

### Công việc

- [x] Duy trì môn hiện tại, nhóm môn đang so sánh và câu hỏi làm rõ đang chờ trong conversation thử nghiệm local.
- [x] Dùng chung ngữ cảnh cho tra dữ kiện, tra điều kiện và cây; không giới hạn follow-up ở CSV.
- [ ] Ghi nhớ chương trình/phiên bản và module đã chọn trong phạm vi sinh viên được xác thực; hỏi lại khi có nhiều lựa chọn hoặc chưa có dữ liệu, không tự chọn một trong 8 chương trình.
- [x] Khi đổi chương trình, bỏ module cũ và giữ môn đang hỏi; môn ngoài chương trình vẫn tra được trực tiếp trong CSV.
- [x] Khi có nhiều môn trong ngữ cảnh, hỏi lại môn nào thay vì tự chọn môn đầu tiên.
- [x] Trong thử nghiệm local, ngữ cảnh được giữ đến khi đổi/xóa; chào hỏi/ngoài phạm vi không tự đổi môn đang nói tới.
- [ ] Đã bảo toàn xuống dòng và mô phỏng Shift+Enter theo cấu hình người dùng xác nhận; còn cần kiểm chứng gửi nhiều dòng trên Teams thật trong chat thử nghiệm được phép.
- [ ] Câu trả lời ưu tiên dữ kiện được hỏi; không ép mọi câu thành 3–5 ý hoặc lặp toàn bộ hồ sơ môn.
- [x] Nguồn và cảnh báo dữ liệu được gắn bằng chương trình; tìm môn chỉ hiển thị mã và đoạn trích có trong nguồn, không hiển thị diễn giải tự do chưa kiểm chứng của model.
- [ ] Lỗi dữ liệu/model có thông điệp dành cho sinh viên; chi tiết Python, quota cấu hình và lỗi kỹ thuật đi vào kênh vận hành phù hợp.
- [x] Khi model lỗi hoặc hết ngân sách, vẫn có đường nhận diện và tra dữ kiện CSV bằng quy tắc; câu hỏi ngoài các quy tắc đó có thể cần người dùng diễn đạt lại. Khi đã tìm được trích đoạn, không cần model để hiển thị trích đoạn có nguồn.

### Đầu ra và nghiệm thu

- Chuỗi hỏi `IT4060` → `Thế còn tín chỉ học phí?` → `Điều kiện thì sao?` trả đúng môn và đúng nguồn.
- Chuyển sang môn mới hoặc hỏi so sánh không làm dùng nhầm dữ liệu cũ.
- Hội thoại A/B xen kẽ không trao đổi môn đang hỏi, danh sách lựa chọn hoặc lịch sử cho nhau.
- Chuỗi hỏi chương trình → module → điều kiện môn → đổi chương trình giữ đúng bộ lọc và nguồn; hai tài khoản không trao đổi lựa chọn chương trình cho nhau.
- Kiểm tra nội dung thật và cách hiển thị nhiều dòng; không chỉ kiểm tra prompt chứa từ khóa.

**Vùng mã:** chat service, `conversation_contexts`, program scope, prompt/Gemini client, `src/utils/text.ts`, Selenium adapter và test hội thoại. Chưa nghiệm thu Teams thật hoặc định danh sinh viên.

## 9. Phase 6 — Bảo mật dữ liệu và kiểm soát tài nguyên

Tiến độ: đã giới hạn lượt gọi `/ai/reply` trong một tiến trình, yêu cầu admin key cho đường điều khiển local, từ chối một số chuỗi bí mật rõ ràng trước khi lưu, ngừng ghi `final_prompt` thô cho lượt mới, giảm nội dung log lỗi và áp dụng chính sách xóa 30 ngày cho dữ liệu `local-v1`. Chi tiết và giới hạn tại [PHASE_6_TESTING.md](PHASE_6_TESTING.md). Các mục bên dưới vẫn mở cho tới khi kiểm thử và nghiệm thu đầy đủ; đặc biệt còn thiếu xác thực danh tính, phân vai độc lập, quota đa tiến trình và bằng chứng vòng đời backup 7 ngày.

**Mục tiêu:** giới hạn truy cập, chi phí và dữ liệu lưu/truyền trước khi mở rộng sử dụng.

### Công việc

- [ ] Bảo vệ endpoint trả lời, admin và điều khiển theo vai trò; không chỉ dựa vào loopback khi có reverse proxy. Chế độ local phải có cấu hình truy cập rõ ràng.
- [ ] Kiểm tra quyền ở mọi thao tác đọc/ghi conversation và đường test/manual transcript; không để một đường phụ bỏ qua cô lập danh tính.
- [ ] Có rate limit theo danh tính, giới hạn tổng, giới hạn request đồng thời và kích thước đầu vào/ngữ cảnh.
- [ ] Quota dựa trên danh tính đáng tin cậy; thiết kế dự trù/giữ chỗ và quyết toán khi gọi model để hạn chế vượt ngân sách do xử lý đồng thời.
- [ ] Đặt timeout phía server cho model/tool; xử lý hủy, lỗi và retry có giới hạn để không tạo lượt tính phí/trả lời trùng ngoài ý muốn.
- [ ] Giới hạn số tiến trình tra cứu, kích thước phản hồi tool, số cây và dung lượng ảnh trong bộ nhớ.
- [ ] Xác định dữ liệu cần lưu và thời hạn lưu; hạn chế raw prompt/history, che thông tin nhạy cảm trước khi ghi log và trước khi gửi model.
- [ ] Áp dụng cách ly, thời hạn lưu và quy trình xóa cho hồ sơ chương trình sinh viên chọn; không đưa các cột không phục vụ câu hỏi trong workbook vào prompt mặc định.
- [ ] Không xem câu nhắc `không xử lý mật khẩu` trong system prompt là cơ chế ngăn lưu/truyền mật khẩu.
- [ ] Có thông báo sử dụng dữ liệu phù hợp; xác định quy trình xóa lịch sử và phạm vi xóa các bản sao liên quan, kể cả prompt/audit.
- [ ] Dùng tài khoản database với quyền tối thiểu; quản lý secret, cấu hình HTTPS ở môi trường triển khai và kiểm tra dependency trước bàn giao.
- [ ] Kiểm thử prompt injection từ câu hỏi và dữ liệu nguồn; kiểm tra đầu ra theo dữ kiện/quan hệ được phép. Không coi một bộ lọc từ khóa là bảo đảm hoàn toàn.

### Đầu ra và nghiệm thu

- Ma trận endpoint/quyền truy cập và chính sách lưu dữ liệu có giá trị cụ thể được ghi lại, không chỉ ghi `sẽ bổ sung`.
- Request giả mạo hoặc sai quyền không truy cập lịch sử; trang điều khiển không bị mở ra ngoài qua cấu hình proxy dự kiến.
- Test tải đồng thời chứng minh giới hạn hoạt động; quota, timeout và token quyết toán không bị mất dấu ở nhánh lỗi.
- Dữ liệu nhạy cảm tổng hợp dùng kiểm thử không xuất hiện trong log/prompt ở những nơi chính sách cấm lưu/truyền.
- Tính năng xóa không tác động người khác; cách xử lý backup và audit bắt buộc được ghi rõ.
- Báo cáo kiểm tra dependency và giới hạn của bộ quét secret; không dùng kết quả `security:check` làm chứng nhận toàn bộ hệ thống an toàn.

**Vùng mã dự kiến:** middleware/API, token budget, Gemini/tool clients, repositories, cleanup dữ liệu, cấu hình vận hành và test bảo mật.

## 10. Phase 7 — Nhận và gửi đúng cuộc chat riêng trên Teams

**Mục tiêu:** mỗi câu hỏi được xử lý một lần và phản hồi đúng sinh viên, kể cả khi nhiều người hỏi gần nhau.

### Công việc

- [ ] Dùng đường tích hợp đã chốt ở Phase 4; ràng buộc mỗi lượt với danh tính, tenant, conversation/chat và message ID nguồn.
- [ ] Gửi về chat gốc đã được xác minh, không dựa vào ô soạn tin đang mở sau khi model trả lời.
- [ ] Nếu còn đường Selenium thử nghiệm, phát hiện đổi chat trước khi gửi; khi không chứng minh được đích đúng thì không gửi và ghi trạng thái lỗi phù hợp.
- [ ] Nhận đủ các message mới theo thứ tự trong mỗi conversation; không chỉ quan sát tin cuối cùng.
- [ ] Xử lý đồng thời giữa các sinh viên nhưng giữ thứ tự trạng thái trong cùng cuộc hội thoại.
- [ ] Phân biệt tạo câu trả lời thành công với giao tin thành công; có xử lý retry, dedup và trạng thái chưa xác định khi mất kết nối.
- [ ] Không nhận chat nhóm như chat riêng; kiểm tra loại conversation trước khi dùng memory riêng.
- [ ] Giữ chế độ dừng/test-only và tránh thu thập thêm nội dung ngoài phạm vi vận hành đã công bố.

### Đầu ra và nghiệm thu

- Hai tài khoản Teams thử nghiệm hỏi xen kẽ cùng nội dung và khác nội dung; phản hồi, memory và quota đúng từng người.
- Một người gửi hai tin liên tiếp khi lượt trước chưa xong: không bỏ tin, không đảo ngữ cảnh.
- Mất kết nối, retry, đổi chat khi đang chờ và khởi động lại không dẫn đến gửi nhầm người hoặc trả lời trùng.
- Ghi rõ khác biệt giữa mô phỏng và kiểm thử thật. Chưa có môi trường/tài khoản thử nghiệm thật thì chưa đánh dấu đạt E2E Teams.
- Việc gửi tin thử trên Teams được thực hiện trong cuộc chat/tài khoản thử nghiệm được cho phép, không tự gửi vào chat sinh viên đang hoạt động.

**Vùng mã dự kiến:** adapter Teams, API client, cơ chế nhận/giao tin, dedup, trạng thái giao tin, test tích hợp và kịch bản thủ công.

## 11. Phase 8 — Đánh giá chất lượng và bàn giao V2

**Mục tiêu:** chứng minh bot đáp ứng phạm vi đã chốt bằng bằng chứng nghiệp vụ và vận hành.

### Công việc

- [ ] Lập bộ nghiệm thu tối thiểu 40 tình huống có đáp án/nguồn đối chứng, bao phủ dữ kiện, quan hệ, ngoài phạm vi, hội thoại, danh tính và lỗi.
- [ ] Bao gồm câu không dấu, tên môn trùng/gần nhau, mã bắt đầu bằng số, thiếu điều kiện, nhiều môn, nguồn mâu thuẫn, quan hệ ngược và câu trộn yêu cầu.
- [ ] Bổ sung đối chứng Excel: môn ở nhiều module/chương trình, ô điều kiện trống không ghi đè CSV, workbook thiếu cột tùy chọn, nhãn bắt buộc trong khối tự chọn, học kỳ lỗi và khác biệt thời lượng `EM1170`.
- [ ] Kiểm thử không cộng toàn bộ danh sách thành yêu cầu tín chỉ; không suy phiên bản file là khóa tuyển sinh; giữ điều kiện ngoài chương trình khi lọc cây.
- [ ] Có test bảo mật và nhiều tài khoản từ các phase trước; không dùng câu trả lời do Gemini tự sinh làm đáp án chuẩn.
- [ ] Tách trạng thái kỹ thuật khỏi kết quả nghiệp vụ: trả lời có căn cứ, cần làm rõ, ngoài phạm vi, thiếu dữ liệu, lỗi nguồn/model và lỗi giao tin.
- [ ] KPI chất lượng được đo trên bộ có đối chứng hoặc đánh giá thủ công; không đổi tên `status=success` thành tỷ lệ trả lời đúng.
- [ ] Đo độ trễ và token theo loại câu hỏi; thống nhất mục tiêu có thể kiểm chứng trên môi trường thử nghiệm thay vì hứa trước số liệu chưa đo.
- [ ] Đồng bộ README, kiến trúc, catalog và kịch bản kiểm thử với V2; loại bỏ hướng dẫn mong đợi trả lời REST API ngoài phạm vi.
- [ ] Bàn giao cấu hình, migration, cách cập nhật CSV/Excel/chỉ mục/quan hệ, cách đối chiếu nguồn và làm mới dữ liệu dẫn xuất, cách quay lui, giới hạn dữ liệu và xử lý sự cố.

### Điều kiện hoàn thành V2

- Không có lỗi cách ly dữ liệu hoặc gửi nhầm sinh viên trong bộ nghiệm thu bắt buộc.
- Không có quan hệ/tín chỉ/mã môn bị bịa trong bộ có đối chứng; trường hợp không đủ dữ liệu phải được thể hiện đúng.
- Tất cả câu ngoài phạm vi trong bộ bắt buộc được từ chối hoặc làm rõ đúng; không lấy việc nhắc tới môn học làm lý do mở hỏi đáp chung.
- Các câu hỏi tiếp nối và nhiều môn có kết quả đúng ngữ cảnh; nguồn CSV và cây cũ được phân biệt rõ.
- Tra cứu chương trình/module đúng phiên bản nguồn; không mất quan hệ môn–chương trình/module do gộp mã và không dùng lựa chọn chương trình để thay thế danh tính Teams.
- Có bằng chứng kiểm thử Teams thật cho ít nhất hai tài khoản riêng biệt; không chỉ có ảnh Local Test Console.
- Các kiểm tra bắt buộc đạt; lỗi/giới hạn còn lại được liệt kê. Lỗi nghiêm trọng về danh tính, dữ kiện hoặc đích gửi không được chuyển thành ghi chú để coi như đã xong.

## 12. Danh sách quyết định cần giải quyết tại đúng phase

Những mục này là công việc cần xác minh khi triển khai, không phải yêu cầu người dùng trả lời hết trước khi bắt đầu Phase 1.

| Quyết định/đầu vào | Thời điểm | Cách xử lý khi chưa có |
| --- | --- | --- |
| Nguồn xuất, phiên bản/ngày hiệu lực Excel và ngữ nghĩa bắt buộc/tự chọn theo module | 2b–2c | Giữ nguồn gốc và nhãn gốc; không suy khóa tuyển sinh, nghĩa vụ tín chỉ hoặc tự ghi đè dữ kiện CSV. |
| Nguồn chính thức độc lập cho ký hiệu CSV; thứ tự ưu tiên nếu các dấu lồng nhau khác loại | 3a | Áp dụng quy ước người dùng xác nhận, giữ nguyên chuỗi nguồn; báo cần đối chiếu khi các dấu lồng nhau khác loại. |
| Có hay không dữ liệu cấu trúc/phiên bản của cây cũ | 3a | Tra quan hệ kiểm chứng được từ CSV; ảnh cũ chỉ để tham khảo. |
| Đường tích hợp Teams, quyền tenant và cấu hình xác thực | 4a | Người dùng xác nhận chưa có quyền tenant; phần local đã được kiểm thử, chưa tuyên bố xác thực thật hoặc triển khai nhiều sinh viên đạt yêu cầu. |
| Cách sinh viên chọn/xác nhận chương trình và phiên bản đang tra cứu | 4b–5 | Cho chọn trong nguồn hiện có khi cần, lưu riêng theo danh tính; ghi nhận lựa chọn chưa được xác minh học vụ. |
| Thời hạn lưu, nội dung audit cần giữ và xử lý backup | 6 | Đề xuất chính sách cụ thể dựa trên nhu cầu dự án; chưa bật lưu rộng mặc định. |
| Môi trường và hai tài khoản Teams dùng nghiệm thu | 7–8 | Chuẩn bị kịch bản; ghi rõ phần E2E thật chưa kiểm chứng. |

## 13. Bảng theo dõi thực hiện

Chỉ cập nhật trạng thái bằng kết quả thực tế khi triển khai. Các test có sẵn đạt trước V2 không đồng nghĩa phase V2 đã hoàn thành.

| Phase | Trạng thái | Bằng chứng/kết quả | Giới hạn còn lại |
| --- | --- | --- | --- |
| 1 — Giới hạn phạm vi | Đang triển khai và kiểm chứng | Xem [kiểm thử Phase 1](PHASE_1_TESTING.md) | Cần ghi kết quả thực tế trước khi xác nhận hoàn thành |
| 2 — CSV và chương trình Excel | Đang kiểm chứng | Tra CSV và chương trình/module, test tự động; xem [Phase 2](PHASE_2_TESTING.md) | Cần nghiệm thu thủ công; so sánh bằng tên chưa hỗ trợ, còn giới hạn nhận diện câu hỏi |
| 3 — Quan hệ điều kiện | Đã triển khai; đang chờ nghiệm thu thủ công | Tra hai chiều trực tiếp/nhiều tầng, lọc chương trình/module, dựng cây SVG từ CSV; xem [Phase 3](PHASE_3_TESTING.md) | Quy ước dựa trên xác nhận người dùng; chưa xác minh nguồn chính thức độc lập và dữ liệu cây ToolHub cũ; dữ liệu CSV có ô trống/lỗi |
| 4 — Danh tính | Đang triển khai; chưa hoàn thành xác thực Teams | Cô lập dữ liệu test local, migration và PostgreSQL tạm; xem [Phase 4](PHASE_4_TESTING.md) | Selenium không xác thực người gửi/chat; thiếu quyền tenant và kiểm thử Teams SDK thật |
| 5 — Hội thoại | Đã triển khai local; đang chờ nghiệm thu thủ công | Ngữ cảnh môn/cây/điều kiện, chọn chương trình/module, hỏi lại phạm vi, test hai hội thoại; xem [Phase 5](PHASE_5_TESTING.md) | Phụ thuộc Phase 4 để dùng với sinh viên thật; chưa kiểm chứng gửi nhiều dòng trên Teams hoặc đa instance |
| 6 — Bảo mật/tài nguyên | Đã triển khai một phần | Giới hạn local, admin key, giảm prompt thô, xóa `local-v1` sau 30 ngày và xóa riêng một hội thoại; xem [Phase 6](PHASE_6_TESTING.md) | Còn thiếu xác thực Teams, phân vai độc lập, quota đa tiến trình, kiểm thử tải và backup 7 ngày thực tế |
| 7 — Giao tin Teams | Đã triển khai bảo vệ local; chưa nghiệm thu | Đọc tin hiển thị theo thứ tự, kiểm tra chat gốc trước gửi; hai chat thử có bốn mã băm ID tin khác nhau; xem [Phase 7](PHASE_7_TESTING.md) | Chưa xác minh selector nội dung/người gửi trên Teams thật, DOM không lộ chat ID, thiếu xác thực danh tính, giao tin bền vững và hai tài khoản nghiệm thu |
| 8 — Nghiệm thu/bàn giao | 43 ca cốt lõi local và 47 lượt smoke mở rộng đã chấm; chưa nghiệm thu V2 | Cốt lõi: 29 đạt, 14 không đạt, 2 ca Teams bị chặn. Smoke theo test plan: 8 đạt, 39 không đạt; 35 mốc CSV/Excel khớp; xem [Phase 8](PHASE_8_TESTING.md) | Cần sửa và chạy lại lỗi; 166 lượt của full test chưa chạy; thiếu nghiệm thu Teams do Phase 4/7 |

Phase 1–3 và Phase 5 cần nghiệm thu thủ công. Phase 4 chưa đạt yêu cầu xác thực Teams; Phase 6–7 đã có phần local nhưng chưa đạt nghiệm thu đầy đủ. Phase 8 còn cần khắc phục 14 ca local không đạt, chạy bộ mở rộng và kiểm chứng Teams để kết luận V2.
