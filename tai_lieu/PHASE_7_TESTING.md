# Phase 7 — kiểm thử Selenium và điều kiện nghiệm thu

## Chế độ chat riêng theo tên kèm mã sinh viên

### Cập nhật theo dõi nhiều chat riêng

Bước gửi ưu tiên bấm nút Gửi/Send có tên truy cập phù hợp trong vùng soạn; nếu không tìm được nút thì thử Ctrl+Enter một lần. Bot chỉ báo đã gửi sau khi ô soạn trống và xuất hiện một tin của chính tài khoản bot có ID mới, nội dung trùng với chữ đã soạn. Nếu không xác nhận được trong 10 giây, báo `TEAMS_SEND_UNCONFIRMED` và không tự gửi lại. Đây là xác nhận tin xuất hiện trên giao diện, chưa phải xác nhận máy chủ Teams đã giao tới người nhận. Kiểm thử thủ công thêm cả chế độ soạn thường và soạn mở rộng: gửi câu hỏi tạo đáp án nhiều dòng, không tự bấm nút Gửi; đáp án phải tự rời ô nhập và xuất hiện đúng một lần trong chat.

Bot nhận diện lại chat đang mở ở mỗi lượt đọc. Khi mở chat A hoặc B, tên kèm mã sinh viên trong tiêu đề được đối chiếu với tác giả tin; khóa `teams-display:<tên đầy đủ kèm mã>` được dùng nhất quán để tìm/tạo hội thoại local trong database. Quay lại cùng tên kèm mã sẽ dùng lại lịch sử; các tên/mã khác dùng hội thoại khác. Sau khi mở chat lần đầu trong một lần chạy, bot ghi nhận tin cũ và chỉ xử lý tin mới. Kiểm tra đúng đích vẫn thực hiện trước khi gửi; nếu chuyển chat lúc xử lý thì phản hồi cũ không được gửi vào chat mới. Các mô tả bên dưới về khóa vào chat đầu tiên chỉ còn áp dụng cho chế độ dự phòng bằng bốn mốc tin.

Log do bot ghi đã chuyển sang tiếng Việt. Các dòng `DevTools`, `TensorFlow`, `ssl_client_socket_impl` do Chrome phát ra có thể vẫn bằng tiếng Anh. `Đã gửi phản hồi lên đúng chat Teams` chỉ xác nhận thao tác gửi, không xác nhận nội dung tư vấn thành công; xem thêm cảnh báo về Gemini.

Thời gian chờ Gemini mặc định là 30 giây cho mỗi lần gọi (`GEMINI_TIMEOUT_MS`); thời gian chờ API của Selenium ít nhất bằng hai lần thời gian này cộng 30 giây để bao gồm cả phân tích và diễn đạt. Có thể cấu hình lâu hơn theo độ trễ thực tế, nhưng timeout vẫn có thể xảy ra khi dịch vụ quá tải.

Khi không có mã chat, bot ưu tiên đối chiếu tiêu đề `[data-tid="chat-title"]` với toàn bộ chữ tác giả tại `author-{messageId}`. Tiêu đề phải có chữ và số, trùng với các tác giả bên ngoài đang hiển thị, mới lập mốc chat. Đây là khóa thử local theo lựa chọn của người dùng, chưa xác thực danh tính Teams. Sau khi lập mốc, bot kiểm tra tiêu đề và từng tác giả tin mới, không cần giữ các tin cũ trong DOM; trước khi nhấn Enter kiểm tra lại đích gửi. Nếu không đọc được tiêu đề hoặc tiêu đề đổi, bot chờ; khi trở lại đúng chat đã chọn, bot tiếp tục. Chế độ này chỉ xử lý chat đầu tiên trong một lần chạy bot.

Nghiệm thu thủ công: chạy API và bot, mở chat riêng có tên kèm mã sinh viên. Chờ `Local private-chat mode is bound to the verified chat title and author; message anchors are not required` và `Established a baseline for the selected Teams chat`. Gửi ít nhất 5 câu nối tiếp từ tài khoản còn lại, đợi trả lời từng câu; sau khi đủ nhiều tin, tiếp tục gửi để kiểm tra Teams thay vùng hiển thị. Thử đổi sang chat thử khác trong lúc bot xử lý: không được gửi câu trả lời cũ vào chat mới. Quay lại chat gốc, gửi câu mới để kiểm tra tiếp tục. Mô phỏng WebDriver đã kiểm tra thay toàn bộ nút tin và đổi tiêu đề lúc soạn; chưa thay thế nghiệm thu Teams thật. Nếu vẫn thấy `Experimental anchor mode`, tiêu đề/tác giả chưa đủ để dùng chế độ này; các giới hạn về bốn tin bên dưới vẫn áp dụng cho đường dự phòng đó.

Ba mã có vai trò khác nhau: **mã chat** kiểm tra bot còn đứng trong đúng cuộc chat trước khi gửi; **mã người gửi** tách lịch sử thử local; **message ID** chống xử lý trùng một tin. Mã người gửi và mã chat lấy từ DOM Selenium đều chưa phải bằng chứng xác thực danh tính Teams.

Theo xác nhận mới của người dùng, nếu thuộc tính mã người gửi không có, bot đọc toàn bộ chữ tác giả tại `author-{messageId}` khi có cả chữ và số, ví dụ tên kèm mã sinh viên, và dùng nó làm khóa thử cục bộ riêng. Đây là tên hiển thị chưa được xác thực; chữ số chỉ là dấu hiệu kiểm tra, không xác minh được mã sinh viên. Nếu trống, thiếu chữ hoặc số thì bot bỏ qua. Đổi tên hiển thị có thể tạo hội thoại mới; trùng tên hiển thị có thể ghép nhầm hội thoại.

Đã thêm bước bảo vệ cho Selenium local: đọc các tin đang hiển thị theo thứ tự, lập mốc tin đã có khi mở một chat mới, chỉ xử lý tin có cả mã người gửi và message ID, và kiểm tra lại đích ngay trước khi gửi. Bot tìm mã chat ở chat pane/tổ tiên tin; khi DOM không có mã, có thể so khớp bốn ID tin đang hiển thị. Đường dùng ID tin chỉ bật khi `TEAMS_ANCHOR_TARGET_SEND_ENABLED=true`, mặc định **tắt**. Nếu tín hiệu thay đổi trong lúc xử lý, bot không gửi. Lỗi API cũng không dẫn đến tin báo lỗi gửi vào chat đang mở.

Đây mới là phần kiểm thử local. Bạn đã đối chiếu hai chat: URL và mục chọn không đổi, còn cả bốn mã băm ID tin đổi. Điều này hỗ trợ phép kiểm tra chat bằng tin đang hiển thị, nhưng chưa chứng minh ID tin tồn tại liên tục khi Teams cuộn/ảo hóa DOM. Khi không đủ bốn ID tin, bot vẫn dừng gửi. Không sửa selector bằng cách đoán tên hiển thị. Chưa có danh tính Teams xác thực, trạng thái giao tin bền vững hoặc bằng chứng E2E hai tài khoản, nên **Phase 7 chưa đạt nghiệm thu**.

## Test thủ công, từng bước

**Bài 1 — chỉ kiểm tra bot đọc được mã chat, chưa gửi tin:**

1. Giữ API local cổng 3001 đang chạy. Đóng cửa sổ `npm run bot` cũ nếu đang mở để tránh hai bot cùng quan sát Teams.
2. Mở PowerShell tại thư mục dự án và chạy từng dòng sau:

   ```powershell
   $env:AGENT_API_BASE_URL='http://localhost:3001'
   $env:CONTROL_PANEL_URL='http://localhost:3001/sidebar/'
   $env:TEST_CONSOLE_URL='http://localhost:3001/tester/'
   npm run bot
   ```

3. Chrome sẽ mở Teams. Đăng nhập nếu cần, mở **một cuộc chat riêng dùng để thử**. Chờ khoảng 5 giây, rồi nhìn cửa sổ PowerShell. **Chưa gửi tin nào.**
4. Nếu thấy `Waiting for Teams sign-in or an open chat with visible messages`, hãy đăng nhập xong và mở một chat riêng có ít nhất bốn tin nhắn cũ; chờ bot tự kiểm tra lại. Nếu hiện `Message anchors distinguish visible chats, but sending ... disabled`, đó là chế độ an toàn mặc định; bot chưa đọc/gửi tin mới. Nếu thấy `Established a baseline for the selected Teams chat`, bot đã nhận được mã chat từ DOM. Không cần tự xem hoặc sửa DOM.

Sau khi cập nhật mã, nếu bot cũ còn chạy, nhấn `Ctrl+C` trong PowerShell đó rồi chạy lại `npm run bot` (ba biến môi trường ở bước 2 vẫn còn nếu dùng cùng cửa sổ). Mở chat thử và đọc lại đúng một trong hai dòng ở bước 4; vẫn chưa cần gửi tin.

Nếu PowerShell ghi `Waiting for Teams sign-in or an open chat with visible messages`, hãy hoàn tất đăng nhập trong Chrome rồi mở một chat riêng có tin nhắn cũ; không cần khởi động lại bot. Sau khi chat hiện đủ nội dung, nếu PowerShell vẫn báo `Skipped ... Structure: {...}`, gửi lại **nguyên đoạn `Structure: {...}`**. Đoạn này chỉ gồm tên thuộc tính HTML, số tin và các mã băm rút gọn; không chứa nội dung chat, tên người hoặc ID gốc. Chưa gửi tin thử khi vẫn có chữ `Skipped`.

Lần thử trên chat đã tải cho thấy các tin hiện ra nhưng chưa có mã chat trên tổ tiên tin nhắn. Bản chẩn đoán kế tiếp bổ sung `selectedCandidates` với tên thuộc tính và dấu vân tay HMAC rút gọn của `id`/`data-inp` cùng `urlHash`, không ghi ID hoặc URL gốc. Để đối chiếu, mở một chat có tin cũ, chép một dòng `Structure`, rồi chuyển sang chat khác có tin cũ và chép dòng `Structure` thứ hai. Không gửi tin nhắn ở bước này. Nếu dấu vân tay của mục chọn đổi theo chat, mới cân nhắc dùng nó làm tín hiệu kiểm tra đích gửi; chưa tự bật gửi dựa trên giả định.

Lần so sánh đầu cho thấy không có dòng mới khi chuyển chat, tức `selectedCandidates` và `urlHash` không phân biệt được hai chat trong phiên này. Bản chẩn đoán tiếp theo chỉ ghi `messageIdHashes` của tối đa bốn tin đầu đang hiển thị. So sánh chat A/B bằng hai dòng mới sau khi khởi động lại bot; chưa dùng dấu vân tay tin nhắn để gửi cho đến khi đối chiếu được tính khác biệt và ổn định.

Bạn đã gửi hai dòng: cả bốn `messageIdHashes` khác nhau giữa A và B. Bản mã hiện tại dùng bốn ID gốc trong bộ nhớ tiến trình để kiểm tra lại chat, nhưng **chưa tự bật gửi**. Khi bật chế độ thử, bot chỉ xử lý chat đầu tiên thấy có đủ bốn ID trong lần chạy đó; chuyển chat hoặc thay đổi bốn ID do Teams tải lại DOM sẽ khiến bot dừng xử lý, cần khởi động lại để thử chat khác. Nếu không có chat riêng thử nghiệm được phép, để mặc định `false` và đánh dấu gửi thật chưa nghiệm thu.

**Bài 2 — chỉ làm trong chat riêng thử nghiệm được phép:**

1. Khi bot chưa chạy, mở `http://localhost:3001/sidebar/` trong trình duyệt của bạn. Nhập `ADMIN_API_KEY` vào ô khóa, bấm **Mở bảng điều khiển**, bật **Test-only** rồi bấm **Lưu cấu hình**. Kiểm tra trạng thái đã lưu trước khi tiếp tục.
2. Trong PowerShell chạy bot, nhấn `Ctrl+C`. Ở **cùng cửa sổ PowerShell**, chạy `$env:TEAMS_ANCHOR_TARGET_SEND_ENABLED='true'` rồi `npm run bot`. Đăng nhập Teams và mở **chat riêng thử nghiệm** làm chat đầu tiên; cần ít nhất bốn tin chữ cũ. Đợi dòng `Established a baseline for the selected Teams chat`. Nếu thấy `Skipped`, `text is not readable` hoặc thiếu baseline, dừng tại đây.
3. Nhờ tài khoản thử còn lại gửi hai câu tra cứu học phần liên tiếp trong chat đã mở. Ở Test-only, bot không tự gửi đáp án lên Teams; quan sát console để xác nhận tin được ghi và không có phản hồi tự động. Nếu console báo thiếu mã người gửi hoặc message ID, dừng thử gửi thật và báo kết quả này.
4. Chỉ khi bước 3 đạt, tắt **Test-only**, bật trả lời tự động và bấm **Lưu cấu hình** trong bảng điều khiển. Gửi một câu, chờ bot trả lời. Sau đó gửi câu khác và đổi sang chat thử khác ngay trong lúc bot xử lý. Bot không được gửi câu trả lời của chat đầu vào chat thứ hai. Chat thứ hai sẽ không được xử lý trong lần chạy bot này.
5. Nhấn `Ctrl+C` để kết thúc rồi chạy `$env:TEAMS_ANCHOR_TARGET_SEND_ENABLED='false'` trong PowerShell đó. Nếu không có tài khoản hoặc chat thử thứ hai, dừng sau bước 3 và báo chưa nghiệm thu giao tin.

Để nghiệm thu Phase 7 hoàn toàn còn cần hai tài khoản Teams thử nghiệm và đường tích hợp xác thực danh tính/chat từ Phase 4. Không lấy kết quả unit test WebDriver giả làm bằng chứng gửi đúng chat Teams thật.

Test tự động hiện xác nhận adapter trả các tin đang render theo thứ tự và không nhấn Enter nếu mã chat đổi trong lúc soạn. Đây chỉ là mô phỏng WebDriver; kết quả thủ công ở các bước trên quyết định phần Selenium có dùng được với DOM Teams hiện tại hay không.
