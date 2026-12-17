# Chấm Trắc Nghiệm `v31.0` (Mobile PWA — 0 VNĐ)

Ứng dụng web chấm phiếu trả lời trắc nghiệm **mẫu `v31.0`** ngay trên điện thoại (**iPhone Safari / Android Chrome**), xử lý ảnh 100% trực tiếp trên trình duyệt (**không cần server, không tốn phí API, chạy offline được trong phòng thi**).

## Tính năng chính
- **Nhận diện chuẩn mẫu phiếu `v31.0`:**
  - Tự động bắt 4 ô vuông đen ở 4 góc và khóa các mốc đen phụ từng cột (chống cong giấy/lệch góc).
  - **Mã đề (4 chữ số)** & **Số báo danh (tùy chọn — bỏ trống vẫn chấm bình thường)**.
  - **Phần I (A, B, C, D):** tùy chỉnh `1–40` câu.
  - **Phần II (Đúng / Sai `a, b, c, d`):** tùy chỉnh `0–8` câu, mặc định thang điểm Bộ GD (`1 ý = 0.1`, `2 ý = 0.25`, `3 ý = 0.5`, `4 ý = 1.0`) hoặc chuyển sang tuyến tính / tùy chỉnh.
- **Quét Camera trực tiếp & Nạp nhiều ảnh từ Thư viện:** Tự động chụp khi khóa ổn định 4 góc hoặc chọn nhiều ảnh cùng lúc để duyệt theo hàng đợi.
- **Duyệt nhanh trực quan:** Phủ màu **Xanh** (đúng), **Đỏ** (sai + hiện đáp án đúng), **Vàng** (tô mờ/nghi tô đúp), kèm **ảnh cắt Họ tên + Phòng thi & Mã đề viết tay** để sửa ngay khi học sinh tô nhầm mã đề hoặc bỏ trống SBD.
- **Quản lý lớp & Xuất Excel:** Import đáp án nhiều mã đề (Excel/CSV/dán bảng), import danh sách lớp để tự ghép tên theo SBD, thống kê phổ điểm & tỷ lệ đúng từng câu, xuất `.xlsx` (3 sheet) / `.csv`, sao lưu & khôi phục `.json`.

---

## Chạy thử trên máy tính

```bash
npm install
npm run dev
```

Chạy kiểm thử tự động & build bản phát hành:

```bash
npx vitest run
npm run build
```

---

## Đưa lên mạng miễn phí `0 VNĐ` có HTTPS để chấm trên iPhone

> **Quan trọng:** iPhone Safari **bắt buộc trang web phải chạy qua `HTTPS`** mới cho phép mở Camera trực tiếp.

### Cách 1: Cloudflare Pages (Nhanh nhất — chỉ cần kéo thả)
1. Chạy `npm run build` để tạo thư mục `dist/`.
2. Vào [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages → Create → Pages → Upload assets**.
3. Đặt tên dự án, kéo thả toàn bộ thư mục `dist/` lên và bấm **Deploy**.
4. Mở đường dẫn `https://<ten-du-an>.pages.dev` trên iPhone Safari.

### Cách 2: GitHub Pages
1. Tạo repository mới trên GitHub và push thư mục dự án này lên.
2. Build thư mục `dist/` (`base: './'` đã được cấu hình sẵn trong `vite.config.ts`) bằng GitHub Actions hoặc nhánh `gh-pages`.
3. Mở link `https://<username>.github.io/<repo>/` trên iPhone Safari.

---

## Cài thành App trên iPhone & Giữ dữ liệu Offline

1. Mở link HTTPS của ứng dụng bằng trình duyệt **Safari** trên iPhone.
2. Chạm biểu tượng **Chia sẻ (Share)** ở thanh dưới → chọn **Thêm vào Màn hình chính (Add to Home Screen)**.
3. Mở app từ icon trên Màn hình chính để:
   - Dùng toàn màn hình như ứng dụng riêng.
   - Chạy **offline hoàn toàn** trong phòng thi không có mạng.
   - Giữ dữ liệu `IndexedDB` bền vững (nên bấm **Sao lưu (.json)** trong tab *Lớp & CĐ* sau mỗi đợt thi lớn).
