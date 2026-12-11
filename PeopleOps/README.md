# People Ops

Ứng dụng quản lý nhân sự độc lập với demo cũ. Chạy trên cổng 3010 và lưu hồ sơ trong SQLite.

## Chạy với dữ liệu mẫu

Chạy PowerShell trong thư mục `PeopleOps`.

```powershell
python -m venv .venv
& .venv/Scripts/python.exe -m pip install -r requirements.txt
$env:PEOPLEOPS_DEMO = '1'
& .venv/Scripts/python.exe app.py
```

Mở [People Ops](http://127.0.0.1:3010) rồi bấm **Điền tài khoản manager mẫu** và **Đăng nhập**. Tài khoản mẫu có quyền thao tác trên toàn bộ dữ liệu demo để kiểm tra nghiệp vụ. Manager thường được gắn với một phòng ban.

## Bàn giao

- **Tổng quan** tổng hợp đội ngũ, tiến độ giao việc và các hợp đồng sắp hết hạn. **Bàn làm việc** hiển thị việc chờ xử lý và cho phép duyệt ngay tại danh sách.
- Hồ sơ nhân viên, phòng ban, chức vụ, chấm công, nghỉ phép, tăng ca, bằng cấp, phụ cấp, tạm ứng, khen thưởng và kỷ luật. Hợp đồng gồm năm loại Nhân sự, Dịch vụ, Khoán việc, Cộng tác viên và Chủ nhà. Hợp đồng nhân sự gắn với nhân viên. Các loại còn lại ghi bên ký, phòng ban phụ trách và giá trị nếu có. Mỗi hợp đồng có thể đính kèm hồ sơ.
- Đào tạo và công nợ có danh mục, hồ sơ và bộ lọc. Công nợ có lịch sử thanh toán và số dư.
- Giao việc cho phòng ban hoặc nhân viên, lọc theo phòng ban, xem dạng Kanban hoặc danh sách.
- Tính lương theo công thức có phiên bản và ngày hiệu lực. Kỳ lương chốt lưu kết quả, dữ liệu đầu vào và mã phiên bản công thức. Kết quả mẫu đang quy đổi 8 giờ công đã duyệt thành một ngày công. Người vận hành nhập số ngày công chuẩn theo kỳ.
- Khi chọn **Tự chọn theo chức vụ**, hệ thống ưu tiên phiên bản của chức vụ hiện ghi trên hồ sơ nhân viên, có hiệu lực đến ngày cuối kỳ. Vị trí chưa có công thức riêng dùng bản chung gần nhất theo ngày hiệu lực. Nếu trùng ngày, phiên bản mới hơn được chọn. Mỗi dòng ghi lại biểu thức đã dùng. Có thể chọn một công thức chung cho cả kỳ.
- Trong **Tính lương → Dữ liệu kỳ lương**, chọn nhân viên, tháng và biến. Có sẵn Hoa hồng, Doanh số, Tỷ lệ hoa hồng. Có thể thêm biến VND, số lượng hoặc phần trăm và chèn mã biến vào biểu thức. Ví dụ `luong_co_ban + doanh_so * ty_le_hoa_hong / 100`. Nhập 5 cho 5%, kể cả dưới dạng ô 5% trong Excel. Để nhập nhiều hồ sơ, dùng bảng Nhân viên, Kỳ, Mã biến lương, Giá trị. Mỗi biến có một giá trị cho từng nhân viên trong kỳ. Nhập 0 nếu khoản không phát sinh. Thiếu biến công thức cần sẽ tạm dừng tính dòng đó. Dữ liệu kỳ lương được khóa sau khi chốt.
- Tài khoản theo vai trò, phạm vi phòng ban, nhật ký trước và sau thay đổi, xuất danh bạ CSV. Quản trị viên đặt lại mật khẩu trong mục **Tài khoản**.

## Khởi tạo môi trường riêng

Dùng thư mục dữ liệu mới qua `PEOPLEOPS_DATA`, để trống `PEOPLEOPS_DEMO` và cấp `PEOPLEOPS_ADMIN_EMAIL`, `PEOPLEOPS_ADMIN_PASSWORD` qua môi trường lúc khởi tạo. Tài khoản quản trị được tạo nếu email chưa có. Mật khẩu dài tối thiểu 12 ký tự. Cài TLS tại reverse proxy và bật `PEOPLEOPS_HTTPS=1` khi môi trường phục vụ qua HTTPS. Sao lưu cơ sở dữ liệu bằng công cụ sao lưu SQLite. Thư mục dữ liệu và khóa phiên nằm trong `.data/` theo mặc định và được loại khỏi Git.

Bản cục bộ có chức năng quản lý tài khoản và đặt lại mật khẩu bởi quản trị viên. Gửi email đặt lại mật khẩu, tích hợp máy chấm công và cấu hình nghiệp vụ thuế, bảo hiểm cần được thiết lập riêng nếu triển khai thực tế.

## Nhập Excel, Lark và phân tích tài liệu

- Vào phân hệ cần cập nhật rồi chọn **Nhập Excel / Lark**. Với file Lark Sheets hoặc Lark Base, xuất Excel hoặc CSV. Chọn trang tính và dòng tiêu đề, rà lại ánh xạ cột rồi xác nhận nhập. Có thể dùng mã hoặc tên chính xác của phòng ban và nhân viên. Một dòng lỗi sẽ hủy cả lượt nhập. Giới hạn 4 MB, 500 dòng và 50 cột mỗi lần.
- Vào **Tính lương → Đọc file lương** để tìm biểu thức gốc từ cột **Thực nhận** trong XLSX. Nếu bảng có kết quả lưu sẵn, ứng dụng báo số dòng khớp. Gợi ý AI chỉ được chuyển vào trình công thức nếu khớp tất cả dòng có thể kiểm tra. Công thức gốc và gợi ý đều phải qua bước chạy thử và duyệt của người dùng. Một bảng chỉ có số liệu có thể tương ứng với nhiều công thức.
- **Phân tích tài liệu** nhận Excel, CSV, DOCX, PDF có lớp chữ và TXT để nhận diện nội dung, tóm tắt và góp ý rà soát. PDF scan cần OCR trước. Chỉ hồ sơ được xác nhận nhập hoặc công thức được lưu mới ghi vào hệ thống.
- AI dùng **Gemini 3.1 Flash-Lite** khi có khóa Gemini. Cấu hình qua biến môi trường `GEMINI_API_KEY`, hoặc lưu đường dẫn tuyệt đối tới tệp cấu hình chứa `GEMINI_API_KEY` trong tệp `.data/gemini-env-path` trên máy. Tệp đường dẫn không chứa khóa và nằm ngoài Git. Khởi động lại People Ops sau khi đổi khóa. Gói và hạn mức theo dự án của khóa trên [Google AI Studio](https://aistudio.google.com/usage).
- Khi bạn xác nhận phân tích, bảng tính chỉ gửi tiêu đề, số dòng và ví dụ công thức. Giá trị từng dòng lương vẫn dùng để đối chiếu trên máy. Với tài liệu văn bản, có thể sửa phần trích trước khi gửi Gemini. Chỉ gửi nội dung đã loại bỏ dữ liệu cá nhân và thông tin mật khi dùng Gemini Free. [Điều khoản về dữ liệu Gemini](https://aistudio.google.com/docs/terms#data-use-unpaid).
- Cấu hình **GPT-OSS 20B trên Groq Cloud** qua `GROQ_API_KEY`, tệp cục bộ `.data/groq.key` nằm ngoài Git, hoặc **Phân tích tài liệu → Cài đặt AI cloud**. Khóa nhập từ giao diện chỉ giữ trong bộ nhớ phiên chạy. Khi có cả hai khóa, People Ops thử Groq nếu Gemini trả HTTP 429 và người dùng đồng ý gửi sang Groq. Kết quả ghi rõ dịch vụ đã xử lý. Nhập file và trích công thức từ XLSX vẫn hoạt động khi chưa có khóa AI. [Quản lý khóa Groq](https://console.groq.com/keys)

## Demo trên Vercel

Chọn thư mục PeopleOps làm gốc của dự án Flask. Đặt `PEOPLEOPS_DEMO=1` để khởi tạo dữ liệu mẫu và `DATABASE_URL` trỏ tới PostgreSQL. Đặt `PEOPLEOPS_SECRET` và khóa AI ở dạng Secret trong Vercel. Demo giới hạn tệp 3 MB để phù hợp với giới hạn request sau khi mã hóa base64.

## Kiểm tra

```powershell
& .venv/Scripts/python.exe -m unittest -v test_flows
```

Bài kiểm tra dùng cơ sở dữ liệu tạm và xác minh phân quyền, giao việc, tệp hợp đồng, công nợ, kiểm tra công thức, duyệt công và chốt kỳ lương.
