# Biên bản kiểm thử Tuần 9

> **Tài liệu lịch sử V1:** Mô tả yêu cầu, kết quả hoặc kịch bản tại thời điểm tuần tương ứng; không dùng các ví dụ hành vi V1 làm tiêu chí nghiệm thu V2. Khi có khác biệt, xem [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md) và [kiểm thử Phase 1](PHASE_1_TESTING.md). Các ô checklist là mẫu, không chứng minh kiểm thử thực tế đã đạt.

Ngày kiểm thử: `YYYY-MM-DD`  
Người kiểm thử:  
Phiên bản commit/build:  
Teams account/chat thử nghiệm:  

## Kết quả tự động

| Lệnh | Kết quả | Ghi chú |
| --- | --- | --- |
| `npm test` | Pass / Fail | Số test pass: |
| `npm run test:db:interactions` | Pass / Fail | |

## Kết quả Teams — 10 message

| # | Input | Reply thực tế / link | requestId | intent | toolUsed | status DB | Pass / Fail |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | | | | | | | |
| 2 | | | | | | | |
| 3 | | | | | | | |
| 4 | | | | | | | |
| 5 | | | | | | | |
| 6 | | | | | | | |
| 7 | | | | | | | |
| 8 | | | | | | | |
| 9 | | | | | | | |
| 10 | | | | | | | |

## Độ bền Selenium

| Tình huống | Kết quả mong đợi | Kết quả thực tế | Pass / Fail |
| --- | --- | --- | --- |
| Reload tab Teams | Bot xử lý được message mới sau reload | | |
| DOM/selector lỗi | Có error code rõ ràng, không crash process | | |
| Lỗi liên tiếp | Bot refresh tab sau 3 lỗi; restart bot nếu driver chết | | |
| Replay/duplicate | Không có reply/log trùng cho cùng source message | | |

## Kết luận

- [ ] Toàn bộ test tự động pass.
- [ ] Database integration pass.
- [ ] 10 message Teams có 10 reply tương ứng, không duplicate.
- [ ] Có log/ảnh minh chứng khi cần.
- [ ] Tuần 9 đủ điều kiện hoàn thành.
