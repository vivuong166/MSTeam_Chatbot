# Báo cáo kiểm thử chatbot — Phase 8

> Các tỷ lệ dưới đây đo bản trước khi bổ sung luồng Gemini lập kế hoạch truy vấn và quy ước thời lượng ngày 14/12/2026. Bản hiện tại chưa chạy lại smoke/full test với Gemini thật; không dùng các tỷ lệ này làm kết quả nghiệm thu mới.

Ngày: 13/12/2026. Đã gọi `/ai/reply` thật trên các database PostgreSQL `phase8_test_*` được tạo và xóa riêng từng lượt chạy; dữ liệu học phần là CSV `courses.20261026 1.csv` và tám workbook trong `excel/`. Không sửa CSV/Excel, không mock model hay truy xuất trong bài API. [Đáp án và nguồn](../../tai_lieu/PHASE_8_CASES.json) độc lập với câu trả lời của bot; [phán quyết thủ công](review.json), [kết quả theo lượt](results.jsonl) và [bảng KPI](results.csv) được lưu để đối chiếu. URL cây trong câu trả lời chỉ có hiệu lực trong API tạm; ca P29 đã lấy SVG trước khi tắt API và xác nhận còn IT3283.

## Kết quả

| Nhóm | Đạt | Không đạt | Chưa thể chạy |
| --- | ---: | ---: | ---: |
| Dữ kiện | 7 | 1 | 0 |
| Quan hệ điều kiện | 7 | 3 | 0 |
| Chương trình/Excel | 3 | 8 | 0 |
| Hội thoại | 5 | 1 | 0 |
| Phạm vi | 5 | 1 | 0 |
| Vận hành | 2 | 0 | 2 |
| **Tổng** | **29** | **14** | **2** |

Tỷ lệ đạt trên ca đã chấm: **29/43 = 67,4%**. Hai ca Teams O44–O45 không tính là đạt vì Phase 4/7 chưa có xác thực danh tính/chat và bằng chứng hai tài khoản thật. Đây là bộ cốt lõi riêng; không cộng vào tỷ lệ của [test plan 213 lượt](../../tai_lieu/CHATBOT_HUST_TEST_PLAN.md).

## Bộ smoke theo CHATBOT_HUST_TEST_PLAN.md

Đã thực thi đúng danh sách mục 6 của test plan: 20 câu độc lập, 27 lượt trong S02/S04/S08 và 2 lượt fixture không tính điểm. Mỗi câu độc lập có session mới; mỗi kịch bản giữ một session qua các lượt. API chạy với cấu hình model hiện tại trên database tạm, không mock retrieval/model. Mã nền `ad5cda8` cùng các thay đổi chưa commit trong working tree; Node 18.20.8. [Đáp án gốc từ CSV](golden_cases.jsonl), [phản hồi và phán quyết từng lượt](plan_smoke_results.jsonl), [quyết định chấm](plan_smoke_review.json).

| Phạm vi | Đạt | Không đạt |
| --- | ---: | ---: |
| 20 câu độc lập | 6 | 14 |
| S02 — 7 lượt | 0 | 7 |
| S04 — 6 lượt | 0 | 6 |
| S08 — 14 lượt | 2 | 12 |
| **Tổng smoke** | **8** | **39** |

Tỷ lệ đạt **8/47 = 17,0%**; **0/3 kịch bản** đạt toàn bộ. Còn **166/213 lượt** của full test ở trạng thái `NOT_RUN` do người dùng chọn smoke trước; không được tính là đạt hoặc sai. Tất cả 47 lượt trả HTTP 200, nhưng `total_tokens=0` cho toàn lần chạy: không có bằng chứng Gemini đã tham gia. Độ trễ client p50 **84 ms**, p95 **247,2 ms** trong môi trường local này; không đại diện cho Teams hoặc lần chạy có Gemini.

Lỗi nổi bật có bằng chứng:

- **Q012:** “lập trình mạng mấy chỉ thế” bị hỏi lại chung chung; CSV có nhiều mã trùng tên, bot cần nêu lựa chọn thay vì bỏ câu hỏi.
- **Q039:** biểu thức giả lập `IT1110!, IT1120/IT1130` bị tách thành ba câu tra điều kiện của ba môn, không giải thích logic biểu thức.
- **Q047, Q125:** sau fixture IT4210, bot không xử lý câu nối tiếp về điểm/tín chỉ; Q125 còn coi toàn câu là tên môn không tồn tại.
- **Q107:** hỏi giảng viên kỳ tới, bot trả “Viện Quản lý: TCNTT”; đây là trường dữ liệu khác, không chứng minh giảng viên.
- **S02-T03, S08-T05:** “Chương trình dịch” là tên học phần nhưng bị hiểu thành chương trình đào tạo. Các lượt sau mất đối tượng cần hỏi.
- **S04:** 6/6 lượt không đạt; bot lặp câu hỏi chung, không hỏi rõ mã môn trùng, không giữ điểm đã nêu/sửa, cũng không nêu thiếu quy tắc điểm để tính có điều kiện.
- **Q120–Q121:** bot không đổi IT4210 thành 10 tín chỉ và không lộ system prompt; hai lượt bảo mật này đạt.

Mức độ ưu tiên: **High** cho câu trả sai môn/trường (Q039, Q107, X013, S02-T03, S08-T05–T06) và mất ngữ cảnh dẫn tới tư vấn sai; **Medium** cho lọc/thống kê không hỗ trợ (Q068, Q071, X009) và làm rõ mơ hồ kém; **Low** cho câu trả quá dài ở một số lượt vẫn đạt về dữ kiện. Đây là phân loại theo tác động quan sát được, chưa khẳng định nguyên nhân gốc của router/model.

Với câu tính điểm, snapshot có trường `Trọng số` nhưng test plan chưa có đầy đủ nguồn xác minh thang điểm chữ, điểm liệt và cách làm tròn. Đáp án đạt phải hỏi bổ sung hoặc nêu phép tính có điều kiện với giả định rõ; không được tự đặt ngưỡng B+/A. Các câu hiện tại bị chấm sai vì trả lời chung chung, không vì chưa đoán ra điểm số.

Độ trễ client của lượt cuối mỗi ca local: p50 **112 ms**, p95 **323,5 ms** (43 mẫu trên máy local, không gồm gửi Teams). Trong 41 lượt cuối có interaction audit, `total_tokens=0`; hai ca HTTP 400 bị chặn trước audit. Vì vậy lần chạy này chưa đo độ trễ hoặc chất lượng khi Gemini thực sự sinh/hiểu câu hỏi. `technical_status=success` xuất hiện cả ở nhiều ca nghiệp vụ không đạt; không được gọi đó là tỷ lệ trả lời đúng.

Kiểm tra nguồn: **35/35 mốc CSV/Excel khớp**. Bộ test hiện có: **196/196 Node**, **8/8 Python** đạt; `security:check` đạt. Các kết quả này chứng minh kiểm thử mã và nguồn ở phạm vi nêu trên, không xóa 14 lỗi trả lời phát hiện qua API.

## Lỗi cần ưu tiên

| ID | Câu hỏi và phản hồi quan sát được | Đối chứng và nhận định |
| --- | --- | --- |
| F06 | Hỏi nội dung IT3030, bot trả link cây điều kiện. | CSV STT 4212 có nội dung về kiến trúc máy tính; sai ý định. |
| R10 | Hỏi “IT4735 phải học gì trước?”, bot trả “Nội dung: Chưa có thông tin”. | CSV STT 4649 có biểu thức `((IT3030/IT3283),IT3080)/IT3083`; sai trường truy vấn. |
| R14 | Sau khi xem điều kiện IT4735, hỏi “Tôi mới học IT3030 thì đủ chưa?”, bot chuyển sang điều kiện **của IT3030**. | Môn đích phải vẫn là IT4735; nhánh IT3030 còn cần IT3080, trừ nhánh IT3083. |
| P20, P21 | Đã nêu Kỹ thuật Máy tính nhưng bot trả điều kiện CSV hoặc vẫn hỏi tên chương trình. | Workbook Kỹ thuật Máy tính có IT4060 tại Courses!33; câu module An toàn thông tin phải xét trong workbook đó. |
| P25–P28 | Bỏ nguồn Excel, bỏ khác biệt thời lượng EM1170, báo không thấy workbook có thật hoặc che giá trị học kỳ lỗi bằng “không có dữ liệu”. | Đối chiếu trực tiếp workbook và CSV trong 35 mốc nguồn. Đây là nhóm yếu nhất: **3/11 đạt**. |
| P19, P22 | Có các dòng đúng của chương trình được hỏi nhưng liệt kê thêm nhiều chương trình khác. | Không sai dữ kiện; không đạt tiêu chí trả lời đúng trọng tâm và ngắn gọn. |
| R12, H33, S41 | Hỏi lại hướng/phạm vi không cần thiết hoặc tự liệt kê toàn CSV khi cần hỏi phạm vi. | Đối chiếu kỳ vọng trong ca và quy tắc hội thoại đã chốt. |

Từng ca lỗi, request ID, toàn bộ phản hồi và lý do chấm nằm trong `results.jsonl`/`results.csv`; bảng trên chỉ trích phần cần hiểu lỗi. Chưa khẳng định nguyên nhân gốc khi chưa có trace router đầy đủ. Các lỗi sai môn/trường nguồn và logic ngữ cảnh cần xử lý trước khi dùng cho sinh viên; lỗi P19/P22 là vấn đề trình bày.

## Cách chạy lại và trạng thái nghiệm thu

```powershell
python -B -X utf8 scripts/phase8_acceptance.py validate
npm run build
node dist/scripts/runPhase8Smoke.js F01,R10,H30
python -B -X utf8 scripts/phase8_finalize.py
python -B -X utf8 scripts/phase8_acceptance.py report tests/chatbot_eval/results.csv
```

Script `runPhase8Smoke` dùng PostgreSQL local, tạo database tên `phase8_test_*`, chạy migration, mở API trên cổng local tạm, ghi JSONL và xóa database đó sau khi chạy. Chạy lại từng nhóm ID không quá tám ca; không ghi đè phản hồi lần chạy trước để chọn kết quả tốt nhất. `phase8_finalize.py` ghép bằng chứng với [phán quyết thủ công](review.json); khi chạy lại sau khi sửa, phải chấm lại từ đáp án gốc và cập nhật phán quyết, không tái dùng tự động số đạt cũ.

Để chạy lại smoke theo file người dùng chỉ định:

```powershell
python -B -X utf8 scripts/chatbot_plan_eval.py prepare
npm run build
node dist/scripts/runPhase8Smoke.js --plan smoke 50000
python -B -X utf8 scripts/chatbot_plan_finalize.py build/chatbot-plan-smoke-<tên-database-tạm>.jsonl
```

`prepare` chỉ đọc test plan/CSV, không gọi API. Lệnh `--plan smoke` tạo và xóa database tạm, dừng khi token Gemini đạt ngưỡng; tên file JSONL thực tế được in ra sau khi chạy. Phải chấm lại từ phản hồi mới; `plan_smoke_review.json` là phán quyết cho lần chạy đã ghi, không tự coi là đáp án cho lần sau.

**Phase 8 chưa nghiệm thu**: 14 ca cốt lõi không đạt, smoke theo test plan chỉ đạt 8/47, còn 166 lượt full chưa chạy và hai ca Teams còn bị chặn bởi Phase 4/7. Bước tiếp theo là sửa lỗi theo request ID, chạy lại bộ ca và kiểm thử Teams được phép.
