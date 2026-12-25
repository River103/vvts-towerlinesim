# VVTS TowerLineSim — Phần mềm Thực hành Kiểm soát Không lưu Tân Sơn Nhất (SGN)

Ứng dụng web mô phỏng Đài Kiểm soát Không lưu **Cảng hàng không quốc tế Tân Sơn Nhất (VVTS / SGN)** theo phong cách **TowerlineSim**, dựng sát theo **AIP Vietnam Aircraft Parking/Docking Chart** (`07L/25R`, `07R/25L`, đường lăn `P2–P6`, `S`, `S1–S10`, `V`, `V1`, `Y1–Y8`, 6 điểm nóng `HS 1–HS 6`, nhà ga `T1`, `T2`, `T3`, `Cargo`, `APN (VAECO)` và `TWR/ABN`).

Không cần cài đặt thư viện ngoài hay `npm install`.

---

## 1. Cách khởi chạy (Khuyến nghị để dùng Micro PTT)

1. Nhấp đúp file **`start.bat`** (hoặc chạy **`start-server.ps1`** trong PowerShell).
2. Trình duyệt sẽ tự động mở tại **`http://localhost:8765`** — địa chỉ này giúp Chrome/Edge cấp quyền **Micro** cho tính năng **Push-to-Talk (PTT)** giống TowerlineSim.
3. *(Dự phòng)* Bạn cũng có thể mở trực tiếp **`index.html`**, khi đó toàn bộ giao diện, sơ đồ AIP 2D, tháp KSKL 3D, CLI gõ lệnh và nút bấm đều hoạt động bình thường.

---

## 2. Cấu trúc dự án

```
vvts-towerlinesim/
├── index.html            # Giao diện trạm KSKL 3 cột + Landing + Sổ tay 4 tab + Import CSV/JSON
├── css/styles.css        # Theme Radar tối (TowerlineSim) & chế độ AIP Print sáng
├── js/
│   ├── vvts-data.js      # Dữ liệu VVTS, đồ thị nút/đường lăn, Dijkstra router, HS1–HS6, Notes 2
│   ├── audio.js          # Tổng hợp âm thanh VHF (PTT click, squelch, RIMCAS) & Web Speech API
│   ├── phraseology.js    # Bộ phân tích câu nói/lệnh ICAO (Anh & Việt) + Readback phi công
│   ├── tutorial.js       # HLV ảo dẫn dắt Ca hướng dẫn 10 bước chi tiết
│   ├── renderer-2d.js    # Bản đồ 2D AIP tương tác (Zoom/Pan, Glow ĐCHC, Hot Spots)
│   ├── renderer-3d.js    # Góc nhìn 3D từ Tháp KSKL TWR/ABN (Ngày/Hoàng hôn/Đêm)
│   └── sim-engine.js     # Động cơ mô phỏng, RIMCAS, Wake Turbulence, AI hỗ trợ tần số khác
├── start-server.ps1      # Script khởi chạy server (PowerShell)
└── start.bat             # Script khởi chạy server 1-click (Windows)
```

---

## 3. Quy trình thực hành 10 bước (Guided Session)

Chọn thẻ **“Hướng dẫn 10 bước (Guided)”** ngay khi mở trang để HLV ảo dẫn dắt từng bước:

1. **Đọc ATIS & Điểm nóng AIP:** Kiểm tra gió, đường băng hoạt động (`25R/25L`) và nhấp xem cảnh báo `HS 1–HS 6`.
2. **Chọn tàu bay & Thử PTT:** Chọn `HVN244` (A321 — bãi `75` Nhà ga `T3`, khu `GND 1`).
3. **Clearance Delivery:** Cấp huấn lệnh đường bay IFR (`Cleared to Hanoi via TANSON1A, climb 5000, squawk ...`).
4. **Ground 1 (`121.9 MHz`):** Cấp phép đẩy lùi & khởi động động cơ (`Pushback and start-up approved`).
5. **Ground 1 → Ground 2 (`121.8 MHz`):** Cấp lệnh lăn qua `V`, `S` ra điểm chờ `25L` (chú ý ranh giới tại `S5` và `HS 6/HS 5/HS 1/HS 2`).
6. **Tower (`118.7 MHz`):** Khi tàu tới vạch chờ, cấp lệnh `Line up and wait RWY 25L`.
7. **Tower (`118.7 MHz`):** Kiểm tra đường băng trống rồi cấp `Cleared for takeoff RWY 25L`.
8. **Tower Arrival:** Chọn `SIA186` (B789 — tàu nặng hạng `H`) tiếp cận ILS `25R`, cấp `Cleared to land RWY 25R`.
9. **Tower Runway Crossing:** Khi `SIA186` rời `25R` dừng chờ tại `P4`, kiểm tra `25L` trống và cấp `Cross Runway 25L`.
10. **Ground 2 & An toàn khu bay:** Dẫn `SIA186` về bãi `18` (`T2 VDGS`) và thực hành `Hold Position` / `Go Around`.

---

## 4. Tương tác & Phím tắt

- **Giữ phím `Space`** *(khi không đang gõ ô text)* hoặc **nhấn giữ nút PTT** để nói trực tiếp tiếng Anh chuẩn ICAO.
- **Gõ lệnh nhanh (CLI):** Hỗ trợ cả tiếng Anh và tiếng Việt, ví dụ: `HVN244 TAXI 25L`, `VJC120 TAXI S3`, `SIA186 CROSS 25L`, `HVN244 HOLD`, `SIA186 LAND`.
- **Chế độ `2D AIP Radar` / `3D Tháp KSKL`:** Kéo chuột để di chuyển/xoay 360°, cuộn chuột để phóng to/ống nhòm.
- **Chế độ `AIP Sáng`:** Đổi sang nền bản đồ giấy AIP để luyện đọc sơ đồ như tại Đài KSKL Tân Sơn Nhất.
- **Bộ lọc vị trí (`CLR / GND 1 / GND 2 / TWR`):** Khi chọn 1 vị trí riêng, AI sẽ tự điều hành các tần số còn lại để bạn tập trung chuyên sâu vào 1 nghiệp vụ.
- **Nút `+ Nạp bay`:** Dán dữ liệu chuyến bay thực tế theo định dạng CSV hoặc JSON (trích từ FlightRadar24 / lịch bay SGN).
