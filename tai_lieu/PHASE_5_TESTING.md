# Kiểm thử Phase 5 — hỏi tiếp và ngữ cảnh

Phase 5 đã triển khai cho các hội thoại thử nghiệm local. Phần xác thực sinh viên Teams của Phase 4 và nghiệm thu gửi tin Teams thật vẫn chưa hoàn thành; không coi kết quả ở đây là bằng chứng dùng được cho nhiều sinh viên thật.

## Chuẩn bị

Migration `005_conversation_context.sql` tạo bảng lưu ngữ cảnh theo conversation ID. Trong môi trường làm việc hiện tại, migration này đã được chạy trên database local đang cấu hình; bảng và dữ liệu cũ không bị xóa. Trên bản clone hoặc database khác, chạy các migration theo [README](../README.md), bao gồm:

```powershell
npm run db:migrate:context
```

Khởi động `npm run dev` nếu API chưa chạy, rồi mở `http://localhost:3000/tester/` trên cùng máy. Chọn **Safe test**, điền một tên giả duy nhất vào **User test**, bỏ chọn **Dùng lại message ID gần nhất**. Các câu thử được lưu vào database đang cấu hình; không dùng nội dung hay danh tính thật.

Trong môi trường làm việc hiện tại, một API kiểm thử riêng đã được mở tại `http://localhost:3001/tester/` để có kết nối Gemini; API cổng 3000 vẫn được giữ nguyên. Nếu tự khởi động lại ứng dụng trong môi trường của bạn, dùng cổng được cấu hình cho ứng dụng đó.

## Bài 1 — Hỏi tiếp về cùng một môn

Giữ nguyên ô **User test** trong cả bảng và gửi từng câu theo thứ tự:

| Lần | Câu hỏi | Kết quả đúng |
| --- | --- | --- |
| 1 | `IT4060 có bao nhiêu tín chỉ học phí?` | Có IT4060 và 3 tín chỉ học phí. |
| 2 | `Điều kiện thì sao?` | Trả điều kiện của IT4060, không yêu cầu nhập lại mã. |
| 3 | `Trước môn này em cần học gì?` | Trả điều kiện của IT4060. |
| 4 | `Vẽ cây môn này` | Trả link SVG của IT4060. |
| 5 | `Xin chào` rồi `Thế còn tín chỉ học tập?` | Câu chào không đổi môn; câu sau trả 2 tín chỉ học tập của IT4060. |

## Bài 2 — So sánh rồi hỏi tiếp

Vẫn dùng cùng **User test**:

1. Gửi `So sánh tín chỉ IT4060 và IT4735`.
2. Gửi `Vẽ cây môn này`. Bot phải hỏi bạn chọn IT4060 hay IT4735, không tự chọn.
3. Gửi `IT4735`. Bot phải tiếp tục yêu cầu đang chờ và trả link cây IT4735.

## Bài 3 — Chọn chương trình và phạm vi

Lưu ý: câu `IT4735 của chương trình Kỹ thuật Máy tính` chỉ lọc câu đó; bot không tự lưu chương trình. Muốn ghi nhớ cho các lượt sau, dùng lệnh `Chọn chương trình ...` và chờ bot xác nhận, hoặc chọn khi bot đang hỏi rõ. Nếu chưa chọn chương trình và không nêu phạm vi, câu tra ngược dùng toàn bộ CSV và báo chưa chọn chương trình.

Để kiểm tra sự khác nhau này, giữ nguyên **Safe test** và **User test**, bỏ chọn **Dùng lại message ID gần nhất**:

1. Gửi `Xóa ngữ cảnh`. Bot xác nhận đã xóa lựa chọn đang dùng; lịch sử không bị xóa.
2. Gửi `IT4735 của chương trình Kỹ thuật Máy tính`. Cuối câu trả lời, bot báo chương trình chỉ dùng cho lượt này và hướng dẫn lệnh chọn.
3. Gửi `IT3030 là điều kiện của môn nào?`. Bot liệt kê toàn bộ CSV và ghi rõ **chưa chọn chương trình**.
4. Gửi `Chọn chương trình Kỹ thuật Máy tính`. Bot báo **Đã chọn Kỹ thuật Máy tính**.
5. Gửi lại `IT3030 là điều kiện của môn nào?`. Bot hỏi chọn `1` cho chương trình đã lưu hoặc `2` cho toàn bộ CSV.
6. Gửi `1`. Bot báo phạm vi Kỹ thuật Máy tính và kết quả có IT4735.

Để kiểm tra thêm module và xóa ngữ cảnh:

1. Gửi `Chọn chương trình Kỹ thuật Máy tính`. Bot báo đã chọn chương trình và phiên bản nguồn; đây chỉ là bộ lọc bạn chọn, không phải hồ sơ học vụ đã xác thực.
2. Gửi `IT3030 là điều kiện của môn nào?`. Bot phải hỏi **1. chương trình/module đã chọn** hoặc **2. toàn bộ CSV**, chưa liệt kê ngay.
3. Gửi `1`. Bot liệt kê theo Kỹ thuật Máy tính; kết quả hiện có IT4735.
4. Gửi lại câu ở bước 2, rồi gửi `2`. Bot báo phạm vi là toàn bộ snapshot CSV.
5. Gửi `Chọn module An toàn thông tin`, rồi hỏi lại câu ở bước 2. Bot tiếp tục hỏi `1` hoặc `2`; chọn `1` để lọc theo module đã chọn.
6. Gửi `Xóa ngữ cảnh`, rồi gửi `Điều kiện thì sao?`. Bot phải hỏi lại mã môn. Lệnh này xóa lựa chọn đang dùng, **không xóa lịch sử hay audit trong database**.

Khi đổi chương trình bằng `Đổi chương trình ...`, module cũ được bỏ; môn đang hỏi được giữ. Có thể hỏi trực tiếp mã môn ngoài chương trình từ CSV. Nếu chưa chọn chương trình/module mà câu hỏi yêu cầu phạm vi đó, bot hỏi bạn chọn trước.

## Bài 4 — Tách hai hội thoại thử nghiệm

1. Trong **Safe test**, đặt **User test** là một tên giả mới A và gửi `CSV: IT4060`.
2. Đổi **User test** sang tên giả mới B và gửi `CSV: IT4735`.
3. Đổi lần lượt về A rồi B, mỗi lần gửi `Điều kiện thì sao?`. A phải trả IT4060; B phải trả IT4735.
4. Phần hội thoại hiển thị trên trang vẫn có thể chứa các tin của cả A và B. Nút **Xóa hiển thị** chỉ xóa chữ trên màn hình, không xóa dữ liệu trong database.

## Bài 5 — Thử cách hỏi tự nhiên với Gemini

Trong môi trường hiện tại, mở `http://localhost:3001/tester/` và nhấn F5 nếu trang đã mở, chọn **Safe test**, đặt **User test** thành `thu-hieu-cau-hoi-01` và bỏ chọn **Dùng lại message ID gần nhất**. Giữ nguyên chế độ và user trong suốt bài. Mỗi lượt có thể mất đến 12 giây nếu Gemini không phản hồi.

Sau mỗi lượt, cuộn xuống mục **Kết quả request gần nhất** và xem ô **Hiểu câu hỏi**:

- **Gemini**: câu đó đã được phân loại bằng Gemini. Cần kiểm tra cả nội dung trả lời; nhãn này không chứng minh model hiểu đúng.
- **Quy tắc (không gọi Gemini)**: các lệnh như chọn chương trình, xóa ngữ cảnh và câu trả lời chọn phạm vi không cần gọi model.
- **Quy tắc dự phòng** kèm lý do: Gemini không được dùng hoặc kết quả không kiểm chứng được. Bot thử các quy tắc hiện có, nhưng có thể cần diễn đạt lại câu. Kết quả này không chứng minh Gemini hiểu được câu hỏi.

Gửi từng câu và chờ bot trả lời trước khi gửi câu tiếp theo:

1. `Xóa ngữ cảnh` → bot xác nhận đã xóa lựa chọn đang dùng, không xóa lịch sử.
2. `IT4735 phải học những môn gì trước?` → trả điều kiện IT4735 từ CSV, trong đó có các nhánh liên quan IT3030, IT3283, IT3080 và IT3083.
3. `Còn môn này có bao nhiêu tín chỉ học phí?` → vẫn trả về IT4735 và 3 tín chỉ học phí.
4. `Những học phần nào cần IT3030?` → tra các môn có IT3030 trong điều kiện, ví dụ IT4210; bot phải nêu nhánh HOẶC khi có, không coi tất cả quan hệ là bắt buộc.
5. `Chọn chương trình Kỹ thuật Máy tính` → bot xác nhận đã chọn.
6. `Học IT3030 rồi thì có thể học tiếp môn nào?` → bot hỏi chọn chương trình đã lưu hay toàn bộ CSV, chưa khẳng định bạn đủ điều kiện đăng ký.
7. `theo chương trình của mình` → bot báo phạm vi Kỹ thuật Máy tính, có kết quả IT4735.

Nếu không thấy ô **Hiểu câu hỏi**, F5 lại trang. Nếu hiển thị **Quy tắc dự phòng**, ghi lại lý do trong ô đó khi báo kết quả; không cần gửi API key. Lần kiểm tra API riêng: hai lượt Gemini thật thành công, sau đó nhà cung cấp trả HTTP 429 (giới hạn sử dụng). Có thể kiểm tra hạn mức đang áp dụng trong [Google AI Studio](https://aistudio.google.com/rate-limit?timeRange=last-28-days); không tự suy đoán đây là giới hạn theo phút hay theo ngày. API cổng 3000 đã gặp timeout trong môi trường thử; không coi health báo đã cấu hình key là bằng chứng Gemini luôn sẵn sàng.

## Bài 6 — Các phương án điều kiện

1. Gửi `Điều kiện để học IT4735 là gì?`. Bot đưa ba trường hợp: IT3030 và IT3080; IT3283 và IT3080; hoặc IT3083. Dòng điều kiện gốc và quy ước vẫn được giữ để đối chiếu.
2. Gửi `IT3030 là điều kiện của môn nào?` và nếu bot hỏi phạm vi, chọn phạm vi muốn kiểm tra. Với IT4210, bot nêu giả định đã học IT3030 thì điều kiện học phần được đáp ứng; với IT4630 cần thêm IT3040; với IT4735 cần thêm IT3080 hoặc IT3083.
3. Ngay sau đó gửi `Nếu tôi học IT3083 rồi thì sao?`. Bot xác định IT4735 từ danh sách vừa hiển thị, trả rằng điều kiện học phần đã được đáp ứng theo giả định và không cần hoàn thành các nhánh lựa chọn khác.
4. Gửi lại `IT3030 là điều kiện của môn nào?`, sau đó gửi `Nếu tôi học IT3030 rồi thì sao?`. Vì nhiều môn phù hợp, bot hỏi lại môn đích; gửi `1` hoặc một mã được liệt kê để bot tiếp tục.
5. Hỏi `MI1141 là tiên quyết của môn nào?`. Giả định đã học MI1141 không được tự đổi thành đã đạt MI1141; bot phải giữ yêu cầu đạt đối với dấu `!`.

Phần triển khai này bổ sung tính các phương án và điều kiện còn lại cho truy vấn điều kiện trực tiếp, cùng một số câu giả định nối tiếp trong phạm vi các môn vừa hiển thị. Nếu nhiều môn phù hợp, bot hỏi lại số hoặc mã môn. Chưa phải refactor toàn bộ tầng sinh câu trả lời; việc Gemini diễn đạt mọi intent và hiểu các cách hỏi giả định khác còn cần hoàn thiện.

## Bài 7 — Trả lời “cả hai” sau câu hỏi làm rõ

1. Dùng một **User test** mới và bỏ chọn dùng lại message ID.
2. Gửi `IT1010 liên quan đến những môn nào?`. Bot hỏi bạn muốn xem điều kiện để học IT1010, các môn có IT1010 trong điều kiện, hay cả hai.
3. Gửi `cả hai`. Bot phải trả cả điều kiện học IT1010 và danh sách các môn có IT1010 trong điều kiện; không hỏi lại mã môn.
4. Với hội thoại khác, chọn `Chọn chương trình Kỹ thuật Máy tính`, lặp lại bước 2–3. Trước khi liệt kê chiều tra ngược, bot hỏi phạm vi `1` hoặc `2`; chọn một phạm vi để nhận cả hai phần.

Câu hỏi làm rõ được lưu trong ngữ cảnh của hội thoại. Để hiểu câu hỏi nối tiếp, Gemini nhận câu mới, các mã môn đang nhớ, trạng thái có chương trình đã chọn và tối đa 4 tin gần đây phù hợp trong 10 tin mới nhất. Các tin dài trên 600 ký tự hoặc có một số từ khóa thông tin đăng nhập được bỏ qua; không gửi phần trước lệnh `Xóa ngữ cảnh`. Đây không phải toàn bộ lịch sử và không bảo đảm lọc hết thông tin nhạy cảm. Cần phân biệt ngữ cảnh do chương trình lưu với những tin được gửi đến Gemini.

## Bài 8 — Câu trả lời ngắn và giả định không học

1. Dùng Safe test với một User test mới, bỏ chọn dùng lại message ID. Gửi `Xóa ngữ cảnh`.
2. Gửi `IT1010 liên quan đến những môn nào?`. Khi bot hỏi chiều tra cứu, gửi `học phần có IT1010`. Bot phải trả các môn có mã này trong điều kiện, không chỉ thông tin riêng của IT1010. Nếu trước đó đã chọn chương trình, chọn thêm phạm vi theo yêu cầu của bot.
3. Gửi `Xóa ngữ cảnh`, rồi `nếu không học IT1010 thì sẽ không học được môn nào`. Bot tách các điều kiện bắt buộc IT1010 ở mọi phương án khỏi các điều kiện có phương án không cần IT1010. Trong CSV hiện tại, ví dụ ET3000 thuộc nhóm đầu, EE3480 thuộc nhóm sau. Đây là giả định không học trước và không học song hành, chưa phải kết luận đăng ký thực tế.
4. Gửi `Chọn chương trình Kỹ thuật Máy tính`, rồi gửi lại câu ở bước 3. Bot hỏi phạm vi; gửi `1` để lọc theo chương trình, hoặc gửi lại câu và chọn `2` để xem toàn bộ CSV.

Các trường hợp này hiện do quy tắc và phép tính trong code xử lý; mục **Hiểu câu hỏi** ghi **Quy tắc**, không chứng minh Gemini đã đọc hoặc hiểu chúng. Kết quả chỉ xét điều kiện trực tiếp có trong CSV. Nếu có điều kiện chưa phân tích được, bot ghi rõ; mỗi nhóm hiển thị tối đa 50 môn, tổng số điều kiện được phân tích tối đa 200 và có báo phần bị giới hạn.

## Teams và kiểm thử tự động

Bạn xác nhận Enter gửi tin và Shift+Enter xuống dòng. Adapter nhập từng dòng bằng Shift+Enter rồi Enter một lần; [Microsoft cũng mô tả Shift+Enter là phím xuống dòng](https://support.microsoft.com/en-us/accessibility/teams/keyboard-shortcuts-for-microsoft-teams). Test tự động dùng WebDriver giả, chưa chứng minh thao tác thực tế với phiên Teams của bạn. Chỉ kiểm tra Teams bằng tài khoản/chat thử nghiệm được phép; việc gửi đúng chat và xác thực danh tính vẫn thuộc các phần chưa hoàn thành.

`npm test` chạy bộ test tự động. `npm run test:db:identity` kiểm tra migration Phase 4–5 và hai conversation trên database test riêng `phase4_test_*`, theo [hướng dẫn Phase 4](PHASE_4_TESTING.md). Kiểm thử vừa qua dùng PostgreSQL tạm riêng. Hàng đợi lượt hiện chỉ tuần tự trong một tiến trình; chưa khẳng định xử lý đồng thời đúng khi chạy nhiều instance.
