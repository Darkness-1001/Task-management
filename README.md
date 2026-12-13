# TaskFlow — Quản lý công việc cá nhân

Ứng dụng web dùng Node.js, Express, EJS và PostgreSQL. Người dùng có thể đăng ký, đăng nhập và quản lý các công việc của riêng mình.

## Chức năng

- Đăng ký, đăng nhập và đăng xuất.
- Mật khẩu được mã hóa bằng bcrypt.
- Tạo, xem, sửa và xóa công việc.
- Chuyển trạng thái: Chưa làm, Đang làm, Hoàn thành.
- Mức ưu tiên: Thấp, Trung bình, Cao.
- Tạo, sửa và xóa dự án cá nhân. Xóa dự án giữ lại các công việc và gỡ liên kết dự án.
- Thêm, sửa, đánh dấu hoàn thành và xóa việc con. Bảng và danh sách hiển thị tiến độ việc con.
- Tìm theo tiêu đề, mô tả, dự án hoặc mã công việc. Kết hợp bộ lọc dự án, trạng thái, ưu tiên và hạn chót, rồi sắp xếp kết quả.
- Xem công việc theo ngày đến hạn trên lịch tháng.
- Lưu trữ và khôi phục công việc. Công việc lưu trữ có trang riêng.
- Nhân bản công việc và việc con. Bản sao bắt đầu ở trạng thái Chưa làm với danh sách việc con chưa hoàn thành.
- Xuất CSV theo bộ lọc và chế độ xem hiện tại.
- Dashboard thống kê và đánh dấu công việc quá hạn.
- Phân quyền: người dùng chỉ truy cập được công việc của mình.
- Session được lưu trong PostgreSQL.
- Giao diện kiểu bảng Kanban: kéo thả thẻ giữa các cột để đổi trạng thái; có thêm chế độ xem Danh sách.
- Giao diện Sáng/Tối (Light/Dark): mặc định theo hệ điều hành, nhớ lựa chọn của người dùng.
- Song ngữ Tiếng Việt / English (VI/EN): chọn ở thanh trên cùng hoặc trang đăng nhập; mặc định theo ngôn ngữ trình duyệt.
- Dropdown tùy biến (bộ lọc, trạng thái, ưu tiên) có icon, dùng được bằng bàn phím và hoạt động cả khi tắt JavaScript.

## Không gian cá nhân

- Tạo công việc con có trạng thái, hạn và ưu tiên riêng từ trang chi tiết. Khi xóa công việc cha, các công việc con trở thành công việc độc lập.
- Đặt lịch lặp ngày, tuần hoặc tháng. Hoàn thành một kỳ sẽ tạo một kỳ mới kèm checklist đã đặt lại. Ngày lặp tính từ hạn kỳ vừa hoàn thành.
- Chọn ngày trên lịch tháng để xem thời gian biểu. Khi xếp lịch, ngày đã chọn cũng là hạn mới. Kế hoạch ngày đánh dấu các khung giờ chồng nhau.
- Nhắc việc trong ứng dụng theo giờ Việt Nam, tự cập nhật số lượng mỗi phút khi trang đang mở. Giờ mặc định là 09:00 khi chỉ đặt ngày.
- Đặt mục tiêu và cập nhật phần trăm tiến độ, đánh dấu thói quen trong bảy ngày gần nhất, tạo và tìm ghi chú.
- Pomodoro mặc định 25 phút, nghỉ 5 phút. Có thể ẩn điều hướng, nhấn Esc để hiện lại. Chọn kết thúc để lưu số phút thực tế, tối đa bằng thời lượng đã đặt.
- Trang năng suất thống kê bảy ngày gần nhất theo công việc hoàn thành, phút tập trung và lượt đánh dấu thói quen.
- Xuất CSV hoặc nhập và xuất JSON cho công việc ngoài kho lưu trữ. Nhập JSON tạo bản sao kèm lịch và checklist, bỏ liên kết dự án và công việc cha. Tệp nhập tối đa 5 MB.

## Cấu hình tùy chọn

Trong `.env`, đặt `ADMIN_USER_ID` bằng ID của tài khoản quản trị đã đăng ký. Có thể tra ID bằng `SELECT id, email FROM users ORDER BY id;` trong pgAdmin. Quản trị viên xem danh sách người dùng, số công việc và khóa hoặc mở khóa tài khoản khác.

Để hỏi trợ lý AI, chạy Ollama tại `127.0.0.1:11434` trên máy chủ TaskFlow và đặt `OLLAMA_MODEL` bằng tên mô hình đã cài. Khi gửi câu hỏi, ứng dụng chuyển câu hỏi và tối đa 15 công việc đang mở của tài khoản tới mô hình. Danh sách gợi ý theo hạn và ưu tiên hoạt động độc lập.

Khởi động lại sau khi đổi cấu hình. Khi khởi động, ứng dụng chạy cập nhật cấu trúc PostgreSQL trước khi nhận truy cập. Tài khoản PostgreSQL cần quyền tạo và sửa bảng, hàm và trigger.

## Yêu cầu

- Node.js 20 trở lên.
- PostgreSQL 15 trở lên đang chạy trên máy.
- Database có tên `task_management`.

## Cài đặt

### 1. Tạo database

Mở Query Tool trong pgAdmin và chạy:

```sql
CREATE DATABASE task_management;
```

### 2. Cấu hình môi trường

Sao chép `.env.example` thành `.env`, sau đó điền mật khẩu PostgreSQL:

```env
PORT=3000
NODE_ENV=development
DATABASE_URL=postgresql://postgres:MAT_KHAU@localhost:5432/task_management
SESSION_SECRET=mot-chuoi-bi-mat-dai-va-ngau-nhien
```

Không đưa file `.env` lên GitHub.

### 3. Cài thư viện và tạo bảng

```powershell
npm install
npm run db:init
```

### 4. Chạy ứng dụng

```powershell
npm run dev
```

Mở `http://localhost:3000` trong trình duyệt.

Nếu vừa tạo database trong pgAdmin mà chưa thấy nó trong cây thư mục, nhấp phải vào `Databases` và chọn **Refresh**.

## Kiểm thử

Khi ứng dụng đang chạy, mở một cửa sổ Terminal khác tại thư mục dự án và chạy:

```powershell
npm test
```

Bài kiểm thử tự động kiểm tra luồng tài khoản, công việc, dự án, việc con, lịch, lưu trữ, CSV và quyền truy cập giữa hai tài khoản. Tài khoản và dữ liệu thử được tự động xóa sau khi hoàn thành.

Có thể kiểm tra trạng thái ứng dụng và database tại `http://localhost:3000/health`.

## Cấu trúc chính

```text
src/
├── db/             # Kết nối và khởi tạo PostgreSQL
├── middleware/     # Kiểm tra đăng nhập và biến dùng trong giao diện
├── routes/         # Chức năng tài khoản và công việc
└── app.js          # Điểm khởi chạy ứng dụng
views/              # Giao diện EJS
public/css/         # CSS
```

## Scripts

- `npm run dev`: chạy ứng dụng và tự khởi động lại khi sửa code.
- `npm start`: chạy ứng dụng ở chế độ thông thường/production.
- `npm run db:init`: tạo hoặc nâng cấp cấu trúc PostgreSQL. Với cơ sở dữ liệu hiện có, chạy lệnh này trước khi khởi động phiên bản mới.
- `npm test`: kiểm thử toàn bộ luồng chính trên ứng dụng đang chạy.

## Triển khai Render

Hướng dẫn từng bước đưa website lên Render và kết nối PostgreSQL nằm tại [docs/DEPLOY_RENDER.md](docs/DEPLOY_RENDER.md), gồm:

- Cách A: tạo PostgreSQL và Web Service thủ công trên Render Dashboard.
- Cách B: dùng Blueprint `render.yaml` có sẵn để tạo cả hai tự động.
- Kết nối pgAdmin/psql tới database trên Render và chạy kiểm thử trên website đã deploy.
