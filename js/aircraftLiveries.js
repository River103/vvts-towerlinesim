/* ============================================================================
   VVTS TowerLineSim — Procedural High-Res PBR Airline Liveries (All 29 Airlines)
   2048x1024 dual-band non-mirrored fuselage textures (map/roughness/bump/emissive)
   1024x1024 dual-band non-mirrored tail textures • 1024x1024 wing PBR textures
   Zero external image dependencies (100% CORS-safe, offline-ready, lazy-cached)
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  // Authentic airline palettes, branding, registrations, and flag definitions.
  // To add a new airline later: add an entry keyed by its 3-letter ICAO prefix.
  const LIVERIES = {
    // --- Flagship Trio ---
    FDX: {
      name: 'FedEx', sub: 'Express', logo: 'fedex',
      body: '#FFFFFF', belly: '#ECEFF4', tail: '#4D148C', accent: '#FF6600',
      eng: '#FFFFFF', engLip: 'chrome', wingtip: '#4D148C',
      textColor: '#4D148C', accentText: '#FF6600', reg: 'N186FE', flag: 'US',
      metal: 0.08, rough: 0.28, clearcoat: 0.50
    },
    PIC: {
      name: 'Pacific Airlines', sub: '', logo: 'pacific',
      body: '#FFFFFF', belly: '#0C1434', tail: '#0C1434', accent: '#FCA741',
      eng: '#0C1434', engLip: 'chrome', wingtip: '#0C1434',
      textColor: '#0C1434', accentText: '#F97316', reg: 'VN-A575', flag: 'VN',
      metal: 0.10, rough: 0.26, clearcoat: 0.55
    },
    SIA: {
      name: 'SINGAPORE AIRLINES', sub: '', logo: 'sia',
      body: '#FFFFFF', belly: '#F4F6FA', tail: '#072146', accent: '#F99F1C',
      eng: '#072146', engLip: 'chrome', wingtip: '#072146',
      textColor: '#072146', accentText: '#F99F1C', reg: '9V-SMA', flag: 'SG',
      metal: 0.12, rough: 0.22, clearcoat: 0.65
    },

    // --- Domestic / Vietnamese Carriers (7) ---
    HVN: {
      name: 'Vietnam Airlines', sub: '', logo: 'lotus',
      body: '#005D78', belly: '#EFEAD8', tail: '#005D78', accent: '#D8A63C',
      eng: '#005D78', engLip: 'chrome', wingtip: '#005D78',
      textColor: '#F2C14E', accentText: '#D8A63C', reg: 'VN-A886', flag: 'VN',
      metal: 0.18, rough: 0.23, clearcoat: 0.64
    },
    VJC: {
      name: 'VietjetAir.com', sub: '', logo: 'vietjet',
      body: '#FFFFFF', belly: '#E52620', tail: '#E52620', accent: '#FFCD00',
      eng: '#E52620', engLip: 'chrome', wingtip: '#E52620',
      textColor: '#E52620', accentText: '#FFCD00', reg: 'VN-A650', flag: 'VN',
      metal: 0.08, rough: 0.26, clearcoat: 0.56
    },
    BAV: {
      name: 'BAMBOO AIRWAYS', sub: '', logo: 'bamboo',
      body: '#FFFFFF', belly: '#F4F6F9', tail: '#00843D', accent: '#0099D8',
      eng: '#FFFFFF', engLip: 'chrome', wingtip: '#00843D',
      textColor: '#006D3A', accentText: '#0099D8', reg: 'VN-A588', flag: 'VN',
      metal: 0.10, rough: 0.25, clearcoat: 0.58
    },
    VAG: {
      name: 'Vietravel Airlines', sub: '', logo: 'vietravel',
      body: '#FFFFFF', belly: '#0B2545', tail: '#0B2545', accent: '#FACC15',
      eng: '#FACC15', engLip: 'chrome', wingtip: '#FACC15',
      textColor: '#0B2545', accentText: '#FACC15', reg: 'VN-A288', flag: 'VN',
      metal: 0.10, rough: 0.25, clearcoat: 0.56
    },
    PIC: {
      name: 'Pacific Airlines', sub: '', logo: 'pacific',
      body: '#FFFFFF', belly: '#0C1F42', tail: '#0C1F42', accent: '#F97316',
      eng: '#0C1F42', engLip: 'chrome', wingtip: '#F97316',
      textColor: '#0C1F42', accentText: '#F97316', reg: 'VN-A575', flag: 'VN',
      metal: 0.10, rough: 0.26, clearcoat: 0.55
    },
    VSV: {
      name: 'VASCO', sub: '', logo: 'lotus',
      body: '#005D78', belly: '#EFEAD8', tail: '#005D78', accent: '#D8A63C',
      eng: '#005D78', engLip: 'chrome', wingtip: '#D8A63C',
      textColor: '#F2C14E', accentText: '#D8A63C', reg: 'VN-B219', flag: 'VN',
      metal: 0.14, rough: 0.25, clearcoat: 0.56
    },
    SPA: {
      name: 'SUN PHUQUOC AIRWAYS', sub: '', logo: 'sunphuquoc',
      body: '#FFFFFF', belly: '#F8FAFC', tail: '#FFFFFF', accent: '#F59E0B',
      eng: '#C8102E', engLip: 'chrome', wingtip: '#F59E0B',
      textColor: '#C8102E', accentText: '#F59E0B', reg: 'VN-A901', flag: 'VN',
      metal: 0.12, rough: 0.24, clearcoat: 0.62
    },

    // --- Flagship International ---
    SIA: {
      name: 'SINGAPORE AIRLINES', sub: '', logo: 'sia',
      body: '#FFFFFF', belly: '#F4F6FA', tail: '#072146', accent: '#F99F1C',
      eng: '#072146', engLip: 'chrome', wingtip: '#072146',
      textColor: '#072146', accentText: '#F99F1C', reg: '9V-SMA', flag: 'SG',
      metal: 0.12, rough: 0.22, clearcoat: 0.65
    },
    KAL: { name: 'KOREAN', sub: '', logo: 'korean2025', body: '#FFFFFF', belly: '#E8EEF4', tail: '#6BB5E2', accent: '#002554', eng: '#6BB5E2', wingtip: '#002554', textColor: '#002554', accentText: '#6BB5E2', reg: 'HL8082', flag: 'KR', metal: 0.22, rough: 0.20, clearcoat: 0.72 },
    AAR: { name: 'ASIANA AIRLINES', sub: '', logo: 'stripe', body: '#F8FAFC', belly: '#CBD5E1', tail: '#3F444A', accent: '#E31837', eng: '#3F444A', wingtip: '#E31837', textColor: '#1E293B', accentText: '#E31837', reg: 'HL8079', flag: 'KR', metal: 0.14, rough: 0.26, clearcoat: 0.56 },
    EVA: { name: 'EVA AIR', sub: '', logo: 'eva', body: '#FFFFFF', belly: '#E6ECEA', tail: '#007A4D', accent: '#F37021', eng: '#007A4D', wingtip: '#007A4D', textColor: '#007A4D', accentText: '#F37021', reg: 'B-16736', flag: 'TW', metal: 0.12, rough: 0.24, clearcoat: 0.58 },
    CAL: { name: 'CHINA AIRLINES', sub: '', logo: 'chinaair', body: '#FFFFFF', belly: '#F1F5F9', tail: '#1B365D', accent: '#E83E6B', eng: '#1B365D', wingtip: '#E83E6B', textColor: '#1B365D', accentText: '#E83E6B', reg: 'B-18908', flag: 'TW', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    CPA: { name: 'CATHAY PACIFIC', sub: '', logo: 'cathay', body: '#FFFFFF', belly: '#E8ECEC', tail: '#006564', accent: '#7BC143', eng: '#006564', wingtip: '#006564', textColor: '#006564', accentText: '#7BC143', reg: 'B-LRQ', flag: 'HK', metal: 0.14, rough: 0.23, clearcoat: 0.62 },
    ANA: { name: 'ANA', sub: 'Inspiration of JAPAN', logo: 'ana', body: '#FFFFFF', belly: '#E5E9F0', tail: '#004B93', accent: '#00A1DE', eng: '#004B93', wingtip: '#004B93', textColor: '#002F6C', accentText: '#00A1DE', reg: 'JA892A', flag: 'JP', metal: 0.14, rough: 0.24, clearcoat: 0.60 },
    JAL: { name: 'JAPAN AIRLINES', sub: '', logo: 'jal', body: '#FFFFFF', belly: '#F4F5F7', tail: '#FFFFFF', accent: '#C8102E', eng: '#FFFFFF', wingtip: '#C8102E', textColor: '#111827', accentText: '#C8102E', reg: 'JA847J', flag: 'JP', metal: 0.12, rough: 0.24, clearcoat: 0.60 },
    UAE: { name: 'Emirates', sub: '', logo: 'emirates', body: '#FFFFFF', belly: '#F4F5F7', tail: '#D71921', accent: '#C9972C', eng: '#FFFFFF', wingtip: '#D71921', textColor: '#B98821', accentText: '#D71921', reg: 'A6-ENR', flag: 'AE', metal: 0.18, rough: 0.20, clearcoat: 0.68 },
    QTR: { name: 'QATAR', sub: '', logo: 'qatar', body: '#D9DCE0', belly: '#C7CCD2', tail: '#5C0632', accent: '#FFFFFF', eng: '#5C0632', wingtip: '#5C0632', textColor: '#5C0632', accentText: '#FFFFFF', reg: 'A7-ALC', flag: 'QA', metal: 0.18, rough: 0.22, clearcoat: 0.64 },
    THA: { name: 'THAI', sub: '', logo: 'thai', body: '#FFFFFF', belly: '#E2E8F0', tail: '#4D236B', accent: '#E5A93B', eng: '#4D236B', wingtip: '#C81078', textColor: '#4D236B', accentText: '#E5A93B', reg: 'HS-THB', flag: 'TH', metal: 0.14, rough: 0.24, clearcoat: 0.60 },
    AXM: { name: 'AirAsia', sub: '', logo: 'airasia', body: '#FFFFFF', belly: '#F4F5F7', tail: '#E60012', accent: '#E60012', eng: '#E60012', wingtip: '#E60012', textColor: '#E60012', accentText: '#FFFFFF', reg: '9M-AFY', flag: 'MY', metal: 0.10, rough: 0.26, clearcoat: 0.54 },
    MAS: { name: 'Malaysia Airlines', sub: '', logo: 'malaysia', body: '#FFFFFF', belly: '#E5E9F0', tail: '#002F6C', accent: '#CC0001', eng: '#002F6C', wingtip: '#002F6C', textColor: '#002F6C', accentText: '#CC0001', reg: '9M-MTN', flag: 'MY', metal: 0.14, rough: 0.24, clearcoat: 0.58 },
    CEB: { name: 'cebu pacific', sub: '', logo: 'ceb', body: '#FFFFFF', belly: '#F4F5F7', tail: '#0064A6', accent: '#FFD100', eng: '#FFD100', wingtip: '#0064A6', textColor: '#0064A6', accentText: '#FFD100', reg: 'RP-C4105', flag: 'PH', metal: 0.10, rough: 0.27, clearcoat: 0.52 },
    QFA: { name: 'QANTAS', sub: '', logo: 'qantas', body: '#FFFFFF', belly: '#F4F5F7', tail: '#E40000', accent: '#E40000', eng: '#FFFFFF', wingtip: '#E40000', textColor: '#111827', accentText: '#E40000', reg: 'VH-QPB', flag: 'AU', metal: 0.12, rough: 0.24, clearcoat: 0.60 },
    CSN: { name: 'CHINA SOUTHERN', sub: '', logo: 'csn', body: '#FFFFFF', belly: '#E2E8F0', tail: '#0066B3', accent: '#E31837', eng: '#0066B3', wingtip: '#0066B3', textColor: '#0066B3', accentText: '#E31837', reg: 'B-2099', flag: 'CN', metal: 0.12, rough: 0.26, clearcoat: 0.56 },
    CES: { name: 'CHINA EASTERN', sub: '', logo: 'ces', body: '#FFFFFF', belly: '#F4F5F7', tail: '#002F6C', accent: '#E31837', eng: '#FFFFFF', wingtip: '#002F6C', textColor: '#002F6C', accentText: '#E31837', reg: 'B-304E', flag: 'CN', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    AFR: { name: 'AIRFRANCE', sub: '', logo: 'afr', body: '#FFFFFF', belly: '#F4F5F7', tail: '#FFFFFF', accent: '#E4002B', eng: '#FFFFFF', wingtip: '#002157', textColor: '#002157', accentText: '#E4002B', reg: 'F-HTYD', flag: 'FR', metal: 0.12, rough: 0.24, clearcoat: 0.60 },
    THY: { name: 'TURKISH AIRLINES', sub: '', logo: 'thy', body: '#FFFFFF', belly: '#F4F5F7', tail: '#C70A0C', accent: '#FFFFFF', eng: '#FFFFFF', wingtip: '#C70A0C', textColor: '#1E293B', accentText: '#C70A0C', reg: 'TC-LGA', flag: 'TR', metal: 0.12, rough: 0.24, clearcoat: 0.60 },

    // --- Cargo ---
    UPS: { name: 'UPS', sub: 'Worldwide', logo: 'ups', body: '#FFFFFF', belly: '#3B200F', tail: '#3B200F', accent: '#FFB500', eng: '#3B200F', wingtip: '#3B200F', textColor: '#3B200F', accentText: '#FFB500', reg: 'N301UP', flag: 'US', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    CLX: { name: 'cargolux', sub: '', logo: 'cargolux', body: '#FFFFFF', belly: '#E2E8F0', tail: '#DC2626', accent: '#003B71', eng: '#DC2626', wingtip: '#DC2626', textColor: '#DC2626', accentText: '#003B71', reg: 'LX-VCF', flag: 'EU', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    BOX: { name: 'DHL', sub: 'AeroLogic', logo: 'dhl', body: '#FFCC00', belly: '#E5B800', tail: '#D40511', accent: '#111827', eng: '#FFCC00', wingtip: '#D40511', textColor: '#D40511', accentText: '#111827', reg: 'D-AALJ', flag: 'DE', metal: 0.08, rough: 0.28, clearcoat: 0.48 },

    // --- Additional Real VVTS Carriers (+39) ---
    TGW: { name: 'scoot', sub: '', logo: 'scoot', body: '#FFFFFF', belly: '#F8FAFC', tail: '#FFD100', accent: '#111827', eng: '#FFD100', wingtip: '#FFD100', textColor: '#111827', accentText: '#FFD100', reg: '9V-OFA', flag: 'SG', metal: 0.10, rough: 0.26, clearcoat: 0.54 },
    TVJ: { name: 'Thai Vietjet', sub: '', logo: 'vietjet', body: '#FFFFFF', belly: '#E52620', tail: '#E52620', accent: '#FFCD00', eng: '#E52620', wingtip: '#E52620', textColor: '#E52620', accentText: '#FFCD00', reg: 'HS-VKA', flag: 'TH', metal: 0.08, rough: 0.26, clearcoat: 0.55 },
    AIQ: { name: 'Thai AirAsia', sub: '', logo: 'airasia', body: '#FFFFFF', belly: '#F4F5F7', tail: '#E60012', accent: '#E60012', eng: '#E60012', wingtip: '#E60012', textColor: '#E60012', accentText: '#FFFFFF', reg: 'HS-ABT', flag: 'TH', metal: 0.10, rough: 0.26, clearcoat: 0.54 },
    BKP: { name: 'Bangkok Airways', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#0095D9', accent: '#004E8A', eng: '#0095D9', wingtip: '#004E8A', textColor: '#004E8A', accentText: '#0095D9', reg: 'HS-PGX', flag: 'TH', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    MXD: { name: 'Batik Air', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#5A2D82', accent: '#C8102E', eng: '#FFFFFF', wingtip: '#5A2D82', textColor: '#1E293B', accentText: '#C8102E', reg: '9M-LCF', flag: 'MY', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    GIA: { name: 'Garuda Indonesia', sub: '', logo: 'garuda', body: '#FFFFFF', belly: '#E2E8F0', tail: '#005A8B', accent: '#00A3E0', eng: '#005A8B', wingtip: '#005A8B', textColor: '#005A8B', accentText: '#00A3E0', reg: 'PK-GPK', flag: 'ID', metal: 0.14, rough: 0.24, clearcoat: 0.60 },
    PAL: { name: 'Philippine Airlines', sub: '', logo: 'pal', body: '#FFFFFF', belly: '#F4F5F7', tail: '#0038A8', accent: '#CE1126', eng: '#FFFFFF', wingtip: '#0038A8', textColor: '#0038A8', accentText: '#CE1126', reg: 'RP-C8782', flag: 'PH', metal: 0.12, rough: 0.24, clearcoat: 0.58 },
    APG: { name: 'AirAsia PH', sub: '', logo: 'airasia', body: '#FFFFFF', belly: '#F4F5F7', tail: '#E60012', accent: '#E60012', eng: '#E60012', wingtip: '#E60012', textColor: '#E60012', accentText: '#FFFFFF', reg: 'RP-C8955', flag: 'PH', metal: 0.10, rough: 0.26, clearcoat: 0.54 },
    RBA: { name: 'Royal Brunei', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#FCD116', accent: '#111827', eng: '#FCD116', wingtip: '#111827', textColor: '#111827', accentText: '#D97706', reg: 'V8-RBA', flag: 'BN', metal: 0.12, rough: 0.24, clearcoat: 0.58 },
    KHV: { name: 'Air Cambodia', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#3C1053', accent: '#C59B27', eng: '#3C1053', wingtip: '#C59B27', textColor: '#3C1053', accentText: '#C59B27', reg: 'XU-356', flag: 'KH', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    LAO: { name: 'LAO AIRLINES', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#004B8D', accent: '#0088CE', eng: '#004B8D', wingtip: '#0088CE', textColor: '#004B8D', accentText: '#0088CE', reg: 'RDPL-34224', flag: 'LA', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    GBA: { name: 'Greater Bay', sub: 'Airlines', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#003B71', accent: '#00A9E0', eng: '#003B71', wingtip: '#00A9E0', textColor: '#003B71', accentText: '#00A9E0', reg: 'B-KJA', flag: 'HK', metal: 0.12, rough: 0.25, clearcoat: 0.58 },
    SJX: { name: 'STARLUX', sub: '', logo: 'starlux', body: '#F8F7F4', belly: '#1C1B1A', tail: '#1C1B1A', accent: '#C5A265', eng: '#1C1B1A', wingtip: '#C5A265', textColor: '#2B241E', accentText: '#C5A265', reg: 'B-58501', flag: 'TW', metal: 0.22, rough: 0.21, clearcoat: 0.68 },
    TWB: { name: 't\'way', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#D22630', accent: '#D22630', eng: '#FFFFFF', wingtip: '#D22630', textColor: '#D22630', accentText: '#111827', reg: 'HL8086', flag: 'KR', metal: 0.10, rough: 0.26, clearcoat: 0.54 },
    JJA: { name: 'JEJU air', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#FF5000', accent: '#FF5000', eng: '#FF5000', wingtip: '#FF5000', textColor: '#FF5000', accentText: '#1E293B', reg: 'HL8305', flag: 'KR', metal: 0.10, rough: 0.26, clearcoat: 0.54 },
    JNA: { name: 'JIN AIR', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#B5BD00', accent: '#002D72', eng: '#B5BD00', wingtip: '#B5BD00', textColor: '#002D72', accentText: '#84CC16', reg: 'HL8247', flag: 'KR', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    ABL: { name: 'AIR BUSAN', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#004A99', accent: '#00A3E0', eng: '#004A99', wingtip: '#004A99', textColor: '#004A99', accentText: '#00A3E0', reg: 'HL7750', flag: 'KR', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    TZP: { name: 'ZIPAIR', sub: '', logo: 'zipair', body: '#FFFFFF', belly: '#F8FAFC', tail: '#1B5E3A', accent: '#111827', eng: '#1B5E3A', wingtip: '#111827', textColor: '#1B5E3A', accentText: '#111827', reg: 'JA822J', flag: 'JP', metal: 0.12, rough: 0.24, clearcoat: 0.58 },
    CCA: { name: 'AIR CHINA', sub: '', logo: 'cca', body: '#FFFFFF', belly: '#E2E8F0', tail: '#C8102E', accent: '#003087', eng: '#FFFFFF', wingtip: '#C8102E', textColor: '#C8102E', accentText: '#003087', reg: 'B-5947', flag: 'CN', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    CXA: { name: 'XIAMENAIR', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#0077C8', accent: '#00A3E0', eng: '#FFFFFF', wingtip: '#0077C8', textColor: '#0077C8', accentText: '#00A3E0', reg: 'B-2760', flag: 'CN', metal: 0.12, rough: 0.25, clearcoat: 0.58 },
    CSZ: { name: 'Shenzhen Airlines', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#C8102E', accent: '#D4AF37', eng: '#FFFFFF', wingtip: '#C8102E', textColor: '#C8102E', accentText: '#D4AF37', reg: 'B-6601', flag: 'CN', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    CDG: { name: 'Shandong Airlines', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#004B91', accent: '#E31837', eng: '#FFFFFF', wingtip: '#004B91', textColor: '#004B91', accentText: '#E31837', reg: 'B-5852', flag: 'CN', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    CQH: { name: 'Spring Airlines', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#009A44', accent: '#009A44', eng: '#009A44', wingtip: '#009A44', textColor: '#009A44', accentText: '#111827', reg: 'B-303T', flag: 'CN', metal: 0.10, rough: 0.26, clearcoat: 0.54 },
    CSC: { name: 'Sichuan Airlines', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#C8102E', accent: '#C8102E', eng: '#FFFFFF', wingtip: '#C8102E', textColor: '#C8102E', accentText: '#1E293B', reg: 'B-6587', flag: 'CN', metal: 0.12, rough: 0.25, clearcoat: 0.56 },
    DKH: { name: 'JUNEYAO AIR', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#7A1C3C', accent: '#D4AF37', eng: '#7A1C3C', wingtip: '#7A1C3C', textColor: '#7A1C3C', accentText: '#D4AF37', reg: 'B-8317', flag: 'CN', metal: 0.14, rough: 0.24, clearcoat: 0.58 },
    IGO: { name: 'IndiGo', sub: '', logo: 'indigo', body: '#FFFFFF', belly: '#F4F5F7', tail: '#001B94', accent: '#009FE3', eng: '#001B94', wingtip: '#001B94', textColor: '#001B94', accentText: '#009FE3', reg: 'VT-IVA', flag: 'IN', metal: 0.10, rough: 0.26, clearcoat: 0.56 },
    AIC: { name: 'AIR INDIA', sub: '', logo: 'airindia', body: '#FFFFFF', belly: '#F4F5F7', tail: '#4B1139', accent: '#D4AF37', eng: '#C8102E', wingtip: '#C8102E', textColor: '#C8102E', accentText: '#D4AF37', reg: 'VT-ANC', flag: 'IN', metal: 0.14, rough: 0.24, clearcoat: 0.62 },
    ETD: { name: 'ETIHAD', sub: 'AIRWAYS', logo: 'etihad', body: '#F5F2EB', belly: '#DDD5C5', tail: '#4A3520', accent: '#B89758', eng: '#B89758', wingtip: '#4A3520', textColor: '#5B451B', accentText: '#B89758', reg: 'A6-BLN', flag: 'AE', metal: 0.20, rough: 0.22, clearcoat: 0.66 },
    JST: { name: 'Jetstar', sub: '', logo: 'jetstar', body: '#CBD5E1', belly: '#94A3B8', tail: '#FF5000', accent: '#FF5000', eng: '#111827', wingtip: '#FF5000', textColor: '#111827', accentText: '#FF5000', reg: 'VH-VKA', flag: 'AU', metal: 0.26, rough: 0.22, clearcoat: 0.62 },
    AHK: { name: 'Air Hong Kong', sub: '', logo: 'dhl', body: '#FFFFFF', belly: '#F4F5F7', tail: '#D40511', accent: '#FFCC00', eng: '#FFFFFF', wingtip: '#D40511', textColor: '#D40511', accentText: '#1E293B', reg: 'B-LDK', flag: 'HK', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    SQC: { name: 'SIA CARGO', sub: '', logo: 'sia', body: '#FFFFFF', belly: '#F4F6FA', tail: '#072146', accent: '#F99F1C', eng: '#072146', wingtip: '#072146', textColor: '#072146', accentText: '#F99F1C', reg: '9V-SFN', flag: 'SG', metal: 0.12, rough: 0.24, clearcoat: 0.60 },
    CAO: { name: 'Air China Cargo', sub: '', logo: 'cca', body: '#FFFFFF', belly: '#E2E8F0', tail: '#C8102E', accent: '#003087', eng: '#FFFFFF', wingtip: '#C8102E', textColor: '#C8102E', accentText: '#003087', reg: 'B-2475', flag: 'CN', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    CKK: { name: 'China Cargo', sub: '', logo: 'ces', body: '#FFFFFF', belly: '#E2E8F0', tail: '#002F6C', accent: '#E31837', eng: '#FFFFFF', wingtip: '#002F6C', textColor: '#002F6C', accentText: '#E31837', reg: 'B-2076', flag: 'CN', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    CSS: { name: 'SF Airlines', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#1E293B', accent: '#E31837', eng: '#1E293B', wingtip: '#E31837', textColor: '#1E293B', accentText: '#E31837', reg: 'B-2057', flag: 'CN', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    HYT: { name: 'YTO Cargo', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#5A2D82', accent: '#FF6600', eng: '#5A2D82', wingtip: '#5A2D82', textColor: '#5A2D82', accentText: '#FF6600', reg: 'B-2120', flag: 'CN', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    GTI: { name: 'ATLAS AIR', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#003366', accent: '#F2A900', eng: '#FFFFFF', wingtip: '#003366', textColor: '#003366', accentText: '#F2A900', reg: 'N856GT', flag: 'US', metal: 0.10, rough: 0.28, clearcoat: 0.50 },
    AZG: { name: 'Silk Way West', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#E2E8F0', tail: '#004A99', accent: '#00A3E0', eng: '#004A99', wingtip: '#00A3E0', textColor: '#004A99', accentText: '#00A3E0', reg: 'VP-BBQ', flag: 'AZ', metal: 0.12, rough: 0.26, clearcoat: 0.52 },
    KMI: { name: 'K-MILE', sub: 'ASIA', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#F97316', accent: '#003B71', eng: '#F97316', wingtip: '#F97316', textColor: '#003B71', accentText: '#F97316', reg: 'HS-KMA', flag: 'TH', metal: 0.10, rough: 0.28, clearcoat: 0.48 },
    RMY: { name: 'RAYA AIRWAYS', sub: '', logo: 'stripe', body: '#FFFFFF', belly: '#F4F5F7', tail: '#0038A8', accent: '#FCD116', eng: '#0038A8', wingtip: '#FCD116', textColor: '#0038A8', accentText: '#FCD116', reg: '9M-RXB', flag: 'MY', metal: 0.10, rough: 0.28, clearcoat: 0.48 }
  };

  const texCache = new Map();

  function getLivery(airlineCode) {
    const pfx = String(airlineCode || '').slice(0, 3).toUpperCase();
    return LIVERIES[pfx] || {
      name: pfx || 'AIRLINE', sub: '', logo: 'stripe',
      body: '#F8FAFC', belly: '#E2E8F0', tail: '#1E293B', accent: '#0284C7',
      eng: '#334155', wingtip: '#0284C7', textColor: '#0F172A', accentText: '#0284C7',
      reg: 'VV-001', flag: 'VN', metal: 0.12, rough: 0.26, clearcoat: 0.55
    };
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function finalizeTex(canvas, renderer, isColor) {
    const tex = new THREE.CanvasTexture(canvas);
    tex.flipY = true;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    tex.encoding = isColor ? THREE.sRGBEncoding : THREE.LinearEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  function drawFlag(ctx, code, x, y, w, h) {
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1.5;
    if (code === 'VN') {
      ctx.fillStyle = '#DA251D';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#FFCD00';
      ctx.beginPath();
      const cx = x + w * 0.5, cy = y + h * 0.5, r = h * 0.30;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + i * (Math.PI * 2 / 5);
        const ai = a + Math.PI / 5;
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        ctx.lineTo(cx + Math.cos(ai) * r * 0.4, cy + Math.sin(ai) * r * 0.4);
      }
      ctx.closePath();
      ctx.fill();
    } else if (code === 'US') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#B22234';
      for (let i = 0; i < 7; i += 1) {
        if (i % 2 === 0) ctx.fillRect(x, y + (i / 7) * h, w, h / 7);
      }
      ctx.fillStyle = '#3C3B6E';
      ctx.fillRect(x, y, w * 0.44, h * 0.56);
    } else if (code === 'SG') {
      ctx.fillStyle = '#EF3340';
      ctx.fillRect(x, y, w, h * 0.5);
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y + h * 0.5, w, h * 0.5);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(x + w * 0.25, y + h * 0.25, h * 0.16, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#EF3340';
      ctx.beginPath();
      ctx.arc(x + w * 0.30, y + h * 0.25, h * 0.14, 0, Math.PI * 2);
      ctx.fill();
    } else if (code === 'JP') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#BC002D';
      ctx.beginPath();
      ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.28, 0, Math.PI * 2);
      ctx.fill();
    } else if (code === 'KR') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#CD2E3A';
      ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.26, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#0047A0';
      ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.26, 0, Math.PI); ctx.fill();
    } else if (code === 'FR') {
      ctx.fillStyle = '#002395'; ctx.fillRect(x, y, w / 3, h);
      ctx.fillStyle = '#FFFFFF'; ctx.fillRect(x + w / 3, y, w / 3, h);
      ctx.fillStyle = '#ED2939'; ctx.fillRect(x + (2 * w) / 3, y, w / 3, h);
    } else if (code === 'DE') {
      ctx.fillStyle = '#000000'; ctx.fillRect(x, y, w, h / 3);
      ctx.fillStyle = '#DD0000'; ctx.fillRect(x, y + h / 3, w, h / 3);
      ctx.fillStyle = '#FFCE00'; ctx.fillRect(x, y + (2 * h) / 3, w, h / 3);
    } else {
      ctx.fillStyle = '#003399';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#FFCC00';
      ctx.fillRect(x + w * 0.3, y + h * 0.4, w * 0.4, h * 0.2);
    }
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  // ==================== FUSELAGE PBR TEXTURES (2048 x 1024) ====================
  // Top half y∈[0,512]: Starboard (+Z) — u=0 tail LEFT, u=1 nose RIGHT
  // Bottom half y∈[512,1024]: Port (-Z) — u=0 nose LEFT, u=1 tail RIGHT
  function getDoorList(spec) {
    if (spec.cargo) return [0.81]; // single forward L1/R1 crew door
    if (spec.doors >= 5) return [0.16, 0.36, 0.52, 0.68, 0.83];
    if (spec.doors === 4) return [0.17, 0.38, 0.60, 0.82];
    if (spec.doors === 3) return [0.20, 0.52, 0.81];
    return [0.22, 0.79];
  }

  function getFuselageTextures(liv, spec, renderer) {
    const typeKey = `${spec.len.toFixed(1)}_${spec.cargo ? 'F' : 'P'}_${spec.doors}_${spec.mask ? 'M' : 'N'}`;
    const mapKey = `fuse_map_${liv.name}_${liv.tail}_${liv.body}_${typeKey}`;
    const roughKey = `fuse_rough_${typeKey}`;
    const bumpKey = `fuse_bump_${typeKey}`;
    const emKey = spec.cargo ? null : `fuse_em_${typeKey}`;

    // 1. Albedo / Livery Map (2048x1024)
    if (!texCache.has(mapKey)) {
      const W = 2048, H = 1024, BAND = 512;
      const c = makeCanvas(W, H);
      const ctx = c.getContext('2d');

      const drawSide = (bandY, isPort) => {
        const toX = (u) => isPort ? (1.0 - u) * W : u * W;
        const eqY = bandY + BAND * 0.5; // side equator

        // Base fuselage paint gradient (subtle ambient occlusion at belly & crown highlights)
        const bgGrad = ctx.createLinearGradient(0, bandY, 0, bandY + BAND);
        bgGrad.addColorStop(0.00, liv.body);
        bgGrad.addColorStop(0.55, liv.body);
        bgGrad.addColorStop(0.76, liv.belly);
        bgGrad.addColorStop(1.00, '#cbd5e1');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, bandY, W, BAND);

        // Very subtle belly grime & wing-root AO darkening
        const aoGrad = ctx.createLinearGradient(0, bandY + BAND * 0.66, 0, bandY + BAND);
        aoGrad.addColorStop(0, 'rgba(15,23,42,0)');
        aoGrad.addColorStop(1, 'rgba(15,23,42,0.16)');
        ctx.fillStyle = aoGrad;
        ctx.fillRect(0, bandY + BAND * 0.66, W, BAND * 0.34);

        // Wing-root AO shadow patch
        const wx = toX(0.5 + (spec.wingPos || 0));
        const wg = ctx.createRadialGradient(wx, bandY + BAND * 0.72, 18, wx, bandY + BAND * 0.72, 220);
        wg.addColorStop(0, 'rgba(15,23,42,0.22)');
        wg.addColorStop(1, 'rgba(15,23,42,0)');
        ctx.fillStyle = wg;
        ctx.fillRect(0, bandY + BAND * 0.4, W, BAND * 0.6);

        // Aluminum panel seams & subtle circumferential frames
        ctx.strokeStyle = 'rgba(15,23,42,0.065)';
        ctx.lineWidth = 1.4;
        for (let u = 0.08; u < 0.94; u += 0.045) {
          const px = toX(u);
          ctx.beginPath(); ctx.moveTo(px, bandY + 12); ctx.lineTo(px, bandY + BAND - 12); ctx.stroke();
        }
        ctx.strokeStyle = 'rgba(15,23,42,0.045)';
        for (let fy = 96; fy < BAND - 64; fy += 78) {
          ctx.beginPath(); ctx.moveTo(0, bandY + fy); ctx.lineTo(W, bandY + fy); ctx.stroke();
        }

        // Airline-specific cheatlines / fuselage color sweeps
        if (liv.logo === 'sia') {
          const xTail = toX(0.08), xNose = toX(0.89);
          ctx.fillStyle = '#072146';
          ctx.beginPath();
          ctx.moveTo(xTail, eqY + 26);
          ctx.lineTo(xNose, eqY + 22);
          ctx.lineTo(xNose, eqY + 46);
          ctx.lineTo(xTail, eqY + 52);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#F99F1C';
          ctx.beginPath();
          ctx.moveTo(xTail, eqY + 12);
          ctx.lineTo(xNose, eqY + 10);
          ctx.lineTo(xNose, eqY + 23);
          ctx.lineTo(xTail, eqY + 27);
          ctx.closePath();
          ctx.fill();
        } else if (liv.logo === 'pacific') {
          // Midnight navy belly sweeping sharply upward at tail + warm orange ribbon
          ctx.fillStyle = '#0C1434';
          ctx.beginPath();
          ctx.moveTo(toX(0.0), bandY);
          ctx.lineTo(toX(0.24), bandY);
          ctx.quadraticCurveTo(toX(0.32), eqY + 35, toX(0.55), eqY + 56);
          ctx.lineTo(toX(0.96), eqY + 86);
          ctx.lineTo(toX(1.0), bandY + BAND);
          ctx.lineTo(toX(0.0), bandY + BAND);
          ctx.closePath();
          ctx.fill();

          ctx.strokeStyle = '#FCA741';
          ctx.lineWidth = 14;
          ctx.beginPath();
          ctx.moveTo(toX(0.24), bandY + 14);
          ctx.quadraticCurveTo(toX(0.34), eqY + 26, toX(0.62), eqY + 50);
          ctx.lineTo(toX(0.94), eqY + 76);
          ctx.stroke();

          ctx.strokeStyle = '#F97316';
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(toX(0.25), bandY + 28);
          ctx.quadraticCurveTo(toX(0.35), eqY + 40, toX(0.62), eqY + 62);
          ctx.lineTo(toX(0.94), eqY + 86);
          ctx.stroke();
        } else if (liv.logo === 'lotus') {
          ctx.fillStyle = '#D99E09';
          ctx.fillRect(Math.min(toX(0.08), toX(0.92)), eqY + 28, Math.abs(toX(0.92) - toX(0.08)), 10);
        } else if (liv.logo === 'fedex') {
          // FedEx clean white fuselage + faint metallic grey belly + purple tail fairing wash
          ctx.fillStyle = '#E5E9F0';
          ctx.fillRect(0, eqY + 68, W, BAND - (eqY + 68 - bandY));
        } else if (liv.logo === 'korean') {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, eqY + 22, W, 16);
          ctx.fillStyle = '#C7D3DF';
          ctx.fillRect(0, eqY + 38, W, BAND * 0.5 - 38);
        } else if (liv.logo === 'emirates') {
          ctx.fillStyle = '#D4AF37';
          ctx.fillRect(Math.min(toX(0.14), toX(0.88)), eqY + 58, Math.abs(toX(0.88) - toX(0.14)), 8);
        } else if (liv.logo === 'vietjet') {
          ctx.fillStyle = '#E52620';
          ctx.beginPath();
          ctx.moveTo(toX(0.0), bandY);
          ctx.lineTo(toX(0.26), bandY);
          ctx.lineTo(toX(0.18), bandY + BAND);
          ctx.lineTo(toX(0.0), bandY + BAND);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = '#FFCD00';
          ctx.fillRect(Math.min(toX(0.18), toX(0.32)), eqY - 12, Math.abs(toX(0.32) - toX(0.18)), 12);
        } else if (liv.logo !== 'jal' && liv.logo !== 'afr') {
          ctx.fillStyle = liv.accent;
          ctx.fillRect(Math.min(toX(0.12), toX(0.90)), eqY + 24, Math.abs(toX(0.90) - toX(0.12)), 11);
        }

        // Dielectric radome collar demarcation ring near nose
        const radX = toX(0.942);
        ctx.fillStyle = liv.logo === 'box' ? '#EAB308' : (liv.body === '#007C99' ? '#006880' : '#F3F4F6');
        if (isPort) ctx.fillRect(0, bandY, radX, BAND);
        else ctx.fillRect(radX, bandY, W - radX, BAND);
        ctx.strokeStyle = 'rgba(30,41,59,0.28)';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(radX, bandY); ctx.lineTo(radX, bandY + BAND); ctx.stroke();

        // A359 signature cockpit "raccoon mask" painted edge wrap near nose (behind real 3D glass!)
        if (spec.mask) {
          const mStart = toX(0.865), mEnd = toX(0.922);
          ctx.fillStyle = '#0B1120';
          ctx.beginPath();
          ctx.moveTo(mStart, bandY + 115);
          ctx.quadraticCurveTo((mStart + mEnd) * 0.5, bandY + 95, mEnd, bandY + 135);
          ctx.lineTo(mEnd, bandY + 195);
          ctx.quadraticCurveTo((mStart + mEnd) * 0.5, bandY + 215, mStart, bandY + 185);
          ctx.closePath();
          ctx.fill();
        }

        // APU exhaust soot weathering near tail cone
        const apuX = toX(0.03);
        const apuG = ctx.createRadialGradient(apuX, eqY - 12, 4, apuX, eqY - 12, 72);
        apuG.addColorStop(0, 'rgba(30,30,30,0.28)');
        apuG.addColorStop(1, 'rgba(30,30,30,0)');
        ctx.fillStyle = apuG;
        ctx.fillRect(0, bandY, W, BAND);

        // Passenger Cabin Windows vs Freighter Main Cargo Door
        const doorUs = getDoorList(spec);
        if (spec.cargo) {
          // Freighter: NO passenger windows!
          if (spec.mainCargoDoorPort && isPort) {
            const dx1 = toX(0.755), dx2 = toX(0.655);
            const dw = Math.abs(dx2 - dx1);
            const dl = Math.min(dx1, dx2);
            ctx.fillStyle = 'rgba(15,23,42,0.06)';
            ctx.fillRect(dl, eqY - 62, dw, 108);
            ctx.strokeStyle = 'rgba(30,41,59,0.72)';
            ctx.lineWidth = 4;
            ctx.strokeRect(dl, eqY - 62, dw, 108);
            // Inner door frame latches
            ctx.strokeStyle = 'rgba(180,83,9,0.65)';
            ctx.lineWidth = 2;
            ctx.strokeRect(dl + 8, eqY - 54, dw - 16, 92);
          }
          // Lower belly cargo hatches (right/starboard side typical)
          if (!isPort) {
            [0.32, 0.72].forEach(cu => {
              const cx = toX(cu);
              ctx.strokeStyle = 'rgba(30,41,59,0.48)';
              ctx.lineWidth = 2.5;
              ctx.strokeRect(cx - 26, eqY + 72, 52, 42);
            });
          }
          // Subtle aluminum skin repair patch
          ctx.fillStyle = 'rgba(148,163,184,0.16)';
          ctx.fillRect(toX(0.42) - 18, eqY - 22, 36, 22);
        } else {
          // Authentic row of oval passenger windows with sky reflection gradient
          const winY = eqY - 8;
          const stepU = spec.len > 52 ? 0.0115 : 0.015;
          for (let u = 0.21; u <= 0.805; u += stepU) {
            if (doorUs.some(du => Math.abs(u - du) < 0.021)) continue;
            const px = toX(u);
            const wG = ctx.createLinearGradient(0, winY - 12, 0, winY + 12);
            wG.addColorStop(0, '#0f172a');
            wG.addColorStop(0.55, '#1e293b');
            wG.addColorStop(1, '#334155');
            ctx.fillStyle = wG;
            ctx.strokeStyle = 'rgba(148,163,184,0.55)';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.ellipse(px, winY, 5.2, 8.6, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
        }

        // Doors (crew/passenger + emergency escape markings)
        doorUs.forEach(du => {
          const dx = toX(du);
          ctx.strokeStyle = 'rgba(30,41,59,0.68)';
          ctx.lineWidth = 3;
          ctx.strokeRect(dx - 15, eqY - 34, 30, 88);
          ctx.fillStyle = 'rgba(15,23,42,0.12)';
          ctx.fillRect(dx - 15, eqY - 34, 30, 88);
          // Door window
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(dx - 5, eqY - 22, 10, 14);
        });

        // Subtle dirt streak aft of belly & doors
        ctx.fillStyle = 'rgba(51,65,85,0.06)';
        ctx.fillRect(Math.min(toX(0.08), toX(0.52)), eqY + 94, Math.abs(toX(0.52) - toX(0.08)), 22);

        // Airline Titles (ALWAYS drawn left-to-right and upright!)
        ctx.save();
        ctx.textBaseline = 'middle';
        if (liv.logo === 'fedex') {
          const tx = isPort ? toX(0.84) : toX(0.50);
          ctx.font = '900 132px Arial, sans-serif';
          ctx.fillStyle = '#4D148C';
          ctx.fillText('Fed', tx, eqY - 40);
          const fedW = ctx.measureText('Fed').width;
          ctx.fillStyle = '#FF6600';
          ctx.fillText('Ex', tx + fedW - 8, eqY - 40);
          ctx.font = '700 40px Arial, sans-serif';
          ctx.fillStyle = '#4D148C';
          ctx.fillText('Express', tx + fedW + 2, eqY + 34);
        } else if (liv.logo === 'sia') {
          const tx = isPort ? toX(0.79) : toX(0.52);
          ctx.font = '700 44px Georgia, serif';
          ctx.fillStyle = '#072146';
          ctx.fillText('SINGAPORE AIRLINES', tx, eqY - 56);
        } else if (liv.logo === 'pacific') {
          const tx = isPort ? toX(0.78) : toX(0.53);
          ctx.font = '800 50px Arial, sans-serif';
          ctx.fillStyle = '#0C1434';
          ctx.fillText('Pacific Airlines', tx, eqY - 56);
        } else {
          const tx = isPort ? toX(0.78) : toX(0.53);
          ctx.font = '800 48px Arial, sans-serif';
          ctx.fillStyle = liv.textColor;
          ctx.fillText(liv.name, tx, eqY - 54);
        }
        ctx.restore();

        // Flag + Registration Number near rear fuselage (upright L->R!)
        const rxAnchor = isPort ? toX(0.28) : toX(0.14);
        drawFlag(ctx, liv.flag, rxAnchor, eqY - 56, 36, 24);
        ctx.font = '700 22px monospace';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = (liv.logo === 'pacific' || liv.body === '#007C99') ? '#FFFFFF' : '#1e293b';
        ctx.fillText(liv.reg, rxAnchor + 46, eqY - 44);
      };

      drawSide(0, false);   // Starboard (+Z) top band
      drawSide(512, true);  // Port (-Z) bottom band
      texCache.set(mapKey, finalizeTex(c, renderer, true));
    }

    // 2. Roughness Map (1024x512, linear)
    if (!texCache.has(roughKey)) {
      const W = 1024, H = 512, BAND = 256;
      const c = makeCanvas(W, H);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#424242'; // glossy clearcoat paint (~0.26)
      ctx.fillRect(0, 0, W, H);

      [false, true].forEach(isPort => {
        const bandY = isPort ? BAND : 0;
        const toX = (u) => isPort ? (1.0 - u) * W : u * W;
        const eqY = bandY + BAND * 0.5;
        // Matte dielectric radome nose
        const radX = toX(0.942);
        ctx.fillStyle = '#999999';
        if (isPort) ctx.fillRect(0, bandY, radX, BAND);
        else ctx.fillRect(radX, bandY, W - radX, BAND);
        // Slightly rougher belly
        ctx.fillStyle = '#686868';
        ctx.fillRect(0, bandY + BAND * 0.72, W, BAND * 0.28);
        // Ultra-glossy cabin windows
        if (!spec.cargo) {
          ctx.fillStyle = '#141414';
          const stepU = spec.len > 52 ? 0.0115 : 0.015;
          for (let u = 0.21; u <= 0.805; u += stepU) {
            ctx.beginPath();
            ctx.ellipse(toX(u), eqY - 4, 2.8, 4.4, 0, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      });
      texCache.set(roughKey, finalizeTex(c, renderer, false));
    }

    // 3. Bump Map (1024x512, linear — panel lines, frames, rivets, door seams)
    if (!texCache.has(bumpKey)) {
      const W = 1024, H = 512, BAND = 256;
      const c = makeCanvas(W, H);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#808080';
      ctx.fillRect(0, 0, W, H);

      [false, true].forEach(isPort => {
        const bandY = isPort ? BAND : 0;
        const toX = (u) => isPort ? (1.0 - u) * W : u * W;
        const eqY = bandY + BAND * 0.5;
        ctx.strokeStyle = '#525252';
        ctx.lineWidth = 1;
        for (let u = 0.08; u < 0.94; u += 0.045) {
          const px = toX(u);
          ctx.beginPath(); ctx.moveTo(px, bandY + 6); ctx.lineTo(px, bandY + BAND - 6); ctx.stroke();
          // Faint rivet dots
          ctx.fillStyle = '#606060';
          for (let ry = 24; ry < BAND - 24; ry += 16) {
            ctx.fillRect(px + 2, bandY + ry, 1.5, 1.5);
          }
        }
        getDoorList(spec).forEach(du => {
          ctx.strokeStyle = '#383838';
          ctx.lineWidth = 1.6;
          ctx.strokeRect(toX(du) - 8, eqY - 18, 16, 44);
        });
        if (spec.mainCargoDoorPort && isPort) {
          const dl = Math.min(toX(0.755), toX(0.655));
          ctx.strokeStyle = '#2d2d2d';
          ctx.lineWidth = 2.2;
          ctx.strokeRect(dl, eqY - 31, Math.abs(toX(0.755) - toX(0.655)), 54);
        }
      });
      texCache.set(bumpKey, finalizeTex(c, renderer, false));
    }

    // 4. Emissive Cabin Window Map (1024x512, null for freighters!)
    if (emKey && !texCache.has(emKey)) {
      const W = 1024, H = 512, BAND = 256;
      const c = makeCanvas(W, H);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);
      const doorUs = getDoorList(spec);
      [false, true].forEach(isPort => {
        const bandY = isPort ? BAND : 0;
        const toX = (u) => isPort ? (1.0 - u) * W : u * W;
        const eqY = bandY + BAND * 0.5;
        const stepU = spec.len > 52 ? 0.0115 : 0.015;
        let idx = 0;
        for (let u = 0.21; u <= 0.805; u += stepU) {
          idx++;
          if (doorUs.some(du => Math.abs(u - du) < 0.021)) continue;
          // Vary warm cabin glow naturally (some window shades pulled down!)
          if ((idx * 7) % 11 === 0) continue;
          ctx.fillStyle = (idx % 3 === 0) ? '#ffe09c' : '#ffcf7a';
          ctx.beginPath();
          ctx.ellipse(toX(u), eqY - 4, 2.5, 4.1, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      texCache.set(emKey, finalizeTex(c, renderer, true));
    }

    return {
      map: texCache.get(mapKey),
      roughnessMap: texCache.get(roughKey),
      bumpMap: texCache.get(bumpKey),
      emissiveMap: emKey ? texCache.get(emKey) : null
    };
  }

  // ==================== VERTICAL TAIL PBR TEXTURE (1024 x 1024) ====================
  // Top half y∈[0,512]: Starboard (+Z) — u=0 TE left, u=1 LE right
  // Bottom half y∈[512,1024]: Port (-Z) — u=0 LE left, u=1 TE right
  function getTailTexture(liv, renderer) {
    const key = `tail_v2_${liv.name}_${liv.tail}_${liv.logo}`;
    if (texCache.has(key)) return texCache.get(key);

    const W = 1024, H = 1024, BAND = 512;
    const c = makeCanvas(W, H);
    const ctx = c.getContext('2d');

    const drawTailSide = (bandY, isPort) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, bandY, W, BAND);
      ctx.clip();

      ctx.fillStyle = liv.tail;
      ctx.fillRect(0, bandY, W, BAND);

      // Subtle panel seams & rudder hinge line
      ctx.strokeStyle = 'rgba(255,255,255,0.09)';
      ctx.lineWidth = 2;
      for (let y = 90; y < BAND; y += 90) {
        ctx.beginPath(); ctx.moveTo(0, bandY + y); ctx.lineTo(W, bandY + y); ctx.stroke();
      }
      const rudderX = isPort ? W * 0.72 : W * 0.28;
      ctx.strokeStyle = 'rgba(0,0,0,0.28)';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(rudderX, bandY); ctx.lineTo(rudderX, bandY + BAND); ctx.stroke();

      // Tail emblem drawn upright and L->R on both sides!
      if (liv.logo === 'fedex') {
        ctx.font = '900 186px Arial, sans-serif';
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        const tx = isPort ? 160 : 250;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText('Fed', tx, bandY + 275);
        const fw = ctx.measureText('Fed').width;
        ctx.fillStyle = '#FF6600';
        ctx.fillText('Ex', tx + fw - 12, bandY + 275);
      } else if (liv.logo === 'sia') {
        // Golden SilverKris bird motif sweeping up toward trailing edge
        ctx.save();
        ctx.translate(isPort ? 500 : 524, bandY + 280);
        if (!isPort) ctx.scale(-1, 1);
        ctx.fillStyle = '#F99F1C';
        ctx.beginPath();
        ctx.moveTo(-210, 170);
        ctx.quadraticCurveTo(-40, -60, 220, -190);
        ctx.quadraticCurveTo(100, -10, 20, 60);
        ctx.quadraticCurveTo(140, 80, 195, 130);
        ctx.quadraticCurveTo(20, 95, -210, 170);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = '#072146';
        ctx.lineWidth = 10;
        ctx.beginPath(); ctx.moveTo(-30, 30); ctx.lineTo(130, -50); ctx.stroke();
        ctx.restore();
      } else if (liv.logo === 'pacific') {
        ctx.fillStyle = '#FCA741';
        ctx.beginPath();
        if (isPort) {
          ctx.moveTo(0, bandY + 460);
          ctx.quadraticCurveTo(440, bandY + 280, W, bandY + 120);
          ctx.lineTo(W, bandY + 250);
          ctx.quadraticCurveTo(460, bandY + 400, 0, bandY + 512);
        } else {
          ctx.moveTo(W, bandY + 460);
          ctx.quadraticCurveTo(584, bandY + 280, 0, bandY + 120);
          ctx.lineTo(0, bandY + 250);
          ctx.quadraticCurveTo(564, bandY + 400, W, bandY + 512);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(isPort ? 440 : 584, bandY + 235, 38, 0, Math.PI * 2);
        ctx.fill();
      } else if (liv.logo === 'lotus') {
        ctx.fillStyle = '#D99E09';
        const cx = W * 0.5, cy = bandY + 315;
        for (let i = -2; i <= 2; i++) {
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(i * 0.34);
          ctx.beginPath();
          ctx.ellipse(0, -108, 32, 92, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      } else if (liv.logo === 'vietjet') {
        ctx.fillStyle = '#FFCD00';
        ctx.beginPath();
        ctx.moveTo(120, bandY + 440); ctx.lineTo(860, bandY + 90);
        ctx.lineTo(940, bandY + 190); ctx.lineTo(280, bandY + 490);
        ctx.closePath(); ctx.fill();
      } else if (liv.logo === 'bamboo') {
        ctx.fillStyle = '#0284C7';
        ctx.fillRect(0, bandY + 330, W, 182);
        ctx.fillStyle = '#84CC16';
        [380, 500, 620].forEach((bx, idx) => ctx.fillRect(bx, bandY + 90 + idx * 35, 34, 420));
      } else if (liv.logo === 'jal') {
        ctx.strokeStyle = '#DC2626'; ctx.lineWidth = 34;
        ctx.beginPath(); ctx.arc(W * 0.5, bandY + 260, 148, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#DC2626';
        ctx.beginPath();
        ctx.moveTo(W * 0.5 - 110, bandY + 250);
        ctx.lineTo(W * 0.5 + 105, bandY + 185);
        ctx.lineTo(W * 0.5 + 30, bandY + 295);
        ctx.closePath(); ctx.fill();
      } else if (liv.logo === 'ups') {
        ctx.fillStyle = '#FFB500';
        ctx.beginPath();
        ctx.moveTo(280, bandY + 130); ctx.lineTo(744, bandY + 130);
        ctx.lineTo(744, bandY + 290);
        ctx.quadraticCurveTo(512, bandY + 420, 280, bandY + 290);
        ctx.closePath(); ctx.fill();
      } else if (liv.logo === 'afr') {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, bandY, W, BAND);
        ctx.fillStyle = '#002157';
        ctx.fillRect(140, bandY + 90, 90, 380);
        ctx.fillStyle = '#FF0000';
        ctx.beginPath(); ctx.moveTo(520, bandY + 460); ctx.lineTo(840, bandY + 80); ctx.lineTo(940, bandY + 80); ctx.lineTo(660, bandY + 460); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = liv.accent;
        ctx.beginPath();
        ctx.moveTo(0, bandY + 420); ctx.lineTo(W, bandY + 130);
        ctx.lineTo(W, bandY + 260); ctx.lineTo(0, bandY + 512);
        ctx.closePath(); ctx.fill();
      }

      ctx.restore();
    };

    drawTailSide(0, false);   // Starboard (+Z)
    drawTailSide(512, true);  // Port (-Z)

    const tex = finalizeTex(c, renderer, true);
    texCache.set(key, tex);
    return tex;
  }

  // ==================== WING PBR TEXTURES (1024 x 1024) ====================
  // u: 0 (root) -> 1 (tip), v: 1 (leading edge) -> 0 (trailing edge)
  function getWingTextures(renderer) {
    const key = 'wing_pbr_shared';
    if (texCache.has(key)) return texCache.get(key);

    const S = 1024;
    const cm = makeCanvas(S, S);
    const ctx = cm.getContext('2d');
    ctx.fillStyle = '#dce2ea';
    ctx.fillRect(0, 0, S, S);

    // Metallic silver leading-edge anti-ice slat band (top of canvas v=1)
    const leGrad = ctx.createLinearGradient(0, 0, 0, 95);
    leGrad.addColorStop(0, '#c8d1dc');
    leGrad.addColorStop(0.75, '#e2e8f0');
    leGrad.addColorStop(1, '#dce2ea');
    ctx.fillStyle = leGrad;
    ctx.fillRect(0, 0, S, 95);

    // Structural wing panel ribs & spars
    ctx.strokeStyle = 'rgba(30,41,59,0.14)';
    ctx.lineWidth = 2;
    for (let x = 64; x < S; x += 84) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
    }
    [95, 290, 720].forEach(y => {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
    });

    // Dark-grey anti-slip wing-walk area + NO STEP warnings
    ctx.fillStyle = '#8b95a3';
    ctx.fillRect(36, 260, 440, 390);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 4;
    ctx.strokeRect(36, 260, 440, 390);
    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 3;
    ctx.strokeRect(500, 740, 420, 120);
    ctx.fillStyle = '#dc2626';
    ctx.font = '800 28px Arial, sans-serif';
    ctx.fillText('NO STEP', 610, 810);

    // Subtle hydraulic/grime streaks aft of flap tracks
    [160, 340, 520, 700].forEach(fx => {
      const g = ctx.createLinearGradient(fx, 680, fx, S);
      g.addColorStop(0, 'rgba(30,41,59,0.16)');
      g.addColorStop(1, 'rgba(30,41,59,0)');
      ctx.fillStyle = g;
      ctx.fillRect(fx - 10, 680, 20, S - 680);
    });

    // Roughness map (matte walkway, shiny leading edge)
    const cr = makeCanvas(512, 512);
    const rctx = cr.getContext('2d');
    rctx.fillStyle = '#5c5c5c';
    rctx.fillRect(0, 0, 512, 512);
    rctx.fillStyle = '#303030'; // smooth metallic leading edge
    rctx.fillRect(0, 0, 512, 46);
    rctx.fillStyle = '#c8c8c8'; // rough anti-slip wing-walk
    rctx.fillRect(18, 130, 220, 195);

    // Bump map (panel lines)
    const cb = makeCanvas(512, 512);
    const bctx = cb.getContext('2d');
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, 512, 512);
    bctx.strokeStyle = '#505050';
    bctx.lineWidth = 1.4;
    for (let x = 32; x < 512; x += 42) {
      bctx.beginPath(); bctx.moveTo(x, 0); bctx.lineTo(x, 512); bctx.stroke();
    }
    [48, 145, 360].forEach(y => {
      bctx.beginPath(); bctx.moveTo(0, y); bctx.lineTo(512, y); bctx.stroke();
    });

    const bundle = {
      map: finalizeTex(cm, renderer, true),
      roughnessMap: finalizeTex(cr, renderer, false),
      bumpMap: finalizeTex(cb, renderer, false)
    };
    texCache.set(key, bundle);
    return bundle;
  }

  // ==================== SPINNER SPIRAL TEXTURE (128 x 128) ====================
  function getSpinnerTexture(renderer) {
    const key = 'spinner_spiral';
    if (texCache.has(key)) return texCache.get(key);
    const S = 128;
    const c = makeCanvas(S, S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#181c24';
    ctx.fillRect(0, 0, S, S);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(0, S * 0.2);
    ctx.quadraticCurveTo(S * 0.5, S * 0.45, S, S * 0.85);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, S * 1.2 - S);
    ctx.quadraticCurveTo(S * 0.5, S * 0.0, S, S * 0.12);
    ctx.stroke();
    const tex = finalizeTex(c, renderer, true);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    texCache.set(key, tex);
    return tex;
  }

  window.VVTS.AIRCRAFT_LIVERIES = {
    LIVERIES,
    getLivery,
    getFuselageTextures,
    getTailTexture,
    getWingTextures,
    getSpinnerTexture,
    texCache
  };
})();
