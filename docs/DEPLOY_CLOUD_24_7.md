# Hướng dẫn Deploy Mây & Len Lên Web 24/7 (Miễn phí 100%)

Toàn bộ cấu hình triển khai (`render.yaml`, `apps/web/vercel.json`, `apps/admin/vercel.json`) đã được cài sẵn trong repository `https://github.com/sussyHoa/may-va-len-nosql`. Bạn chỉ cần làm theo đúng **3 bước** sau (~10 phút) để có đường link web chạy 24/7 trên Internet.

---

## Bước 1: Tạo các CSDL NoSQL Cloud miễn phí (Free Tier)

### 1.1. MongoDB Atlas (Bắt buộc — nguồn dữ liệu chính)
1. Vào https://www.mongodb.com/cloud/atlas/register → đăng nhập bằng Google/GitHub.
2. Chọn **Create a Cluster** → gói **M0 FREE** → Region **Singapore (`ap-southeast-1`)**.
3. Tạo Database User (lưu lại username & password).
4. Vào **Network Access** → bấm **Add IP Address** → chọn **Allow Access From Anywhere (`0.0.0.0/0`)**.
5. Vào **Connect → Drivers** → copy chuỗi kết nối dạng:
   ```text
   mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/handmade?retryWrites=true&w=majority
   ```
   *(Lưu lại để dán vào `MONGODB_URI`).*

### 1.2. Upstash Redis (Khuyên dùng — Giỏ hàng TTL, Flash Sale, Leaderboard)
1. Vào https://console.upstash.com → đăng nhập bằng GitHub.
2. Chọn **Create Database** → gói **Free** → Region **Singapore**.
3. Copy đường dẫn **Redis URL** bắt đầu bằng `rediss://default:...@....upstash.io:6379`.
   *(Lưu lại để dán vào `REDIS_URL`).*

### 1.3. Neo4j AuraDB (Khuyên dùng — Đồ thị gợi ý sản phẩm)
1. Vào https://console.neo4j.io → tạo **AuraDB Free Instance**.
2. Lưu lại **Connection URI** (`neo4j+s://xxxx.databases.neo4j.io`), **Username** (`neo4j`) và **Password**.

> *Lưu ý:* Riêng **Apache Cassandra**, nếu bạn chưa cấu hình Astra DB ngay lập tức thì Backend API vẫn chạy ổn định 100% nhờ cơ chế fallback; khi nào muốn nối Cassandra Cloud chỉ cần điền thêm `CASSANDRA_CONTACT_POINTS` trên Render.

---

## Bước 2: Deploy Backend API lên Render.com (1 Click với `render.yaml`)

1. Vào https://dashboard.render.com → đăng nhập bằng tài khoản **GitHub** (`sussyHoa`).
2. Bấm **New +** → chọn **Blueprint**.
3. Chọn repository **`sussyHoa/may-va-len-nosql`** → Render sẽ tự đọc file `render.yaml` ở thư mục gốc.
4. Dán các biến môi trường đã tạo ở Bước 1:
   - `MONGODB_URI` = *(chuỗi MongoDB Atlas)*
   - `REDIS_URL` = *(chuỗi Upstash Redis)*
   - `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD` = *(thông tin Neo4j AuraDB)*
5. Bấm **Apply** và chờ ~3–5 phút để Render build & chạy `may-va-len-api`.
6. Khi trạng thái chuyển sang **Live**, copy URL của API (ví dụ: `https://may-va-len-api.onrender.com`).
   - Kiểm tra nhanh bằng cách mở: `https://may-va-len-api.onrender.com/api/v1/health/ready`
   - Ngay lần chạy đầu tiên, API sẽ **tự động seed 4 danh mục và 20 sản phẩm mẫu** vào MongoDB Atlas!

---

## Bước 3: Deploy Web Khách hàng & Trang Quản trị lên Vercel

### 3.1. Deploy Website Khách hàng (`apps/web`)
1. Vào https://vercel.com/new → đăng nhập bằng **GitHub** (`sussyHoa`).
2. Chọn **Import** repository **`may-va-len-nosql`**.
3. Tại mục **Root Directory**, bấm **Edit** và chọn **`apps/web`** *(Vercel sẽ tự đọc `apps/web/vercel.json`)*.
4. Mở mục **Environment Variables**, thêm 1 biến duy nhất:
   - **Name:** `NEXT_PUBLIC_API_BASE_URL`
   - **Value:** `https://may-va-len-api.onrender.com/api/v1` *(thay bằng URL Render thực tế của bạn ở Bước 2)*
5. Bấm **Deploy** → xong trong ~2 phút, bạn có ngay link web chính thức (ví dụ: `https://may-va-len-nosql.vercel.app`)!

### 3.2. Deploy Trang Quản trị (`apps/admin`)
1. Tiếp tục vào https://vercel.com/new → **Import** lại repository **`may-va-len-nosql`** (đặt Project Name: `may-va-len-admin`).
2. Tại mục **Root Directory**, bấm **Edit** và chọn **`apps/admin`** *(Vercel tự đọc `apps/admin/vercel.json`)*.
3. Thêm biến môi trường:
   - **Name:** `NEXT_PUBLIC_API_BASE_URL`
   - **Value:** `https://may-va-len-api.onrender.com/api/v1`
4. Bấm **Deploy** → xong trong ~2 phút, bạn có ngay link Admin 24/7 (ví dụ: `https://may-va-len-admin.vercel.app`)!

---

## Lưu ý nhỏ cho gói miễn phí Render
- Render Free sẽ tạm ngủ (sleep) sau 15 phút không có người truy cập; khi mở lại lần đầu tiên có thể chờ ~30 giây để server thức dậy, sau đó chạy mượt hoàn toàn.
- Khi vào bảo vệ đồ án, mở trước link web ~1 phút để Render thức sẵn là thuyết trình mượt mà 100%!
