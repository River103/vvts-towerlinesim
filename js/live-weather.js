/* ============================================================================
   VVTS TowerLineSim — Real-Time Live Weather for Tan Son Nhat (VVTS / SGN)
   Uses Open-Meteo free CORS API (no API key required) at 10.8188N, 106.6519E
   Falls back gracefully to simulated HCMC weather when offline.
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  const VVTS_LAT = 10.8188;
  const VVTS_LON = 106.6519;

  // WMO weather_code -> aviation condition & METAR weather group
  function decodeWmo(code) {
    if (code >= 95) return { cond: 'storm',  wxStr: 'TSRA',  vis: '4000', cloud: 'CB018',  label: 'Dông sét' };
    if (code >= 80) return { cond: 'rain',   wxStr: 'SHRA',  vis: '5000', cloud: 'BKN015', label: 'Mưa rào' };
    if (code >= 61) return { cond: 'rain',   wxStr: 'RA',    vis: '6000', cloud: 'OVC015', label: 'Mưa' };
    if (code >= 51) return { cond: 'rain',   wxStr: 'DZ',    vis: '7000', cloud: 'BKN018', label: 'Mưa phùn' };
    if (code >= 45) return { cond: 'cloudy', wxStr: 'BR',    vis: '3000', cloud: 'SCT010', label: 'Sương mù' };
    if (code === 3) return { cond: 'cloudy', wxStr: '',      vis: '9999', cloud: 'OVC025', label: 'Nhiều mây' };
    if (code === 2) return { cond: 'partly', wxStr: '',      vis: '9999', cloud: 'SCT025', label: 'Mây rải rác' };
    if (code === 1) return { cond: 'clear',  wxStr: '',      vis: '9999', cloud: 'FEW025', label: 'Ít mây' };
    return                 { cond: 'clear',  wxStr: '',      vis: '9999', cloud: 'CAVOK',  label: 'Trời quang' };
  }

  function pad(n, len = 2) {
    return String(Math.round(n)).padStart(len, '0');
  }

  function formatMetar(d) {
    const now = new Date();
    const zTime = `${pad(now.getUTCDate())}${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}Z`;
    const windStr = d.windKt < 2
      ? 'VRB02KT'
      : `${pad(d.windDirDeg, 3)}${pad(d.windKt, 2)}KT`;
    const wxPart = d.wxStr ? ` ${d.wxStr}` : '';
    return `VVTS ${zTime} ${windStr} ${d.vis}${wxPart} ${d.cloud} ${Math.round(d.tempC)}/${Math.round(d.dewC)} Q${Math.round(d.qnh)}`;
  }

  function getActiveRwyDir(windDirDeg) {
    // Prefer RWY 25R/25L (heading ~250°) for winds 160–340°, else 07L/07R
    return (windDirDeg >= 160 && windDirDeg <= 340) ? '25' : '07';
  }

  async function fetchLiveWeather() {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${VVTS_LAT}&longitude=${VVTS_LON}` +
      `&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m` +
      `&wind_speed_unit=kn&timezone=Asia%2FHo_Chi_Minh`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const cur = json && json.current;
    if (!cur) throw new Error('Missing current weather payload');

    const wmo = decodeWmo(Number(cur.weather_code || 0));
    const tempC = Number(cur.temperature_2m ?? 30);
    const rh = Number(cur.relative_humidity_2m ?? 70);
    const dewC = tempC - (100 - rh) / 5; // simple accurate tropical dewpoint approx
    const windDirDeg = Number(cur.wind_direction_10m ?? 250);
    const windKt = Math.max(0, Math.round(Number(cur.wind_speed_10m ?? 8)));
    const qnh = Math.round(Number(cur.surface_pressure ?? 1010));
    const cloudCover = Number(cur.cloud_cover ?? 35);
    const precip = Number(cur.precipitation ?? 0);

    const data = {
      live: true,
      source: 'Open-Meteo Live (VVTS)',
      cond: precip > 0.3 && wmo.cond !== 'storm' ? 'rain' : wmo.cond,
      label: wmo.label,
      wxStr: wmo.wxStr,
      vis: wmo.vis,
      cloud: wmo.cloud,
      cloudCover,
      precip,
      tempC,
      dewC,
      windDirDeg,
      windKt,
      qnh,
      rwyDir: getActiveRwyDir(windDirDeg),
      updatedAt: new Date()
    };
    data.metar = formatMetar(data);
    return data;
  }

  window.VVTS.WEATHER = {
    fetchLiveWeather,
    decodeWmo
  };
})();
