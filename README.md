# TunoShop Sniper

Ứng dụng desktop (Tauri v2 · Rust + React/TypeScript) bắn API mua hàng, canh kho realtime (SSE + Adaptive Polling fallback), quản lý & tải đơn hàng cho shop TunoBot (`https://tunoshop.site`).

## Tính năng chính

- **Đăng nhập bằng API key từ bot (`/apikey`)**: mã hóa cục bộ bằng Windows DPAPI, hỗ trợ lưu nhiều tài khoản và đổi server URL.
- **Số dư & tồn kho realtime**: kết nối trực tiếp `GET /api/v1/events` (SSE 0ms khi có hàng về hoặc biến động ví), tự động chuyển sang Adaptive Polling nếu server chưa bật SSE.
- **Mua nhanh 1 chạm**: tính sẵn đơn giá theo mức sỉ/VIP/sale, chọn định dạng giao (`formatId` / `muse_raw` / `muse_json`), áp mã giảm giá, bảo vệ chống trừ tiền 2 lần bằng `Idempotency-Key`.
- **Auto-Snipe (Tranh hàng)**: tạo nhiều tác vụ canh kho đồng thời, cấu hình số lượng mục tiêu, lô mỗi lần bắn, chế độ mua vét theo tồn thực tế, trần đơn giá, tự dừng khi thiếu số dư, nhật ký mili-giây và tự lưu `.txt`.
- **Quản lý & tải đơn hàng**: đồng bộ server + lưu trữ SQLite cục bộ (không mất lịch sử sau mốc 200 đơn của API), tự theo dõi đơn `pending`, tìm kiếm cả nội dung dòng tài khoản, xuất `.txt` / `.csv` / `.json` đơn lẻ hoặc gộp nhiều đơn.
- **Đa ngôn ngữ VI / EN**: tự nhận diện ngôn ngữ máy, chuyển nhanh Việt/Anh ngay trên màn hình đăng nhập và thanh tiêu đề, hiển thị tên/mô tả sản phẩm song ngữ (`name_en`), định dạng tiền tệ & thời gian theo ngôn ngữ.
- **Ví, nạp Bank QR (VietQR) & USDT**: tạo lệnh nạp chuyển khoản ngân hàng Cake hiện mã QR nội bộ (không qua bên thứ 3), copy STK / số tiền / nội dung CK, tự động cộng tiền vào ví theo thời gian thực qua SSE, theo dõi sổ giao dịch và nạp TinPay USDT.

## Chạy dev & build

```powershell
npm install
npm run tauri:dev
```

Build bản portable Windows `.exe`:

```powershell
npx tauri build --no-bundle
```

File chạy nằm tại `src-tauri/target/release/tunoshop-sniper.exe`. Để đóng gói bộ cài NSIS/MSI chạy `npm run tauri:build`.

## Cập nhật phía server TunoBot (để bật SSE 0ms)

Đã tích hợp endpoint `GET /api/v1/events` tại `D:\Nodejs\TunoBot` (cùng cấu hình Nginx `proxy_buffering off`). Sau khi deploy lại TunoBot và reload Nginx trên VPS, app sẽ tự chuyển sang chế độ **SSE**. Trước khi deploy, app vẫn hoạt động đầy đủ ở chế độ **Polling**.
