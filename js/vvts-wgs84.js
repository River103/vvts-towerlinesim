/* ============================================================================
   VVTS TowerLineSim — Official AIP Viet Nam Single Source of Truth
   Source: AD 2-VVTS-4-1 (15 MAY 2025) • AIRAC AMDT 04/25
   Civil Aviation Authority of Viet Nam — Ho Chi Minh / Tan Son Nhat Intl (VVTS)
   Includes exact PCR bearing strength, max ICAO code, max wingspan (m), VDGS,
   Transfer of Control Points (P1–P5 WGS-84), TWY widths & COMM facilities.
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  // Aerodrome Reference Point (ARP): Intersection of RWY 07R/25L & TWY S5
  const ARP = {
    dms: '10°49\'14"N 106°39\'39"E',
    lat: 10 + 49 / 60 + 14 / 3600,
    lon: 106 + 39 / 60 + 39 / 3600,
    apronElevM: 10,
    note: 'Giao điểm RWY 07R/25L và TWY S5 (AD 2.2)'
  };

  const MAG_VAR_DEG = -1.0; // VAR 1°W
  const M_PER_DEG_LAT = 110574.0;
  const M_PER_DEG_LON = 111320.0 * Math.cos(ARP.lat * Math.PI / 180);

  function dmsToDec(d, m, s) {
    return d + m / 60 + s / 3600;
  }

  function wgs84ToLocalXZ(lat, lon) {
    return {
      x: (lon - ARP.lon) * M_PER_DEG_LON,
      z: -(lat - ARP.lat) * M_PER_DEG_LAT
    };
  }

  // Verified Runway Physical Characteristics (AD 2-VVTS-4-1 & AD 2.12)
  const RAW_THRESHOLDS = {
    '07L':      { lat: dmsToDec(10, 48, 54.07), lon: dmsToDec(106, 38, 13.65), elevM: 6.2,  dms: '10°48\'54.07"N 106°38\'13.65"E' },
    '25R':      { lat: dmsToDec(10, 49, 29.48), lon: dmsToDec(106, 39, 47.43), elevM: 10.0, dms: '10°49\'29.48"N 106°39\'47.43"E' },
    '07R':      { lat: dmsToDec(10, 48, 40.93), lon: dmsToDec(106, 38, 12.58), elevM: 5.4,  dms: '10°48\'40.93"N 106°38\'12.58"E' },
    'DTHR_07R': { lat: dmsToDec(10, 48, 49.86), lon: dmsToDec(106, 38, 36.22), elevM: 7.0,  dms: '10°48\'49.86"N 106°38\'36.22"E' },
    '25L':      { lat: dmsToDec(10, 49, 25.37), lon: dmsToDec(106, 40, 10.31), elevM: null, dms: '10°49\'25.37"N 106°40\'10.31"E' }
  };

  const RUNWAY_THRESHOLDS = {};
  for (const [k, v] of Object.entries(RAW_THRESHOLDS)) {
    RUNWAY_THRESHOLDS[k] = { ...v, ...wgs84ToLocalXZ(v.lat, v.lon) };
  }

  // Exact Transfer of Control Points P1–P5 from AD 2-VVTS-4-1 (15 MAY 2025)
  const RAW_POINTS = {
    P1: { lat: dmsToDec(10, 48, 59.10), lon: dmsToDec(106, 39, 42.70), dms: '10°48\'59.10"N 106°39\'42.70"E' },
    P2: { lat: dmsToDec(10, 48, 59.70), lon: dmsToDec(106, 39, 33.20), dms: '10°48\'59.70"N 106°39\'33.20"E' },
    P3: { lat: dmsToDec(10, 48, 47.25), lon: dmsToDec(106, 39, 32.07), dms: '10°48\'47.25"N 106°39\'32.07"E' },
    P4: { lat: dmsToDec(10, 48, 47.47), lon: dmsToDec(106, 39, 28.93), dms: '10°48\'47.47"N 106°39\'28.93"E' },
    P5: { lat: dmsToDec(10, 48, 46.30), lon: dmsToDec(106, 39, 25.60), dms: '10°48\'46.30"N 106°39\'25.60"E' }
  };
  const POINTS_DATA = {};
  for (const [k, v] of Object.entries(RAW_POINTS)) {
    POINTS_DATA[k] = { ...v, ...wgs84ToLocalXZ(v.lat, v.lon) };
  }

  // Exact TWYs / TXLs Width & Bearing Strength (PCR) from AD 2-VVTS-4-1
  const TWY_SPECS = {
    S1:  { widthM: 95, pcr: '790/R/B/X/U' },
    S5:  { widthM: 45, pcr: '790/R/B/X/U' },
    V1:  { widthM: 38, pcr: '1010/R/B/W/U' },
    S:   { widthM: 23, pcr: '1010/R/B/W/U' },
    S3:  { widthM: 23, pcr: '790/R/B/X/U' },
    S4:  { widthM: 23, pcr: '790/R/B/X/U' },
    S6:  { widthM: 23, pcr: '790/R/B/X/U' },
    S7:  { widthM: 23, pcr: '790/R/B/X/U' },
    S8:  { widthM: 23, pcr: '790/R/B/X/U' },
    S9:  { widthM: 23, pcr: '790/R/B/X/U' },
    S10: { widthM: 23, pcr: '790/R/B/X/U' },
    V:   { widthM: 23, pcr: '790/R/B/X/U' },
    P1:  { widthM: 23, pcr: '790/R/B/X/U' },
    P2:  { widthM: 23, pcr: '790/R/B/X/U' },
    P3:  { widthM: 23, pcr: '1010/R/B/W/U' },
    P4:  { widthM: 23, pcr: '1010/R/B/W/U' },
    P5:  { widthM: 23, pcr: '790/R/B/X/U' },
    P6:  { widthM: 23, pcr: '790/R/B/X/U' },
    Y:   { widthM: 15, pcr: '990/R/B/W/U' },
    Y1:  { widthM: 23, pcr: '990/R/B/W/U' },
    Y2:  { widthM: 23, pcr: '670/R/B/X/U' },
    Y3:  { widthM: 23, pcr: '990/R/B/W/U' },
    Y4:  { widthM: 23, pcr: '670/R/B/X/U' },
    Y6:  { widthM: 15, pcr: '990/R/B/W/U' },
    Y7:  { widthM: 23, pcr: '990/R/B/W/U' },
    Y8:  { widthM: 15, pcr: '990/R/B/W/U' }
  };

  // Official Aircraft Stand Capabilities, PCR, Max Code, Max Wingspan (m), VDGS
  const STAND_SPECS = {};
  const addRange = (ids, spec) => ids.forEach(id => { STAND_SPECS[String(id)] = { id: String(id), ...spec }; });

  // Apron T1 / Cargo (GND 2)
  addRange(['1A'],             { zone: 'GND 2', apron: 'CARGO/T1', pcr: '990/R/B/W/U', maxCode: 'B', maxSpanM: 21.05, maxAcft: 'Code B (≤21.05m, len ≤21.74m)', vdgs: false });
  addRange([1,2,3,4,5,6,7,8],  { zone: 'GND 2', apron: 'CARGO/T1', pcr: '990/R/B/W/U', maxCode: 'C', maxSpanM: 35.80, maxAcft: 'A320 & equivalent', vdgs: false });
  addRange([23],               { zone: 'GND 2', apron: 'T1',       pcr: '670/R/B/X/U', maxCode: 'C', maxSpanM: 35.80, maxAcft: 'A320 & equivalent', vdgs: false });
  addRange([24,25,26,27,28],   { zone: 'GND 2', apron: 'T1',       pcr: '670/R/B/X/U', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C & equivalent', vdgs: false });
  addRange([29],               { zone: 'GND 2', apron: 'T1',       pcr: '790/R/B/X/U', maxCode: 'E', maxSpanM: 64.99, maxAcft: 'Code E & equivalent', vdgs: false });
  addRange([30,31,32],         { zone: 'GND 2', apron: 'T1',       pcr: '790/R/B/X/U', maxCode: 'E', maxSpanM: 60.12, maxAcft: 'B787-8 & equivalent', vdgs: false });
  addRange([33,34],            { zone: 'GND 2', apron: 'T1',       pcr: '990/R/B/W/U', maxCode: 'F', maxSpanM: 68.45, maxAcft: 'B747-8 & equivalent', vdgs: false });
  addRange([35,36],            { zone: 'GND 2', apron: 'T1',       pcr: '990/R/B/W/U', maxCode: 'E', maxSpanM: 64.99, maxAcft: 'Code E & equivalent', vdgs: false });
  addRange([37,38,39,40],      { zone: 'GND 2', apron: 'T1',       pcr: '990/R/B/W/U', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C & equivalent', vdgs: false });
  addRange([41,42,43,44,45,46],{ zone: 'GND 2', apron: 'T1',       pcr: '990/R/B/W/U', maxCode: 'C', maxSpanM: 35.80, maxAcft: 'A320 & equivalent', vdgs: false });
  addRange([47,48,49,50,52,53,54], { zone: 'GND 2', apron: 'CARGO/T1', pcr: '670/R/B/X/U', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C & equivalent', vdgs: false });
  addRange([51],               { zone: 'GND 2', apron: 'CARGO/T1', pcr: '670/R/B/X/U', maxCode: 'C', maxSpanM: 35.80, maxAcft: 'A320 & equivalent', vdgs: false });

  // INTL PAX Terminal T2 — VDGS Equipped Stands 9 to 22 (GND 2)
  addRange([9,10,13,14,15],    { zone: 'GND 2', apron: 'T2 INTL',  pcr: '990/R/B/W/U', maxCode: 'E', maxSpanM: 64.99, maxAcft: 'Code E (VDGS)', vdgs: true });
  addRange([11,12,16],         { zone: 'GND 2', apron: 'T2 INTL',  pcr: '790/R/B/X/U', maxCode: 'E', maxSpanM: 64.99, maxAcft: 'Code E (VDGS)', vdgs: true });
  addRange([17,18,20,21,22],   { zone: 'GND 2', apron: 'T2 INTL',  pcr: '790/R/B/X/U', maxCode: 'E', maxSpanM: 64.44, maxAcft: 'B747-400 & equiv (VDGS)', vdgs: true });
  addRange([19],               { zone: 'GND 2', apron: 'T2 INTL',  pcr: '790/R/B/X/U', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C (VDGS)', vdgs: true });

  // Emergency Stands (1E, 2E)
  addRange(['1E','2E'],        { zone: 'GND 2', apron: 'EMERG',    pcr: '790/R/B/X/U', maxCode: 'E', maxSpanM: 64.99, maxAcft: 'Emergency / Unlawful Intf', vdgs: false });

  // DOM PAX Terminal T3 (GND 1)
  addRange([71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86], { zone: 'GND 1', apron: 'T3 DOM', pcr: '990/R/B/W/U', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C & equivalent', vdgs: false });
  addRange(['77A','79A','81A'],{ zone: 'GND 1', apron: 'T3 DOM',   pcr: '990/R/B/W/U', maxCode: 'E', maxSpanM: 64.99, maxAcft: 'Code E (B787-9, A330-300)', vdgs: false });
  addRange([91,92,93,94,95,96,97,98,99,100,101,102,'103A','103B','104A','104B'], { zone: 'GND 1', apron: 'T3 DOM', pcr: '990/R/B/W/U', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C & equivalent', vdgs: false });
  addRange([103,104],          { zone: 'GND 1', apron: 'T3 DOM',   pcr: '990/R/B/W/U', maxCode: 'E', maxSpanM: 64.99, maxAcft: 'Code E & equivalent', vdgs: false });

  // VAECO Maintenance Apron (2026-10-29-AIRAC: CHANGE STANDS 1H, 2H, 3H, 6H BEARING STRENGTH!)
  addRange(['1H','2H','3H'],   { zone: 'GND 2', apron: 'VAECO APN', pcr: '300/R/A/W/T', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C Maintenance', vdgs: false });
  addRange(['6H'],             { zone: 'GND 2', apron: 'VAECO APN', pcr: '370/R/B/W/T', maxCode: 'C', maxSpanM: 35.99, maxAcft: 'Code C Maintenance', vdgs: false });

  // Real-world aircraft wingspans (meters) for stand compatibility check
  const AIRCRAFT_SPAN_M = {
    AT72: 27.05, B738: 35.79, A320: 35.80, A321: 35.80,
    B763: 47.57, B76F: 47.57, B788: 60.12, B789: 60.12, B78X: 60.12,
    A333: 60.30, A339: 64.00, A359: 64.75, B77W: 64.80, B77F: 64.80, B748: 68.45
  };

  function canAircraftUseStand(acType, standId) {
    const st = STAND_SPECS[String(standId)];
    const span = AIRCRAFT_SPAN_M[acType] || 35.80;
    if (!st) return { ok: true, reason: 'Chưa có thông số PCR/Code bến này' };
    if (span > st.maxSpanM + 0.05) {
      return { ok: false, reason: `Sải cánh ${acType} (${span}m) > giới hạn bến ${standId} (${st.maxSpanM}m • Code ${st.maxCode})` };
    }
    return { ok: true, reason: `Hợp lệ (Code ${st.maxCode} • PCR ${st.pcr})` };
  }

  // Official Communication Facilities (AD 2-VVTS-4-1)
  const COMM_FACILITIES = [
    { role: 'TWR',   name: 'Tan Son Nhat Tower',    pri: '118.7 MHz', sec: '—',           emerg: '121.5 MHz' },
    { role: 'GND 1', name: 'Tan Son Nhat Ground 1', pri: '121.9 MHz', sec: '121.975 MHz', emerg: '121.5 MHz' },
    { role: 'GND 2', name: 'Tan Son Nhat Ground 2', pri: '121.6 MHz', sec: '121.75 MHz',  emerg: '121.5 MHz' }
  ];

  const SOURCE_META = {
    provider: 'AIP Viet Nam — Civil Aviation Authority of Viet Nam (VATM)',
    chart: 'AERODROME CHART - ICAO (VVTS_ADC_V1)',
    effectiveDate: '29 OCT 2026',
    airac: '2026-10-29-AIRAC (AIP AMDT 01/26)',
    changeNote: 'STANDS 1H, 2H, 3H, 6H BEARING STRENGTH',
    arp: ARP.dms,
    apronElevM: 10,
    magVar: '1°W',
    rwyNorth: '07L/25R • 3050 × 45 M CEMENT CONCRETE • PCR 1010/R/B/W/U',
    rwySouth: '07R/25L • 3059 × 45 M CEMENT CONCRETE (DTHR 07R: 769 M • ELEV 7.0 M) • PCR 790/R/B/X/U',
    closedTwy: 'N1 U/S & nhánh Bắc P2 (đóng tại đầu 25R • KHÔNG có S2)',
    notes: 'Tọa độ INS từng bến xem thêm phụ lục AD 2-VVTS-4-2/4-3.'
  };

  // Tunable Layout Stretch Constants (adjust here to further widen/tighten aprons)
  const LAYOUT_CFG = {
    stretchX: 1.40,    // horizontal apron/stand-row expansion factor
    stretchZ: 1.35,    // vertical/depth apron expansion factor
    standPitchT3: 28,  // min horizontal center-to-center pitch on T3 remote row (px)
    standPitchT2: 23   // compact horizontal center-to-center pitch on T2 VDGS row (px) leaving gap for VAECO
  };

  // Full 2D/3D Visual Layout Coordinates for ALL Official Stands (synced to 1920x940 2026-10-29-AIRAC frame)
  const OFFICIAL_STAND_LAYOUT = [];
  const pushRow = (ids, x0, y0, x1, y1, size = 12) => {
    ids.forEach((id, idx) => {
      const t = ids.length === 1 ? 0.5 : idx / (ids.length - 1);
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      const sid = String(id);
      OFFICIAL_STAND_LAYOUT.push({ id: sid, x, y, size, ...(STAND_SPECS[sid] || {}) });
    });
  };

  // T3 North Contact Row (71–86)
  pushRow([86,85,84,83,82,81,80,79,78,77,76,75,74,73,72,71], 416, 524, 866, 524, 12);
  // T3 Code-E Dual-Use Centerlines (81A, 79A, 77A)
  pushRow(['81A','79A','77A'], 562, 472, 686, 472, 15);
  // T3 West Remote Row (91–102)
  pushRow([91,92,93,94,95,96,97,98,99,100,101,102], 78, 524, 78 + 11 * LAYOUT_CFG.standPitchT3, 524, 11);
  // T3 West Remote Code-E/C Upper Row (104B–103A)
  pushRow(['104B','104','104A','103B','103','103A'], 92, 462, 372, 462, 12);

  // CARGO / T1 Diagonal Apron — cleanly separated parallel rows
  pushRow(['1A',1,2,3,4,5,6,7,8], 926, 480, 802, 706, 11.5);
  pushRow([47,48,49,50,51,52,53,54], 850, 594, 728, 800, 11);
  pushRow([23,24,25,26,27,28,29,30,31,32], 1054, 452, 980, 644, 11.5);
  pushRow([33,34,35,36,37,38,39,40,41,42,43,44,45,46], 970, 664, 846, 842, 10.5);

  // T2 International Arc Row — VDGS Stands 9 to 22 (compact east of TWR/ABN, leaving clean gap for VAECO)
  [22,21,20,19,18,17,16,15,14,13,12,11,10,9].forEach((id, i) => {
    const t = i / 13;
    const x = 1148 + t * (13 * LAYOUT_CFG.standPitchT2);
    const y = 514 + Math.sin(t * Math.PI) * 20;
    const sid = String(id);
    OFFICIAL_STAND_LAYOUT.push({ id: sid, x, y, size: 12, ...(STAND_SPECS[sid] || {}) });
  });

  // Relocated VAECO Maintenance Stands (1H, 2H, 3H, 6H — flush next to T2, synced 1:1 with playable NODES!)
  pushRow(['1H','2H','3H','6H'], 1495, 508, 1624, 508, 13);

  // Emergency Stands (1E outer east inside East apron edge, 2E far West near S10/P6)
  OFFICIAL_STAND_LAYOUT.push({ id: '1E', x: 1638, y: 396, size: 13, ...(STAND_SPECS['1E'] || {}) });
  OFFICIAL_STAND_LAYOUT.push({ id: '2E', x: 108,  y: 404, size: 14, ...(STAND_SPECS['2E'] || {}) });

  window.VVTS.WGS84 = {
    ARP,
    MAG_VAR_DEG,
    LAYOUT_CFG,
    wgs84ToLocalXZ,
    RUNWAY_THRESHOLDS,
    POINTS_DATA,
    TWY_SPECS,
    STAND_SPECS,
    OFFICIAL_STAND_LAYOUT,
    AIRCRAFT_SPAN_M,
    canAircraftUseStand,
    COMM_FACILITIES,
    SOURCE_META
  };
})();
