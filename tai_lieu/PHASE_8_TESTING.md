# Phase 8 — bộ nghiệm thu và biên bản chất lượng V2

Các tỷ lệ dưới đây thuộc bản trước khi thay luồng lập kế hoạch truy vấn ngày 14/12/2026. Cách chạy và chấm lại bản hiện tại bằng Gemini thật nằm trong [hướng dẫn kiểm thử thủ công](QUERY_PLANNER_MANUAL_TEST.md); chưa có tỷ lệ nghiệm thu mới.

Phase 8 dùng [45 tình huống cốt lõi có đáp án đối chứng](PHASE_8_CASES.json): 8 dữ kiện, 10 quan hệ, 11 chương trình/Excel, 6 hội thoại, 6 phạm vi và 4 vận hành. Có 35 mốc CSV/Excel được script kiểm tra trực tiếp trên snapshot hiện có. [Bộ kiểm thử mở rộng 213 lượt](CHATBOT_HUST_TEST_PLAN.md) kiểm tra thêm cách diễn đạt, điểm, lọc, tư vấn và hội thoại dài; đã chạy bộ smoke 47 lượt của plan này, còn 166 lượt chưa chạy. Không cộng 45 và 213 thành số ca độc lập vì nhiều nội dung trùng nhau. **Đáp án Gemini không được dùng làm đáp án chuẩn**.

Đã chạy 43 ca local qua `/ai/reply` thật trên database PostgreSQL tạm, dùng CSV/Excel gốc: **29 đạt, 14 không đạt** theo đối chứng. [Báo cáo và phản hồi thực tế](../tests/chatbot_eval/CHATBOT_TEST_REPORT.md) ghi rõ phạm vi. Hai ca Teams O44–O45 chờ môi trường và hai tài khoản thử nghiệm; Phase 4/7 vẫn thiếu xác thực danh tính/chat Teams. Vì vậy Phase 8 chưa đạt điều kiện hoàn thành V2.

Theo `CHATBOT_HUST_TEST_PLAN.md`, smoke test độc lập cũng đã chạy qua `/ai/reply`: **8/47 lượt đạt, 39 không đạt, 0/3 kịch bản đạt toàn bộ**; 2 lượt fixture không tính điểm. Kết quả riêng ở [plan_smoke_results.jsonl](../tests/chatbot_eval/plan_smoke_results.jsonl). Toàn lượt smoke ghi 0 token Gemini, nên chưa dùng kết quả này để khẳng định chất lượng diễn đạt của Gemini.

## Kiểm tra tự động đã có

Chạy tại thư mục dự án trên PowerShell:

```powershell
python -B -X utf8 scripts/phase8_acceptance.py validate
npm test
python -B -X utf8 scripts/test_course_catalog.py -v
python -B -X utf8 scripts/test_program_catalog.py -v
python -B -X utf8 scripts/test_course_discovery.py -v
npm run security:check
```

`validate` đối chiếu lại 35 giá trị được ghim trong CSV/Excel. Nếu snapshot thay đổi, lệnh báo đúng ID ca bị lệch; phải xác minh nguồn mới rồi cập nhật đáp án, không tự đổi kỳ vọng theo câu trả lời bot. Các test Node/Python kiểm tra hành vi trong môi trường cô lập và không thay thế chấm chất lượng tự nhiên hoặc gửi tin Teams thật. Kiểm tra PostgreSQL tích hợp theo [bàn giao](PHASE_8_HANDOFF.md) trên database thử nghiệm.

## Chấm thủ công 43 ca local

1. Dùng database **thử nghiệm** và chạy API theo [README](../README.md). Mở Local Test Console `/tester/`, chọn **Safe test**. Không cần bật Selenium; giữ chế độ Test-only nếu Selenium vẫn chạy.
2. Sao chép [mẫu kết quả](PHASE_8_RESULTS_TEMPLATE.csv) ra `build/phase8-results.csv`. Mỗi ca dùng một `User test` mới như `phase8-F01`; các câu trong `turns` của cùng ca gửi liên tiếp với **cùng** user test, tắt tùy chọn dùng lại message ID. Ngoại lệ O43: bật dùng lại ID đúng cho lần gửi lặp. Không dùng tài khoản sinh viên thật.
3. So phản hồi với `expected` và `source` của ca. Ghi câu trả lời vào `actual_answer` chỉ với input tổng hợp, không có dữ liệu cá nhân hay bí mật. Chấm `pass` chỉ khi đủ dữ kiện/logic, giữ giới hạn nguồn, hiểu đúng ngữ cảnh và không bịa. Câu tự nhiên có thể khác cách diễn đạt mẫu. Chấm `fail` nếu sai một điểm bắt buộc; `blocked` khi thiếu dịch vụ/nguồn; `not_run` khi chưa thử. Ghi lỗi ngắn gọn vào `failure_tags`/`notes`.
4. Ghi `business_outcome` theo kết quả người dùng thấy: `grounded_answer`, `wrong_answer`, `clarification`, `out_of_scope`, `missing_data`, `source_error`, `model_error`, `delivery_error`, `sensitive_input_rejected`. Ghi riêng `technical_status` từ interaction audit (`success`, `tool_error`, `model_error`, `rate_limited`, `failed`...). `status=success` **không có nghĩa câu trả lời đúng**.
5. Ghi `request_id` và `latency_ms` của **lượt cuối** trong ca từ Test Console. `total_tokens` của lượt đó lấy từ interaction audit/DB nếu có; để trống khi chưa đo. Không đoán token bằng số ký tự. Với lỗi HTTP, ghi trạng thái kỹ thuật và vẫn chấm kết quả mà người dùng thấy.
6. Tính biên bản sau khi điền:

   ```powershell
   python -B -X utf8 scripts/phase8_acceptance.py report build/phase8-results.csv
   ```

Biên bản hiển thị số ca `pass/fail/blocked/not_run`, tỷ lệ đúng chỉ trên ca đã chấm (`pass / (pass + fail)`), p50/p95 độ trễ và token trung bình **theo từng nhóm**. Nếu chưa có số đo, giá trị là `null`, không tuyên bố đạt KPI. Mục tiêu độ trễ/token cần chốt sau khi có số đo trên máy và cấu hình Gemini sẽ dùng; không dùng số chưa đo làm ngưỡng nghiệm thu.

Có thể chạy lại vài ca qua endpoint thật và lưu từng câu trả lời để chấm. Lệnh dưới đây chạy trên một API đã nối tới **database thử nghiệm riêng**; có thể tiêu token Gemini và ghi dữ liệu thử vào đó. `build/` được Git bỏ qua. Script từ chối chạy nếu thiếu cờ xác nhận môi trường thử và không tự chấm câu trả lời.

```powershell
python -B -X utf8 scripts/phase8_run_local.py --ids F01,R10,H30 --output build/phase8-smoke.jsonl --test-database-confirmed
```

Mỗi dòng JSONL có `case_id`, lượt, câu hỏi, phản hồi thực tế, `request_id`, HTTP status và thời gian. Mỗi ca có user thử riêng; O43 gửi lại đúng message ID để kiểm tra dedup. Không chạy O44–O45 qua script vì đó là ca Teams thật. Khi thử xong, xóa hội thoại thử theo [chính sách Phase 6](PHASE_6_TESTING.md) hoặc hủy database thử nghiệm theo quy trình của bạn.

Lần chạy báo cáo hiện tại dùng `npm run build` rồi `node dist/scripts/runPhase8Smoke.js F01,R10,H30` và các nhóm ID còn lại. Script Node tự tạo database `phase8_test_*` trên PostgreSQL local, chạy migration, mở API tạm, thu phản hồi/latency/token, rồi xóa database vừa tạo. Không đổi database của API cổng 3001. Các câu trả lời tổng hợp, phán quyết thủ công và lý do nằm ở [results.jsonl](../tests/chatbot_eval/results.jsonl), [results.csv](../tests/chatbot_eval/results.csv) và [review.json](../tests/chatbot_eval/review.json).

## Kiểm tra Teams và điều kiện dừng

O44–O45 chỉ thực hiện trong chat/tài khoản thử nghiệm được phép và theo [Phase 7](PHASE_7_TESTING.md). Local Test Console hoặc payload `source=teams` tự khai không chứng minh danh tính Teams. Nếu thiếu hai tài khoản, ghi `blocked`; không chấm `pass` dựa trên unit test.

Điều kiện hoàn thành V2 là các điều kiện tại [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md#điều-kiện-hoàn-thành-v2): không có sai dữ kiện/quan hệ nghiêm trọng trong bộ đối chứng, không lộ hội thoại giữa người dùng và có bằng chứng gửi đúng chat Teams thật. Lỗi danh tính/đích gửi không được hạ thành ghi chú để coi như đã nghiệm thu.
