# MSTeam Chatbot

**Báo cáo dự án chatbot tư vấn học phần HUST trên Microsoft Teams**

Ngày cập nhật báo cáo: 17/12/2026.

## GIỚI THIỆU

MSTeam Chatbot là hệ thống chatbot tư vấn học phần cho sinh viên Đại học Bách khoa Hà Nội. Bản mở đầu tự động đọc và gửi tin trên Teams Web bằng Selenium, sử dụng Gemini để phản hồi và PostgreSQL để lưu hội thoại. Phiên bản hiện tại bổ sung quy trình tra cứu dựa trên dữ liệu học phần, phân tích điều kiện và theo dõi hoạt động của bot.

Mục tiêu của dự án là giúp sinh viên tra nhanh thông tin học phần và hiểu các quan hệ điều kiện trước khi lập kế hoạch học tập. Bot nêu nguồn và giới hạn của dữ liệu khi tư vấn. Quyết định đăng ký thực tế còn phụ thuộc thông tin chính thức về mở lớp, chương trình áp dụng và hồ sơ của sinh viên.

### Các chức năng chính

- Tra cứu học phần theo mã hoặc tên, gồm số tín chỉ học tập, tín chỉ học phí, thời lượng, đơn vị quản lý và các trường có trong CSV.
- Phân tích điều kiện học trước, tiên quyết và song hành. Bot có thể tra điều kiện của một môn hoặc tìm các môn có tham chiếu đến môn đó, phân tích tình huống giả định và vẽ cây điều kiện.
- Tra cứu học phần theo chương trình, phiên bản hoặc module dựa trên workbook Excel. Hỗ trợ tìm môn theo nội dung đã lập chỉ mục.
- Hiểu câu hỏi tự nhiên và câu nối tiếp bằng Gemini kết hợp với lịch sử hội thoại. Mệnh lệnh `/csv` và mã học phần đứng riêng có thể tra trực tiếp từ dữ liệu, kể cả khi Gemini hết hạn mức.
- Theo dõi và phản hồi trong chat Teams Web đang mở. Trang quản lý hỗ trợ bật hoặc tạm dừng bot, kiểm thử không gửi trả lời lên Teams, chọn model chính và model dự phòng, theo dõi lượt gọi và token.

### Ảnh minh họa

Bộ ảnh của phiên bản mở đầu ghi lại [giao diện Teams](../assets/teams-chat.png), [terminal chạy bot](../assets/console-bot.png), [PostgreSQL](../assets/database.png) và [lần gọi API bằng Postman](../assets/api-test.png). Ảnh phản ánh giao diện và luồng xử lý tại thời điểm chụp. Phần **Kết quả** trình bày bằng chứng kiểm thử của từng phiên bản.

### Công nghệ sử dụng

| Thành phần | Công nghệ và vai trò |
| --- | --- |
| Kênh trò chuyện | Microsoft Teams Web trên Google Chrome |
| Tự động hóa trình duyệt | Selenium WebDriver đọc tin, đối chiếu chat và thao tác gửi |
| Back-end | Node.js, TypeScript và Express |
| Lưu trữ | PostgreSQL lưu hội thoại, ngữ cảnh, nhật ký yêu cầu và cấu hình |
| Xử lý câu hỏi | Gemini API lập kế hoạch truy vấn và hỗ trợ diễn đạt. Model cấu hình được |
| Nguồn học phần | CSV cho dữ kiện và điều kiện. Python đọc workbook Excel và hỗ trợ lập chỉ mục nội dung |
| Giao diện quản lý và thử nghiệm | HTML, CSS, JavaScript. Control Center tại `/sidebar/`, Local Test Console tại `/tester/` |

## TÁC GIẢ

| STT | Họ tên | MSSV |
| --- | --- | --- |
| 1 | Vi Hùng Vương | 20235881 |

## MÔI TRƯỜNG HOẠT ĐỘNG

Hệ thống được phát triển và thử trên Windows với Node.js, Python, PostgreSQL và Google Chrome. API và Selenium chạy thành hai tiến trình riêng. Local Test Console dùng cùng API xử lý với Selenium nên có thể kiểm tra câu trả lời ngay cả khi chưa mở Teams. Khi trình diễn qua Teams, Selenium hoạt động trong phiên Teams Web mà người vận hành đã đăng nhập.

### Thành phần và nguồn dữ liệu

| Nguồn | Phạm vi sử dụng | Cách ghi nhận giới hạn |
| --- | --- | --- |
| [CSV học phần ngày 26/10/2026](../courses.20261026%201.csv) | 8.331 bản ghi với 8.331 mã phân biệt, dùng để tra thông tin và xây dựng đồ thị điều kiện | Ô trống được báo là nguồn chưa có thông tin. Ví dụ, ô điều kiện trống chưa đủ để kết luận môn không có điều kiện |
| [Tám workbook Excel](../excel/) | Tra chương trình đào tạo, phiên bản, module và phân loại học phần | Dẫn file, sheet, dòng khi có kết quả. Giữ khác biệt giữa workbook và CSV |
| [Chỉ mục nội dung từ CSV](CSV_CATALOG.md) | Tìm môn theo chủ đề hoặc kỹ năng từ phần mục tiêu và nội dung đã lập chỉ mục | Khi thiếu bằng chứng phù hợp, hệ thống có thể trả ít kết quả hoặc yêu cầu làm rõ |
| ToolHub | Truy xuất ảnh cây học phần đã có khi người dùng yêu cầu nguồn ToolHub | Cây điều kiện dựng trực tiếp trong dự án sử dụng snapshot CSV |

### Sơ đồ tích hợp hệ thống

```mermaid
flowchart LR
    Teams["Microsoft Teams Web"] <-->|"Đọc và gửi tin"| Selenium["Selenium Bot"]
    Selenium --> API["Agent API · POST /ai/reply"]
    Tester["Local Test Console"] --> API
    API --> Agent["Xử lý hội thoại và truy vấn"]
    Agent <-->|"Kế hoạch truy vấn và diễn đạt"| Gemini["Gemini API"]
    Agent --> Data["CSV, Excel và chỉ mục nội dung"]
    Agent --> Trees["Cây điều kiện SVG hoặc ảnh từ ToolHub"]
    API <--> DB[("PostgreSQL")]
    Admin["Control Center"] <-->|"Cấu hình và thống kê"| API
```

### Luồng xử lý tin nhắn

1. Selenium nhận diện chat đang mở, ghi nhận các tin cũ lần đầu và theo dõi tin mới của người đối thoại. Với chat riêng trong môi trường thử, bot có thể đối chiếu tiêu đề với tên đầy đủ kèm mã sinh viên lấy từ phần tác giả của tin.
2. Agent API kiểm tra dữ liệu đầu vào, tìm hội thoại cục bộ tương ứng trong PostgreSQL và kiểm tra tin trùng. Trạng thái hội thoại giúp xử lý câu nối tiếp, chẳng hạn nhận ra “môn đó” đang chỉ đến môn đã hỏi trước.
3. Với yêu cầu tự nhiên cần suy luận ý định, Gemini lập kế hoạch truy vấn có cấu trúc. Mã chương trình kiểm tra kế hoạch, lấy dữ liệu từ nguồn thích hợp và tính quan hệ điều kiện. Với lệnh tra trực tiếp như `/csv IT4735`, hệ thống đọc CSV.
4. Hệ thống có thể gọi Gemini để diễn đạt dữ kiện đã kiểm tra. Nếu bước diễn đạt không đạt kiểm tra, bot có thể dùng bản trả lời được tạo từ dữ kiện và logic của chương trình. Kết quả xử lý và số liệu vận hành được ghi vào PostgreSQL.
5. Trước khi gửi, Selenium đối chiếu lại chat đích. Bot ưu tiên nút **Gửi** và dùng `Ctrl+Enter` khi không xác định được nút. Bot xác nhận trên giao diện khi ô soạn đã trống và phản hồi xuất hiện dưới dạng tin mới.

## HƯỚNG DẪN CÀI ĐẶT

### 1. Clone dự án

```powershell
git clone https://github.com/vivuong166/MSTeam_Chatbot.git
cd MSTeam_Chatbot
```

### 2. Cài dependencies

Cài Node.js 20 trở lên, Python 3, PostgreSQL và Google Chrome. Tại thư mục dự án, chạy `npm ci`. Nếu cần trình diễn chức năng tìm môn theo nội dung, cài thêm thư viện Python và tạo chỉ mục.

```powershell
python -m pip install -r rag/requirements.txt
npm run rag:ingest
```

### 3. Chuẩn bị PostgreSQL

Tạo database thử nghiệm riêng, ví dụ `chatbot`, bằng pgAdmin hoặc lệnh `CREATE DATABASE chatbot;`.

### 4. Tạo file `.env`

Sao chép mẫu bằng `Copy-Item .env-example .env` khi chưa có file cấu hình. Điền thông tin kết nối PostgreSQL theo máy chạy, khóa Gemini và khóa quản trị riêng. Giữ `.env` trên máy vận hành.

| Biến | Mục đích |
| --- | --- |
| `DATABASE_URL` | Chuỗi kết nối PostgreSQL, gồm host, cổng và database cần dùng |
| `GEMINI_API_KEY` | Khóa truy cập Gemini API |
| `GEMINI_MODEL` | Model Gemini mặc định. Control Center lưu cấu hình model theo định danh bot |
| `ADMIN_API_KEY` | Khóa truy cập API quản trị và điều khiển bot |
| `PORT`, `AGENT_API_BASE_URL` | Cổng của API và địa chỉ nội bộ để Selenium gọi API. Cấu hình mẫu dùng cổng 3000 |
| `CATALOG_PYTHON` | Đường dẫn tới Python nếu lệnh `python` mặc định không phù hợp |

Sau khi điền kết nối PostgreSQL, chạy các migration để tạo bảng và cập nhật schema.

```powershell
npm run db:migrate:interactions
npm run db:migrate:bot-control
npm run db:migrate:identity
npm run db:migrate:context
```

### 5. Chạy API server

```powershell
npm run dev
```

Kiểm tra `http://localhost:3000/health`. Trường `database` cho biết tình trạng kết nối PostgreSQL. Trường `geminiConfigured` cho biết ứng dụng đã có cấu hình khóa Gemini. Mở `http://localhost:3000/tester/` để thử API hội thoại hoặc `http://localhost:3000/sidebar/` để mở Control Center bằng khóa quản trị.

### 6. Chạy Selenium Teams Bot

Giữ cửa sổ API đang chạy và mở PowerShell thứ hai tại cùng thư mục.

```powershell
npm run bot
```

Đăng nhập Teams trong Chrome do Selenium mở, vào chat riêng dùng cho demo và chờ log báo đã ghi nhận các tin cũ. Sử dụng **Test-only** để kiểm tra bot đọc và ghi tin vào bản ghi thử. Bật **Automatic** khi cần trình diễn gửi phản hồi trong chat thử. Xem các tình huống kiểm tra đổi chat, đọc người gửi và xác nhận gửi trong [hướng dẫn kiểm thử Selenium](PHASE_7_TESTING.md).

### Tình huống kiểm thử nhanh

| Đầu vào và thao tác | Kết quả cần đối chiếu |
| --- | --- |
| Gửi `/csv IT4735` trong Local Test Console | Tra được **IT4735 — IoT và ứng dụng**, 2 tín chỉ học tập, dẫn nguồn CSV |
| Hỏi “IT4735 phải học gì trước?” rồi “Nếu tôi đã học IT3083 thì sao?” với cùng mã người thử | Giữ IT4735 làm môn đích. Giải thích IT3083 là một nhánh đủ điều kiện học trước trong biểu thức nguồn |
| Hỏi “IT4735 thuộc module nào của Kỹ thuật Máy tính?” | Đối chiếu cả hai lần xuất hiện ở sheet `Courses`, dòng 112 và 121 của workbook Kỹ thuật Máy tính v2023 |
| Gửi `IT4930` từ tài khoản thử trong Teams | Câu trả lời nhiều dòng tự rời ô soạn và xuất hiện một lần trong chat. Log báo đã xác nhận tin xuất hiện |
| Chuyển từ chat thử A sang chat thử B trong lúc đang xử lý câu hỏi của A | Phản hồi của A không được gửi sang B. Câu hỏi mới của B dùng hội thoại tương ứng |

Đây là các bước trình diễn và kết quả kỳ vọng. Có thể xem đáp án nguồn trong [bộ ca Phase 8](PHASE_8_CASES.json) và cách chấm câu trả lời trong [hướng dẫn kiểm thử luồng Gemini](QUERY_PLANNER_MANUAL_TEST.md).

## CẤU TRÚC THƯ MỤC

```text
MSTeam_Chatbot/
├── courses.20261026 1.csv       Snapshot dữ liệu học phần
├── excel/                     Workbook chương trình và module
├── public/                    Control Center và Local Test Console
├── rag/                       Tạo và tra chỉ mục nội dung học phần
├── scripts/                   Chạy Selenium, migration và kiểm thử dữ liệu
├── src/
│   ├── agent/                 Lập kế hoạch, xử lý ngữ cảnh và truy vấn
│   ├── api/                   API hội thoại, quản trị và ảnh cây học phần
│   ├── control/               Cấu hình vận hành của bot
│   ├── db/migrations/         Schema PostgreSQL
│   ├── identity/              Khóa hội thoại cục bộ
│   ├── repositories/          Truy cập PostgreSQL
│   ├── services/              Gemini, CSV/Excel, logic điều kiện và cây
│   └── teams/                 Adapter Teams Web và Agent API client
├── tests/chatbot_eval/        Kết quả kiểm thử nghiệp vụ đã lưu
├── assets/                    Ảnh minh họa
└── tai_lieu/                  Báo cáo, thiết kế và hướng dẫn nghiệm thu
```

## TÍCH HỢP HỆ THỐNG

### Selenium Automation

Adapter đọc mã tin từ thuộc tính `data-mid` và tìm phần tác giả theo `author-{messageId}`. Nếu Teams không cung cấp mã chat, trong chat riêng thử nghiệm bot có thể dùng tiêu đề chứa tên và mã sinh viên, đối chiếu với tác giả đang hiển thị. Cách nhận diện này giúp chọn hội thoại cục bộ. Danh tính xác thực từ Teams vẫn là hạng mục cần nghiệm thu. Chế độ dùng bốn mốc tin làm dự phòng có cấu hình riêng và mặc định tắt.

### Express API

| Endpoint | Vai trò |
| --- | --- |
| `GET /health` | Kiểm tra kết nối cơ sở dữ liệu và tình trạng cấu hình dịch vụ |
| `POST /ai/reply` | Nhận tin thử nghiệm, xử lý hội thoại và trả nội dung cùng mã yêu cầu |
| `GET /ai/course-trees/:treeId.svg` và `GET /ai/course-trees/:treeId.png` | Phục vụ ảnh cây tạm khi có kết quả tương ứng |
| `GET /bot-control/overview`, `POST /bot-control/settings` | Đọc trạng thái và lưu cấu hình vận hành |
| `GET /bot-control/gemini`, `POST /bot-control/gemini` | Xem hoạt động theo model và lưu cấu hình chuyển model |
| `GET /admin/kpi`, `GET /admin/interactions` | Tra KPI và nhật ký xử lý yêu cầu theo phạm vi đã chọn |

Các đường dẫn hội thoại, điều khiển, quản trị và giao diện thử phục vụ qua máy cục bộ. API điều khiển và quản trị yêu cầu header `x-admin-api-key`. Mã yêu cầu (`requestId`) giúp đối chiếu giữa phản hồi, terminal và nhật ký.

### PostgreSQL

API dùng nguồn gọi và khóa người gửi đã băm để tìm hội thoại. Lịch sử và ngữ cảnh gắn với ID hội thoại. Tin ghi trong **Manual** hoặc **Test-only** vào bản ghi thử riêng. Dữ liệu lịch sử cũ chưa rõ chủ sở hữu được giữ tách khỏi hội thoại mới. Có tác vụ dọn dữ liệu hội thoại cục bộ theo chính sách 30 ngày và API xóa theo yêu cầu quản trị. [Chính sách lưu giữ dữ liệu](PHASE_6_TESTING.md).

## CÁC THUẬT TOÁN CƠ BẢN

### 1. Duy trì ngữ cảnh hội thoại

Mỗi hội thoại có lịch sử tin gần đây và trạng thái riêng như môn đang hỏi, lựa chọn chương trình/module và thông tin chờ người dùng làm rõ. Hệ thống xử lý tuần tự các lượt trong cùng hội thoại để tránh lượt sau đọc trạng thái khi lượt trước chưa cập nhật xong. Khi người dùng chỉ nêu tên chương trình trong một câu, phạm vi đó áp dụng cho câu hiện tại. Lệnh chọn chương trình mới cập nhật lựa chọn đã lưu.

### 2. Phát hiện tin trùng

Selenium theo dõi tin đã quan sát. Ở API, hệ thống tạo khóa chống trùng từ nguồn, hội thoại và mã tin. Khi API nhận lại cùng khóa, hệ thống tra kết quả đã lưu hoặc báo tin đang xử lý, tránh gọi model thêm lần nữa. Với nguồn thử không có mã tin, khóa dự phòng dùng nội dung trong cửa sổ thời gian 5 phút.

### 3. Phân tích điều kiện và xây dựng đồ thị

Hệ thống chuyển chuỗi điều kiện thành cây biểu thức. Dấu phẩy là phép **VÀ**, dấu gạch chéo là phép **HOẶC** và được xử lý trước dấu phẩy khi không có ngoặc. Hậu tố `!` yêu cầu đã học và đạt, `=` cho phép học trước hoặc cùng kỳ. Mã không có hậu tố riêng áp dụng ký hiệu của nhóm chứa nó nếu có. Khi cả mã và nhóm đều không có ký hiệu, mã đó được hiểu là điều kiện học trước. Ký hiệu sau nhóm giữ nguyên cấu trúc **VÀ/HOẶC** bên trong.

Ví dụ, biểu thức `((IT3030/IT3283),IT3080)/IT3083` của IT4735 có ba cách đáp ứng về điều kiện học phần:

1. Đã học IT3030 và IT3080.
2. Đã học IT3283 và IT3080.
3. Đã học IT3083.

Đồ thị giữ hướng tham chiếu để tra điều kiện của một môn hoặc các môn có dùng môn đó trong biểu thức. Bot phân biệt việc “được nhắc trong điều kiện” với việc “đáp ứng toàn bộ điều kiện”. [Quy ước và kiểm thử Phase 3](PHASE_3_TESTING.md).

### 4. Kiểm tra kết quả AI và chọn model dự phòng

Bộ kiểm tra kế hoạch đối chiếu cấu trúc và tham số được Gemini đề xuất với câu hỏi, ngữ cảnh và phạm vi cho phép. Khi dùng Gemini diễn đạt, hệ thống kiểm tra một số dữ kiện có thể đối chiếu, như mã học phần và số liệu. Đây là lớp kiểm tra thực thi. Chất lượng câu trả lời vẫn cần chấm theo đáp án nghiệp vụ.

Control Center lưu model ưu tiên và tối đa ba model dự phòng. Khi bật tự chuyển và một model trả lỗi `429`, hệ thống ghi lượt gọi lỗi cho model đó rồi thử model dự phòng theo thứ tự. Sau một lần dự phòng thành công, bot tiếp tục ưu tiên model đó trong phiên server. Giao diện hiển thị model đang được gọi, kết quả gần nhất, lượt gọi và token theo từng model. Mốc lượt gọi do admin nhập để theo dõi, còn số dư hạn mức của Google được xem trên AI Studio. Một câu hỏi có thể tạo nhiều lượt gọi do có bước phân tích và bước diễn đạt.

## THIẾT KẾ CƠ SỞ DỮ LIỆU

### ERD hội thoại

```mermaid
erDiagram
    CONVERSATIONS ||--o{ MESSAGES : "lưu lịch sử"
    CONVERSATIONS ||--o| CONVERSATION_CONTEXTS : "lưu trạng thái"
    CONVERSATIONS ||--o{ CHAT_INTERACTIONS : "ghi nhận lượt xử lý"
```

Sơ đồ thể hiện các bản ghi hội thoại hiện tại. Trường `conversation_id` trong `messages` cho phép rỗng để giữ các bản ghi cũ trong quá trình chuyển schema.

| Bảng | Dữ liệu chính |
| --- | --- |
| `conversations` | ID hội thoại, nguồn, khóa người dùng đã băm, loại và phạm vi danh tính, thời gian cập nhật |
| `messages` | Vai trò, nội dung, thời điểm và ID hội thoại |
| `conversation_contexts` | Trạng thái hội thoại dạng JSON theo ID hội thoại |
| `chat_interactions` | Mã yêu cầu, khóa chống trùng, ý định, công cụ, trạng thái, độ trễ và token |
| `bot_control_state` | Chế độ vận hành, mức chi tiết và ngân sách token theo bot |
| `gemini_control`, `gemini_display_limits`, `gemini_call_log` | Cấu hình model, mốc hiển thị và bản ghi cho từng lần gọi model |

## API PAYLOAD

Ví dụ yêu cầu thử nghiệm gửi tới `POST /ai/reply`. Có thể dùng Local Test Console để gửi cùng dạng dữ liệu.

```json
{
  "source": "api",
  "userKey": "demo-hoc-phan",
  "messageId": "demo-001",
  "text": "/csv IT4735"
}
```

Ví dụ cấu trúc phản hồi rút gọn. Nội dung `reply` đầy đủ phụ thuộc dữ liệu mà API đọc được.

```json
{
  "requestId": "47f76be9-594c-4037-9115-df5675638a0b",
  "userKey": "demo-hoc-phan",
  "intent": "course_search",
  "toolUsed": "csv_catalog",
  "deduplicated": false,
  "reply": "IT4735 — IoT và ứng dụng"
}
```

## ĐẶC TẢ HÀM

| Hàm | Trách nhiệm |
| --- | --- |
| [`AiReplyService.reply(input)`](../src/services/aiReplyService.ts) | Tìm hội thoại, tạo bản ghi xử lý, chống trùng và gọi dịch vụ hội thoại |
| [`ChatService.reply(input)`](../src/agent/chatService.ts) | Chọn luồng xử lý theo nhu cầu và ngữ cảnh, tổng hợp phản hồi |
| [`parseQueryPlan(text, question, state, recent)`](../src/agent/queryPlan.ts) | Kiểm tra kế hoạch truy vấn do Gemini đề xuất |
| [`executeQueryPlan(plan, question, state)`](../src/agent/plannedQuery.ts) | Truy vấn dữ liệu và thực thi logic theo kế hoạch đã kiểm tra |
| [`RoutedGeminiClient.generate(history, message, options)`](../src/services/geminiClient.ts) | Gọi model phù hợp với cấu hình, ghi nhận lượt gọi và chuyển dự phòng khi gặp 429 |
| [`MessageRepository.getRecent(conversationId)` và `add(conversationId, role, content)`](../src/repositories/messageRepository.ts) | Đọc tối đa 10 tin gần nhất theo thứ tự thời gian và lưu tin mới |
| [`TeamsWebAdapter.sendReplyTo(target, reply)`](../src/teams/teamsWebAdapter.ts) | Đối chiếu chat đích, nhập nội dung, gửi và kiểm tra tin mới xuất hiện trên giao diện |

## XỬ LÝ LỖI

| Tình huống | Cách xử lý |
| --- | --- |
| Gemini trả `429` | Ghi lượt lỗi cho model đã gọi. Nếu bật chuyển dự phòng, thử model tiếp theo. Nếu Gemini vẫn không khả dụng, có thể tra bằng `/csv <mã môn>` |
| Gemini hết thời gian chờ | Báo hết thời gian chờ. Chuyển model tự động hiện áp dụng cho `429`. Trường hợp đã có dữ kiện và chỉ lỗi ở bước diễn đạt có thể dùng bản trả lời dựa trên dữ kiện |
| Mã môn mơ hồ hoặc dữ liệu nguồn thiếu | Yêu cầu người dùng làm rõ hoặc nêu giới hạn của snapshot. Các dữ kiện như lịch mở lớp, giảng viên kỳ tới và ngưỡng điểm chữ cần nguồn xác minh riêng |
| Bot gặp lại tin của chính mình hoặc tin trùng | Bỏ qua tin do tài khoản bot gửi và sử dụng mã tin để tránh xử lý lại |
| Đổi chat trong lúc soạn, thiếu thông tin đối chiếu hoặc không xác nhận được gửi | Dừng gửi khi không xác định được chat gốc. Nếu chưa thấy tin mới sau thao tác gửi, ghi trạng thái để người vận hành kiểm tra trước khi thử lại |
| PostgreSQL hoặc nguồn dữ liệu không đọc được | Báo lỗi dịch vụ và dùng mã yêu cầu để tìm bản ghi liên quan. Kiểm tra kết nối với `/health` khi cần |

## ĐIỂM NỔI BẬT CỦA DỰ ÁN

- Dữ kiện có nguồn đối chiếu và logic điều kiện được xử lý trong mã chương trình. Gemini hỗ trợ hiểu và diễn đạt câu hỏi.
- Ngữ cảnh hội thoại giúp xử lý tình huống nhiều lượt, như thay đổi giả định về các môn đã học hoặc thu hẹp phạm vi theo chương trình.
- Dùng chung API cho Teams và Local Test Console. Có thể kiểm tra nghiệp vụ cục bộ trước khi kiểm tra thao tác trình duyệt.
- Có nhật ký theo mã yêu cầu và số liệu theo từng model để truy vết lỗi hoặc thay đổi cấu hình khi trình diễn.

## KHÓ KHĂN KHI THỰC HIỆN DỰ ÁN

Ở bản đầu, em đã làm được luồng đọc tin, gọi Gemini và gửi lại lên Teams. Khi thử nhiều lượt, em mới thấy việc nhớ tin cuối theo **nội dung** dễ bỏ sót một câu được gửi lại trong một tin mới. Em chuyển sang dùng mã tin để phân biệt từng lần gửi và bỏ qua tin do chính tài khoản bot gửi. Phần lịch sử cũng được chuyển sang lưu theo từng hội thoại trong PostgreSQL để câu hỏi nối tiếp lấy đúng ngữ cảnh của người đang hỏi. Dữ liệu cũ chưa rõ chủ sở hữu được giữ riêng để tránh gán nhầm.

Khi đưa dữ liệu học phần vào, phần mất thời gian là đọc đúng ý nghĩa của từng trường. Có môn trùng tên, có ô điều kiện bỏ trống và có trường khác nhau giữa CSV với Excel. Chẳng hạn, điều kiện của IT4735 có ba cách đáp ứng. Nếu chỉ lấy các mã xuất hiện rồi liệt kê, sinh viên có thể hiểu thành phải học hết các môn đó. Em phải đối chiếu dữ liệu gốc, xác định quy tắc cho dấu phẩy, dấu gạch chéo và các ký hiệu quan hệ, rồi xử lý biểu thức bằng mã chương trình. Với các trường còn thiếu, bot cần nói rõ nguồn hiện có tới đâu để tránh tư vấn quá mức. [Quy ước điều kiện](PHASE_3_TESTING.md) · [Đối chiếu CSV và Excel](PHASE_8_HANDOFF.md).

Các câu hỏi tự nhiên cũng bộc lộ lỗi mà những câu thử theo mẫu khó phát hiện. Sau khi tra IT4735, người dùng hỏi “Tôi mới học IT3030 thì đủ chưa?”, bot lại đi tra điều kiện của IT3030. Ở một ca khác, cụm “Chương trình dịch” là tên học phần nhưng bot hiểu thành câu hỏi về chương trình đào tạo. Bộ thử 47 lượt ở bản cũ chỉ đạt 8 lượt và lần chạy đó ghi nhận 0 token Gemini. Từ những lỗi này, em đổi cách xử lý. Gemini đọc câu hỏi cùng ngữ cảnh để đề xuất thao tác, sau đó chương trình kiểm tra kế hoạch và lấy dữ kiện từ nguồn. Kết quả bộ thử cũ được giữ lại để đối chiếu khi chấm lại bản mới. [Báo cáo kiểm thử Phase 8](../tests/chatbot_eval/CHATBOT_TEST_REPORT.md).

Phần Teams phải sửa nhiều lần. Trên giao diện thử, Selenium có lúc đọc được tin và tên tác giả nhưng không tìm được mã chat ổn định. Em từng dùng bốn tin đang hiển thị để đối chiếu chat. Cách đó hoạt động lúc đầu, rồi bot có thể dừng ngay sau một câu trả lời vì Teams đã thay nhóm tin hiển thị. Bản sau dùng tiêu đề chat riêng và tên tác giả kèm mã sinh viên để đối chiếu trong môi trường thử. Một lỗi khác là bot đã nhập xong câu trả lời nhiều dòng, PowerShell báo đã gửi, nhưng nội dung vẫn nằm ở ô soạn và phải bấm gửi tay. Em sửa luồng gửi để ưu tiên nút **Gửi** và kiểm tra có tin mới xuất hiện trong đúng cuộc trò chuyện. [Ghi nhận các lần thử trên Teams](PHASE_7_TESTING.md).

Khi chạy thử lâu hơn, Gemini có lúc trả mã `429`, có lúc phản hồi quá thời gian chờ. Một câu hỏi cũng có thể phát sinh hai lượt gọi, nên nhìn số tin bot trả lời chưa đủ để biết model đã dùng bao nhiêu lượt. Em bổ sung log và thống kê theo từng model để xem lỗi xảy ra ở đâu, model nào được thử tiếp và lượt gọi được tính cho model nào. Lệnh tra trực tiếp từ CSV giúp buổi demo vẫn có phần tra cứu học phần khi Gemini tạm thời không dùng được. [Kiểm thử và theo dõi model](QUERY_PLANNER_MANUAL_TEST.md).

Qua các lần sửa, em rút ra rằng cần kiểm tra một ca từ câu hỏi đến câu trả lời mà sinh viên thực sự nhìn thấy. Có ca API trả HTTP 200 nhưng bot vẫn hiểu sai môn hoặc trả nhầm trường dữ liệu. Vì vậy, khi đánh giá dự án, em đối chiếu nội dung với CSV và Excel, kiểm tra ngữ cảnh qua nhiều lượt rồi thử thao tác gửi trên Teams. Hai ca kiểm thử bằng hai tài khoản vẫn cần được nghiệm thu riêng.

## HƯỚNG PHÁT TRIỂN

1. Nghiệm thu lại chất lượng bản hiện tại bằng Gemini thật, bắt đầu với bộ 47 lượt trọng tâm trước khi chạy đủ 213 lượt. Chấm theo dữ kiện, logic, ngữ cảnh và giới hạn nguồn.
2. Hoàn thành kiểm thử bằng hai tài khoản Teams cho các tình huống đổi chat, cô lập lịch sử và xác nhận gửi. Nghiên cứu tích hợp Teams có xác thực danh tính và định danh chat chính thức khi có quyền hỗ trợ từ tenant.
3. Chuẩn hóa quy trình cập nhật snapshot và workbook. Khi có nguồn chính thức, bổ sung dữ liệu lịch mở lớp và quy định điểm để mở rộng phạm vi tư vấn.
4. Hoàn thiện vận hành nhiều tiến trình, kiểm tra sao lưu và theo dõi độ trễ, lỗi model, tỷ lệ đúng nghiệp vụ theo từng nhóm câu hỏi.

## KẾT QUẢ

Đến ngày 17/12/2026, dự án đã xây dựng được luồng thử nghiệm cục bộ từ API đến truy vấn nguồn và phản hồi. Đã quan sát bot gửi phản hồi trong các lần thử Teams Web. Bản sửa xác nhận gửi có kiểm thử mô phỏng adapter, còn nghiệm thu hai tài khoản trên Teams thật cần thực hiện theo kịch bản O44–O45.

| Phạm vi | Kết quả đã ghi nhận | Ý nghĩa |
| --- | --- | --- |
| Bộ kiểm thử tự động `npm test` của bản hiện tại | **232/232 bài đạt**, gồm bước build TypeScript | Kiểm tra mã và các hành vi có đối chứng tự động, gồm API, ngữ cảnh, điều kiện, chuyển model và Selenium mô phỏng |
| Đối chiếu nguồn `phase8_acceptance.py validate` của bản hiện tại | **35/35 mốc CSV/Excel khớp** trong bộ 45 ca cốt lõi | Xác nhận giá trị nguồn dùng làm đáp án |
| Chấm 43 ca local của bản trước khi thay luồng truy vấn | **29 đạt, 14 không đạt** | Biên bản ngày 13/12/2026, đo một phiên bản trước |
| Chấm 47 lượt trọng tâm của bản trước khi thay luồng truy vấn | **8 đạt, 39 không đạt**. Lần chạy ghi nhận 0 token Gemini | Kết quả này xác định các lỗi cần cải thiện ở bản cũ |
| Nghiệm thu hiện tại với Gemini và Teams thật | Chưa có tỷ lệ chấm mới cho bộ 47/213 lượt. Hai ca Teams O44–O45 chưa có biên bản đạt | Cần chạy và chấm riêng chất lượng câu trả lời, danh tính và đích gửi trước khi sử dụng rộng rãi |

Bằng chứng và đáp án theo từng ca được lưu trong [báo cáo kiểm thử Phase 8](../tests/chatbot_eval/CHATBOT_TEST_REPORT.md), [bộ đối chứng](PHASE_8_CASES.json) và [kế hoạch 213 lượt](CHATBOT_HUST_TEST_PLAN.md). Trạng thái thành công trong nhật ký thể hiện yêu cầu đã được xử lý về mặt kỹ thuật. Điểm đúng nghiệp vụ lấy từ bộ ca đã chấm.

### Kịch bản trình diễn trực tiếp

1. Mở `/health` để kiểm tra PostgreSQL và mở Control Center để kiểm tra chế độ bot.
2. Tra `/csv IT4735` trong Local Test Console, rồi hỏi điều kiện và một câu nối tiếp để minh họa cách giữ ngữ cảnh.
3. Tra cùng môn theo chương trình Kỹ thuật Máy tính để minh họa nguồn Excel. Có thể mở ảnh cây được trả từ API trên máy demo.
4. Trong chat riêng thử nghiệm, gửi một câu tra cứu và theo dõi log xác nhận tin đã xuất hiện. Đối chiếu lượt xử lý hoặc model đã gọi trên trang quản lý.

## LICENSE

Bản báo cáo mở đầu ghi giấy phép MIT. Kho mã hiện chưa có tệp `LICENSE` riêng.
