/* ============================================================================
   VVTS AIP Vietnam — Aerodrome Data, Waypoint Graph, Hot Spots & Flight Pool
   Single Source of Truth modeled from official VATM Aerodrome Chart - ICAO:
   2026-10-29-AIRAC (VVTS_ADC_V1) • ZERO S2 taxiway • 1920 x 940 world frame
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  // 0. World Frame & Tunable Curve Constants (adjust here for future AIRAC tweaks)
  const WORLD = {
    width: 1920,
    height: 940,
    scaleMPerPx: 2.63 // Calibrated from RWY 07L/25R 3050m ≈ 1160px & 07R/25L 3828m ≈ 1455px
  };

  // Increase retSteps / filletSteps for even smoother Bezier curves in 2D & 3D
  const CURVE_CFG = {
    retSteps: 14,
    filletSteps: 10
  };

  function sampleLine(p0, p1, n = 4) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      out.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
    }
    return out;
  }

  function sampleQuad(p0, cp, p2, n = CURVE_CFG.retSteps) {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const u = 1 - t;
      out.push([
        u * u * p0[0] + 2 * u * t * cp[0] + t * t * p2[0],
        u * u * p0[1] + 2 * u * t * cp[1] + t * t * p2[1]
      ]);
    }
    return out;
  }

  function chainPts(...segments) {
    const out = [];
    segments.forEach(seg => {
      seg.forEach((pt, idx) => {
        if (idx === 0 && out.length) {
          const prev = out[out.length - 1];
          if (Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 0.5) return;
        }
        out.push(pt);
      });
    });
    return out;
  }

  // 1. Official Frequencies & Airport Metadata (2026-10-29-AIRAC)
  const META = {
    icao: 'VVTS',
    iata: 'SGN',
    name: 'Ho Chi Minh / Tan Son Nhat Intl',
    airac: '2026-10-29-AIRAC',
    chart: 'AERODROME CHART - ICAO (VVTS_ADC_V1)',
    changeNote: 'CHANGE: STANDS 1H, 2H, 3H, 6H BEARING STRENGTH',
    elevFt: 33,
    apronElevM: 10,
    magVar: '1°W',
    arpCoords: { x: 1035, y: 272 },
    towerCoords: { x: 1135, y: 588, heightM: 48 }, // TWR/ABN between T1 & T2
    oldTowerCoords: { x: 1096, y: 596 },           // OLD TWR tucked cleanly on landside courtyard beside T1 (clear of all taxiways!)
    frequencies: {
      ATIS: { name: 'ATIS', mhz: '128.0', desc: 'Thông tin thời tiết & đường băng' },
      CLR:  { name: 'DELIVERY', mhz: '121.9', desc: 'Cấp huấn lệnh đường bay IFR (Clearance)' },
      GND1: { name: 'TSN GND 1', mhz: '121.9', sry: '121.975', emerg: '121.5', desc: 'Tây: T3, TWY S6–S10, V, Y1–Y8' },
      GND2: { name: 'TSN GND 2', mhz: '121.6', sry: '121.75', emerg: '121.5', desc: 'Đông: T1, T2, Cargo, VAECO, S1/S3–S5, P1–P4 (121.6 PRI / 121.75 SRY)' },
      TWR:  { name: 'TSN TWR', mhz: '118.7', desc: 'ĐCHC 07L/25R & 07R/25L + Cắt đường băng' },
      APP:  { name: 'HCMC APP', mhz: '120.5', desc: 'Tiếp cận HCM (sau cất cánh)' }
    }
  };

  // 2. Runways (2026-10-29-AIRAC, world 1920 x 940; West = Left, East = Right)
  const RUNWAYS = {
    '07L/25R': {
      id: '07L/25R',
      lengthM: 3050,
      totalPavedM: 3050,
      widthM: 45,
      surface: 'CEMENT CONCRETE',
      pcr: '1010/R/B/W/U',
      trueBrg: '069° / 249°',
      y: 148,
      xStart: 180,
      xEnd: 1340,
      dthrWestX: 180,
      thrEastX: 1340,
      swyW: 77,   // 203m
      swyE: 118,  // 310m
      cwy: 118,   // 310x150
      resaW: 34,  // 90x90
      resaE: 61,  // 160x90
      papiDeg: 3.03,
      elevW: 6.0,
      elevE: 10.0,
      notes: 'PCR 1010/R/B/W/U | INT TKOF RWY 25R - TWY P2 | Đóng nhánh Bắc P2 & N1 (dấu X đỏ)'
    },
    '07R/25L': {
      id: '07R/25L',
      lengthM: 3059,
      totalPavedM: 3828,
      dthrM: 769,
      widthM: 45,
      surface: 'CEMENT CONCRETE',
      pcr: '790/R/B/X/U',
      trueBrg: '069° / 249°',
      y: 272,
      xStart: 100,
      xEnd: 1555,
      dthrWestX: 392, // DTHR 07R (769m, ELEV 7.0M)
      thrEastX: 1555,
      swyW: 46,   // 120m
      swyE: 57,   // 150m
      cwy: 114,   // 300x150
      resaW: 34,  // 90x120
      resaE: 34,  // 90x120
      papiWestDeg: 3.02,
      papiEastDeg: 3.04,
      elevW: 5.5,
      elevE: 10.0,
      notes: 'PCR 790/R/B/X/U | DTHR 07R (769m, ELEV 7.0M) | INT TKOF 07R-S8 | INT TKOF 25L-S3 | Không có nhánh S2'
    }
  };

  // 3. Hot Spots (HS 1–HS 6) matching exact 2026-10-29-AIRAC VATM chart positions
  const HOT_SPOTS = [
    {
      id: 'HS 1',
      x: 956, y: 520, r: 21,
      title: 'HS 1 — Cổ chai sân đỗ T1 / Cargo (Y1 / Y2)',
      risk: 'Lưu lượng xe mặt đất và tàu bay kéo/đẩy giao cắt dày đặc tại cửa ngõ sân đỗ chéo T1 & Cargo.',
      rule: 'Giảm tốc ≤ 15 kt, tuân thủ điều phối của GND 2 (121.6 PRI).'
    },
    {
      id: 'HS 2',
      x: 1126, y: 404, r: 21,
      title: 'HS 2 — Nút giao S4 / V / Cửa ngõ T2 & TWR',
      risk: 'Khu vực kết nối sân đỗ Quốc tế T2 sát đài TWR/ABN với nhiều góc nhìn khuất.',
      rule: 'Xác nhận rõ đường lăn V/S4 và dừng chờ trước khi nhập luồng chính.'
    },
    {
      id: 'HS 3',
      x: 1345, y: 404, r: 21,
      title: 'HS 3 — Nút giao TWY V / S3 hướng VAECO',
      risk: 'Giao cắt giữa luồng tàu ra đầu 25L (S1/S3), tàu vào T2 và tàu bảo dưỡng đi/về VAECO.',
      rule: 'Không tự ý vượt nút giao khi có tàu đang đẩy lùi hoặc lăn cắt ngang trên V.'
    },
    {
      id: 'HS 4',
      x: 976, y: 416, r: 20,
      title: 'HS 4 — Khu vực OLD TWR / Đầu Đông T3 / S5–V',
      risk: 'Vị trí giao thoa giữa hai khu kiểm soát GND 1 (121.9) và GND 2 (121.6) gần đài cũ (OLD TWR).',
      rule: 'Kiểm tra kỹ tần số bàn giao trước khi tiến vào nút giao S5–V.'
    },
    {
      id: 'HS 5',
      x: 996, y: 336, r: 22,
      title: 'HS 5 — Giao cắt TWY S5 (45m) & TWY S (Nam ARP)',
      risk: 'Điểm nóng mật độ cao nhất ngay phía Nam ARP. Tàu từ T3, T1, T2 hội tụ lên/xuống 07R/25L.',
      rule: 'Xác nhận rõ điểm dừng chờ trên S5 trước vạch cắt S hoặc trước đường băng 07R/25L.'
    },
    {
      id: 'HS 6',
      x: 904, y: 404, r: 20,
      title: 'HS 6 — Giao cắt TWY S6 / TWY V (Góc Đông Bắc T3)',
      risk: 'Đoạn nối ngắn từ đường thoát nhanh S6 đổ ra trục V/V1 sát góc sân đỗ T3.',
      rule: 'Chỉ dẫn rõ hướng rẽ "via S6, V" hoặc "via V, S5" theo mã tàu Code C/E.'
    }
  ];

  // 4. Operational Notes (2026-10-29-AIRAC)
  const OPERATIONAL_NOTES = [
    { code: 'AIRAC', text: 'Theo bản đồ VATM AERODROME CHART - ICAO (2026-10-29-AIRAC): KHÔNG còn nhánh S2. Cập nhật PCR bến 1H/2H/3H (300/R/A/W/T) và 6H (370/R/B/W/T).' },
    { code: 'TWY WIDTH', text: 'S1: 95m | S5: 45m | V1: 38m | P1–P6, S, S3, S4, S6–S10, V: 23m | Y, Y6, Y8: 15m | Y1, Y2, Y3, Y4, Y7: 23m.' },
    { code: 'TWY PCR', text: 'P3, P4, S, V1: PCR 1010/R/B/W/U | P1, P2, P5, P6, S1, S3–S10, V: PCR 790/R/B/X/U | Y, Y1, Y3, Y6–Y8: PCR 990/R/B/W/U | Y2, Y4: PCR 670/R/B/X/U.' },
    { code: 'CLOSED', text: 'Nhánh N1 cực Đông RWY 25R và nhánh Bắc P2 đều ĐÓNG CỬA (ký hiệu X đỏ). Tuyệt đối không dẫn tàu bay đi qua.' },
    { code: 'INT TKOF', text: 'Điểm cất cánh giao cắt: RWY 25R tại TWY P2 | RWY 07R tại TWY S8 (sau DTHR 769m) | RWY 25L tại TWY S3.' },
    { code: 'NO S2', text: 'Toàn bộ lưu lượng giữa khu Đông (S1/T2/VAECO) và trung tâm đi qua đường lăn S song song tới S3/S4/S5.' },
    { code: 'COMM', text: 'GND 1: 121.9 PRI / 121.975 SRY / 121.5 EMERG | GND 2: 121.6 PRI / 121.75 SRY / 121.5 EMERG | TWR: 118.7 MHz.' },
    { code: 'T2 & VAECO', text: 'Bãi 9–22 (T2 Quốc tế) có VDGS. Bãi 1H, 2H, 3H (PCR 300/R/A/W/T) & 6H (PCR 370/R/B/W/T) thuộc VAECO APN.' }
  ];

  // 5. Complete Waypoint Graph (ZERO S2 / S_2 / H_S2 / R2_S2 / V_2 nodes!)
  const NODES = {
    // --- North Runway 07L / 25R (y = 148) ---
    R1_07L: { x: 206,  y: 148, rwy: '07L/25R' },
    R1_P6:  { x: 206,  y: 148, rwy: '07L/25R' },
    R1_P5:  { x: 495,  y: 148, rwy: '07L/25R' },
    R1_P4:  { x: 610,  y: 148, rwy: '07L/25R' },
    R1_MID: { x: 740,  y: 148, rwy: '07L/25R' },
    R1_P3:  { x: 870,  y: 148, rwy: '07L/25R' },
    R1_P2:  { x: 1162, y: 148, rwy: '07L/25R' }, // INT TKOF 25R - P2
    R1_P1:  { x: 1322, y: 148, rwy: '07L/25R' },
    R1_25R: { x: 1322, y: 148, rwy: '07L/25R' },

    // --- Inter-runway spine (y = 210) & curved exit waypoints ---
    P6_MID: { x: 132,  y: 210 },
    P4_W:   { x: 212,  y: 210 },
    P5_ARC: { x: 424,  y: 178 },
    P5_JCT: { x: 392,  y: 210 },
    P4_E:   { x: 510,  y: 210 },
    P3_W:   { x: 968,  y: 210 },
    P2_JCT: { x: 1092, y: 210 },
    P3_E:   { x: 1208, y: 210 },
    P1_MID: { x: 1268, y: 210 },

    // --- Inter-runway Hold Bars (y = 242, holding short of 07R/25L from North) ---
    HP_P6:  { x: 118,  y: 242, hold: '07R/25L', cross: true, label: 'P6', crossTarget: 'S_10', r2Node: 'R2_S10', angleDeg: 112, mandatory: '07R' },
    HP_P4W: { x: 212,  y: 242, hold: '07R/25L', cross: true, label: 'P4', crossTarget: 'S_9',  r2Node: 'R2_S9',  angleDeg: 90,  mandatory: '07R' },
    HP_P5:  { x: 392,  y: 242, hold: '07R/25L', cross: true, label: 'P5', crossTarget: 'S_8',  r2Node: 'R2_07R', angleDeg: 90,  mandatory: '07R-25L' },
    HP_P2:  { x: 1062, y: 242, hold: '07R/25L', cross: true, label: 'P2', crossTarget: 'S_5',  r2Node: 'R2_S5',  angleDeg: 132, mandatory: '25L-07R' },
    HP_P1:  { x: 1212, y: 242, hold: '07R/25L', cross: true, label: 'P1', crossTarget: 'S_4',  r2Node: 'R2_S4',  angleDeg: 124, mandatory: '25L' },
    HP_P3:  { x: 1270, y: 242, hold: '07R/25L', cross: true, label: 'P3', crossTarget: 'S_3',  r2Node: 'R2_S3',  angleDeg: 86,  mandatory: '25L' },

    // --- South Runway 07R / 25L (y = 272, NO S2! Dual S1 + 1E threshold entries) ---
    R2_S10: { x: 106,  y: 272, rwy: '07R/25L' },
    R2_S9:  { x: 212,  y: 272, rwy: '07R/25L' },
    R2_07R: { x: 392,  y: 272, rwy: '07R/25L' }, // DTHR 07R / INT TKOF 07R-S8
    R2_S7:  { x: 718,  y: 272, rwy: '07R/25L' },
    R2_S6:  { x: 790,  y: 272, rwy: '07R/25L' },
    R2_S5:  { x: 1035, y: 272, rwy: '07R/25L' }, // ARP
    R2_S4:  { x: 1162, y: 272, rwy: '07R/25L' },
    R2_S3:  { x: 1272, y: 272, rwy: '07R/25L' }, // INT TKOF 25L - S3
    R2_25L: { x: 1520, y: 272, rwy: '07R/25L' }, // S1 / 25L entry
    R2_1E:  { x: 1555, y: 272, rwy: '07R/25L' }, // 1E outer / 25L threshold entry

    // --- Runway Holding Points from South (y = 304, NO H_S2! S1 & 1E side-by-side 72px apart) ---
    H_S10:  { x: 106,  y: 304, hold: '07R/25L', label: 'S10', angleDeg: 90,  mandatory: '07R' },
    H_S9:   { x: 212,  y: 304, hold: '07R/25L', label: 'S9',  angleDeg: 90,  mandatory: '07R' },
    H_S8:   { x: 392,  y: 304, hold: '07R/25L', label: 'S8',  angleDeg: 90,  mandatory: '07R-25L' },
    H_S7:   { x: 678,  y: 304, hold: '07R/25L', label: 'S7',  angleDeg: 141, mandatory: '07R-25L' },
    H_S6:   { x: 832,  y: 304, hold: '07R/25L', label: 'S6',  angleDeg: 37,  mandatory: '07R-25L' },
    H_S5:   { x: 1016, y: 304, hold: '07R/25L', label: 'S5',  angleDeg: 121, mandatory: '25L-07R' },
    H_S4:   { x: 1142, y: 304, hold: '07R/25L', label: 'S4',  angleDeg: 122, mandatory: '25L-07R' },
    H_S3:   { x: 1308, y: 304, hold: '07R/25L', label: 'S3',  angleDeg: 41,  mandatory: '25L' },
    H_S1:   { x: 1540, y: 304, hold: '07R/25L', label: 'S1',  angleDeg: 90,  mandatory: '25L' },
    H_1E:   { x: 1612, y: 304, hold: '07R/25L', label: '1E',  angleDeg: 90,  mandatory: '25L' },

    // --- Main Parallel Taxiway S (y = 336, continuous S_10 -> S_1, NO S_2!) ---
    S_10:   { x: 106,  y: 336, gnd: 'GND1' },
    S_9:    { x: 212,  y: 336, gnd: 'GND1' },
    S_8:    { x: 392,  y: 336, gnd: 'GND1' },
    S_7W:   { x: 530,  y: 336, gnd: 'GND1' },
    S_7:    { x: 638,  y: 336, gnd: 'GND1' },
    S_6:    { x: 874,  y: 336, gnd: 'GND1' },
    S_5:    { x: 996,  y: 336, gnd: 'GND2' }, // GND 1 / GND 2 sector edge
    S_4:    { x: 1122, y: 336, gnd: 'GND2' },
    S_3:    { x: 1345, y: 336, gnd: 'GND2' },
    S_3T:   { x: 1405, y: 336, gnd: 'GND2' },
    S_2T:   { x: 1455, y: 336, gnd: 'GND2' },
    S_1T:   { x: 1495, y: 336, gnd: 'GND2' },
    S_1:    { x: 1540, y: 336, gnd: 'GND2' },

    // --- Secondary Parallel Taxiway V (sweeps diagonally NE into 1E beside S1!) ---
    V_10:   { x: 155,  y: 404, gnd: 'GND1' },
    V_9:    { x: 228,  y: 404, gnd: 'GND1' },
    V_8:    { x: 445,  y: 404, gnd: 'GND1' },
    V_7W:   { x: 545,  y: 404, gnd: 'GND1' },
    V_7:    { x: 638,  y: 404, gnd: 'GND1' },
    V_6:    { x: 912,  y: 404, gnd: 'GND1' },
    V_5:    { x: 976,  y: 404, gnd: 'GND2' },
    V_4:    { x: 1106, y: 404, gnd: 'GND2' },
    V_3:    { x: 1345, y: 404, gnd: 'GND2' },
    V_3T:   { x: 1365, y: 404, gnd: 'GND2' },
    V_2T:   { x: 1420, y: 400, gnd: 'GND2' },
    V_1T:   { x: 1470, y: 384, gnd: 'GND2' },
    V_E1:   { x: 1545, y: 362, gnd: 'GND2' },
    E1_TURN:{ x: 1612, y: 344, gnd: 'GND2' },

    // --- T3 Apron Taxilane Y (y = 466, GND 1) ---
    Y_T3W:  { x: 420,  y: 466, gnd: 'GND1' },
    Y_71:   { x: 470,  y: 466, gnd: 'GND1' },
    Y_73:   { x: 545,  y: 466, gnd: 'GND1' },
    Y_75:   { x: 620,  y: 466, gnd: 'GND1' },
    Y_77:   { x: 695,  y: 466, gnd: 'GND1' },
    Y_79:   { x: 770,  y: 466, gnd: 'GND1' },
    Y_81:   { x: 845,  y: 466, gnd: 'GND1' },

    // --- T3 Playable Stands (71..81, y = 526) ---
    '71':   { x: 470,  y: 526, gate: true, terminal: 'T3', gnd: 'GND1', code: 'C/E', noseDeg: 90 },
    '73':   { x: 545,  y: 526, gate: true, terminal: 'T3', gnd: 'GND1', code: 'C/E', noseDeg: 90 },
    '75':   { x: 620,  y: 526, gate: true, terminal: 'T3', gnd: 'GND1', code: 'C/E', noseDeg: 90 },
    '77':   { x: 695,  y: 526, gate: true, terminal: 'T3', gnd: 'GND1', code: 'C/E', noseDeg: 90 },
    '79':   { x: 770,  y: 526, gate: true, terminal: 'T3', gnd: 'GND1', code: 'C/E', noseDeg: 90 },
    '81':   { x: 845,  y: 526, gate: true, terminal: 'T3', gnd: 'GND1', code: 'C',   noseDeg: 90 },

    // --- T1 Diagonal Apron Taxilane (Y1/Y2, GND 2) ---
    T1_N:   { x: 976,  y: 466, gnd: 'GND2' },
    T1_A:   { x: 946,  y: 530, gnd: 'GND2' },
    T1_B:   { x: 916,  y: 594, gnd: 'GND2' },
    T1_C:   { x: 886,  y: 658, gnd: 'GND2' },
    T1_S:   { x: 856,  y: 720, gnd: 'GND2' },

    // --- T1 Playable Stands (25..37) ---
    '25':   { x: 1004, y: 516, gate: true, terminal: 'T1', gnd: 'GND2', code: 'C',   noseDeg: 25 },
    '29':   { x: 974,  y: 580, gate: true, terminal: 'T1', gnd: 'GND2', code: 'C',   noseDeg: 25 },
    '33':   { x: 944,  y: 644, gate: true, terminal: 'T1', gnd: 'GND2', code: 'C/E', noseDeg: 25 },
    '37':   { x: 914,  y: 708, gate: true, terminal: 'T1', gnd: 'GND2', code: 'C',   noseDeg: 25 },

    // --- Cargo Terminal Playable Stands (1, 3, 5) ---
    '1':    { x: 874,  y: 596, gate: true, terminal: 'CARGO', gnd: 'GND2', code: 'E',   noseDeg: -155 },
    '3':    { x: 844,  y: 660, gate: true, terminal: 'CARGO', gnd: 'GND2', code: 'E',   noseDeg: -155 },
    '5':    { x: 814,  y: 724, gate: true, terminal: 'CARGO', gnd: 'GND2', code: 'C/E', noseDeg: -155 },

    // --- T2 International Apron Taxilane (GND 2, VDGS — compact leaving gap before VAECO) ---
    T2_N:   { x: 1170, y: 456, gnd: 'GND2' },
    T2_A:   { x: 1190, y: 468, gnd: 'GND2' },
    T2_B:   { x: 1265, y: 468, gnd: 'GND2' },
    T2_C:   { x: 1340, y: 468, gnd: 'GND2' },
    T2_D:   { x: 1415, y: 468, gnd: 'GND2' },

    // --- T2 VDGS Contact Stands (12..20) ---
    '12':   { x: 1190, y: 528, gate: true, terminal: 'T2', gnd: 'GND2', code: 'E',   vdgs: true, noseDeg: 90 },
    '15':   { x: 1265, y: 528, gate: true, terminal: 'T2', gnd: 'GND2', code: 'C/E', vdgs: true, noseDeg: 90 },
    '18':   { x: 1340, y: 528, gate: true, terminal: 'T2', gnd: 'GND2', code: 'E',   vdgs: true, noseDeg: 90 },
    '20':   { x: 1415, y: 528, gate: true, terminal: 'T2', gnd: 'GND2', code: 'E',   vdgs: true, noseDeg: 90 },

    // --- Relocated VAECO Maintenance Taxilane & Stands (flush next to T2, straight pushback!) ---
    Y_1H:   { x: 1495, y: 448, gnd: 'GND2' },
    Y_2H:   { x: 1538, y: 448, gnd: 'GND2' },
    Y_3H:   { x: 1581, y: 448, gnd: 'GND2' },
    Y_6H:   { x: 1624, y: 448, gnd: 'GND2' },
    '1H':   { x: 1495, y: 508, gate: true, terminal: 'VAECO', gnd: 'GND2', code: 'C', pcr: '300/R/A/W/T', noseDeg: 90 },
    '2H':   { x: 1538, y: 508, gate: true, terminal: 'VAECO', gnd: 'GND2', code: 'C', pcr: '300/R/A/W/T', noseDeg: 90 },
    '3H':   { x: 1581, y: 508, gate: true, terminal: 'VAECO', gnd: 'GND2', code: 'C', pcr: '300/R/A/W/T', noseDeg: 90 },
    '6H':   { x: 1624, y: 508, gate: true, terminal: 'VAECO', gnd: 'GND2', code: 'C', pcr: '370/R/B/W/T', noseDeg: 90 }
  };

  // [nodeA, nodeB, taxiwayName] — ZERO S2 edges!
  const EDGES = [
    // North Runway 07L/25R
    ['R1_P6', 'R1_P5', '07L/25R'], ['R1_P5', 'R1_P4', '07L/25R'],
    ['R1_P4', 'R1_MID', '07L/25R'], ['R1_MID', 'R1_P3', '07L/25R'],
    ['R1_P3', 'R1_P2', '07L/25R'], ['R1_P2', 'R1_P1', '07L/25R'],

    // Inter-runway P network (2026-10-29-AIRAC)
    ['R1_P6', 'P6_MID', 'P6'], ['P6_MID', 'HP_P6', 'P6'], ['HP_P6', 'R2_S10', 'P6'],
    ['P6_MID', 'P4_W', 'P4'], ['P4_W', 'P5_JCT', 'P4'], ['P5_JCT', 'P4_E', 'P4'], ['P4_E', 'R1_P4', 'P4'],
    ['P4_W', 'HP_P4W', 'P4'], ['HP_P4W', 'R2_S9', 'P4'],
    ['R1_P5', 'P5_ARC', 'P5'], ['P5_ARC', 'P5_JCT', 'P5'], ['P5_JCT', 'HP_P5', 'P5'], ['HP_P5', 'R2_07R', 'P5'],
    ['R1_P3', 'P3_W', 'P3'], ['P3_W', 'P2_JCT', 'P3'], ['P2_JCT', 'P3_E', 'P3'], ['P3_E', 'P1_MID', 'P3'], ['P3_E', 'R1_P1', 'P3'],
    ['R1_P2', 'P2_JCT', 'P2'], ['P2_JCT', 'HP_P2', 'P2'], ['HP_P2', 'R2_S5', 'P2'],
    ['R1_P1', 'P1_MID', 'P1'], ['P1_MID', 'HP_P1', 'P1'], ['HP_P1', 'R2_S4', 'P1'],
    ['P1_MID', 'HP_P3', 'P3'], ['HP_P3', 'R2_S3', 'P3'],

    // South Runway 07R/25L (dual S1 + 1E threshold entries)
    ['R2_S10', 'R2_S9', '07R/25L'], ['R2_S9', 'R2_07R', '07R/25L'], ['R2_07R', 'R2_S7', '07R/25L'],
    ['R2_S7', 'R2_S6', '07R/25L'], ['R2_S6', 'R2_S5', '07R/25L'], ['R2_S5', 'R2_S4', '07R/25L'],
    ['R2_S4', 'R2_S3', '07R/25L'], ['R2_S3', 'R2_25L', '07R/25L'], ['R2_25L', 'R2_1E', '07R/25L'],

    // Runway-to-S Connectors S10, S9, S8, S7, S6, S5, S4, S3, S1 & 1E
    ['R2_S10', 'H_S10', 'S10'], ['H_S10', 'S_10', 'S10'],
    ['R2_S9',  'H_S9',  'S9'],  ['H_S9',  'S_9',  'S9'],
    ['R2_07R', 'H_S8',  'S8'],  ['H_S8',  'S_8',  'S8'],
    ['R2_S7',  'H_S7',  'S7'],  ['H_S7',  'S_7',  'S7'],
    ['R2_S6',  'H_S6',  'S6'],  ['H_S6',  'S_6',  'S6'],
    ['R2_S5',  'H_S5',  'S5'],  ['H_S5',  'S_5',  'S5'],
    ['R2_S4',  'H_S4',  'S4'],  ['H_S4',  'S_4',  'S4'],
    ['R2_S3',  'H_S3',  'S3'],  ['H_S3',  'S_3',  'S3'],
    ['R2_25L', 'H_S1',  'S1'],  ['H_S1',  'S_1',  'S1'],
    ['R2_1E',  'H_1E',  '1E'],  ['H_1E',  'E1_TURN', '1E'],

    // Parallel TWY S (Full length, S_3 -> S_3T -> S_2T -> S_1T -> S_1)
    ['S_10', 'S_9', 'S'], ['S_9', 'S_8', 'S'], ['S_8', 'S_7W', 'S'], ['S_7W', 'S_7', 'S'],
    ['S_7', 'S_6', 'S'], ['S_6', 'S_5', 'S'], ['S_5', 'S_4', 'S'], ['S_4', 'S_3', 'S'],
    ['S_3', 'S_3T', 'S'], ['S_3T', 'S_2T', 'S'], ['S_2T', 'S_1T', 'S'], ['S_1T', 'S_1', 'S'],

    // Connectors S <-> V (including curved oval 3T, 2T, 1T & S1 inner merge!)
    ['S_10', 'V_10', 'S10'], ['S_9', 'V_9', 'S9'], ['S_8', 'V_8', 'S8'],
    ['S_7W', 'V_7W', 'Y7'], ['S_7', 'V_7', 'S7'], ['S_6', 'V_6', 'S6'],
    ['S_5', 'V_5', 'S5'], ['S_4', 'V_4', 'S4'], ['S_3', 'V_3', 'S3'],
    ['S_3T', 'V_3T', '3T'], ['S_2T', 'V_2T', '2T'], ['S_1T', 'V_1T', '1T'],
    ['S_1', 'V_E1', 'S1'],

    // Parallel TWY V & V1 sweeping NE into outer 1E bypass
    ['V_10', 'V_9', 'V'], ['V_9', 'V_8', 'V'], ['V_8', 'V_7W', 'V'], ['V_7W', 'V_7', 'V'],
    ['V_7', 'V_6', 'V1'], ['V_6', 'V_5', 'V'], ['V_5', 'V_4', 'V'], ['V_4', 'V_3', 'V'],
    ['V_3', 'V_3T', 'V'], ['V_3T', 'V_2T', 'V'], ['V_2T', 'V_1T', 'V'], ['V_1T', 'V_E1', 'V'],
    ['V_E1', 'E1_TURN', '1E'],

    // T3 Apron Taxilane Y, Y3–Y8
    ['V_8', 'Y_T3W', 'Y8'], ['Y_T3W', 'Y_71', 'Y'], ['Y_71', 'Y_73', 'Y'], ['Y_73', 'Y_75', 'Y'],
    ['Y_75', 'Y_77', 'Y'], ['Y_77', 'Y_79', 'Y'], ['Y_79', 'Y_81', 'Y'],
    ['Y_73', 'V_7W', 'Y6'], ['Y_75', 'V_7', 'Y5'], ['Y_79', 'V_6', 'Y4'], ['Y_81', 'V_5', 'Y3'],
    ['Y_71', '71', 'Y'], ['Y_73', '73', 'Y'], ['Y_75', '75', 'Y'],
    ['Y_77', '77', 'Y'], ['Y_79', '79', 'Y'], ['Y_81', '81', 'Y'],

    // T1 & Cargo Diagonal Apron (Y1 / Y2)
    ['V_5', 'T1_N', 'Y2'], ['V_4', 'T1_N', 'Y1'], ['Y_81', 'T1_N', 'Y'],
    ['T1_N', 'T1_A', 'Y1'], ['T1_A', 'T1_B', 'Y1'], ['T1_B', 'T1_C', 'Y1'], ['T1_C', 'T1_S', 'Y1'],
    ['T1_A', '25', 'Y1'], ['T1_B', '29', 'Y1'], ['T1_C', '33', 'Y1'], ['T1_S', '37', 'Y1'],
    ['T1_A', '1', 'Y1'], ['T1_B', '3', 'Y1'], ['T1_C', '5', 'Y1'],

    // T2 International Apron (non-crossing vertical exits to V)
    ['V_4', 'T2_N', 'Y'], ['V_3', 'T2_N', 'S3'], ['T2_N', 'T2_A', 'Y'],
    ['T2_A', 'T2_B', 'Y'], ['T2_B', 'T2_C', 'Y'], ['T2_C', 'T2_D', 'Y'],
    ['V_3', 'T2_C', 'Y2'], ['V_2T', 'T2_D', 'Y2'],
    ['T2_A', '12', 'Y'], ['T2_B', '15', 'Y'], ['T2_C', '18', 'Y'], ['T2_D', '20', 'Y'],

    // Relocated VAECO Maintenance Apron (flush east of T2, 3 clean parallel links to V / 1E)
    ['T2_D', 'Y_1H', 'Y'], ['Y_1H', 'Y_2H', 'Y'], ['Y_2H', 'Y_3H', 'Y'], ['Y_3H', 'Y_6H', 'Y'],
    ['Y_1H', 'V_1T', 'Y2'], ['Y_2H', 'V_E1', 'Y2'], ['Y_6H', 'E1_TURN', 'Y2'],
    ['Y_1H', '1H', 'Y'], ['Y_2H', '2H', 'Y'], ['Y_3H', '3H', 'Y'], ['Y_6H', '6H', 'Y']
  ];

  // 6. Single Source of Truth Taxiway Ribbons (consumed identically by 2D & 3D!)
  // Widths proportional to official VATM table: S1=95m, S5=45m, V1=38m, P/S/V=23m, Y=15m
  const TAXIWAY_RIBBONS = [
    // Main Parallel Spines
    { id: 'TWY_S',     twy: 'S',  widthPx: 22, ilsExit: false, mainLine: true,  pts: sampleLine([106, 336], [1495, 336], 16) },
    { id: 'TWY_V',     twy: 'V',  widthPx: 15, ilsExit: false, mainLine: true,  pts: sampleLine([155, 404], [1365, 404], 14) },
    { id: 'TWY_V1',    twy: 'V1', widthPx: 19, ilsExit: false, mainLine: true,  pts: sampleLine([638, 404], [912, 404], 6) },
    { id: 'P4_SPINE',  twy: 'P4', widthPx: 13, ilsExit: false, mainLine: true,  pts: sampleLine([132, 210], [510, 210], 8) },
    { id: 'P3_SPINE',  twy: 'P3', widthPx: 13, ilsExit: false, mainLine: true,  pts: sampleLine([968, 210], [1268, 210], 8) },

    // North Inter-Runway Curved RETs & Connectors (07L/25R <-> 07R/25L, ILS Exit/Entry)
    { id: 'P6_ARC',    twy: 'P6', widthPx: 13, ilsExit: true,  mainLine: false, pts: chainPts(sampleQuad([206, 148], [142, 174], [132, 210]), sampleLine([132, 210], [106, 272], 4)) },
    { id: 'P4_W_DROP', twy: 'P4', widthPx: 12, ilsExit: true,  mainLine: false, pts: sampleLine([212, 210], [212, 272], 4) },
    { id: 'P5_RET',    twy: 'P5', widthPx: 13, ilsExit: true,  mainLine: false, pts: chainPts(sampleQuad([495, 148], [404, 176], [392, 210]), sampleLine([392, 210], [392, 272], 4)) },
    { id: 'P4_RET',    twy: 'P4', widthPx: 13, ilsExit: true,  mainLine: false, pts: sampleQuad([510, 210], [560, 210], [610, 148]) },
    { id: 'P3_RET',    twy: 'P3', widthPx: 13, ilsExit: true,  mainLine: false, pts: sampleQuad([870, 148], [918, 210], [968, 210]) },
    { id: 'P3_E_ARC',  twy: 'P3', widthPx: 13, ilsExit: true,  mainLine: false, pts: sampleQuad([1208, 210], [1272, 210], [1322, 148]) },
    { id: 'P2_CROSS',  twy: 'P2', widthPx: 13, ilsExit: true,  mainLine: false, pts: chainPts(sampleLine([1162, 148], [1092, 210], 4), sampleLine([1092, 210], [1035, 272], 4)) },
    { id: 'P1_CROSS',  twy: 'P1', widthPx: 13, ilsExit: true,  mainLine: false, pts: chainPts(sampleLine([1322, 148], [1268, 210], 4), sampleLine([1268, 210], [1162, 272], 4)) },
    { id: 'P1_S3',     twy: 'P3', widthPx: 12, ilsExit: true,  mainLine: false, pts: sampleLine([1268, 210], [1272, 272], 4) },

    // South Runway Entries & Rapid Exit Taxiways (07R/25L <-> S <-> V — NO S2!)
    { id: 'S10_MAIN',  twy: 'S10', widthPx: 12, ilsExit: true,  mainLine: false, pts: sampleLine([106, 272], [106, 336], 4) },
    { id: 'S10_LOOP',  twy: 'S10', widthPx: 12, ilsExit: false, mainLine: false, pts: sampleQuad([106, 336], [92, 404], [155, 404], CURVE_CFG.filletSteps) },
    { id: 'S9_MAIN',   twy: 'S9',  widthPx: 12, ilsExit: true,  mainLine: false, pts: sampleLine([212, 272], [212, 336], 4) },
    { id: 'S9_FIL_E',  twy: 'S9',  widthPx: 11, ilsExit: false, mainLine: false, pts: sampleQuad([212, 314], [216, 336], [242, 336], 6) },
    { id: 'S9_SOUTH',  twy: 'S9',  widthPx: 12, ilsExit: false, mainLine: false, pts: sampleQuad([212, 336], [214, 392], [228, 404], 6) },
    { id: 'S8_MAIN',   twy: 'S8',  widthPx: 13, ilsExit: true,  mainLine: false, pts: sampleLine([392, 272], [392, 336], 4) },
    { id: 'S8_FIL_W',  twy: 'S8',  widthPx: 11, ilsExit: false, mainLine: false, pts: sampleQuad([392, 304], [386, 336], [358, 336], 6) },
    { id: 'S8_FIL_E',  twy: 'S8',  widthPx: 11, ilsExit: false, mainLine: false, pts: sampleQuad([392, 304], [398, 336], [428, 336], 6) },
    { id: 'S8_SOUTH',  twy: 'S8',  widthPx: 12, ilsExit: false, mainLine: false, pts: sampleQuad([392, 336], [406, 396], [445, 404], CURVE_CFG.filletSteps) },
    { id: 'S7_RET',    twy: 'S7',  widthPx: 13, ilsExit: true,  mainLine: false, pts: sampleQuad([718, 272], [678, 304], [638, 336]) },
    { id: 'S7_SOUTH',  twy: 'S7',  widthPx: 12, ilsExit: false, mainLine: false, pts: sampleLine([638, 336], [638, 404], 4) },
    { id: 'S7W_OVAL',  twy: 'Y7',  widthPx: 12, ilsExit: false, mainLine: false, pts: sampleQuad([530, 336], [536, 396], [545, 404], CURVE_CFG.filletSteps) },
    { id: 'S6_RET',    twy: 'S6',  widthPx: 13, ilsExit: true,  mainLine: false, pts: sampleQuad([790, 272], [832, 304], [874, 336]) },
    { id: 'S6_SOUTH',  twy: 'S6',  widthPx: 12, ilsExit: false, mainLine: false, pts: sampleQuad([874, 336], [892, 374], [912, 404], CURVE_CFG.filletSteps) },
    { id: 'S5_MAIN',   twy: 'S5',  widthPx: 20, ilsExit: true,  mainLine: false, pts: chainPts(sampleLine([1035, 272], [996, 336], 4), sampleLine([996, 336], [976, 404], 4)) },
    { id: 'S4_MAIN',   twy: 'S4',  widthPx: 13, ilsExit: true,  mainLine: false, pts: chainPts(sampleLine([1162, 272], [1122, 336], 4), sampleLine([1122, 336], [1106, 404], 4)) },
    { id: 'S3_RET',    twy: 'S3',  widthPx: 13, ilsExit: true,  mainLine: false, pts: sampleQuad([1272, 272], [1308, 304], [1345, 336]) },
    { id: 'S3_SOUTH',  twy: 'S3',  widthPx: 12, ilsExit: false, mainLine: false, pts: sampleLine([1345, 336], [1345, 404], 4) },
    { id: 'S1_CURVE',  twy: 'S1', widthPx: 22, ilsExit: true,  mainLine: false, pts: chainPts(sampleQuad([1495, 336], [1540, 336], [1540, 304], 10), sampleQuad([1540, 304], [1540, 282], [1520, 272], 10)) },
    { id: 'V_TO_S1',   twy: 'S1', widthPx: 14, ilsExit: false, mainLine: false, pts: sampleQuad([1545, 362], [1542, 342], [1529, 328], 6) },
    { id: 'TWY_V_EAST',twy: 'V',  widthPx: 15, ilsExit: false, mainLine: true,  pts: chainPts(sampleQuad([1365, 404], [1395, 404], [1420, 400], 6), sampleQuad([1420, 400], [1448, 394], [1470, 384], 6), sampleLine([1470, 384], [1545, 362], 6), sampleQuad([1545, 362], [1588, 352], [1612, 344], 6)) },
    { id: 'E1_CURVE',  twy: '1E', widthPx: 16, ilsExit: true,  mainLine: false, pts: chainPts(sampleLine([1612, 344], [1612, 304], 4), sampleQuad([1612, 304], [1612, 278], [1555, 272], 10)) },
    { id: 'TXL_3T',    twy: '3T', widthPx: 11, ilsExit: false, mainLine: false, pts: sampleQuad([1365, 404], [1378, 362], [1405, 336], 8) },
    { id: 'TXL_2T',    twy: '2T', widthPx: 11, ilsExit: false, mainLine: false, pts: sampleQuad([1420, 400], [1434, 364], [1455, 336], 8) },
    { id: 'TXL_1T',    twy: '1T', widthPx: 11, ilsExit: false, mainLine: false, pts: sampleQuad([1470, 384], [1482, 358], [1495, 336], 8) }
  ];

  // Auto-append Apron Taxilanes (Y, Y1–Y8, T2, VAECO) directly from EDGES so 2D/3D stay 100% synced!
  const APRON_TWYS = new Set(['Y', 'Y1', 'Y2', 'Y3', 'Y4', 'Y5', 'Y6', 'Y7', 'Y8']);
  EDGES.forEach(([a, b, twy]) => {
    const isApronS3 = (a === 'V_3' && b === 'T2_N');
    const isSkipY7 = (a === 'S_7W' && b === 'V_7W');
    if (isSkipY7) return; // already drawn as curved oval fillet S7W_OVAL
    if (!APRON_TWYS.has(twy) && !isApronS3) return;
    const na = NODES[a], nb = NODES[b];
    if (!na || !nb) return;
    const w = (twy === 'Y1' || twy === 'Y2' || twy === 'Y3' || twy === 'Y4' || twy === 'Y7') ? 11 : 9;
    TAXIWAY_RIBBONS.push({
      id: `AP_${a}_${b}`,
      twy,
      widthPx: w,
      ilsExit: false,
      mainLine: false,
      conditional: true,
      pts: sampleLine([na.x, na.y], [nb.x, nb.y], 2)
    });
  });

  // 7. Closed Taxiway Stubs (2026-10-29-AIRAC: P2-north & N1 U/S east of 25R)
  const CLOSED_TWYS = [
    { id: 'P2_N_CLOSED', from: [1162, 148], to: [1180, 114], label: 'CLOSED', xPos: [1174, 124] },
    { id: 'N1_US',       from: [1322, 148], to: [1342, 112], label: 'N1 U/S', xPos: [1335, 124] }
  ];

  // 8. Landing Rollout Exit Config (exitPath sampled identically to TAXIWAY_RIBBONS yellow centerlines!)
  const EXIT_CONFIG = {
    '25': {
      heavy:  {
        exitX: 206, hpNode: 'HP_P6', label: 'P6', crossS: 'S_10', viaNodes: ['P6_MID', 'HP_P6'],
        exitPath: chainPts(sampleQuad([206, 148], [142, 174], [132, 210]), sampleLine([132, 210], [118, 242], 4))
      },
      normal: {
        exitX: 495, hpNode: 'HP_P5', label: 'P5', crossS: 'S_8',  viaNodes: ['P5_ARC', 'P5_JCT', 'HP_P5'],
        exitPath: chainPts(sampleQuad([495, 148], [404, 176], [392, 210]), sampleLine([392, 210], [392, 242], 4))
      }
    },
    '07': {
      heavy:  {
        exitX: 1162, hpNode: 'HP_P2', label: 'P2',    crossS: 'S_5', viaNodes: ['P2_JCT', 'HP_P2'],
        exitPath: chainPts(sampleLine([1162, 148], [1092, 210], 4), sampleLine([1092, 210], [1062, 242], 4))
      },
      normal: {
        exitX: 870,  hpNode: 'HP_P2', label: 'P3/P2', crossS: 'S_5', viaNodes: ['P3_W', 'P2_JCT', 'HP_P2'],
        exitPath: chainPts(sampleQuad([870, 148], [918, 210], [968, 210]), sampleLine([968, 210], [1092, 210], 4), sampleLine([1092, 210], [1062, 242], 4))
      }
    }
  };

  // Build adjacency list once for fast Dijkstra routing
  const ADJ = {};
  EDGES.forEach(([a, b, twy]) => {
    const na = NODES[a], nb = NODES[b];
    if (!na || !nb) return;
    const dist = Math.hypot(nb.x - na.x, nb.y - na.y);
    (ADJ[a] = ADJ[a] || []).push({ to: b, twy, dist });
    (ADJ[b] = ADJ[b] || []).push({ to: a, twy, dist });
  });

  // Dijkstra Path Router — returns { nodes, taxiways, distance }
  function findRoute(startId, endId, options = {}) {
    if (!NODES[startId] || !NODES[endId]) return { nodes: [], taxiways: [], distance: Infinity };
    if (startId === endId) return { nodes: [startId], taxiways: [], distance: 0 };

    const allowRunway = !!options.allowRunway;
    const distMap = { [startId]: 0 };
    const prev = {};
    const visited = new Set();
    const queue = [{ id: startId, d: 0 }];

    while (queue.length > 0) {
      queue.sort((a, b) => a.d - b.d);
      const curr = queue.shift();
      if (visited.has(curr.id)) continue;
      visited.add(curr.id);
      if (curr.id === endId) break;

      const neighbors = ADJ[curr.id] || [];
      for (const edge of neighbors) {
        if (visited.has(edge.to)) continue;
        const isRwyEdge = edge.twy === '07L/25R' || edge.twy === '07R/25L';
        if (isRwyEdge && !allowRunway) continue;
        let penalty = 0;
        const preferInboundV = !!options.preferInboundV;
        const preferOutboundS = !!options.preferOutboundS;
        if (preferInboundV && edge.twy === 'S') penalty += 260;   // Inbound arrivals prefer TWY V
        if (preferOutboundS && edge.twy === 'V') penalty += 220;  // Outbound departures prefer TWY S
        if (edge.twy === 'Y' && curr.id !== startId && edge.to !== endId && !NODES[edge.to].gate) {
          penalty += 60;
        }
        if (NODES[edge.to].gate && edge.to !== endId) penalty += 10000;
        if ((NODES[edge.to].hold || NODES[edge.to].rwy) && edge.to !== endId && !allowRunway) {
          penalty += 5000;
        }
        const nd = curr.d + edge.dist + penalty;
        if (distMap[edge.to] === undefined || nd < distMap[edge.to]) {
          distMap[edge.to] = nd;
          prev[edge.to] = { id: curr.id, twy: edge.twy };
          queue.push({ id: edge.to, d: nd });
        }
      }
    }

    if (distMap[endId] === undefined) {
      return { nodes: [], taxiways: [], distance: Infinity };
    }

    const nodes = [];
    const rawTwys = [];
    let p = endId;
    while (p) {
      nodes.unshift(p);
      if (prev[p]) {
        rawTwys.unshift(prev[p].twy);
        p = prev[p].id;
      } else {
        p = null;
      }
    }

    const taxiways = [];
    rawTwys.forEach(t => {
      if (t !== '07L/25R' && t !== '07R/25L' && taxiways[taxiways.length - 1] !== t) {
        taxiways.push(t);
      }
    });

    return { nodes, taxiways, distance: Math.round(distMap[endId]) };
  }

  function findNearestNode(x, y, predicate) {
    let bestId = null, bestD = Infinity;
    for (const [id, n] of Object.entries(NODES)) {
      if (predicate && !predicate(id, n)) continue;
      const d = Math.hypot(n.x - x, n.y - y);
      if (d < bestD) { bestD = d; bestId = id; }
    }
    return bestId;
  }

  function getStandPushbackNode(standId) {
    const edges = ADJ[standId] || [];
    return edges.length ? edges[0].to : null;
  }

  function getGndSectorForPos(x, y) {
    // 2026-10-29-AIRAC divides GND 1 (West: T3, S6–S10, V west) & GND 2 (East: S5–S1, T1, T2, Cargo, VAECO)
    return x < 960 ? 'GND1' : 'GND2';
  }

  // 9. Real Airlines, Telephony, Aircraft, SIDs & STARs at VVTS (69 airlines: 7 DOM, 48 INTL, 14 CARGO)
  const AIRLINES = {
    // --- Domestic / Vietnamese Carriers (7) ---
    HVN: { name: 'Vietnam Airlines', telephony: 'Vietnam', cat: 'DOM', ac: ['A321', 'A359', 'B789', 'B78X'] },
    VJC: { name: 'Vietjet Air', telephony: 'Vietjet', cat: 'DOM', ac: ['A321', 'A320', 'A333', 'A339'] },
    BAV: { name: 'Bamboo Airways', telephony: 'Bamboo', cat: 'DOM', ac: ['A320', 'A321'] },
    VAG: { name: 'Vietravel Airlines', telephony: 'Vietravel', cat: 'DOM', ac: ['A321', 'A320'] },
    PIC: { name: 'Pacific Airlines', telephony: 'Pacific', cat: 'DOM', ac: ['A320', 'A321'] },
    VSV: { name: 'VASCO', telephony: 'Vasco Air', cat: 'DOM', ac: ['AT72'] },
    SPA: { name: 'Sun PhuQuoc Airways', telephony: 'Sun PhuQuoc', cat: 'DOM', ac: ['A321', 'A320', 'A333'] },

    // --- International: Southeast Asia (16) ---
    SIA: { name: 'Singapore Airlines', telephony: 'Singapore', cat: 'INTL', ac: ['B78X', 'B789', 'A359', 'B738'] },
    TGW: { name: 'Scoot', telephony: 'Scooter', cat: 'INTL', ac: ['A320', 'A321', 'B788', 'B789'] },
    THA: { name: 'Thai Airways', telephony: 'Thai', cat: 'INTL', ac: ['A320', 'B788', 'B77W'] },
    TVJ: { name: 'Thai Vietjet Air', telephony: 'Thaiviet Jet', cat: 'INTL', ac: ['A320', 'A321'] },
    AIQ: { name: 'Thai AirAsia', telephony: 'Thai Asia', cat: 'INTL', ac: ['A320', 'A321'] },
    BKP: { name: 'Bangkok Airways', telephony: 'Bangkok Air', cat: 'INTL', ac: ['A320', 'AT72'] },
    AXM: { name: 'AirAsia', telephony: 'Red Cap', cat: 'INTL', ac: ['A320', 'A321'] },
    MAS: { name: 'Malaysia Airlines', telephony: 'Malaysian', cat: 'INTL', ac: ['B738', 'A333', 'A339'] },
    MXD: { name: 'Batik Air Malaysia', telephony: 'Malindo', cat: 'INTL', ac: ['B738'] },
    GIA: { name: 'Garuda Indonesia', telephony: 'Indonesia', cat: 'INTL', ac: ['A333', 'A339', 'B738'] },
    CEB: { name: 'Cebu Pacific', telephony: 'Cebu', cat: 'INTL', ac: ['A321', 'A320', 'A339'] },
    PAL: { name: 'Philippine Airlines', telephony: 'Philippine', cat: 'INTL', ac: ['A321', 'A333'] },
    APG: { name: 'Philippines AirAsia', telephony: 'Cool Red', cat: 'INTL', ac: ['A320'] },
    RBA: { name: 'Royal Brunei Airlines', telephony: 'Brunei', cat: 'INTL', ac: ['A320'] },
    KHV: { name: 'Air Cambodia', telephony: 'Cambodia Air', cat: 'INTL', ac: ['A320', 'A321', 'AT72'] },
    LAO: { name: 'Lao Airlines', telephony: 'Lao', cat: 'INTL', ac: ['A320'] },

    // --- International: East Asia (23) ---
    CPA: { name: 'Cathay Pacific', telephony: 'Cathay', cat: 'INTL', ac: ['A333', 'A359', 'B77W'] },
    GBA: { name: 'Greater Bay Airlines', telephony: 'Greater Bay', cat: 'INTL', ac: ['B738'] },
    EVA: { name: 'EVA Air', telephony: 'Eva', cat: 'INTL', ac: ['B77W', 'B789', 'B78X', 'A321'] },
    CAL: { name: 'China Airlines', telephony: 'Dynasty', cat: 'INTL', ac: ['A359', 'B77W', 'A333'] },
    SJX: { name: 'Starlux Airlines', telephony: 'Starwalker', cat: 'INTL', ac: ['A321', 'A339', 'A359'] },
    KAL: { name: 'Korean Air', telephony: 'Korean Air', cat: 'INTL', ac: ['B77W', 'A333', 'B789', 'B78X'] },
    AAR: { name: 'Asiana Airlines', telephony: 'Asiana', cat: 'INTL', ac: ['A359', 'A333', 'B77W'] },
    TWB: { name: 'T\'way Air', telephony: 'Tee Way', cat: 'INTL', ac: ['B738', 'A333'] },
    JJA: { name: 'Jeju Air', telephony: 'Jeju Air', cat: 'INTL', ac: ['B738'] },
    JNA: { name: 'Jin Air', telephony: 'Jin Air', cat: 'INTL', ac: ['B738'] },
    ABL: { name: 'Air Busan', telephony: 'Air Busan', cat: 'INTL', ac: ['A321', 'A320'] },
    ANA: { name: 'All Nippon Airways', telephony: 'All Nippon', cat: 'INTL', ac: ['B788', 'B789', 'B78X'] },
    JAL: { name: 'Japan Airlines', telephony: 'Japan Air', cat: 'INTL', ac: ['B788', 'B789', 'B763'] },
    TZP: { name: 'ZIPAIR Tokyo', telephony: 'Zippy', cat: 'INTL', ac: ['B788'] },
    CSN: { name: 'China Southern', telephony: 'China Southern', cat: 'INTL', ac: ['A321', 'B789', 'A333'] },
    CES: { name: 'China Eastern', telephony: 'China Eastern', cat: 'INTL', ac: ['A320', 'A333', 'B789'] },
    CCA: { name: 'Air China', telephony: 'Air China', cat: 'INTL', ac: ['A321', 'A333', 'B738'] },
    CXA: { name: 'XiamenAir', telephony: 'Xiamen Air', cat: 'INTL', ac: ['B738', 'B788'] },
    CSZ: { name: 'Shenzhen Airlines', telephony: 'Shenzhen Air', cat: 'INTL', ac: ['A320', 'B738'] },
    CDG: { name: 'Shandong Airlines', telephony: 'Shandong', cat: 'INTL', ac: ['B738'] },
    CQH: { name: 'Spring Airlines', telephony: 'Air Spring', cat: 'INTL', ac: ['A320', 'A321'] },
    CSC: { name: 'Sichuan Airlines', telephony: 'Si Chuan', cat: 'INTL', ac: ['A320', 'A321', 'A333'] },
    DKH: { name: 'Juneyao Airlines', telephony: 'Air Juneyao', cat: 'INTL', ac: ['A320', 'A321'] },

    // --- International: South Asia, Middle East, Oceania & Europe (9) ---
    IGO: { name: 'IndiGo', telephony: 'Ifly', cat: 'INTL', ac: ['A320', 'A321'] },
    AIC: { name: 'Air India', telephony: 'Air India', cat: 'INTL', ac: ['A320', 'A321', 'B788'] },
    UAE: { name: 'Emirates', telephony: 'Emirates', cat: 'INTL', ac: ['B77W'] },
    QTR: { name: 'Qatar Airways', telephony: 'Qatari', cat: 'INTL', ac: ['B77W', 'B788', 'A359'] },
    ETD: { name: 'Etihad Airways', telephony: 'Etihad', cat: 'INTL', ac: ['B789', 'B78X', 'B77W'] },
    THY: { name: 'Turkish Airlines', telephony: 'Turkish', cat: 'INTL', ac: ['A359', 'B789'] },
    AFR: { name: 'Air France', telephony: 'Air France', cat: 'INTL', ac: ['A359', 'B77W'] },
    QFA: { name: 'Qantas', telephony: 'Qantas', cat: 'INTL', ac: ['A333', 'B789'] },
    JST: { name: 'Jetstar Airways', telephony: 'Jetstar', cat: 'INTL', ac: ['B788', 'A321'] },

    // --- Dedicated Cargo & Freighter Carriers (14) ---
    FDX: { name: 'FedEx Express', telephony: 'FedEx', cat: 'CARGO', ac: ['B77F', 'B76F'] },
    UPS: { name: 'UPS Airlines', telephony: 'UPS', cat: 'CARGO', ac: ['B76F', 'B748'] },
    CLX: { name: 'Cargolux', telephony: 'Cargolux', cat: 'CARGO', ac: ['B748'] },
    BOX: { name: 'AeroLogic DHL', telephony: 'German Cargo', cat: 'CARGO', ac: ['B77F'] },
    AHK: { name: 'Air Hong Kong', telephony: 'Air Hong Kong', cat: 'CARGO', ac: ['B76F'] },
    SQC: { name: 'Singapore Airlines Cargo', telephony: 'Singcargo', cat: 'CARGO', ac: ['B748'] },
    CAO: { name: 'Air China Cargo', telephony: 'Airchina Freight', cat: 'CARGO', ac: ['B77F', 'B748'] },
    CKK: { name: 'China Cargo Airlines', telephony: 'Cargo King', cat: 'CARGO', ac: ['B77F'] },
    CSS: { name: 'SF Airlines', telephony: 'Shun Feng', cat: 'CARGO', ac: ['B76F', 'B748'] },
    HYT: { name: 'YTO Cargo Airlines', telephony: 'Quick Air', cat: 'CARGO', ac: ['B76F'] },
    GTI: { name: 'Atlas Air', telephony: 'Giant', cat: 'CARGO', ac: ['B748', 'B77F'] },
    AZG: { name: 'Silk Way West Airlines', telephony: 'Silk West', cat: 'CARGO', ac: ['B748', 'B77F'] },
    KMI: { name: 'K-Mile Air', telephony: 'Kay Mile', cat: 'CARGO', ac: ['B76F'] },
    RMY: { name: 'Raya Airways', telephony: 'Raya Express', cat: 'CARGO', ac: ['B76F'] }
  };

  const DESTINATIONS = [
    { icao: 'VVNB', name: 'Hanoi', sid: 'TANSON1A', alt: 5000 },
    { icao: 'VVDN', name: 'Da Nang', sid: 'ANLOC1B', alt: 5000 },
    { icao: 'VVPQ', name: 'Phu Quoc', sid: 'PHAN1C', alt: 4000 },
    { icao: 'WSSS', name: 'Singapore', sid: 'MISON2A', alt: 6000 },
    { icao: 'VTBS', name: 'Bangkok', sid: 'MISON2A', alt: 6000 },
    { icao: 'WMKK', name: 'Kuala Lumpur', sid: 'MISON2A', alt: 6000 },
    { icao: 'RPLL', name: 'Manila', sid: 'TRASO1B', alt: 6000 },
    { icao: 'VDPP', name: 'Phnom Penh', sid: 'MISON2A', alt: 5000 },
    { icao: 'RKSI', name: 'Seoul Incheon', sid: 'TRASO1B', alt: 6000 },
    { icao: 'RCTP', name: 'Taipei', sid: 'TRASO1B', alt: 6000 },
    { icao: 'VHHH', name: 'Hong Kong', sid: 'ANLOC1B', alt: 6000 },
    { icao: 'ZGGG', name: 'Guangzhou', sid: 'ANLOC1B', alt: 6000 },
    { icao: 'ZSPD', name: 'Shanghai Pudong', sid: 'TRASO1B', alt: 6000 },
    { icao: 'RJTT', name: 'Tokyo Haneda', sid: 'TRASO1B', alt: 6000 },
    { icao: 'VIDP', name: 'Delhi', sid: 'MISON2A', alt: 6000 },
    { icao: 'OMDB', name: 'Dubai', sid: 'MISON2A', alt: 6000 },
    { icao: 'OTHH', name: 'Doha', sid: 'MISON2A', alt: 6000 },
    { icao: 'LTFM', name: 'Istanbul', sid: 'MISON2A', alt: 6000 },
    { icao: 'YSSY', name: 'Sydney', sid: 'TRASO1B', alt: 6000 }
  ];

  const ORIGINS = [
    { icao: 'VVNB', name: 'Hanoi', star: 'BAVAS2B' },
    { icao: 'VVDN', name: 'Da Nang', star: 'DALAT1C' },
    { icao: 'WSSS', name: 'Singapore', star: 'LOKIT1A' },
    { icao: 'RKSI', name: 'Seoul', star: 'BAVAS2B' },
    { icao: 'RCTP', name: 'Taipei', star: 'BAVAS2B' },
    { icao: 'VHHH', name: 'Hong Kong', star: 'DALAT1C' },
    { icao: 'RJTT', name: 'Tokyo', star: 'BAVAS2B' }
  ];

  const SCENARIOS = {
    guided: {
      name: 'Ca hướng dẫn 10 bước (Guided)',
      spawnIntervalSec: 9999,
      flights: [
        { cs: 'HVN244', ac: 'A321', wtc: 'M', kind: 'DEP', gate: '75', dest: 'VVNB', destName: 'Hanoi', sid: 'TANSON1A', alt: 5000 },
        { cs: 'SIA186', ac: 'B789', wtc: 'H', kind: 'ARR', gate: '18', orig: 'WSSS', origName: 'Singapore', star: 'LOKIT1A' },
        { cs: 'VJC120', ac: 'A321', wtc: 'M', kind: 'DEP', gate: '29', dest: 'VVDN', destName: 'Da Nang', sid: 'ANLOC1B', alt: 5000 }
      ]
    },
    mixed: {
      name: 'Ca hỗn hợp thực tế (T1, T2, T3, Cargo)',
      spawnIntervalSec: 40,
      flights: [
        { cs: 'HVN244', ac: 'A321', wtc: 'M', kind: 'DEP', gate: '75', dest: 'VVNB', destName: 'Hanoi', sid: 'TANSON1A', alt: 5000 },
        { cs: 'SIA186', ac: 'B789', wtc: 'H', kind: 'ARR', gate: '18', orig: 'WSSS', origName: 'Singapore', star: 'LOKIT1A' },
        { cs: 'VJC120', ac: 'A321', wtc: 'M', kind: 'DEP', gate: '29', dest: 'VVDN', destName: 'Da Nang', sid: 'ANLOC1B', alt: 5000 },
        { cs: 'KAL684', ac: 'B77W', wtc: 'H', kind: 'DEP', gate: '12', dest: 'RKSI', destName: 'Seoul Incheon', sid: 'TRASO1B', alt: 6000 },
        { cs: 'FDX5192', ac: 'B77F', wtc: 'H', kind: 'DEP', gate: '1', dest: 'VHHH', destName: 'Hong Kong', sid: 'ANLOC1B', alt: 6000 },
        { cs: 'BAV208', ac: 'A320', wtc: 'M', kind: 'ARR', gate: '77', orig: 'VVNB', origName: 'Hanoi', star: 'BAVAS2B' }
      ]
    },
    peak: {
      name: 'Giờ cao điểm VVTS (Lưu lượng dày)',
      spawnIntervalSec: 22,
      flights: [
        { cs: 'HVN214', ac: 'A359', wtc: 'H', kind: 'DEP', gate: '73', dest: 'VVNB', destName: 'Hanoi', sid: 'TANSON1A', alt: 5000 },
        { cs: 'VJC132', ac: 'A321', wtc: 'M', kind: 'ARR', gate: '25', orig: 'VVDN', origName: 'Da Nang', star: 'DALAT1C' },
        { cs: 'EVA396', ac: 'B77W', wtc: 'H', kind: 'ARR', gate: '20', orig: 'RCTP', origName: 'Taipei', star: 'BAVAS2B' },
        { cs: 'CPA766', ac: 'A333', wtc: 'H', kind: 'DEP', gate: '15', dest: 'VHHH', destName: 'Hong Kong', sid: 'ANLOC1B', alt: 6000 },
        { cs: 'VAG702', ac: 'A321', wtc: 'M', kind: 'DEP', gate: '71', dest: 'VVPQ', destName: 'Phu Quoc', sid: 'PHAN1C', alt: 4000 },
        { cs: 'ANA892', ac: 'B788', wtc: 'H', kind: 'DEP', gate: '18', dest: 'RJTT', destName: 'Tokyo Haneda', sid: 'TRASO1B', alt: 6000 },
        { cs: 'HVN250', ac: 'B789', wtc: 'H', kind: 'ARR', gate: '75', orig: 'VVNB', origName: 'Hanoi', star: 'BAVAS2B' }
      ]
    },
    night_cargo: {
      name: 'Ca đêm (Tàu thân rộng & Hàng hóa)',
      spawnIntervalSec: 32,
      flights: [
        { cs: 'FDX5192', ac: 'B77F', wtc: 'H', kind: 'DEP', gate: '1', dest: 'VHHH', destName: 'Hong Kong', sid: 'ANLOC1B', alt: 6000 },
        { cs: 'KAL892', ac: 'B748', wtc: 'H', kind: 'ARR', gate: '3', orig: 'RKSI', origName: 'Seoul', star: 'BAVAS2B' },
        { cs: 'UAE392', ac: 'B77W', wtc: 'H', kind: 'DEP', gate: '12', dest: 'OMDB', destName: 'Dubai', sid: 'MISON2A', alt: 6000 },
        { cs: 'ANA891', ac: 'B789', wtc: 'H', kind: 'ARR', gate: '18', orig: 'RJTT', origName: 'Tokyo', star: 'BAVAS2B' },
        { cs: 'PIC506', ac: 'A320', wtc: 'M', kind: 'DEP', gate: '2H', dest: 'VVNB', destName: 'Hanoi', sid: 'TANSON1A', alt: 5000 }
      ]
    }
  };

  window.VVTS.DATA = {
    WORLD,
    CURVE_CFG,
    META,
    RUNWAYS,
    HOT_SPOTS,
    OPERATIONAL_NOTES,
    NODES,
    EDGES,
    ADJ,
    TAXIWAY_RIBBONS,
    CLOSED_TWYS,
    EXIT_CONFIG,
    AIRLINES,
    DESTINATIONS,
    ORIGINS,
    SCENARIOS,
    findRoute,
    findNearestNode,
    getStandPushbackNode,
    getGndSectorForPos
  };
})();
