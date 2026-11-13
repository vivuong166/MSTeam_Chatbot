# Checklist bàn giao Tuần 10

## Clone và chạy lại

- [ ] Clone mới, chạy `npm ci` thành công.
- [ ] Sao chép `.env-example` thành `.env`; điền secret cục bộ, không commit.
- [ ] PostgreSQL database tồn tại.
- [ ] `npm run db:migrate:interactions` thành công.
- [ ] `npm run db:migrate:bot-control` thành công.
- [ ] `npm test` pass.
- [ ] `npm run test:db:interactions` pass.
- [ ] `npm run security:check` pass.
- [ ] `GET /health` trả `status: ok`, `database: connected`.

## Demo chức năng

- [ ] Teams bot đọc/gửi message, không tự loop.
- [ ] Câu hỏi học phần dùng ToolHub và không bịa nếu ToolHub lỗi.
- [ ] Cây một môn và nhóm môn có link hợp lệ.
- [ ] Interaction lưu tool, token, latency và status.
- [ ] Quota trả `rate_limited` mà không gọi Gemini.
- [ ] `/admin/kpi` và `/admin/interactions` cần đúng admin key.

## Bảo mật

- [ ] `.env` không được Git theo dõi.
- [ ] Không có key/password/raw Authorization trong source, docs hay evidence.
- [ ] `ADMIN_API_KEY` là secret mạnh khác Gemini key.
- [ ] Không public Admin API qua Internet khi chưa có HTTPS/reverse proxy phù hợp.
- [ ] `AGENT_PUBLIC_BASE_URL` không là `localhost` khi demo cho máy khác.

## Bằng chứng cần nộp

- [ ] Biên bản 10 message của Tuần 9.
- [ ] Ảnh/video theo kịch bản Tuần 10.
- [ ] Screenshot test pass và security check pass.
- [ ] Commit/tag phiên bản demo (nếu nhóm dùng Git remote).
