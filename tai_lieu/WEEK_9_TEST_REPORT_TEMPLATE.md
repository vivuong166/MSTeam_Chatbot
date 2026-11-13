# Biên bản kiểm thử Tuần 9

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
