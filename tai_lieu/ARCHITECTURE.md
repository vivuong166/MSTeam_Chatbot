# Kiến trúc hiện tại

Tài liệu này mô tả Phase 3, phần cô lập local của Phase 4 và ngữ cảnh hội thoại local Phase 5, chưa phải kiến trúc hoàn thiện V2. Mục tiêu ở [kế hoạch V2](MS_TEAMS_COURSE_AGENT_V2.md); kiểm thử hiện tại ở [Phase 5](PHASE_5_TESTING.md).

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
  API->>Gemini: Phân loại câu hỏi tự nhiên và ngữ cảnh môn tối thiểu
  Gemini-->>API: Ý định và các trường theo JSON schema
  API->>API: Kiểm tra tên trong câu hỏi; nếu lỗi dùng quy tắc dự phòng
  API->>API: Tra CSV hoặc workbook Excel khi phù hợp
  API->>API: Phân tích quan hệ và vẽ cây SVG từ CSV
  API->>ToolHub: Lấy ảnh cây cũ khi được yêu cầu
  API->>Gemini: Khi cần tìm môn theo nội dung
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
| `src/identity/` | Tách namespace test cục bộ; mô hình khóa Teams dùng tenant/account/chat chỉ là hợp đồng dữ liệu, không xác thực request. |
| `src/agent/chatService.ts` | Intent routing, ToolHub/Gemini, quota và định dạng reply. |
| `src/agent/semanticUnderstanding.ts` | Kiểm tra JSON phân loại, đối chiếu tên với câu hỏi và tạo yêu cầu có giới hạn cho các bộ tra cứu. |
| `src/repositories/conversationContextRepository.ts` | Lưu môn, chương trình/module và câu hỏi chờ theo conversation ID. |
| `src/agent/conversationFollowUp.ts`, `conversationTurnQueue.ts` | Xử lý câu hỏi tiếp, hỏi lại khi mơ hồ và tuần tự lượt trong cùng một tiến trình. |
| `conversation_contexts.pending` | Lưu cả lựa chọn hướng tra cứu và phạm vi đang chờ để tiếp tục khi người dùng trả lời ngắn; dữ liệu tách theo conversation ID. |
| `src/services/csvCatalog.ts` | Tra CSV cục bộ; cache thay đổi theo kích thước và thời gian sửa. |
| `src/services/conditionParser.ts`, `conditionFormatter.ts` | Phân tích và diễn giải biểu thức theo quy ước người dùng xác nhận, giữ nguyên các chuỗi lỗi. |
| `src/services/conditionReasoning.ts`, `conditionAdvice.ts`, `conditionScenario.ts` | Tính các nhánh và điều kiện còn lại, trình bày quan hệ trực tiếp, xử lý một số giả định nối tiếp theo các môn đã hiển thị; không suy đã đạt từ đã học. |
| `src/services/conditionGraph.ts`, `conditionReply.ts`, `conditionForwardReply.ts` | Tra quan hệ hai chiều nhiều tầng có giới hạn; giữ biểu thức đầy đủ, nhánh thay thế và cảnh báo dữ liệu thiếu. |
| `src/services/conditionTreeSvg.ts`, `treeImageStore.ts` | Vẽ SVG từ đồ thị CSV và lưu tạm ảnh có giới hạn. |
| `src/services/conditionReferences.ts` | Tìm mã nguyên vẹn trong chuỗi nguồn và phát hiện mã có hậu tố `?` dễ nhầm. |
| `src/services/programCatalog.ts`, `scripts/program_catalog.py` | Đọc workbook theo header, giữ nguồn và đối chiếu CSV. |
| `src/services/toolhubClient.ts` | Gọi ToolHub, timeout/retry, validate/normalize data. |
| `src/services/geminiClient.ts` | Gọi Gemini, prompt log, token usage; không log key. |
| `src/repositories/` | PostgreSQL conversations, interactions, memory, KPI. |
| `src/db/migrations/` | Schema cần chạy trước khi demo. |

## Persistence

```mermaid
erDiagram
  CONVERSATIONS ||--o{ CHAT_INTERACTIONS : contains
  CONVERSATIONS ||--o| CONVERSATION_CONTEXTS : has
  CONVERSATIONS {
    uuid id PK
    text source
    text user_key
    text identity_type
    text identity_scope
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
    uuid conversation_id FK
  }
  CONVERSATION_CONTEXTS {
    uuid conversation_id PK,FK
    jsonb state
  }
```

## Quy tắc an toàn

- Tra dữ kiện và cây điều kiện dùng CSV; tra chương trình/module dùng workbook Excel. ToolHub chỉ cung cấp ảnh tham khảo khi được yêu cầu rõ.
- Dấu `!`, `=`, điều kiện không dấu, `/` và `,` được diễn giải theo xác nhận của người dùng; chưa có đối chiếu độc lập với tài liệu chính thức của nguồn. Dấu `!` hoặc `=` gắn sau nhóm áp dụng cho từng mã trong nhóm, đồng thời giữ cấu trúc VÀ/HOẶC. Nếu có các dấu lồng nhau khác loại, giữ nguyên và yêu cầu đối chiếu thay vì đoán thứ tự ưu tiên.
- Mỗi cạnh `A → B` chỉ cho biết A xuất hiện trong điều kiện của B; phải xem biểu thức đầy đủ để hiểu nhánh VÀ/HOẶC. Đường nhiều tầng là đường tham chiếu, không mặc định là các môn bắt buộc.
- Câu chào, câu ngoài phạm vi và câu chưa rõ được xử lý theo Phase 1; không sinh câu trả lời kiến thức chung.
- Không dùng Gemini để tự tạo dữ kiện học phần hoặc quan hệ không có trong nguồn.
- Câu hỏi tự nhiên có thể được gửi đến Gemini kèm các mã môn đang nói tới, thông tin có/không có chương trình đã lưu và tối đa 4 tin ngắn gần đây từ 10 tin mới nhất. Tin trước lệnh xóa ngữ cảnh, tin dài trên 600 ký tự và tin có một số từ khóa thông tin đăng nhập được bỏ qua; không gửi riêng tên chương trình đã lưu hay toàn bộ lịch sử. Bộ lọc không bảo đảm loại hết thông tin nhạy cảm. Không coi JSON hợp lệ là bằng chứng mô hình hiểu đúng ý.
- Với giả định không học và không đăng ký song hành một môn, `absenceConditionReply` chỉ xác định điều kiện trực tiếp bắt buộc môn đó khi mã xuất hiện trong mọi nhánh sau khi phân tích VÀ/HOẶC. Nhánh thay thế không chứng minh sinh viên đủ điều kiện; chuỗi không phân tích được và giới hạn kết quả phải được nêu. Không đồng nhất giả định này với chưa học hoặc không đạt.
- `deduplication_key` unique trong database chặn retry/replay tạo interaction trùng.
- Gemini quota kiểm tra trước khi gọi model; token của bước phân loại được cộng vào audit và tính cả khi xét lượt model tiếp theo trong cùng request. Hạn mức và thống kê chưa có bảo đảm đồng thời giữa nhiều instance; timeout có thể không nhận được thống kê token của nhà cung cấp.
- Bước Phase 6a giới hạn `/ai/reply` trong một tiến trình, yêu cầu admin key cho `/bot-control/*` và ngừng ghi `final_prompt` thô ở audit mới. Đầu vào chứa một số từ khóa bí mật rõ ràng bị từ chối trước khi lưu; câu hỏi gốc khác vẫn ở messages/interactions. Đây chưa phải xác thực người dùng hoặc giới hạn đa tiến trình; xem [kiểm thử Phase 6](PHASE_6_TESTING.md).
- Sau khi người dùng duyệt chính sách, dữ liệu `local-v1` cũ hơn 30 ngày được dọn khi API khởi động và mỗi 24 giờ; admin có thể xóa một hội thoại local theo request ID. Backup tối đa 7 ngày là yêu cầu vận hành, chưa có bằng chứng cấu hình backup của môi trường này. Xem [kiểm thử Phase 6](PHASE_6_TESTING.md).
- Selenium local ưu tiên mã chat DOM; có thể dùng bốn ID tin đang hiển thị làm dấu kiểm tra đích nhưng chế độ này mặc định tắt và cần bật rõ cho chat thử. Khi bật, bot chỉ xử lý chat đầu tiên có bốn ID trong lần chạy đó. Nó đọc các tin đang render theo thứ tự DOM; không bảo đảm thu đủ tin bị Teams loại khỏi DOM. Việc giao tin đúng hai tài khoản chưa nghiệm thu thực tế; xem [kiểm thử Phase 7](PHASE_7_TESTING.md).
- SVG từ CSV và PNG nhóm ToolHub được lưu tạm trong memory tối đa 15 phút; SVG có thể bị loại sớm khi đầy bộ nhớ. Cần `AGENT_PUBLIC_BASE_URL` truy cập được từ người xem.
- Admin API fail closed nếu không cấu hình hoặc sai `ADMIN_API_KEY`.
- `/ai/reply` và control chỉ nhận kết nối loopback với host/origin cục bộ và không chấp nhận header chuyển tiếp; đây không phải xác thực người dùng hoặc bảo đảm an toàn khi có reverse proxy.
- Mỗi phiên thử có conversation ID do server tạo; messages, context, quota và dedup dùng ID đó. Lịch sử cũ và transcript manual không tự được ghép vào memory mới.
- Chương trình/module được nhớ đến khi người dùng đổi hoặc xóa sau khi chọn rõ bằng lệnh hoặc trả lời lựa chọn khi bot hỏi. Nhắc tên chương trình/module trong một câu tra cứu chỉ lọc câu đó, không đổi bộ lọc đã lưu. Khi đã lưu bộ lọc, câu tra ngược không nói rõ phạm vi phải hỏi chọn bộ lọc đó hoặc toàn CSV; khi chưa lưu, bot tra toàn CSV và thông báo chưa chọn chương trình. Hàng đợi lượt chỉ bảo đảm thứ tự trong một tiến trình, chưa xử lý đa instance/giao tin Teams.
- Selenium chèn `Shift+Enter` giữa các dòng và nhấn Enter một lần theo thiết lập người dùng xác nhận; thao tác thật trên Teams vẫn cần nghiệm thu.
- `source=teams`, user key và mã đọc từ Selenium đều chưa được xác thực. Selenium bỏ qua tin không có mã người gửi và không tự gắn phản hồi operator với người trước đó. Chưa đưa hệ thống cho nhiều sinh viên dùng thật trước khi hoàn thành Phase 4, 6 và 7.
