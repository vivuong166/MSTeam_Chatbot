# Kiểm thử Phase 3 — quan hệ và cây điều kiện

Phase 3 đã triển khai phân tích điều kiện CSV, tra quan hệ hai chiều và vẽ cây SVG. Các test tự động không thay thế nghiệm thu thủ công; chưa có kết quả nghiệm thu của người dùng. Ảnh ToolHub cũ chỉ là tham khảo vì chưa xác minh được nguồn và phiên bản so với CSV.

Với mã hiện tại, chạy migration danh tính và ngữ cảnh theo [README](../README.md) trước khi dùng Local Test Console; phần kiểm thử hội thoại mới nhất ở [Phase 5](PHASE_5_TESTING.md).

## Quy ước đang áp dụng

Người dùng xác nhận trong trao đổi: `!` là tiên quyết (phải học và đạt trước), `=` là song hành (đã học trước hoặc đăng ký cùng kỳ), không có hai dấu trên là học trước (phải học xong trước, kết quả có thể chưa đạt), `/` là HOẶC, `,` là VÀ và ngoặc nhóm các điều kiện. Quy tắc không dấu áp dụng cho toàn snapshot; `/` được xử lý trước dấu phẩy.

Xác nhận trên là căn cứ nghiệp vụ đang dùng, chưa phải đối chiếu độc lập với tài liệu chính thức của nguồn CSV. Người dùng cũng xác nhận `!` và `=` sau nhóm áp dụng cho từng mã trong nhóm, trong khi vẫn giữ logic VÀ/HOẶC. Ví dụ `(BF3508E,BF3509E)=` yêu cầu cả hai môn học trước hoặc học cùng kỳ với môn được hỏi; có thể một môn học trước và môn kia học cùng kỳ. `(MI1141,MI2020)!` yêu cầu cả hai môn học và đạt trước. Nếu các dấu lồng nhau khác loại, hệ thống báo cần đối chiếu thay vì tự quyết định thứ tự ưu tiên.

`A → B` nghĩa là A xuất hiện trong biểu thức điều kiện của B. Luôn xem toàn bộ biểu thức: nếu A ở nhánh HOẶC thì không suy A là điều kiện bắt buộc duy nhất. Đường nhiều tầng thể hiện các tham chiếu nối tiếp, không tự biến toàn bộ các môn trên đường thành môn bắt buộc.

## Chuẩn bị

1. Cấu hình Node, Python, PostgreSQL và `.env` theo [README](../README.md). Dùng database thử nghiệm; test ứng dụng có thể khởi tạo cấu hình bot trong database được cấu hình.
2. Kiểm tra snapshot `courses.20261026 1.csv` và thư mục workbook `excel/` có sẵn. Chạy `npm test`, `python -B scripts/test_course_catalog.py`, `python -B scripts/test_program_catalog.py`.
3. Chạy `npm run dev`, mở `http://localhost:3000/tester/`, chọn **Safe test**, user thử nghiệm riêng; tắt dùng lại message ID và gửi lần lượt từng câu.
4. Với cây, đặt `AGENT_PUBLIC_BASE_URL` thành địa chỉ người xem truy cập được. Link SVG được giữ trong bộ nhớ tối đa 15 phút, có thể bị loại sớm khi đầy hoặc mất khi khởi động lại.

## Câu hỏi kiểm thử thủ công

| Câu hỏi | Kết quả cần quan sát |
| --- | --- |
| `Điều kiện của IT4060 là gì?` | Hiện chuỗi gốc `(IT1110/IT1140/IT1108),IT3080`; diễn giải một trong ba môn đầu **VÀ** IT3080, mỗi mã không dấu là học trước. |
| `Điều kiện của BF4513 là gì?` | Hiện chuỗi gốc `BF3509!BF3501!` và thông báo chưa thể phân tích; không tự thêm dấu phân cách. |
| `Điều kiện của BF3501E là gì?` | Hiện `(BF3508E,BF3509E)=` và diễn giải **cả hai** môn là song hành: mỗi môn đã học trước hoặc đăng ký cùng kỳ. |
| `Điều kiện của IT4735 qua 2 tầng` | Hiện điều kiện của IT4735 ở tầng 1 và điều kiện các môn liên quan ở tầng 2; giữ nhánh HOẶC, không nói tất cả môn xuất hiện đều bắt buộc. |
| `IT3030 là điều kiện của những môn nào?` | Hiện các môn có IT3030 trong biểu thức, gồm IT4210 và IT4735, kèm chuỗi gốc và diễn giải; mũi tên là tham chiếu trong biểu thức. |
| `BF2010 là song hành của môn nào?` | Hiện BF2011 và BF2012 có `BF2010=` trong điều kiện; loại quan hệ được diễn giải là song hành. |
| `BF3508E là song hành của môn nào?` | Có BF3501E với chuỗi gốc `(BF3508E,BF3509E)=`; cả hai mã có nhãn song hành và được nối bằng VÀ. |
| `IT3030 là điều kiện gián tiếp của môn nào?` | Hiện các đường tham chiếu theo từng tầng và cảnh báo cách hiểu các nhánh; không khẳng định mọi đường là yêu cầu bắt buộc. |
| `IT3030 là điều kiện của những môn nào trong chương trình Kỹ thuật Máy tính?` | Lọc môn đích theo workbook Kỹ thuật Máy tính v2023, gồm IT4210 và IT4735; giữ đầy đủ biểu thức CSV. |
| `IT3030 là điều kiện của những môn nào trong chương trình của em?` | Hỏi chọn chương trình/phiên bản; không tự chọn một workbook. |
| `MI1141 là tiên quyết của môn nào?` | Có ET2070 với chuỗi `(MI1141,MI2020)!`; cả MI1141 và MI2020 được diễn giải là tiên quyết. |
| `TEX5913 là điều kiện của môn nào?` | Yêu cầu xác minh mã vì snapshot có cả `TEX5913` và `TEX5913?`. |
| `Vẽ cây IT4735` | Trả link `.svg` nguồn CSV; mở thấy các nhánh VÀ/HOẶC, loại điều kiện và giới hạn dữ liệu, không phụ thuộc ToolHub. |
| `Vẽ cây BF3501E` | Cây hiển thị cả BF3508E và BF3509E với nhãn song hành, nối bằng VÀ. |
| `Vẽ cây IT4735 trong chương trình Kỹ thuật Máy tính` | Ghi rõ môn gốc thuộc chương trình; cây vẫn có IT3283 dù mã này nằm ngoài workbook chương trình đó. |
| `Vẽ cây ToolHub IT3030` | Nếu ToolHub trả ảnh, phản hồi nêu ảnh cũ chỉ tham khảo và chưa xác minh nguồn/phiên bản; nếu lỗi, báo không lấy được. |
| `Điều kiện IT4735 qua 9 tầng` | Yêu cầu độ sâu từ 1 đến 8, không thực hiện truy vấn vượt giới hạn. |

Nếu kết quả có nhiều trang, bổ sung `trang 2` trong câu hỏi. Ghi câu hỏi, phản hồi, tool, request ID và kết luận; lưu nguyên văn câu chưa được nhận diện đúng. Snapshot hiện có 8.331 dòng, 5.788 ô điều kiện trống, 2.535 biểu thức phân tích được và 8 biểu thức không phân tích được theo bộ quy tắc này. Ô trống không chứng minh môn không có điều kiện.

## Căn cứ và giới hạn

- [Thông báo SoICT](https://soict.hust.edu.vn/dieu-chinh-dieu-kien-dang-ky-hoc-phan-do-an-tot-nghiep.html) phân biệt các loại học phần điều kiện nhưng không xác minh cú pháp của snapshot CSV.
- [CourseDependency](https://github.com/neittien0110/CourseDependency) là nguồn tham khảo cho hệ thống cây cũ; chưa xác minh ToolHub hiện tại dùng cùng dữ liệu hoặc có endpoint JSON tương ứng.
- Cây/truy vấn bị giới hạn số tầng và số nút; chuỗi lỗi, hồ sơ thiếu, vòng lặp và trường hợp bị cắt được thông báo. Mã và dữ liệu từ workbook không tạo ra quan hệ mới ngoài CSV.
- Local Test Console không kiểm chứng danh tính hoặc giao tin Teams thật. Phase 4, 6 và 7 chưa hoàn thành.
