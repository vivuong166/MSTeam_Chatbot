# Kiến trúc hiện tại

## Luồng xử lý

```mermaid
sequenceDiagram
  autonumber
  actor User as Người dùng Teams
  participant Teams as Teams Web
  participant Bot as Selenium Bot
  participant API as Express Agent API
  participant Audit as Dedup/Audit Service
  participant ToolHub as ToolHub API
  participant Gemini as Gemini API
  participant DB as PostgreSQL

  User->>Teams: Gửi message
  Bot->>Teams: Đọc messageId, senderId, text
  Bot->>API: POST /ai/reply
  API->>Audit: Tạo/reuse conversation + claim dedup key
  Audit->>DB: interaction = processing
  API->>ToolHub: Khi intent là học phần/cây
  API->>Gemini: Khi cần sinh câu trả lời
  API->>DB: memory + prompt/tool/token/latency/status
  API-->>Bot: reply, requestId, deduplicated
  Bot->>Teams: Gửi reply nếu không duplicate
```

## Thành phần

| Thành phần | Trách nhiệm |
| --- | --- |
| `scripts/teamsBot.ts` | Điều khiển Teams Web bằng Selenium, chống loop, refresh sau lỗi liên tiếp. |
| `src/teams/` | Selector tập trung, đọc/gửi message, client gọi Agent API. |
| `src/api/` | Endpoint AI, health, bot control và admin. |
| `src/services/aiReplyService.ts` | Conversation, deduplication và lifecycle interaction. |
| `src/agent/chatService.ts` | Intent routing, ToolHub/Gemini, quota và định dạng reply. |
| `src/services/toolhubClient.ts` | Gọi ToolHub, timeout/retry, validate/normalize data. |
| `src/services/geminiClient.ts` | Gọi Gemini, prompt log, token usage; không log key. |
| `src/repositories/` | PostgreSQL conversations, interactions, memory, KPI. |
| `src/db/migrations/` | Schema cần chạy trước khi demo. |

## Persistence

```mermaid
erDiagram
  CONVERSATIONS ||--o{ CHAT_INTERACTIONS : contains
  CONVERSATIONS {
    uuid id PK
    text source
    text user_key
    text identity_type
  }
  CHAT_INTERACTIONS {
    uuid id PK
    uuid request_id
    uuid conversation_id FK
    text source_message_id
    text deduplication_key
    text user_message
    text assistant_answer
    text tool_name
    int total_tokens
    int latency_ms
    text status
  }
  MESSAGES {
    int id PK
    text user_id
    text role
    text content
  }
```

## Quy tắc an toàn

- Câu hỏi học phần phải lấy ToolHub trước; không dùng Gemini để bịa dữ liệu.
- `deduplication_key` unique trong database chặn retry/replay tạo interaction trùng.
- Gemini quota kiểm tra trước khi gọi model.
- Cây nhóm là SVG tạm trong memory 15 phút; cần `AGENT_PUBLIC_BASE_URL` truy cập được từ người xem.
- Admin API fail closed nếu không cấu hình hoặc sai `ADMIN_API_KEY`.
