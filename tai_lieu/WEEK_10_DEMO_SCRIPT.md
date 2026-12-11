# Kịch bản demo Tuần 10

> **Tài liệu lịch sử V1:** Mô tả yêu cầu, kết quả hoặc kịch bản tại thời điểm tuần tương ứng; không dùng các ví dụ hành vi V1 làm tiêu chí nghiệm thu V2. Khi có khác biệt, xem [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md) và [kiểm thử Phase 1](PHASE_1_TESTING.md). Các ô checklist là mẫu, không chứng minh kiểm thử thực tế đã đạt.

Thời lượng gợi ý: 5–7 phút.

## Chuẩn bị trước demo

1. Chạy `npm test`, `npm run test:db:interactions`, `npm run security:check`.
2. Chạy migration và API/bot theo README.
3. Mở sẵn:
   - Teams chat thử nghiệm;
   - terminal API và bot;
   - pgAdmin hoặc terminal PostgreSQL;
   - browser tab Admin KPI;
4. Đặt `AGENT_PUBLIC_BASE_URL` là URL người xem mở được nếu demo nhiều máy.
5. Chuẩn bị `ADMIN_API_KEY` trong biến/header, không hiển thị key trên màn hình.

## Trình tự nói và thao tác

| Thời gian | Thao tác | Điểm cần nói/chụp |
| --- | --- | --- |
| 0:00 | Mở `GET /health` | API và PostgreSQL sẵn sàng, health không lộ secret. |
| 0:30 | Gửi `Điều kiện để học IT4735 là gì?` | Intent gọi ToolHub trước Gemini; reply có căn cứ. |
| 1:30 | Gửi `Vẽ cây IT3030` | Ảnh PNG trực tiếp từ ToolHub. |
| 2:00 | Gửi `Vẽ cây phụ thuộc IT3030 và IT4735` | Endpoint nhóm, ảnh PNG tạm an toàn. |
| 2:45 | Mở `chat_interactions` | Interaction có tool, token, latency, status; không có API key. |
| 3:30 | Mở `/admin/kpi` | KPI interaction/user/token/latency. |
| 4:15 | Mở `/admin/interactions` | Admin API có key, raw prompt không bị trả qua list. |
| 5:00 | Mở control panel | Bật/dừng auto-reply, nêu Selenium chỉ theo dõi chat đang mở. |
| 5:30 | Nêu test/security | 46 test, DB integration, secret check và giới hạn DOM Teams. |

## Ảnh/video cần lưu

Lưu vào `assets/evidence/` với tên gợi ý:

- `01-health.png`
- `02-toolhub-course-reply.png`
- `03-single-tree.png-or-link.png`
- `04-group-tree-link.png`
- `05-postgres-interaction.png`
- `06-admin-kpi.png`
- `07-admin-interactions.png`
- `08-control-panel.png`

Không đưa API key, password, admin key, header Authorization hoặc raw `.env` vào ảnh/video.

## Outline slide đề xuất

1. Bài toán và phạm vi tư vấn học phần HUST.
2. Kiến trúc Teams → Agent → ToolHub/Gemini → PostgreSQL.
3. Demo search/course dependency tree.
4. Persistence, quota và KPI.
5. Độ bền/Selenium test và bảo mật.
6. Kết quả, giới hạn và hướng phát triển.
