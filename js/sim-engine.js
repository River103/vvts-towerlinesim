/* ============================================================================
   VVTS TowerLineSim — Core Simulation Engine, RIMCAS Safety, Wake Timer & UI
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  const D = () => window.VVTS.DATA;
  const A = () => window.VVTS.AUDIO;
  const PH = () => window.VVTS.PHRASEOLOGY;
  const TUT = () => window.VVTS.TUTORIAL;
  const R2 = () => window.VVTS.RENDER2D;
  const R3 = () => window.VVTS.RENDER3D;

  // Global Simulator State
  let flights = [];
  let selectedId = null;
  let stripFilter = 'ALL'; // ALL | ARR | DEP
  let activePosition = 'ALL'; // ALL | CLR | GND1 | GND2 | TWR
  let windDir = '25'; // '25' => ARR 25R, DEP 25L | '07' => ARR 07L, DEP 07R
  let qnh = 1010;
  let atisCode = 'K';
  let currentScenario = 'guided';
  let viewMode = '2d'; // '2d' | '3d'
  let simSpeed = 1;
  let paused = false;
  let simClockSec = 14 * 3600 + 15 * 60;
  let handledCount = 0;
  let safetyScore = 100;
  let conflictIds = new Set();
  let wakeTimers = {}; // { '25L': { cs, secLeft, type } }
  let spawnCounter = 0;
  let autoSpawnTimer = 0;
  let aiGlobalCooldown = 0;
  let rimcasCooldown = 0;
  let safeRecoveryTimer = 0;
  let lastFrameTs = performance.now();
  let pttSpaceHeld = false;
  let pttActive = false;

  const METAR_MAP = {
    '25': { text: 'VVTS 241430Z 25012KT 9999 FEW020 SCT080 29/23 Q1010 NOSIG', windSpoken: '250 degrees 12 knots' },
    '07': { text: 'VVTS 241430Z 07010KT 9999 FEW022 SCT090 28/23 Q1011 NOSIG', windSpoken: '070 degrees 10 knots' }
  };

  function getActiveRunways() {
    return windDir === '25'
      ? { arr: '25R', dep: '25L', arrId: '07L/25R', depId: '07R/25L' }
      : { arr: '07L', dep: '07R', arrId: '07L/25R', depId: '07R/25L' };
  }

  function formatClock(sec) {
    const h = String(Math.floor(sec / 3600) % 24).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(Math.floor(sec % 60)).padStart(2, '0');
    return `${h}:${m}:${s}`;
  }

  // ==================== LOGGING & ALERTS ====================
  function logRadio(sender, enText, type = 'atc', viText = '') {
    const box = document.getElementById('vhf-log');
    if (!box) return;
    const div = document.createElement('div');
    div.className = `log-entry ${type}`;
    div.innerHTML = `
      <div class="log-meta"><span class="log-sender">${escapeHtml(sender)}</span><span>${formatClock(simClockSec)}Z</span></div>
      <div>${escapeHtml(enText)}</div>
      ${viText ? `<div class="log-vi">${escapeHtml(viText)}</div>` : ''}
    `;
    box.prepend(div);
    while (box.children.length > 80) box.lastChild.remove();
  }

  function escapeHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function triggerRimcas(msg, penalty = 15) {
    if (rimcasCooldown > 0) return;
    rimcasCooldown = 3.5;
    safetyScore = Math.max(0, safetyScore - penalty);
    updateStats();
    const banner = document.getElementById('rimcas-banner');
    const txt = document.getElementById('rimcas-msg');
    if (banner && txt) {
      txt.textContent = msg;
      banner.classList.remove('hidden');
    }
    logRadio('RIMCAS', msg, 'warn');
    A().playRimcasAlert();
  }

  function updateStats() {
    const h = document.getElementById('stat-handled');
    const s = document.getElementById('stat-safety');
    const a = document.getElementById('stat-active');
    if (h) h.textContent = handledCount;
    if (s) {
      s.textContent = safetyScore + '%';
      s.className = safetyScore >= 85 ? 'stat-ok' : (safetyScore >= 60 ? 'stat-out' : 'stat-err');
    }
    if (a) a.textContent = flights.length;
  }

  // ==================== FLIGHT SPAWNING ====================
  function createFlight(tpl) {
    const data = D();
    const isArr = tpl.kind === 'ARR';
    const act = getActiveRunways();
    const gateId = data.NODES[tpl.gate] ? tpl.gate : (isArr ? '18' : '75');
    const gateNode = data.NODES[gateId];
    const id = `${tpl.cs}_${++spawnCounter}`;
    const pitchSeed = ((spawnCounter * 37) % 10 - 5) * 0.04;

    let x, y, deg, state, phaseText, altFt, speedKt, freq;
    if (isArr) {
      // Spawn far out at ~10.5 NM final relative to active runway threshold
      const arrRwy = data.RUNWAYS['07L/25R'];
      x = windDir === '25' ? (arrRwy.thrEastX + 1750) : (arrRwy.dthrWestX - 1750);
      y = arrRwy.y;
      deg = windDir === '25' ? 180 : 0;
      state = 'APPROACH';
      phaseText = `Tiếp cận ${act.arr} (10.5 NM final)`;
      altFt = 2900;
      speedKt = 165;
      freq = 'TWR';
    } else {
      x = gateNode.x;
      y = gateNode.y;
      deg = gateNode.noseDeg || 90;
      state = 'CLR_WAIT';
      phaseText = `Chờ cấp IFR (Bãi ${gateId} • ${gateNode.terminal})`;
      altFt = 0;
      speedKt = 0;
      freq = 'CLR';
    }

    const f = {
      id,
      cs: tpl.cs,
      ac: tpl.ac || 'A321',
      wtc: tpl.wtc || ((tpl.ac || '').match(/77|78|35|33|74|38/) ? 'H' : 'M'),
      kind: tpl.kind,
      gate: gateId,
      terminal: gateNode.terminal || 'T3',
      rwy: isArr ? act.arr : act.dep,
      destName: tpl.destName || 'Hanoi',
      origName: tpl.origName || 'Singapore',
      sid: tpl.sid || 'TANSON1A',
      star: tpl.star || 'BAVAS2B',
      alt: tpl.alt || 5000,
      squawk: String(2100 + ((spawnCounter * 173) % 700)),
      x, y, deg,
      state,
      phaseText,
      altFt,
      speedKt,
      freq,
      clearedIfr: false,
      clearedToLand: false,
      clearedTakeoff: false,
      holdManual: false,
      holdTargetNode: null,
      waypoints: [],
      wpIdx: 0,
      routeTaxiways: [],
      pitchOffset: pitchSeed,
      aiDelay: 0
    };

    flights.push(f);
    const tel = PH().telephony(f.cs);
    if (isOnMyFreq(f)) {
      if (isArr) {
        logRadio(f.cs, `Tan Son Nhat Tower, ${tel}, ${f.ac}, established ILS Runway ${f.rwy}.`, 'pilot', `Xin phép hạ cánh ĐCHC ${f.rwy} (về bãi ${f.gate} - ${f.terminal}).`);
      } else {
        logRadio(f.cs, `Tan Son Nhat Delivery, ${tel}, stand ${f.gate}, requesting IFR clearance to ${f.destName}, info ${atisCode}.`, 'pilot', `Xin huấn lệnh đường bay IFR đi ${f.destName}.`);
      }
    }
    updateStats();
    renderStrips();
    return f;
  }

  function getWtcForAc(ac) {
    if (ac === 'AT72') return 'L';
    if (ac === 'A388') return 'J';
    if (ac.match(/77|78|35|33|74|76/)) return 'H';
    return 'M';
  }

  function spawnRandomFlight(opts = {}) {
    const data = D();
    const usedCs = new Set(flights.map(f => f.cs));
    const usedGates = new Set(flights.map(f => f.gate));
    const isArr = opts.kind ? opts.kind === 'ARR' : Math.random() < 0.42;

    // Pick gate first (optionally biased to cargo/heavy)
    let gatePool = Object.keys(data.NODES).filter(k => data.NODES[k].gate);
    if (opts.onlyCargoOrHeavy) {
      gatePool = gatePool.filter(k => ['T2', 'CARGO', 'VAECO'].includes(data.NODES[k].terminal));
    }
    const freeGates = gatePool.filter(g => !usedGates.has(g));
    const gate = (freeGates.length ? freeGates : gatePool)[Math.floor(Math.random() * (freeGates.length ? freeGates.length : gatePool.length))];
    const gateNode = data.NODES[gate];
    const term = gateNode.terminal;
    const isCodeCOnly = gateNode.code === 'C';

    // Match authentic VVTS terminal assignment rules:
    // - T1: Domestic Vietjet Air (VJC) ONLY
    // - T2: ALL International flights (foreign INTL airlines + Vietnamese carriers on international routes)
    // - T3: Domestic flights of ALL other Vietnamese carriers EXCEPT Vietjet (HVN, BAV, VAG, PIC, VSV, SPA)
    // - CARGO: Dedicated freighter airlines
    // - VAECO: Maintenance hangar (Vietnamese Code C fleet)
    let alCode, alInfo, isIntlRoute;
    if (term === 'CARGO') {
      const pool = Object.entries(data.AIRLINES).filter(([, info]) => info.cat === 'CARGO');
      [alCode, alInfo] = pool[Math.floor(Math.random() * pool.length)];
      isIntlRoute = true;
    } else if (term === 'T1') {
      alCode = 'VJC';
      alInfo = data.AIRLINES.VJC;
      isIntlRoute = false;
    } else if (term === 'T3') {
      const pool = Object.entries(data.AIRLINES).filter(([code, info]) => info.cat === 'DOM' && code !== 'VJC');
      [alCode, alInfo] = pool[Math.floor(Math.random() * pool.length)];
      isIntlRoute = false;
    } else if (term === 'T2') {
      isIntlRoute = true;
      // ~28% Vietnamese carriers operating international routes (HVN, VJC, BAV, VAG, PIC), ~72% foreign carriers
      if (Math.random() < 0.28) {
        const vnIntlCodes = ['HVN', 'HVN', 'VJC', 'VJC', 'BAV', 'VAG', 'PIC'].filter(c => data.AIRLINES[c]);
        alCode = vnIntlCodes[Math.floor(Math.random() * vnIntlCodes.length)];
        alInfo = data.AIRLINES[alCode];
      } else {
        const pool = Object.entries(data.AIRLINES).filter(([, info]) => info.cat === 'INTL');
        [alCode, alInfo] = pool[Math.floor(Math.random() * pool.length)];
      }
    } else {
      // VAECO maintenance apron (Vietnamese Code C aircraft)
      const pool = Object.entries(data.AIRLINES).filter(([, info]) => info.cat === 'DOM');
      [alCode, alInfo] = pool[Math.floor(Math.random() * pool.length)];
      isIntlRoute = false;
    }

    // Generate unique realistic flight number
    let cs = '';
    for (let attempt = 0; attempt < 25; attempt++) {
      const num = term === 'CARGO'
        ? (500 + Math.floor(Math.random() * 5400))
        : (100 + Math.floor(Math.random() * 899));
      const candidate = `${alCode}${num}`;
      if (!usedCs.has(candidate)) { cs = candidate; break; }
    }
    if (!cs) cs = `${alCode}${Math.floor(1000 + Math.random() * 8999)}`;

    let acList = (alInfo.ac || ['A321']).slice();
    if (isCodeCOnly) {
      const narrow = acList.filter(a => getWtcForAc(a) !== 'H' && getWtcForAc(a) !== 'J');
      if (narrow.length) acList = narrow;
    }
    let ac;
    const activeA359Count = flights.filter(fl => fl.ac === 'A359').length;
    if (!isCodeCOnly && acList.includes('A359') && (activeA359Count === 0 && flights.length >= 3)) {
      // Ensure iconic VVTS A350-900 appears regularly when widebody operators spawn
      ac = 'A359';
    } else {
      const weightedList = (!isCodeCOnly && acList.includes('A359'))
        ? acList.concat(['A359', 'A359']) // Realistic SGN widebody frequency boost for A359
        : acList;
      ac = weightedList[Math.floor(Math.random() * weightedList.length)];
    }

    if (opts.onlyCargoOrHeavy && !isCodeCOnly && getWtcForAc(ac) === 'M') {
      const heavyInFleet = acList.filter(a => getWtcForAc(a) === 'H');
      ac = heavyInFleet.length
        ? heavyInFleet[Math.floor(Math.random() * heavyInFleet.length)]
        : (term === 'CARGO' ? 'B77F' : ac);
    }

    // Rebalance spawn rates exactly per user request across all 3 modes:
    //   A320: -10% -> A359 (+6%), B78X (+2%), B789 (+1%), B788 (+1%)
    //   A321:  -5% -> A359 (+2%), B77W (+3%)
    const isNightCargo = !!opts.onlyCargoOrHeavy;
    if (ac === 'A320') {
      const pRedir320 = isNightCargo ? 0.5144 : (!isCodeCOnly ? 0.7825 : 0);
      if (Math.random() < pRedir320) {
        const r = Math.random();
        ac = r < 0.60 ? 'A359' : (r < 0.80 ? 'B78X' : (r < 0.90 ? 'B789' : 'B788'));
      }
    } else if (ac === 'A321') {
      const pRedir321 = isNightCargo ? 0.2227 : (!isCodeCOnly ? 0.3858 : 0);
      if (Math.random() < pRedir321) {
        ac = Math.random() < 0.40 ? 'A359' : 'B77W';
      }
    }

    const wtc = getWtcForAc(ac);

    const domDests = data.DESTINATIONS.filter(d => d.icao.startsWith('VV'));
    const intlDests = data.DESTINATIONS.filter(d => !d.icao.startsWith('VV'));
    const destPool = isIntlRoute ? intlDests : domDests;
    const dest = destPool[Math.floor(Math.random() * destPool.length)];

    const domOrigs = data.ORIGINS.filter(o => o.icao.startsWith('VV'));
    const intlOrigs = data.ORIGINS.filter(o => !o.icao.startsWith('VV'));
    const origPool = isIntlRoute ? intlOrigs : domOrigs;
    const orig = origPool[Math.floor(Math.random() * origPool.length)];

    const f = createFlight({
      cs, ac, wtc, kind: isArr ? 'ARR' : 'DEP', gate,
      dest: dest.icao, destName: dest.name, sid: dest.sid, alt: dest.alt,
      orig: orig.icao, origName: orig.name, star: orig.star
    });
    if (isArr && opts.offsetX) {
      f.x += opts.offsetX;
    }
    // Enforce generous final-approach separation (~6.5 NM = 1050px) so arrivals stay relaxed and realistic!
    if (isArr) {
      const others = flights.filter(o => o.id !== f.id && o.state === 'APPROACH');
      others.forEach(o => {
        if (Math.abs(o.x - f.x) < 1050) {
          f.x = windDir === '25' ? Math.max(f.x, o.x + 1050) : Math.min(f.x, o.x - 1050);
        }
      });
    }
    if (!selectedId) selectFlight(f.id);
    return f;
  }

  function loadScenario(key) {
    currentScenario = key;
    const sc = D().SCENARIOS[key] || D().SCENARIOS.mixed;
    flights = [];
    selectedId = null;
    conflictIds.clear();
    wakeTimers = {};
    autoSpawnTimer = 0;
    handledCount = 0;
    safetyScore = 100;
    const logBox = document.getElementById('vhf-log');
    if (logBox) logBox.innerHTML = '';
    const rb = document.getElementById('rimcas-banner');
    if (rb) rb.classList.add('hidden');

    logRadio('SYSTEM', `Đã nạp kịch bản: ${sc.name}`, 'sys', 'Bấm trực tiếp vào tàu bay trên radar hoặc băng phi diễn để cấp huấn lệnh.');

    if (key === 'guided') {
      // Guided training spans all 4 positions -> always reset to ALL!
      setActivePosition('ALL', false);
      sc.flights.forEach(tpl => createFlight(tpl));
      TUT().start();
    } else {
      TUT().stop();
      // Fresh randomized diverse lineup EVERY shift!
      const count = key === 'peak' ? 12 : (key === 'night_cargo' ? 8 : 8);
      const arrTarget = key === 'peak' ? 3 : 2;
      for (let i = 0; i < count; i++) {
        const isArr = i < arrTarget;
        const stagger = isArr ? (windDir === '25' ? i * 950 : -i * 950) : 0;
        spawnRandomFlight({
          kind: isArr ? 'ARR' : 'DEP',
          onlyCargoOrHeavy: key === 'night_cargo',
          offsetX: stagger
        });
      }
    }

    if (flights.length) selectFlight(flights[0].id);
    applyTimeOfDay(key === 'night_cargo' ? 'night' : 'day', true);
    updateStats();
    updateClearanceButtons();
  }

  const TOD_CLOCK_MAP = {
    day: 14 * 3600 + 15 * 60,     // 14:15:00
    sunset: 17 * 3600 + 40 * 60,  // 17:40:00
    night: 22 * 3600 + 30 * 60    // 22:30:00
  };

  function applyTimeOfDay(tod, syncClock = true) {
    const mode = TOD_CLOCK_MAP[tod] !== undefined ? tod : 'day';
    document.querySelectorAll('[data-tod]').forEach(b => {
      b.classList.toggle('active', b.dataset.tod === mode);
    });
    if (syncClock) {
      simClockSec = TOD_CLOCK_MAP[mode];
      const clk = document.getElementById('sim-clock');
      if (clk) clk.textContent = formatClock(simClockSec);
    }
    if (R3() && R3().setTimeOfDay) R3().setTimeOfDay(mode);
  }

  function isOnMyFreq(f) {
    return activePosition === 'ALL' || activePosition === 'AUTO' || (f && f.freq === activePosition);
  }

  // ==================== COMMAND DISPATCHER ====================
  function executeCommand(cmd, isAiCall = false) {
    if (!cmd) return false;
    let f = flights.find(fl => fl.id === cmd.flightId);
    if (!f && cmd.flightCallsign) f = flights.find(fl => fl.cs === cmd.flightCallsign);
    if (!f) f = flights.find(fl => fl.id === selectedId);
    if (!f) {
      if (!isAiCall) logRadio('SYSTEM', 'Chưa xác định tàu bay nhận lệnh. Hãy chọn tàu bay hoặc đọc rõ Callsign.', 'warn');
      return false;
    }

    if (!isAiCall) selectFlight(f.id);
    const data = D();
    const act = getActiveRunways();
    const ctx = {
      windStr: METAR_MAP[windDir].windSpoken,
      qnh,
      routeTaxiways: [],
      holdLabel: windDir === '25' ? 'S1' : 'S8',
      handoffTarget: cmd.handoff
    };

    let valid = true;

    if (cmd.type === 'CLR_IFR') {
      f.clearedIfr = true;
      if (f.state === 'CLR_WAIT') {
        f.state = 'PARKED';
        f.freq = data.NODES[f.gate].gnd || 'GND1';
        f.phaseText = `Đã cấp IFR • Chờ đẩy lùi (${f.freq === 'GND1' ? '121.9' : '121.6'})`;
      }
    }
    else if (cmd.type === 'PUSHBACK') {
      if (f.kind !== 'DEP' || (f.state !== 'CLR_WAIT' && f.state !== 'PARKED')) {
        logRadio('SYSTEM', `${f.cs} không ở trạng thái chờ đẩy lùi.`, 'warn');
        valid = false;
      } else {
        const pushNode = data.getStandPushbackNode(f.gate);
        f.clearedIfr = true;
        f.state = 'PUSHBACK';
        f.waypoints = pushNode ? [pushNode] : [];
        f.wpIdx = 0;
        f.routeTaxiways = ['Y'];
        f.speedKt = 8;
        f.freq = data.NODES[f.gate].gnd || 'GND1';
        f.phaseText = `Đang đẩy lùi tại bãi ${f.gate}`;
      }
    }
    else if (cmd.type === 'TAXI') {
      const startNode = data.findNearestNode(f.x, f.y, (id, n) => !n.gate && !n.rwy);
      if (f.kind === 'ARR' || cmd.stand) {
        const targetStand = (cmd.stand && data.NODES[cmd.stand]) ? cmd.stand : f.gate;
        f.gate = targetStand;
        const route = data.findRoute(startNode, targetStand, { allowRunway: false, preferInboundV: true });
        if (!route.nodes.length) {
          logRadio('SYSTEM', `Không tìm thấy đường lăn từ vị trí hiện tại tới bãi ${targetStand}. Hãy cấp lệnh Cross RWY trước nếu đang ở phía Bắc đường băng 07R/25L!`, 'warn');
          valid = false;
        } else {
          f.waypoints = route.nodes;
          f.wpIdx = 0;
          f.routeTaxiways = route.taxiways;
          ctx.routeTaxiways = route.taxiways;
          f.state = 'TAXI_IN';
          f.holdManual = false;
          f.speedKt = 18;
          f.freq = data.getGndSectorForPos(f.x, f.y);
          f.phaseText = `Lăn về bãi ${targetStand} (${route.taxiways.join(', ') || 'Y'})`;
        }
      } else {
        // Outbound Taxi to Runway Hold Bar (supports INT TKOF S3/S8 + VAECO -> 1E, all others -> S1!)
        let holdNode = windDir === '25' ? 'H_S1' : 'H_S8';
        if (windDir === '25' && !cmd.intersection && f.terminal === 'VAECO') {
          holdNode = 'H_1E';
        }
        if (cmd.intersection && data.NODES['H_' + cmd.intersection]) {
          holdNode = 'H_' + cmd.intersection;
        }
        ctx.holdLabel = data.NODES[holdNode].label || holdNode;
        const route = data.findRoute(startNode, holdNode, { allowRunway: false, preferOutboundS: true });
        if (!route.nodes.length) {
          valid = false;
          logRadio('SYSTEM', `Không tìm thấy đường lăn hợp lệ tới ${ctx.holdLabel}.`, 'warn');
        } else {
          f.waypoints = route.nodes;
          f.wpIdx = 0;
          f.routeTaxiways = route.taxiways;
          ctx.routeTaxiways = route.taxiways;
          f.holdTargetNode = holdNode;
          f.state = 'TAXI_OUT';
          f.holdManual = false;
          f.speedKt = 20;
          f.phaseText = `Lăn ra ${ctx.holdLabel} (RWY ${f.rwy}) qua ${route.taxiways.join(', ')}`;
        }
      }
    }
    else if (cmd.type === 'HOLD') {
      f.holdManual = true;
      f.speedKt = 0;
      f.phaseText = 'DỪNG CHỜ (Hold Position)';
    }
    else if (cmd.type === 'RESUME') {
      f.holdManual = false;
      f.speedKt = 18;
      f.phaseText = f.kind === 'ARR' ? `Tiếp tục lăn về ${f.gate}` : `Tiếp tục lăn ra ${f.rwy}`;
    }
    else if (cmd.type === 'CROSS_RWY') {
      const rwyOccupied = isRunwayOccupied('07R/25L', f.id, { crossingX: f.x });
      const behindDep = !rwyOccupied && isDepartingPastCrossing('07R/25L', f.x, f.id);
      if (rwyOccupied) {
        triggerRimcas(`RUNWAY INCURSION! Cho ${f.cs} cắt ngang RWY 07R/25L khi đang có tàu bay chiếm dụng đường băng!`, 20);
      } else if (behindDep) {
        logRadio(
          'TWR',
          `${PH().telephony(f.cs)}, behind departing ${PH().telephony(behindDep.cs)}, cross Runway ${act.dep}.`,
          'atc',
          `Cho ${f.cs} cắt ngang sau đuôi ${behindDep.cs} vừa lướt qua giao cắt (an toàn).`
        );
      }
      // Cross from nearest HP_P* node cleanly across 07R/25L to matching S_* node (2026-10-29-AIRAC)
      const hpId = data.findNearestNode(f.x, f.y, (id, n) => n.hold && n.cross);
      const hpNode = hpId ? data.NODES[hpId] : null;
      if (hpNode && hpNode.r2Node && hpNode.crossTarget) {
        f.waypoints = [hpNode.r2Node, hpNode.crossTarget];
      } else {
        f.waypoints = ['R2_S4', 'S_4'];
      }
      f.wpIdx = 0;
      f.state = 'CROSSING';
      f.holdManual = false;
      f.speedKt = 20;
      f.freq = 'TWR';
      f.phaseText = `Đang cắt ngang ĐCHC ${act.dep}`;
    }
    else if (cmd.type === 'LINEUP') {
      const rwyBusy = isRunwayOccupied('07R/25L', f.id);
      if (rwyBusy) {
        triggerRimcas(`CẢNH BÁO! Cho ${f.cs} lên chờ RWY ${f.rwy} khi đường băng đang bị chiếm dụng!`, 10);
      }
      const lineupNode = windDir === '25' ? 'R2_25L' : 'R2_07R';
      const holdNode = f.holdTargetNode || (windDir === '25' ? 'H_S1' : 'H_S8');
      const lineupChain = (windDir === '25' && holdNode === 'H_1E') ? ['R2_1E', 'R2_25L'] : [lineupNode];
      const isNearHold = Math.hypot(f.x - data.NODES[holdNode].x, f.y - data.NODES[holdNode].y) < 35;
      if (isNearHold || Math.abs(f.y - data.RUNWAYS['07R/25L'].y) < 42) {
        f.waypoints = lineupChain;
      } else {
        const startN = data.findNearestNode(f.x, f.y, (id, n) => !n.gate && !n.rwy);
        const route = data.findRoute(startN, holdNode, { allowRunway: false });
        f.waypoints = route.nodes.length ? [...route.nodes, ...lineupChain] : [holdNode, ...lineupChain];
      }
      f.wpIdx = 0;
      f.state = 'LINEUP';
      f.holdManual = false;
      f.speedKt = 16;
      f.freq = 'TWR';
      f.phaseText = `Đang vào đường băng ${f.rwy} chờ`;
    }
    else if (cmd.type === 'TAKEOFF') {
      const rwyBusy = isRunwayOccupied('07R/25L', f.id);
      if (rwyBusy) {
        triggerRimcas(`RUNWAY INCURSION! Cấp phép cất cánh ${f.cs} trên RWY ${f.rwy} khi có tàu bay khác trên đường băng!`, 25);
      }
      if (!isAiCall && isArrivalBlockingTakeoff()) {
        logRadio('ADVISORY', `DEPENDENT PARALLEL RWY! Cấp phép cất cánh ${f.cs} khi tàu đến RWY ${windDir === '25' ? '25R' : '07L'} đang tiếp cận/chưa rẽ thoát vào đường lăn.`, 'warn');
        safetyScore = Math.max(0, safetyScore - 10);
        updateStats();
      }
      // Wake turbulence warning check! (Applies to BOTH Medium & Light behind Heavy/Super!)
      const wt = wakeTimers[f.rwy];
      if (wt && wt.secLeft > 0 && (wt.wtc === 'H' || wt.wtc === 'J') && (f.wtc === 'M' || f.wtc === 'L')) {
        logRadio('ADVISORY', `CAUTION WAKE TURBULENCE! ${f.cs} (${f.wtc}) cất cánh sau ${wt.cs} (${wt.wtc}) chưa đủ giãn cách (còn ${Math.ceil(wt.secLeft)}s).`, 'warn');
        safetyScore = Math.max(0, safetyScore - 5);
        updateStats();
      }
      if (f.wtc === 'H' || f.wtc === 'J') {
        wakeTimers[f.rwy] = { cs: f.cs, type: f.ac, wtc: f.wtc, secLeft: 55 };
      } else {
        wakeTimers[f.rwy] = { cs: f.cs, type: f.ac, wtc: f.wtc, secLeft: 15 };
      }
      const startN = windDir === '25' ? 'R2_25L' : 'R2_07R';
      const endN = windDir === '25' ? 'R2_S10' : 'R2_25L';
      const holdNode = f.holdTargetNode || (windDir === '25' ? 'H_S1' : 'H_S8');
      const lineupChain = (windDir === '25' && holdNode === 'H_1E') ? ['R2_1E', 'R2_25L'] : [startN];
      const rwyY = data.RUNWAYS['07R/25L'].y;
      const startPt = data.NODES[startN];
      const onRunwayCenter = windDir === '25'
        ? (Math.abs(f.y - rwyY) <= 3 && f.x >= 1500 && f.x <= 1575)
        : (Math.abs(f.y - rwyY) <= 3 && Math.abs(f.x - startPt.x) <= 20);

      f.clearedTakeoff = true;
      f.holdManual = false;
      f.freq = 'TWR';

      if (onRunwayCenter) {
        // Already aligned on the runway centerline -> roll immediately!
        f.y = rwyY;
        f.deg = windDir === '25' ? 180 : 0;
        f.waypoints = [endN];
        f.wpIdx = 0;
        f.state = 'TAKEOFF';
        f.speedKt = 28;
        f.phaseText = `Đang chạy đà cất cánh RWY ${f.rwy}!`;
      } else {
        // Taxi cleanly onto runway centerline FIRST, then automatically begin takeoff roll!
        const isNearHold = Math.hypot(f.x - data.NODES[holdNode].x, f.y - data.NODES[holdNode].y) < 35;
        if (isNearHold || Math.abs(f.y - rwyY) < 40) {
          f.waypoints = lineupChain;
        } else {
          const curN = data.findNearestNode(f.x, f.y, (id, n) => !n.gate && !n.rwy);
          const route = data.findRoute(curN, holdNode, { allowRunway: false });
          f.waypoints = route.nodes.length ? [...route.nodes, ...lineupChain] : [holdNode, ...lineupChain];
        }
        f.wpIdx = 0;
        f.state = 'LINEUP';
        f.speedKt = 16;
        f.phaseText = `Đang lăn vào tim RWY ${f.rwy} (đã cấp cất cánh)`;
      }
    }
    else if (cmd.type === 'LAND') {
      const rwyBusy = isRunwayOccupied('07L/25R', f.id);
      if (rwyBusy) {
        triggerRimcas(`NGUY HIỂM! Cấp phép hạ cánh ${f.cs} khi RWY ${f.rwy} chưa giải phóng!`, 20);
      }
      f.clearedToLand = true;
      f.phaseText = `Đã cấp phép hạ cánh RWY ${f.rwy}`;
    }
    else if (cmd.type === 'GOAROUND') {
      f.state = 'GOAROUND';
      f.clearedToLand = false;
      f.goAroundDir = (f.rwy && f.rwy.startsWith('07')) ? 1 : (f.rwy && f.rwy.startsWith('25') ? -1 : (windDir === '25' ? -1 : 1));
      f.speedKt = Math.max(160, f.speedKt || 160);
      f.phaseText = 'Bay lại vòng 2 (GO AROUND)';
    }
    else if (cmd.type === 'HANDOFF') {
      const tgt = cmd.handoff || 'TWR';
      f.freq = tgt === 'GND' ? data.getGndSectorForPos(f.x, f.y) : tgt;
      f.phaseText = `Đã chuyển tần số sang ${f.freq}`;
      if (tgt === 'APP' && f.state === 'AIRBORNE') {
        handledCount++;
        updateStats();
        removeFlight(f.id);
      }
    }

    if (!valid) return false;

    // Emit ATC Log + Simulated Pilot Readback + Speech ONLY on user's active frequency!
    // When AI handles another position silently, do NOT talk over the user's radio!
    const shouldHear = !isAiCall && isOnMyFreq(f);
    if (shouldHear || activePosition === 'ALL') {
      const atcMsg = PH().formatATC(cmd, f, ctx);
      const freqLabel = f.freq === 'GND1' ? 'GND 1 (121.9)' : f.freq === 'GND2' ? 'GND 2 (121.6)' : f.freq === 'CLR' ? 'DELIVERY' : 'TWR (118.7)';
      logRadio(freqLabel, atcMsg.en, 'atc', atcMsg.vi);

      const rb = PH().formatPilotReadback(cmd, f, ctx);
      logRadio(f.cs, rb, 'pilot');
      if (shouldHear) A().speak(rb, f.pitchOffset, 0.08);
    }

    // Notify Guided Tutorial Coach
    TUT().notifyEvent({ type: 'CMD', cmd: cmd.type, cs: f.cs });

    renderStrips();
    updateClearanceButtons();
    return true;
  }

  function isDepartingPastCrossing(rwyId, crossingX, excludeId = null) {
    const rwy = D().RUNWAYS[rwyId];
    if (!rwy || crossingX == null) return null;
    const dir = windDir === '25' ? -1 : 1; // 25L rolls East->West (-x), 07R rolls West->East (+x)
    return flights.find(f => {
      if (f.id === excludeId) return false;
      if (f.state !== 'TAKEOFF') return false;
      if (Math.abs(f.y - rwy.y) >= 20) return false;
      // Safe to cross behind once departing aircraft has passed crossingX by >= 40px (~115m)
      return dir === -1 ? (f.x <= crossingX - 40) : (f.x >= crossingX + 40);
    }) || null;
  }

  function isRunwayOccupied(rwyId, excludeId = null, opts = null) {
    const rwy = D().RUNWAYS[rwyId];
    if (!rwy) return false;
    const crossingX = opts && typeof opts.crossingX === 'number' ? opts.crossingX : null;
    const dir = windDir === '25' ? -1 : 1;
    return flights.some(f => {
      if (f.id === excludeId) return false;
      if (f.state === 'GOAROUND' || f.state === 'APPROACH') return false;
      // An AIRBORNE departure still over the runway corridor (< 1000 ft) keeps 07R/25L busy!
      if (f.state === 'AIRBORNE') {
        if (rwyId === '07R/25L' && (f.altFt || 0) < 1000 && f.x >= rwy.xStart - 160 && f.x <= rwy.xEnd + 160) {
          return true;
        }
        return false;
      }
      const onRwy = Math.abs(f.y - rwy.y) < 20 && f.x >= rwy.xStart - 10 && f.x <= rwy.xEnd + 10;
      const committedDepRwy = (rwyId === '07R/25L') && (f.state === 'LINEUP' || f.state === 'TAKEOFF' || (f.state === 'CROSSING' && Math.abs(f.y - rwy.y) < 34));
      const committedArrRwy = (rwyId === '07L/25R') && (f.state === 'LANDING_ROLL');
      if (!onRwy && !committedDepRwy && !committedArrRwy) return false;
      if (crossingX !== null) {
        // Allow crossing BEHIND a departing aircraft that has already passed the crossing point safely
        if (f.state === 'TAKEOFF') {
          const passed = dir === -1 ? (f.x <= crossingX - 40) : (f.x >= crossingX + 40);
          if (passed) return false;
        }
        // Allow crossing at the far end when a departing aircraft is waiting / not yet cleared for takeoff
        const isWaitingNotCleared = !f.clearedTakeoff && (f.state === 'HOLD_RWY' || f.state === 'LINEUP' || f.state === 'TAXI_OUT');
        if (isWaitingNotCleared && Math.abs(f.x - crossingX) >= 80) {
          return false;
        }
      }
      return true;
    });
  }

  // ==================== MAIN SIMULATION LOOP ====================
  function tick(now) {
    const rawDt = Math.min(0.08, (now - lastFrameTs) / 1000);
    lastFrameTs = now;
    const dt = paused ? 0 : rawDt * simSpeed;

    if (rimcasCooldown > 0) rimcasCooldown = Math.max(0, rimcasCooldown - rawDt);
    if (aiGlobalCooldown > 0) aiGlobalCooldown = Math.max(0, aiGlobalCooldown - dt);

    if (!paused) {
      simClockSec += dt;
      const clk = document.getElementById('sim-clock');
      if (clk) clk.textContent = formatClock(simClockSec);

      // Wake turbulence timer tick
      Object.keys(wakeTimers).forEach(k => {
        wakeTimers[k].secLeft -= dt;
        if (wakeTimers[k].secLeft <= 0) delete wakeTimers[k];
      });
      renderWakeBanner();

      // Auto-spawn traffic continuously at realistic VVTS pacing (keeps airport alive with no manual click!)
      const sc = D().SCENARIOS[currentScenario];
      if (sc && currentScenario !== 'guided') {
        autoSpawnTimer += dt;
        const maxActive = currentScenario === 'peak' ? 16 : (currentScenario === 'night_cargo' ? 10 : 12);
        const minActive = currentScenario === 'peak' ? 10 : (currentScenario === 'night_cargo' ? 6 : 8);
        const baseInterval = currentScenario === 'peak' ? 32 : (currentScenario === 'night_cargo' ? 38 : 42);
        const interval = flights.length < minActive ? 8 : baseInterval;
        if (autoSpawnTimer >= interval && flights.length < maxActive) {
          autoSpawnTimer = 0;
          const activeDeps = flights.filter(fl => fl.kind === 'DEP').length;
          const activeArrs = flights.filter(fl => fl.kind === 'ARR').length;
          const wantKind = activeDeps < activeArrs ? 'DEP' : (Math.random() < 0.45 ? 'ARR' : 'DEP');
          spawnRandomFlight({ kind: wantKind, onlyCargoOrHeavy: currentScenario === 'night_cargo' });
        }
      }
    }

    const toRemove = [];
    const data = D();
    const act = getActiveRunways();

    // Priority-ordered AI Dispatcher (runs TWR/runway actions BEFORE ground/CLR so nothing ever starves!)
    if (dt > 0 && aiGlobalCooldown <= 0 && (activePosition === 'AUTO' || (activePosition !== 'ALL' && currentScenario !== 'guided'))) {
      if (runAiDispatcher()) {
        aiGlobalCooldown = activePosition === 'AUTO' ? 1.2 : 3.2;
      }
    }

    flights.forEach(f => {
      if (dt === 0) return;

      if (f.holdManual) return;

      // --- Inbound Final Approach (3° glideslope over threshold at 50 ft AGL -> flare -> real per-type TDZ!) ---
      if (f.state === 'APPROACH') {
        const arrRwy = data.RUNWAYS['07L/25R'];
        const thrX = windDir === '25' ? arrRwy.thrEastX : arrRwy.dthrWestX;
        const dir = windDir === '25' ? -1 : 1;
        // Real-world average touchdown distance past threshold (meters, ICAO/Boeing/Airbus/ATR data)
        const TDZ_METERS = {
          AT72: 310,
          A320: 375, A321: 375, B738: 375,
          B763: 425, B76F: 425, A333: 425, A339: 425,
          B788: 455, B789: 455, B78X: 455, A359: 455, B77W: 455, B77F: 455,
          B748: 490, A388: 490
        };
        const scaleM = (data.META && data.META.scaleMPerPx) || 2.63;
        const tdzM = TDZ_METERS[f.ac] || (f.wtc === 'H' || f.wtc === 'J' ? 455 : (f.wtc === 'L' ? 310 : 375));
        const tdzOffset = Math.round(tdzM / scaleM); // AT72=118px, A320/321/B738=143px, A333/B76=162px, B78/A35/B77=173px, B748=186px
        const tdzX = thrX + dir * tdzOffset;
        const curStep = TUT().isActive() ? TUT().getCurrentStep() : null;
        if (currentScenario === 'guided' && curStep && !curStep.completed && curStep.num < 8 && f.cs === 'SIA186' && !f.clearedToLand) {
          const holdX = windDir === '25' ? (arrRwy.thrEastX + 915) : (arrRwy.dthrWestX - 915);
          if ((windDir === '25' && f.x <= holdX) || (windDir === '07' && f.x >= holdX)) {
            f.x = holdX;
            f.altFt = 1650;
            f.phaseText = `Chờ tiếp cận ${act.arr} (5.6 NM • Bước 8)`;
            return;
          }
        }
        const speedPx = 34; // Realistic fast final approach (~5x ground taxi speed!)
        f.x += dir * speedPx * dt;
        f.deg = windDir === '25' ? 180 : 0;

        const pastThr = (windDir === '25' && f.x <= thrX) || (windDir === '07' && f.x >= thrX);
        const pastTdz = (windDir === '25' && f.x <= tdzX) || (windDir === '07' && f.x >= tdzX);

        if (!pastThr) {
          const distToThr = Math.abs(f.x - thrX);
          const nm = (distToThr / 162).toFixed(1);
          f.altFt = Math.max(50, Math.round(50 + distToThr * 1.55)); // Cross piano keys cleanly at ~50 ft AGL
          f.speedKt = Math.max(134, Math.round(134 + distToThr * 0.02));
          if (!f.clearedToLand) {
            f.phaseText = `Tiếp cận ${act.arr} (${nm} NM final)`;
          } else {
            f.phaseText = `Đã cấp đáp ${act.arr} (${nm} NM)`;
          }
        } else if (!f.clearedToLand) {
          // Safety go-around BEFORE entering the runway threshold
          f.state = 'GOAROUND';
          f.goAroundDir = windDir === '25' ? -1 : 1;
          f.phaseText = 'TỰ ĐỘNG GO-AROUND (Chưa cấp phép đáp!)';
          triggerRimcas(`${f.cs} chưa được cấp phép hạ cánh trước ngưỡng ${act.arr} — Tự động bay lại vòng 2!`, 12);
        } else if (!pastTdz) {
          // Smooth flare zone inside runway (50 ft AGL -> 0 ft kissing per-type TDZ!)
          const flareRem = Math.max(0, Math.min(1, Math.abs(tdzX - f.x) / tdzOffset));
          f.altFt = Math.round(50 * flareRem * flareRem);
          f.speedKt = Math.max(132, Math.round(132 + flareRem * 6));
          f.phaseText = `San bằng (Flare) hạ cánh ${act.arr}`;
        } else {
          // Touch down cleanly inside Touchdown Zone (aiming point / TDZ markers!)
          f.x = tdzX;
          f.state = 'LANDING_ROLL';
          f.altFt = 0;
          const isHeavy = f.wtc === 'H' || f.wtc === 'J';
          f.speedKt = isHeavy ? 142 : 138;
          f.phaseText = `Chạm bánh (${tdzM}m) & xả đà ${act.arr}`;
        }
      }
      // --- Landing Rollout & 2-Phase Realistic Braking by Wake Turbulence Category ---
      // Phase 1 (first ~48% of rollout): fast roll with reverse thrust & spoilers (~138->108 kt)
      // Phase 2 (past halfway to P5/P6): firm autobrake deceleration down to ~28 kt at exit!
      else if (f.state === 'LANDING_ROLL') {
        const dir = windDir === '25' ? -1 : 1;
        const isHeavy = f.wtc === 'H' || f.wtc === 'J';
        const arrRwy = data.RUNWAYS['07L/25R'];
        const thrX = windDir === '25' ? arrRwy.thrEastX : arrRwy.dthrWestX;
        const TDZ_METERS_ROLL = {
          AT72: 310,
          A320: 375, A321: 375, B738: 375,
          B763: 425, B76F: 425, A333: 425, A339: 425,
          B788: 455, B789: 455, B78X: 455, A359: 455, B77W: 455, B77F: 455,
          B748: 490, A388: 490
        };
        const scaleM = (data.META && data.META.scaleMPerPx) || 2.63;
        const tdzM = TDZ_METERS_ROLL[f.ac] || (isHeavy ? 455 : (f.wtc === 'L' ? 310 : 375));
        const tdzX = thrX + dir * Math.round(tdzM / scaleM);
        const ex = data.EXIT_CONFIG[windDir][isHeavy ? 'heavy' : 'normal'];
        const exitX = ex.exitX;
        const exitLabel = ex.label;

        const totalRoll = Math.max(1, Math.abs(exitX - tdzX));
        const progress = Math.min(1, Math.max(0, Math.abs(f.x - tdzX) / totalRoll));
        const decelKtPerSec = progress < 0.48
          ? (isHeavy ? 1.8 : 2.4)   // Phase 1: stay fast through first half of runway!
          : (isHeavy ? 7.5 : 10.5); // Phase 2: firm braking past halfway!
        f.speedKt = Math.max(28, f.speedKt - decelKtPerSec * dt);
        const speedPx = Math.max(16, f.speedKt * 0.38);
        f.x += dir * speedPx * dt;

        if ((windDir === '25' && f.x <= exitX) || (windDir === '07' && f.x >= exitX)) {
          // Snap exactly onto the runway exit turn-off point so we never overshoot off the RET centerline
          f.x = exitX;
          f.y = arrRwy.y;
          f.state = 'HOLD_CROSS';
          if (ex.exitPath && ex.exitPath.length >= 2) {
            f.waypoints = [ex.hpNode];
            f.wpIdx = 0;
            f._subForWp = 0;
            f._subForId = ex.hpNode;
            f._subPts = ex.exitPath.slice(1).map(([px, py]) => ({ x: px, y: py }));
          } else {
            f.waypoints = ex.viaNodes ? [...ex.viaNodes] : [ex.hpNode];
            f.wpIdx = 0;
            f._subPts = null;
          }
          f.speedKt = 16;
          f.freq = 'TWR';
          f.phaseText = `Rời ${act.arr} qua ${exitLabel} → Chờ cắt ${act.dep}`;
          logRadio(
            f.cs,
            `Tower, ${PH().telephony(f.cs)} vacated Runway ${act.arr} via ${exitLabel}, holding short Runway ${act.dep}.`,
            'pilot',
            `Đã xả đà hết và rời ${act.arr} qua lối ${exitLabel}, dừng chờ cắt ${act.dep}.`
          );
          renderStrips();
        }
      }
      // --- Go Around Climbout ---
      else if (f.state === 'GOAROUND') {
        const dir = f.goAroundDir || (windDir === '25' ? -1 : 1);
        f.x += dir * 40 * dt;
        f.altFt = Math.min(3000, f.altFt + 110 * dt);
        f.deg = dir === -1 ? 180 : 0;
        if ((dir === -1 && f.x < -220) || (dir === 1 && f.x > 2140)) toRemove.push(f.id);
      }
      // --- Takeoff Roll & Airborne Climbout (Locked strictly to runway centerline) ---
      else if (f.state === 'TAKEOFF') {
        const dir = windDir === '25' ? -1 : 1;
        const rwy2 = data.RUNWAYS['07R/25L'];
        f.y = rwy2.y;
        f.speedKt = Math.min(165, f.speedKt + 16 * dt);
        const speedPx = Math.max(12, f.speedKt * 0.28);
        f.x += dir * speedPx * dt;
        f.deg = windDir === '25' ? 180 : 0;
        const rotateX = windDir === '25' ? (rwy2.dthrWestX + 220) : (rwy2.thrEastX - 380);
        if ((windDir === '25' && f.x < rotateX) || (windDir === '07' && f.x > rotateX)) {
          f.state = 'AIRBORNE';
          f.waypoints = [];
          f.wpIdx = 0;
          f.phaseText = `Cất cánh thành công • Chuyển APP 120.5`;
          logRadio('TWR', `${PH().telephony(f.cs)}, airborne, contact Ho Chi Minh Approach 120.5.`, 'atc', 'Tàu bay đã rời đất, bàn giao APP 120.5.');
          handledCount++;
          updateStats();
        }
      }
      else if (f.state === 'AIRBORNE') {
        const dir = (f.rwy && f.rwy.startsWith('07')) ? 1 : (f.rwy && f.rwy.startsWith('25') ? -1 : (windDir === '25' ? -1 : 1));
        f.x += dir * 52 * dt;
        f.altFt += 145 * dt;
        if ((dir === -1 && f.x < -220) || (dir === 1 && f.x > 2140)) toRemove.push(f.id);
      }
      // --- Ground Waypoint Graph Kinematics with Curved Ribbon Tracking & Smooth Turning ---
      else if (f.waypoints && f.wpIdx < f.waypoints.length) {
        const targetId = f.waypoints[f.wpIdx];
        const target = data.NODES[targetId];
        if (!target) {
          f._subPts = null;
          f.wpIdx++;
        } else {
          // Lazily expand curved TAXIWAY_RIBBONS between current position and next node so aircraft never cut grass!
          if (f._subForWp !== f.wpIdx || f._subForId !== targetId) {
            f._subForWp = f.wpIdx;
            f._subForId = targetId;
            f._subPts = findRibbonCurvePoints(f.x, f.y, target.x, target.y, data.TAXIWAY_RIBBONS);
          }

          const hasSub = f._subPts && f._subPts.length > 0;
          const steer = hasSub ? f._subPts[0] : target;
          const dx = steer.x - f.x;
          const dy = steer.y - f.y;
          const dist = Math.hypot(dx, dy);
          const dirX = dist > 0.001 ? dx / dist : 0;
          const dirY = dist > 0.001 ? dy / dist : 0;

          // Check if ANY other ground aircraft is ahead with WTC-aware spacing & right-of-way yield
          // Note: LINEUP & CROSSING have exclusive ATC runway clearance so they never snag on adjacent HOLD_RWY bars!
          const blocker = (f.state === 'TAXI_OUT' || f.state === 'TAXI_IN')
            ? findAircraftAhead(f, dirX, dirY)
            : null;

          if (blocker) {
            f.waitingInQueue = true;
            f._blockedBy = blocker.id;
            f.speedKt = 0;
            const legHold = blocker.state === 'HOLD_RWY' || blocker.state === 'HOLD_CROSS' || blocker.holdManual;
            f._waitSec = legHold ? 0 : ((f._waitSec || 0) + dt);
            if (f.state === 'TAXI_OUT' && f.holdTargetNode) {
              const hn = data.NODES[f.holdTargetNode];
              if (hn && Math.hypot(f.x - hn.x, f.y - hn.y) < 88 && (blocker.state === 'HOLD_RWY' || blocker.waitingInQueue)) {
                f.freq = 'TWR';
              }
            }
          } else {
            f.waitingInQueue = false;
            f._blockedBy = null;
            f._waitSec = 0;
            const inApron = f.y > 420;
            const basePxPerSec = f.state === 'PUSHBACK' ? 3.0
              : (f.state === 'CROSSING' ? 9.5
              : (f.state === 'LINEUP' ? 5.2
              : (inApron || (!hasSub && dist < 28) ? 4.5 : 7.2)));
            const baseKt = f.state === 'PUSHBACK' ? 3 : (f.state === 'CROSSING' ? 20 : (inApron ? 9 : 16));

            // Smooth shortest-angle heading turn (no instant snapping at waypoints!)
            const wantAng = dist > 0.5 ? (Math.atan2(dy, dx) * 180 / Math.PI) : f.deg;
            const wantDeg = f.state === 'PUSHBACK' ? wantAng + 180 : wantAng;
            let diff = wantDeg - f.deg;
            while (diff > 180) diff -= 360;
            while (diff < -180) diff += 360;

            const isHeavy = f.wtc === 'H' || f.wtc === 'J';
            const turnRate = f.state === 'PUSHBACK' ? 38 : (isHeavy ? 46 : 64); // deg/sec
            const maxStep = turnRate * dt;
            if (Math.abs(diff) <= maxStep) {
              f.deg = wantDeg;
            } else {
              f.deg += Math.sign(diff) * maxStep;
            }

            // Gently slow down into sharp corners and accelerate back out
            const absDiff = Math.abs(diff);
            const turnSlow = absDiff > 20 ? Math.max(0.55, 1 - (absDiff - 20) / 110) : 1.0;
            const pxPerSec = basePxPerSec * turnSlow;
            f.speedKt = Math.round(baseKt * turnSlow);

            if (hasSub) {
              if (dist <= Math.max(4.5, pxPerSec * dt + 2.0)) {
                f._subPts.shift();
              } else {
                f.x += dirX * pxPerSec * dt;
                f.y += dirY * pxPerSec * dt;
              }
            } else if (dist <= pxPerSec * dt + 1.5) {
              f.x = target.x;
              f.y = target.y;
              f._subPts = null;
              f.wpIdx++;
              // Update GND 1 / GND 2 sector dynamically as aircraft crosses boundary
              if (f.state === 'TAXI_OUT' || f.state === 'TAXI_IN') {
                const sec = data.getGndSectorForPos(f.x, f.y);
                if (sec !== f.freq && f.freq !== 'TWR') {
                  f.freq = sec;
                }
              }
              if (f.wpIdx >= f.waypoints.length) {
                onReachedDestination(f, targetId, target);
              }
            } else {
              f.x += dirX * pxPerSec * dt;
              f.y += dirY * pxPerSec * dt;
            }
          }
        }
      }
    });

    if (toRemove.length) toRemove.forEach(removeFlight);

    // Check Ground Separation Conflicts (only genuine converging collision courses — no false alarms on yields/queues!)
    conflictIds.clear();
    for (let i = 0; i < flights.length; i++) {
      for (let j = i + 1; j < flights.length; j++) {
        const a = flights[i], b = flights[j];
        if (a.altFt > 50 || b.altFt > 50) continue;
        if (a.state === 'ARRIVED' || b.state === 'ARRIVED') continue;
        if (a.state === 'CLR_WAIT' || b.state === 'CLR_WAIT') continue;
        if (a.waitingInQueue || b.waitingInQueue) continue;
        if (a.speedKt <= 6 || b.speedKt <= 6) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.1 && d < 16) {
          const ar = (a.deg || 0) * Math.PI / 180;
          const br = (b.deg || 0) * Math.PI / 180;
          const vax = Math.cos(ar) * a.speedKt, vay = Math.sin(ar) * a.speedKt;
          const vbx = Math.cos(br) * b.speedKt, vby = Math.sin(br) * b.speedKt;
          const closing = ((vax - vbx) * dx + (vay - vby) * dy) / d;
          if (closing > 3) {
            conflictIds.add(a.id);
            conflictIds.add(b.id);
            if (!a.holdManual && !b.holdManual) {
              triggerRimcas(`XUNG ĐỘT MẶT ĐẤT: ${a.cs} và ${b.cs} tiến quá gần nhau! Hãy bấm HOLD POSITION.`, 6);
            }
          }
        }
      }
    }

    // Auto-recover Safety Score back to 100% once all conflicts are safely resolved!
    if (conflictIds.size > 0 || rimcasCooldown > 0) {
      safeRecoveryTimer = 0;
    } else if (safetyScore < 100) {
      safeRecoveryTimer += dt;
      if (safeRecoveryTimer >= 4) {
        safetyScore = 100;
        safeRecoveryTimer = 0;
        updateStats();
        const rb = document.getElementById('rimcas-banner');
        if (rb) rb.classList.add('hidden');
        logRadio('SYSTEM', 'Tình huống đã được xử lý an toàn — Điểm an toàn khôi phục 100%.', 'sys');
      }
    }

    const occupiedRwys = new Set();
    if (isRunwayOccupied('07L/25R')) occupiedRwys.add('07L/25R');
    if (isRunwayOccupied('07R/25L')) occupiedRwys.add('07R/25L');

    // Update Active Renderer
    if (viewMode === '2d') {
      R2().updateAircraft(flights, selectedId, conflictIds, occupiedRwys);
    } else {
      R3().render(flights, selectedId, now);
    }

    updateHud();
    requestAnimationFrame(tick);
  }

  function onReachedDestination(f, targetId, target) {
    const act = getActiveRunways();
    if (f.state === 'PUSHBACK') {
      f.state = 'PUSHED';
      f.speedKt = 0;
      f.deg = f.terminal === 'T3' ? 180 : 0;
      f.phaseText = 'Đã đẩy lùi • Chờ lệnh Taxi';
      logRadio(f.cs, `Ground, ${PH().telephony(f.cs)}, pushback complete, ready to taxi.`, 'pilot', 'Đẩy lùi hoàn tất, sẵn sàng lăn.');
    } else if (f.state === 'TAXI_OUT' && target.hold) {
      f.state = 'HOLD_RWY';
      f.speedKt = 0;
      f.deg = -90;
      f.freq = 'TWR';
      f.phaseText = `Chờ trước RWY ${f.rwy} (${target.label || ''})`;
      logRadio(f.cs, `Tower, ${PH().telephony(f.cs)}, holding short Runway ${f.rwy} at ${target.label || 'hold line'}, ready for departure.`, 'pilot', `Chờ TWR 118.7 cấp phép lên đường băng ${f.rwy}.`);
    } else if (f.state === 'CROSSING') {
      f.state = 'HOLD_AFTER_CROSS';
      f.speedKt = 0;
      f.deg = 90;
      f.freq = 'GND2';
      f.phaseText = `Đã cắt ${act.dep} • Chờ dẫn về bãi ${f.gate}`;
      logRadio(f.cs, `Ground, ${PH().telephony(f.cs)}, clear of Runway ${act.dep}, requesting taxi to stand ${f.gate}.`, 'pilot', `Đã thoát đường băng ${act.dep}, xin lăn về bãi ${f.gate}.`);
    } else if (f.state === 'LINEUP') {
      const rwyY = D().RUNWAYS['07R/25L'].y;
      f.y = rwyY;
      f.deg = windDir === '25' ? 180 : 0;
      if (f.clearedTakeoff) {
        // Now properly aligned on the runway centerline -> begin takeoff roll!
        const endN = windDir === '25' ? 'R2_S10' : 'R2_25L';
        f.waypoints = [endN];
        f.wpIdx = 0;
        f.state = 'TAKEOFF';
        f.speedKt = 28;
        f.phaseText = `Đang chạy đà cất cánh RWY ${f.rwy}!`;
      } else {
        f.speedKt = 0;
        f.phaseText = `Đã lên tim RWY ${f.rwy} • Chờ cất cánh`;
      }
    } else if (f.state === 'TAXI_IN' && target.gate) {
      f.state = 'ARRIVED';
      f.speedKt = 0;
      f.deg = target.noseDeg || 90;
      f.phaseText = `Đã vào bãi ${f.gate} (Hoàn tất!)`;
      handledCount++;
      updateStats();
      logRadio(f.cs, `Ground, ${PH().telephony(f.cs)} on blocks at stand ${f.gate}. Thank you!`, 'pilot', `Đã đỗ an toàn tại bãi ${f.gate}.`);
      setTimeout(() => removeFlight(f.id), 6000);
    } else if (f.state === 'HOLD_CROSS') {
      f.speedKt = 0;
      f.deg = 90;
    }
    renderStrips();
    if (f.id === selectedId) updateClearanceButtons();
  }

  const ROLE_LABELS = {
    ALL:  'TẤT CẢ vị trí (Tự làm hết)',
    CLR:  'DELIVERY (CLR 121.9)',
    GND1: 'GROUND 1 (121.9 • T3/V)',
    GND2: 'GROUND 2 (121.6 • T1/T2/Cargo)',
    TWR:  'TOWER (118.7 • ĐCHC & cắt băng)',
    AUTO: '🤖 AI TỰ ĐỘNG (Cả 4 vị trí)'
  };

  function setActivePosition(pos, announce = true) {
    activePosition = pos || 'ALL';
    // Immediately silence any leftover radio speech from the previous position!
    if ('speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch (_) {}
    }
    document.querySelectorAll('.pos-btn').forEach(b => b.classList.toggle('active', b.dataset.pos === activePosition));
    document.querySelectorAll('.role-pick-btn').forEach(b => b.classList.toggle('active', b.dataset.pickPos === activePosition));

    const banner = document.getElementById('role-ai-banner');
    if (banner) {
      if (activePosition === 'ALL') {
        banner.innerHTML = 'Bạn đang trực: <strong>TẤT CẢ vị trí</strong> (Tắt AI hỗ trợ)';
      } else if (activePosition === 'AUTO') {
        banner.innerHTML = '🤖 AI đang tự động điều hành: <strong>CLR, GND 1, GND 2, TWR</strong>';
      } else {
        const others = ['CLR', 'GND1', 'GND2', 'TWR'].filter(x => x !== activePosition).join(', ');
        banner.innerHTML = `Vai trò: <strong>${ROLE_LABELS[activePosition]}</strong> • 🤖 AI lo: <strong>${others}</strong>`;
      }
    }
    if (announce) {
      const others = activePosition === 'ALL'
        ? 'Không có AI hỗ trợ'
        : (activePosition === 'AUTO'
          ? 'AI tự động xử lý cả 4 vị trí: CLR, GND 1, GND 2, TWR'
          : `AI tự động xử lý: ${['CLR', 'GND1', 'GND2', 'TWR'].filter(x => x !== activePosition).join(', ')}`);
      logRadio('SHIFT', `Đã chuyển vai trò trực: ${ROLE_LABELS[activePosition]}`, 'sys', others);
    }
    renderStrips();
  }

  function findRibbonCurvePoints(x0, y0, x1, y1, ribbons) {
    if (!Array.isArray(ribbons)) return [];
    const tol = 10;
    for (const r of ribbons) {
      const pts = r.pts;
      if (!pts || pts.length < 4 || r.conditional) continue;
      // Match ANY sub-span along a ribbon so partial segments (e.g. R1_P5 -> HP_P5) stay glued to the curve
      let i0 = -1, d0 = tol;
      let i1 = -1, d1 = tol;
      for (let i = 0; i < pts.length; i++) {
        const da = Math.hypot(pts[i][0] - x0, pts[i][1] - y0);
        if (da <= d0) { d0 = da; i0 = i; }
        const db = Math.hypot(pts[i][0] - x1, pts[i][1] - y1);
        if (db <= d1) { d1 = db; i1 = i; }
      }
      if (i0 === -1 || i1 === -1 || Math.abs(i1 - i0) < 2) continue;
      const ordered = i0 < i1 ? pts.slice(i0, i1 + 1) : pts.slice(i1, i0 + 1).reverse();
      // Only expand when an intermediate point genuinely curves away from the straight chord
      const mid = ordered[Math.floor(ordered.length / 2)];
      const segLen = Math.hypot(x1 - x0, y1 - y0) || 1;
      const dev = Math.abs((y1 - y0) * mid[0] - (x1 - x0) * mid[1] + x1 * y0 - y1 * x0) / segLen;
      if (dev < 1.8) continue;
      const out = [];
      for (let i = 1; i < ordered.length - 1; i += 2) {
        out.push({ x: ordered[i][0], y: ordered[i][1] });
      }
      return out;
    }
    return [];
  }

  function acHalfLengthPx(f) {
    const w = (f && f.wtc) || 'M';
    if (w === 'J') return 24;
    if (w === 'H') return 21;
    if (w === 'L') return 11;
    return 15;
  }

  function taxiRightOfWayScore(f) {
    // Dynamic real-world priority: clear runways first, then drain congested junctions from the front + wait fairness!
    const waitBonus = Math.min(4500, (f._waitSec || 0) * 650);
    if (f.state === 'LINEUP' || f.state === 'CROSSING') return 60000 + waitBonus;
    if (f.state === 'TAXI_IN' && f.y < 325) return 52000 + waitBonus; // Must clear runway strip immediately
    const d = D();
    const tgtId = (f.waypoints && f.wpIdx < f.waypoints.length) ? f.waypoints[f.waypoints.length - 1] : f.holdTargetNode;
    const tn = tgtId && d && d.NODES ? d.NODES[tgtId] : null;
    const dist = tn ? Math.hypot(f.x - tn.x, f.y - tn.y) : 999;
    if (f.state === 'TAXI_IN')  return 40000 - Math.min(18000, dist * 12) + waitBonus;
    if (f.state === 'TAXI_OUT') return 38000 - Math.min(18000, dist * 12) + waitBonus;
    return 10000 + waitBonus;
  }

  function hasHigherYieldPriority(f, o) {
    const sf = taxiRightOfWayScore(f);
    const so = taxiRightOfWayScore(o);
    if (Math.abs(sf - so) > 15) return sf > so;
    return f.id < o.id; // strict deterministic tie-breaker
  }

  function isInBlockCycle(startFlight, nextId) {
    const seen = new Set([startFlight.id]);
    let curId = nextId;
    for (let step = 0; step < 12 && curId; step++) {
      if (curId === startFlight.id) return true;
      if (seen.has(curId)) return false;
      seen.add(curId);
      const cur = flights.find(fl => fl.id === curId);
      curId = (cur && cur.waitingInQueue && cur._blockedBy) ? cur._blockedBy : null;
    }
    return false;
  }

  function findAircraftAhead(f, dirX, dirY) {
    const myHalf = acHalfLengthPx(f);
    for (const o of flights) {
      if (o.id === f.id) continue;
      if (o.altFt > 50) continue;
      if (o.state === 'CLR_WAIT' || o.state === 'PARKED' || o.state === 'ARRIVED') continue;
      const dx = o.x - f.x;
      const dy = o.y - f.y;
      const d = Math.hypot(dx, dy);
      const minSpacingPx = myHalf + acHalfLengthPx(o) + 20;
      if (d > 0.1 && d < minSpacingPx) {
        const dot = (dx / d) * dirX + (dy / d) * dirY;
        // Forward cone: catches converging intersections & curved queues without blocking distant parallel lanes
        if (dot > 0.42 || (d < myHalf + acHalfLengthPx(o) + 6 && dot > 0.10)) {
          // NEVER drive through a stationary aircraft held by ATC or waiting at a runway holding bar
          if (o.state === 'HOLD_RWY' || o.state === 'HOLD_CROSS' || o.holdManual) {
            return o;
          }

          // Check whether this is a single-file nose-to-tail queue (both heading the same way)
          const oRad = (o.deg || 0) * Math.PI / 180;
          const oDirX = Math.cos(oRad);
          const oDirY = Math.sin(oRad);
          const sameHeadingDot = dirX * oDirX + dirY * oDirY;
          const isSingleFileQueue = sameHeadingDot > 0.62 && dot > 0.52;

          // 1. ALWAYS break true multi-aircraft deadlock cycles (even across mixed single-file / merging segments!)
          const mutualOrCycle = (o._blockedBy === f.id) || (o.waitingInQueue && isInBlockCycle(f, o.id));
          if (mutualOrCycle && hasHigherYieldPriority(f, o)) {
            continue;
          }

          // In a true non-cyclic single-file queue, wait behind the aircraft ahead to keep safe spacing
          if (isSingleFileQueue) {
            return o;
          }
          // 2. Dynamic stall release: if stuck > 3.0s at a congested junction behind a stopped non-ATC-held aircraft,
          //    let the higher-priority (or longest-waiting) aircraft drain the chokepoint smoothly!
          if ((f._waitSec || 0) > 3.0 && o.speedKt === 0 && hasHigherYieldPriority(f, o)) {
            continue;
          }
          // 3. Hard anti-freeze fallback: if STILL frozen > 6.0s at a junction, release regardless of waitingInQueue flag
          if ((f._waitSec || 0) > 6.0 && (o._waitSec || 0) <= (f._waitSec || 0)) {
            continue;
          }
          // 4. Proactive yield: when two moving aircraft converge, let the right-of-way winner glide through
          if (sameHeadingDot < 0.35 && hasHigherYieldPriority(f, o) && d > myHalf + acHalfLengthPx(o) - 6) {
            const oHeadingTowardUs = oDirX * (-dx / d) + oDirY * (-dy / d);
            if (oHeadingTowardUs < 0.45) continue;
          }
          return o;
        }
      }
    }
    return null;
  }

  function isGroundSpotClear(f, x, y, radiusPx = 46) {
    for (const o of flights) {
      if (o.id === f.id || o.altFt > 50) continue;
      if (o.state === 'CLR_WAIT' || o.state === 'PARKED' || o.state === 'ARRIVED') continue;
      // Only block for actively moving / pushing traffic (never permanently freeze on a distant parked/queued jet!)
      if (o.speedKt <= 1 && o.state !== 'PUSHBACK') continue;
      if (Math.hypot(o.x - x, o.y - y) < radiusPx) return false;
    }
    return true;
  }

  function aiFlightPriority(f) {
    if (f.state === 'APPROACH' && !f.clearedToLand) return 1;
    if (f.state === 'HOLD_CROSS') return 2;
    if (f.state === 'LINEUP' && !f.clearedTakeoff) return 3;
    if (f.state === 'HOLD_RWY') return 4;
    if (f.state === 'HOLD_AFTER_CROSS') return 5;
    if (f.holdManual) return 6;
    if (f.state === 'PUSHED') return 7;
    if (f.state === 'PARKED') return 8;
    if (f.state === 'CLR_WAIT') return 9;
    return 99;
  }

  function runAiDispatcher() {
    const candidates = flights
      .filter(f => activePosition === 'AUTO' || f.freq !== activePosition)
      .map(f => ({ f, prio: aiFlightPriority(f) }))
      .filter(x => x.prio < 99)
      .sort((a, b) => a.prio - b.prio);

    for (const item of candidates) {
      if (runAiAssist(item.f)) return true;
    }
    return false;
  }

  function isArrivalBlockingTakeoff() {
    const arrRwy = D().RUNWAYS['07L/25R'];
    if (!arrRwy) return false;
    const thrX = windDir === '25' ? arrRwy.thrEastX : arrRwy.dthrWestX;
    return flights.some(o => {
      if (o.state === 'LANDING_ROLL') return true; // Still rolling on 07L/25R — wait until turning off into taxiway!
      if (o.state === 'APPROACH' && Math.abs(o.x - thrX) < 900) return true; // Short/final approach (< ~5.5 NM)
      return false;
    });
  }

  function runAiAssist(f) {
    // Pass isAiCall = true so AI runs silently in the background without stealing focus or audio!
    let acted = false;
    const data = D();

    if (f.holdManual) {
      // Auto-resume manually held aircraft in AI mode once immediate area is clear
      if (isGroundSpotClear(f, f.x, f.y, 44)) {
        acted = executeCommand({ type: 'RESUME', flightId: f.id }, true);
      }
      return acted;
    }

    if (f.state === 'CLR_WAIT') {
      // Smart CLR: stage departures calmly instead of flooding the apron all at once
      const rampReady = flights.filter(o => o.state === 'PARKED' || o.state === 'PUSHBACK' || o.state === 'PUSHED').length;
      if (rampReady < 6) {
        acted = executeCommand({ type: 'CLR_IFR', flightId: f.id }, true);
      }
    }
    else if (f.state === 'PARKED') {
      // Smart GND Pushback: check terminal busy AND pushback alley clear of moving traffic (calibrated to 43–75px stand spacing!)
      const termPushing = flights.some(o => o.id !== f.id && o.terminal === f.terminal && (o.state === 'PUSHBACK' || o.state === 'PUSHED'));
      const pbId = data.getStandPushbackNode ? data.getStandPushbackNode(f.gate) : null;
      const pbNode = pbId && data.NODES ? data.NODES[pbId] : null;
      const gateClear = isGroundSpotClear(f, f.x, f.y, 44);
      const alleyClear = pbNode ? isGroundSpotClear(f, pbNode.x, pbNode.y, 48) : true;
      if (!termPushing && gateClear && alleyClear) {
        acted = executeCommand({ type: 'PUSHBACK', flightId: f.id }, true);
      }
    }
    else if (f.state === 'HOLD_AFTER_CROSS') {
      acted = executeCommand({ type: 'TAXI', flightId: f.id }, true);
    }
    else if (f.state === 'PUSHED') {
      // Smart GND Taxi: release when moving lane is clear (or immediately if blocking someone behind)
      const taxiQueueCount = flights.filter(o => o.state === 'TAXI_OUT' || o.state === 'HOLD_RWY').length;
      const blockingOthers = flights.some(o => o.id !== f.id && o._blockedBy === f.id);
      const nearbyClear = isGroundSpotClear(f, f.x, f.y, 46);
      if (blockingOthers || (taxiQueueCount < 6 && nearbyClear)) {
        acted = executeCommand({ type: 'TAXI', flightId: f.id }, true);
      }
    }
    else if (f.state === 'HOLD_CROSS') {
      const atCrossBar = !f.waypoints || f.wpIdx >= f.waypoints.length || Math.abs(f.y - 242) < 16;
      if (atCrossBar && !isRunwayOccupied('07R/25L', f.id, { crossingX: f.x })) {
        acted = executeCommand({ type: 'CROSS_RWY', flightId: f.id }, true);
      }
    }
    else if (f.state === 'HOLD_RWY') {
      const anyCrossWaiting = flights.some(o => o.state === 'HOLD_CROSS' && (!o.waypoints || o.wpIdx >= o.waypoints.length || Math.abs(o.y - 242) < 16));
      const anyDepActive = flights.some(o => o.id !== f.id && (
        o.state === 'LINEUP' || o.state === 'TAKEOFF' ||
        (o.state === 'AIRBORNE' && (o.altFt || 0) < 1000) ||
        (o.state === 'CROSSING' && Math.abs(o.y - 272) < 34)
      ));
      const rwyBusy = isRunwayOccupied('07R/25L', f.id);
      if (!rwyBusy && !anyCrossWaiting && !anyDepActive) {
        const wt = wakeTimers[f.rwy];
        const heavyWakeBlock = wt && wt.secLeft > 0 && (wt.wtc === 'H' || wt.wtc === 'J') && (f.wtc === 'M' || f.wtc === 'L');
        const minDepGapBlock = wt && ((wt.wtc === 'H' || wt.wtc === 'J') ? wt.secLeft > 40 : wt.secLeft > 0);
        const arrBlocking = isArrivalBlockingTakeoff();
        // Real-life VVTS dependent parallel runways (365m spacing):
        // Hold departure in LINEUP while an arrival is on approach/landing until it begins vacating into taxiway!
        if (arrBlocking || heavyWakeBlock || minDepGapBlock) {
          acted = executeCommand({ type: 'LINEUP', flightId: f.id }, true);
        } else {
          acted = executeCommand({ type: 'TAKEOFF', flightId: f.id }, true);
        }
      }
    }
    else if (f.state === 'LINEUP' && !f.clearedTakeoff) {
      const anyCrossWaiting = flights.some(o => o.state === 'HOLD_CROSS' && (!o.waypoints || o.wpIdx >= o.waypoints.length || Math.abs(o.y - 242) < 16));
      const wt = wakeTimers[f.rwy];
      const heavyWakeBlock = wt && wt.secLeft > 0 && (wt.wtc === 'H' || wt.wtc === 'J') && (f.wtc === 'M' || f.wtc === 'L');
      const minDepGapBlock = wt && ((wt.wtc === 'H' || wt.wtc === 'J') ? wt.secLeft > 40 : wt.secLeft > 0);
      const arrBlocking = isArrivalBlockingTakeoff();
      if (!isRunwayOccupied('07R/25L', f.id) && !anyCrossWaiting && !arrBlocking && !heavyWakeBlock && !minDepGapBlock) {
        acted = executeCommand({ type: 'TAKEOFF', flightId: f.id }, true);
      }
    }
    else if (f.state === 'APPROACH' && !f.clearedToLand) {
      const arrRwy = data.RUNWAYS['07L/25R'];
      const thrX = windDir === '25' ? arrRwy.thrEastX : arrRwy.dthrWestX;
      const distToThr = Math.abs(f.x - thrX);
      if (!isRunwayOccupied('07L/25R')) {
        acted = executeCommand({ type: 'LAND', flightId: f.id }, true);
      } else if (distToThr < 175) {
        // Runway still occupied on short final -> real-world Go Around!
        acted = executeCommand({ type: 'GOAROUND', flightId: f.id }, true);
      }
    }

    return acted;
  }

  function removeFlight(id) {
    const idx = flights.findIndex(f => f.id === id);
    if (idx === -1) return;
    flights.splice(idx, 1);
    if (selectedId === id) selectedId = flights.length ? flights[0].id : null;
    updateStats();
    renderStrips();
    updateClearanceButtons();
  }

  // ==================== UI RENDERING ====================
  function selectFlight(id, fromUserClick = false) {
    selectedId = id;
    const f = flights.find(x => x.id === id);
    if (f) {
      TUT().notifyEvent({ type: 'SELECT', cs: f.cs });
    }
    renderStrips();
    updateClearanceButtons();
    updateHud();

    if (fromUserClick && f) {
      // Auto-scroll matching EFPS strip into view
      const stripEl = document.querySelector(`.flight-strip[data-id="${f.id}"]`);
      if (stripEl) {
        try { stripEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
      }
      // Flash the Phrase Guide & clearance console so user immediately sees it switched to this aircraft!
      const pg = document.getElementById('phrase-guide-card');
      if (pg && !pg.classList.contains('hidden')) {
        pg.classList.remove('pg-flash');
        void pg.offsetWidth; // restart CSS animation
        pg.classList.add('pg-flash');
      }
      // Highlight the next recommended clearance button for this aircraft
      document.querySelectorAll('.cmd-next-hint').forEach(b => b.classList.remove('cmd-next-hint'));
      const nextBtnId = getRecommendedButtonId(f);
      if (nextBtnId) {
        const nb = document.getElementById(nextBtnId);
        if (nb && !nb.disabled) {
          nb.classList.add('cmd-next-hint');
          try { nb.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (_) {}
        }
      }
    }
  }

  function getRecommendedButtonId(f) {
    if (!f) return null;
    if (f.holdManual) return 'btn-cmd-resume';
    switch (f.state) {
      case 'CLR_WAIT': return 'btn-cmd-clr';
      case 'PARKED': return 'btn-cmd-push';
      case 'PUSHED':
      case 'HOLD_AFTER_CROSS': return 'btn-cmd-taxi';
      case 'HOLD_RWY': return 'btn-cmd-lineup';
      case 'LINEUP': return f.clearedTakeoff ? null : 'btn-cmd-takeoff';
      case 'APPROACH': return f.clearedToLand ? null : 'btn-cmd-land';
      case 'HOLD_CROSS': return 'btn-cmd-cross';
      default: return null;
    }
  }

  function updateHud() {
    const hud = document.getElementById('viewport-hud');
    const f = flights.find(x => x.id === selectedId);
    if (!hud || !f) {
      if (hud) hud.classList.add('hidden');
      return;
    }
    hud.classList.remove('hidden');
    document.getElementById('hud-cs').textContent = `${f.cs} (${f.ac}/${f.wtc})`;
    document.getElementById('hud-phase').textContent = f.phaseText;
    document.getElementById('hud-info').textContent = `Bãi ${f.gate} (${f.terminal}) • RWY ${f.rwy} • SQ ${f.squawk}`;
  }

  function renderWakeBanner() {
    const el = document.getElementById('wake-banner');
    if (!el) return;
    const keys = Object.keys(wakeTimers);
    if (!keys.length) { el.innerHTML = ''; return; }
    el.innerHTML = keys.map(k => {
      const w = wakeTimers[k];
      return `<div class="wake-chip">WAKE ${k}: sau ${w.cs} (${w.wtc}) — ${Math.ceil(w.secLeft)}s</div>`;
    }).join('');
  }

  function renderStrips() {
    const list = document.getElementById('strips-list');
    if (!list) return;
    const arrCnt = flights.filter(f => f.kind === 'ARR').length;
    const depCnt = flights.filter(f => f.kind === 'DEP').length;
    document.getElementById('cnt-all').textContent = flights.length;
    document.getElementById('cnt-arr').textContent = arrCnt;
    document.getElementById('cnt-dep').textContent = depCnt;

    const visible = flights.filter(f => {
      if (stripFilter !== 'ALL' && f.kind !== stripFilter) return false;
      if (activePosition !== 'ALL' && f.freq !== activePosition) return false;
      return true;
    });

    list.innerHTML = visible.map(f => {
      const cls = ['flight-strip', f.kind === 'ARR' ? 'arr' : 'dep'];
      if (f.id === selectedId) cls.push('selected');
      if (f.holdManual || conflictIds.has(f.id)) cls.push('hold-warn');
      const fClass = f.freq === 'CLR' ? 'freq-clr' : f.freq === 'GND1' ? 'freq-gnd1' : f.freq === 'GND2' ? 'freq-gnd2' : 'freq-twr';
      const fTxt = f.freq === 'CLR' ? 'CLR' : f.freq === 'GND1' ? 'GND1 121.9' : f.freq === 'GND2' ? 'GND2 121.6' : 'TWR 118.7';
      return `
        <div class="${cls.join(' ')}" data-id="${f.id}" data-cs="${f.cs}">
          <div class="strip-top">
            <span class="strip-cs">${f.cs}</span>
            <span class="strip-badge">${f.ac}/${f.wtc}</span>
            <span class="freq-tag ${fClass}">${fTxt}</span>
          </div>
          <div class="strip-mid">
            <span>${escapeHtml(f.phaseText)}</span>
          </div>
          <div class="strip-bot">
            <span>${f.kind === 'DEP' ? f.sid + ' → ' + f.destName : f.origName + ' → ' + f.star}</span>
            <span>Bãi ${f.gate} • SQ${f.squawk}</span>
          </div>
        </div>
      `;
    }).join('') || `<div style="text-align:center;color:var(--text-dim);padding:20px;font-size:11.5px;">Không có tàu bay trong tần số đang lọc.</div>`;

    list.querySelectorAll('.flight-strip').forEach(el => {
      el.addEventListener('click', () => selectFlight(el.dataset.id, true));
    });
    TUT().applyHighlight();
  }

  function getPhraseSuggestion(f) {
    if (!f) return null;
    const tel = PH().telephony(f.cs);
    const act = getActiveRunways();
    const hn = f.holdTargetNode || (windDir === '25' ? (f.terminal === 'VAECO' ? 'H_1E' : 'H_S1') : 'H_S8');
    const holdPt = hn === 'H_1E' ? '1E' : (hn === 'H_S1' ? 'S1' : (hn === 'H_S8' ? 'S8' : hn.replace(/^H_/, '')));
    const viaHint = holdPt === '1E' ? 'Victor, 1E' : 'Victor, Sierra';
    const windStr = (METAR_MAP[windDir] && METAR_MAP[windDir].windSpoken) || 'calm';
    const isHeavy = f.wtc === 'H' || f.wtc === 'J';
    const vacateExit = windDir === '25' ? (isHeavy ? 'Papa 6' : 'Papa 5') : (isHeavy ? 'Papa 2' : 'Papa 3');
    const crossTwy = windDir === '25' ? (isHeavy ? 'Papa 6' : 'Papa 5') : 'Papa 2';
    const gndFreq = f.terminal === 'T3' ? '121.9' : '121.6';
    const gndLabel = f.terminal === 'T3' ? 'GND 1 • 121.9' : 'GND 2 • 121.6';
    const hasVdgs = f.terminal === 'T2';
    const wakeWarn = (wakeTimers[f.rwy] && wakeTimers[f.rwy].secLeft > 0)
      ? `, caution wake turbulence departing ${wakeTimers[f.rwy].type}`
      : '';

    if (f.holdManual) {
      return {
        freq: gndLabel,
        label: 'Cho phép tiếp tục lăn',
        en: `${tel}, traffic cleared, continue taxi to ${f.kind === 'DEP' ? `holding point ${holdPt} Runway ${f.rwy}` : `stand ${f.gate}`}`,
        vi: 'Báo đã hết chướng ngại vật, tiếp tục lăn theo lộ trình trước đó.',
        cli: `${f.cs} CONTINUE TAXI`
      };
    }
    if (f.state === 'CLR_WAIT') {
      return {
        freq: 'DELIVERY • 121.9',
        label: 'Cấp đường bay IFR & Squawk',
        en: `${tel}, Tan Son Nhat Delivery, cleared to ${f.destName} via ${f.sid} departure, Runway ${f.rwy}, initial climb ${f.alt} feet, squawk ${f.squawk}, QNH ${qnh}, information ${atisCode}`,
        vi: `Cấp phép IFR chuẩn ICAO đi ${f.destName} theo ${f.sid}, ĐCHC ${f.rwy}, độ cao ban đầu ${f.alt}ft, Squawk ${f.squawk}, QNH ${qnh}, ATIS ${atisCode}.`,
        cli: `${f.cs} CLR`
      };
    }
    if (f.state === 'PARKED') {
      return {
        freq: gndLabel,
        label: 'Phê duyệt Đẩy lùi & Nổ máy',
        en: `${tel}, Tan Son Nhat Ground, pushback and start-up approved at stand ${f.gate}, facing ${f.terminal === 'T3' ? 'West' : 'South'}, QNH ${qnh}, information ${atisCode}, advise ready to taxi`,
        vi: `Cho phép đẩy lùi & khởi động động cơ tại bãi ${f.gate} (mũi hướng ${f.terminal === 'T3' ? 'Tây' : 'Nam'}), báo khi sẵn sàng lăn.`,
        cli: `${f.cs} PUSHBACK`
      };
    }
    if (f.state === 'PUSHED') {
      return {
        freq: gndLabel,
        label: `Cấp lệnh lăn ra ${holdPt} (${f.rwy})`,
        en: `${tel}, taxi to holding point ${holdPt}, Runway ${f.rwy}, via ${viaHint}, hold short of Runway ${f.rwy}, caution hot spots`,
        vi: `Lăn ra điểm dừng chờ ${holdPt} ĐCHC ${f.rwy} qua đường lăn ${holdPt === '1E' ? 'V, 1E' : 'V, S'}, dừng chờ trước ${f.rwy} (chú ý HS1–HS6).`,
        cli: `${f.cs} TAXI ${f.rwy}`
      };
    }
    if (f.state === 'HOLD_RWY') {
      return {
        freq: 'TWR • 118.7',
        label: `Lên tim ĐCHC ${f.rwy} chờ`,
        en: `${tel}, Tan Son Nhat Tower, Runway ${f.rwy}, line up and wait${wakeWarn}, report ready for departure`,
        vi: `Vào tim ĐCHC ${f.rwy} dừng chờ (nếu đủ điều kiện an toàn có thể cấp tiếp cất cánh).`,
        cli: `${f.cs} LINEUP ${f.rwy}`
      };
    }
    if (f.state === 'LINEUP' && !f.clearedTakeoff) {
      return {
        freq: 'TWR • 118.7',
        label: `Cho phép Cất cánh RWY ${f.rwy}`,
        en: `${tel}, surface wind ${windStr}, QNH ${qnh}${wakeWarn}, Runway ${f.rwy}, cleared for takeoff, airborne contact Ho Chi Minh Approach 120.5`,
        vi: `Gió mặt đất ${windStr}, QNH ${qnh}, cho phép cất cánh ĐCHC ${f.rwy}, rời đất chuyển APP 120.5.`,
        cli: `${f.cs} TAKEOFF ${f.rwy}`
      };
    }
    if (f.state === 'APPROACH' && !f.clearedToLand) {
      return {
        freq: 'TWR • 118.7',
        label: `Cho phép Hạ cánh RWY ${f.rwy}`,
        en: `${tel}, Tan Son Nhat Tower, surface wind ${windStr}, QNH ${qnh}, Runway ${f.rwy}, cleared to land, vacate via ${vacateExit}, hold short of Runway ${act.dep}`,
        vi: `Cho phép hạ cánh ĐCHC ${f.rwy}, thoát qua ${vacateExit} (${isHeavy ? 'hạng nặng' : 'hạng trung/nhẹ'}), dừng chờ trước ${act.dep} (nếu bận nói: "${tel}, go around").`,
        cli: `${f.cs} LAND ${f.rwy}`
      };
    }
    if (f.state === 'HOLD_CROSS') {
      return {
        freq: 'TWR • 118.7',
        label: `Cắt ngang ĐCHC ${act.dep}`,
        en: `${tel}, cross Runway ${act.dep} at ${crossTwy}, report vacated, then contact Ground ${gndFreq}`,
        vi: `Kiểm tra ${act.dep} trống rồi cho cắt ngang tại ${crossTwy}, báo khi thoát hết và chuyển Ground ${gndFreq}.`,
        cli: `${f.cs} CROSS ${act.dep}`
      };
    }
    if (f.state === 'HOLD_AFTER_CROSS') {
      return {
        freq: gndLabel,
        label: `Dẫn về vị trí đỗ ${f.gate}`,
        en: `${tel}, Tan Son Nhat Ground, taxi to stand ${f.gate} via Sierra, Victor, Yankee, ${hasVdgs ? 'VDGS guidance' : 'follow marshaller'}`,
        vi: `Lăn về bãi ${f.gate} (${f.terminal}) theo đường lăn S, V, Y (${hasVdgs ? 'có hệ thống dẫn đỗ VDGS' : 'theo nhân viên đánh tín hiệu'}).`,
        cli: `${f.cs} TAXI ${f.gate}`
      };
    }
    if (f.state === 'TAXI_OUT' || f.state === 'TAXI_IN') {
      return {
        freq: gndLabel,
        label: 'Lệnh khẩn khi cần dừng',
        en: `${tel}, hold position, give way to crossing traffic`,
        vi: 'Tàu bay đang lăn bình thường — dùng lệnh này nếu phát hiện xung đột mặt đất.',
        cli: `${f.cs} HOLD`
      };
    }
    if (f.state === 'AIRBORNE') {
      return {
        freq: 'TWR → APP 120.5',
        label: 'Bàn giao Tiếp cận HCM',
        en: `${tel}, passing 1,500 feet, contact Ho Chi Minh Approach on 120.5, good day`,
        vi: 'Chuyển liên lạc sang radar Tiếp cận Tân Sơn Nhất sau khi tàu rời đất.',
        cli: `${f.cs} CONTACT APP`
      };
    }
    return {
      freq: 'TWR • 118.7',
      label: 'Đang thực hiện huấn lệnh',
      en: `${tel}, roger, monitor Tan Son Nhat Tower 118.7`,
      vi: f.phaseText,
      cli: ''
    };
  }

  function updatePhraseGuide() {
    const card = document.getElementById('phrase-guide-card');
    if (!card) return;
    const f = flights.find(x => x.id === selectedId);
    const sug = getPhraseSuggestion(f);
    if (!sug) {
      document.getElementById('pg-title').textContent = 'Chưa chọn tàu bay';
      document.getElementById('pg-freq').textContent = '—';
      document.getElementById('pg-en').textContent = 'Nhấp vào một tàu bay trên bản đồ hoặc băng phi diễn bên trái để xem câu mẫu chuẩn ICAO cần nói.';
      document.getElementById('pg-vi').textContent = '';
      document.getElementById('pg-fill-btn').disabled = true;
      document.getElementById('pg-listen-btn').disabled = true;
      return;
    }
    document.getElementById('pg-title').textContent = `Nói mẫu: ${sug.label}`;
    document.getElementById('pg-freq').textContent = sug.freq;
    document.getElementById('pg-en').textContent = `“${sug.en}”`;
    document.getElementById('pg-vi').textContent = sug.vi;
    document.getElementById('pg-fill-btn').disabled = !sug.cli;
    document.getElementById('pg-fill-btn').dataset.cli = sug.cli;
    document.getElementById('pg-listen-btn').disabled = false;
    document.getElementById('pg-listen-btn').dataset.en = sug.en;
  }

  function updateClearanceButtons() {
    const f = flights.find(x => x.id === selectedId);
    const lbl = document.getElementById('ctrl-target-label');
    if (lbl) lbl.textContent = f ? `${f.cs} (${f.ac}/${f.wtc})` : 'Chưa chọn';
    const setD = (id, enabled) => {
      const b = document.getElementById(id);
      if (b) b.disabled = !enabled;
    };
    if (!f) {
      ['btn-cmd-clr', 'btn-cmd-push', 'btn-cmd-taxi', 'btn-cmd-hold', 'btn-cmd-resume', 'btn-cmd-cross', 'btn-cmd-lineup', 'btn-cmd-takeoff', 'btn-cmd-land', 'btn-cmd-goaround'].forEach(i => setD(i, false));
      updatePhraseGuide();
      return;
    }
    setD('btn-cmd-clr', f.kind === 'DEP' && f.state === 'CLR_WAIT');
    setD('btn-cmd-push', f.kind === 'DEP' && (f.state === 'CLR_WAIT' || f.state === 'PARKED'));
    setD('btn-cmd-taxi', f.state === 'PUSHED' || f.state === 'HOLD_AFTER_CROSS' || f.state === 'HOLD_CROSS');
    setD('btn-cmd-hold', !f.holdManual && (f.state === 'TAXI_OUT' || f.state === 'TAXI_IN' || f.state === 'CROSSING'));
    setD('btn-cmd-resume', f.holdManual);
    setD('btn-cmd-cross', f.state === 'HOLD_CROSS');
    setD('btn-cmd-lineup', f.state === 'HOLD_RWY');
    setD('btn-cmd-takeoff', (f.state === 'LINEUP' && !f.clearedTakeoff) || f.state === 'HOLD_RWY');
    setD('btn-cmd-land', f.state === 'APPROACH' && !f.clearedToLand);
    setD('btn-cmd-goaround', f.state === 'APPROACH');
    updatePhraseGuide();
  }

  function updateCoachBar(step, active, idx, total, completed) {
    const bar = document.getElementById('coach-bar');
    if (!bar) return;
    if (!active || !step) { bar.classList.add('hidden'); return; }
    bar.classList.remove('hidden');
    document.getElementById('coach-step-badge').textContent = completed ? 'HOÀN TẤT' : `BƯỚC ${step.num}/${total}`;
    document.getElementById('coach-title').textContent = step.title;
    document.getElementById('coach-desc').textContent = step.desc;
    document.getElementById('coach-phrase').textContent = step.phrase || '';
    const autoBtn = document.getElementById('coach-auto-btn');
    if (autoBtn) {
      if (completed) {
        autoBtn.textContent = 'Chơi Ca hỗn hợp →';
      } else {
        autoBtn.textContent = step.autoActionLabel || 'Thực hiện bước gợi ý';
      }
    }
    const prevBtn = document.getElementById('coach-prev-btn');
    if (prevBtn) prevBtn.disabled = idx === 0;
  }

  function runCoachAutoAction() {
    if (TUT().isCompleted()) {
      loadScenario('mixed');
      return;
    }
    const step = TUT().getCurrentStep();
    if (!step) return;
    if (step.manualOk) {
      TUT().notifyEvent({ type: 'MANUAL_NEXT' });
      return;
    }
    const f = flights.find(fl => fl.cs === step.autoFlightCs);
    if (!f) { TUT().nextStep(); return; }
    selectFlight(f.id);
    if (step.autoCmd === 'SELECT') return;

    // Fast-forward aircraft smoothly to prerequisite position if learner clicks coach helper early
    if (step.autoCmd === 'TAXI' && f.state === 'PUSHBACK') {
      const pn = D().getStandPushbackNode(f.gate);
      if (pn) { f.x = D().NODES[pn].x; f.y = D().NODES[pn].y; }
      f.state = 'PUSHED'; f.waypoints = []; f.wpIdx = 0;
    } else if (step.autoCmd === 'LINEUP' && (f.state === 'TAXI_OUT' || f.state === 'PUSHED')) {
      const hn = windDir === '25' ? 'H_S1' : 'H_S8';
      f.x = D().NODES[hn].x; f.y = D().NODES[hn].y;
      f.state = 'HOLD_RWY'; f.waypoints = []; f.wpIdx = 0; f.freq = 'TWR';
    } else if (step.autoCmd === 'TAKEOFF' && f.state === 'LINEUP') {
      const ln = windDir === '25' ? 'R2_25L' : 'R2_07R';
      f.x = D().NODES[ln].x; f.y = D().NODES[ln].y;
      f.waypoints = []; f.wpIdx = 0;
    } else if (step.autoCmd === 'CROSS_RWY' && (f.state === 'APPROACH' || f.state === 'LANDING_ROLL')) {
      const ex = D().EXIT_CONFIG[windDir][(f.wtc === 'H' || f.wtc === 'J') ? 'heavy' : 'normal'];
      const targetHp = ex.hpNode;
      f.x = D().NODES[targetHp].x; f.y = D().NODES[targetHp].y; f.altFt = 0;
      f.state = 'HOLD_CROSS'; f.waypoints = []; f.wpIdx = 0; f.freq = 'TWR';
    } else if (step.autoCmd === 'TAXI' && step.autoFlightCs === 'SIA186' && f.state !== 'HOLD_AFTER_CROSS') {
      const ex = D().EXIT_CONFIG[windDir][(f.wtc === 'H' || f.wtc === 'J') ? 'heavy' : 'normal'];
      const sNode = D().NODES[ex.crossS] || D().NODES.S_5;
      f.x = sNode.x; f.y = sNode.y; f.altFt = 0;
      f.state = 'HOLD_AFTER_CROSS'; f.waypoints = []; f.wpIdx = 0;
    }

    executeCommand({ type: step.autoCmd, flightId: f.id });
  }

  // ==================== HANDBOOK MODAL RENDERER ====================
  function renderHandbookTab(tabKey) {
    const body = document.getElementById('hb-body');
    if (!body) return;
    document.querySelectorAll('.hb-tab').forEach(b => b.classList.toggle('active', b.dataset.hb === tabKey));

    if (tabKey === 'steps') {
      body.innerHTML = `
        <p style="margin-top:0;color:var(--text-muted);">Quy trình chuẩn thực hành Kiểm soát Không lưu từ lúc mở ca trực đến lúc bàn giao tàu bay tại <strong>Cảng HKQT Tân Sơn Nhất (VVTS)</strong>:</p>
        ${TUT().STEPS.map(s => `
          <div class="hb-card">
            <h4><span class="hb-step-num">${s.num}</span>${s.title}</h4>
            <p style="margin:0 0 4px;font-size:12px;">${s.desc}</p>
            <code class="mono" style="font-size:11px;color:var(--accent-in);">${s.phrase}</code>
          </div>
        `).join('')}
      `;
    } else if (tabKey === 'aip') {
      body.innerHTML = `
        <h3 style="margin-top:0;color:var(--accent-in);">6 Điểm nóng (Hot Spots HS 1 – HS 6) theo Sơ đồ AIP VVTS</h3>
        <table class="hb-table">
          <thead><tr><th style="width:76px;">Mã</th><th>Vị trí &amp; Rủi ro</th><th>Quy tắc an toàn bắt buộc</th></tr></thead>
          <tbody>
            ${D().HOT_SPOTS.map(h => `
              <tr><td><span class="hs-pill">${h.id}</span></td><td><strong>${h.title}</strong><br>${h.risk}</td><td>${h.rule}</td></tr>
            `).join('')}
          </tbody>
        </table>
        <h3 style="margin-top:16px;color:var(--accent-out);">Ghi chú Khai thác (AIP Notes 2 &amp; Thông số mặt bằng)</h3>
        <table class="hb-table">
          <thead><tr><th style="width:120px;">Hạng mục</th><th>Nội dung kỹ thuật VVTS</th></tr></thead>
          <tbody>
            ${D().OPERATIONAL_NOTES.map(n => `<tr><td class="mono"><strong>${n.code}</strong></td><td>${n.text}</td></tr>`).join('')}
          </tbody>
        </table>
      `;
    } else if (tabKey === 'phrase') {
      body.innerHTML = `
        <p style="margin-top:0;color:var(--text-muted);">Bạn có thể <strong>giữ phím Space (hoặc nút PTT)</strong> đọc tiếng Anh, hoặc gõ ngắn gọn tiếng Anh / tiếng Việt vào ô CLI:</p>
        <table class="hb-table">
          <thead><tr><th>Loại Huấn lệnh</th><th>Mẫu câu chuẩn ICAO (Tiếng Anh)</th><th>Gõ nhanh CLI</th></tr></thead>
          <tbody>
            <tr><td><strong>IFR Clearance</strong></td><td class="mono">Vietnam 244, cleared to Hanoi via TANSON1A, climb 5000, squawk 2441</td><td class="mono">HVN244 CLR</td></tr>
            <tr><td><strong>Đẩy lùi (Pushback)</strong></td><td class="mono">Vietnam 244, pushback and start-up approved</td><td class="mono">HVN244 PUSHBACK</td></tr>
            <tr><td><strong>Lăn ra ĐCHC (Taxi Out)</strong></td><td class="mono">Vietnam 244, taxi to holding point RWY 25L via V, S</td><td class="mono">HVN244 TAXI 25L</td></tr>
            <tr><td><strong>Cất cánh giao cắt</strong></td><td class="mono">Vietjet 120, taxi holding point S3 RWY 25L via V, S</td><td class="mono">VJC120 TAXI S3</td></tr>
            <tr><td><strong>Dừng chờ khẩn cấp</strong></td><td class="mono">Vietnam 244, hold position!</td><td class="mono">HVN244 HOLD</td></tr>
            <tr><td><strong>Tiếp tục lăn</strong></td><td class="mono">Vietnam 244, continue taxi</td><td class="mono">HVN244 RESUME</td></tr>
            <tr><td><strong>Cắt đường băng</strong></td><td class="mono">Singapore 186, cross Runway 25L</td><td class="mono">SIA186 CROSS 25L</td></tr>
            <tr><td><strong>Lên ĐCHC chờ</strong></td><td class="mono">Vietnam 244, Runway 25L, line up and wait</td><td class="mono">HVN244 LINEUP</td></tr>
            <tr><td><strong>Cho phép Cất cánh</strong></td><td class="mono">Vietnam 244, wind 250/12, Runway 25L, cleared for takeoff</td><td class="mono">HVN244 TAKEOFF</td></tr>
            <tr><td><strong>Cho phép Hạ cánh</strong></td><td class="mono">Singapore 186, Runway 25R, cleared to land</td><td class="mono">SIA186 LAND</td></tr>
            <tr><td><strong>Bay lại vòng 2</strong></td><td class="mono">Singapore 186, GO AROUND! Climb 3000ft</td><td class="mono">SIA186 GOAROUND</td></tr>
            <tr><td><strong>Chuyển tần số</strong></td><td class="mono">Vietnam 244, contact Tower 118.7 / Approach 120.5</td><td class="mono">HVN244 CONTACT TWR</td></tr>
          </tbody>
        </table>
      `;
    } else if (tabKey === 'tips') {
      body.innerHTML = `
        <div class="hb-card">
          <h4>🎤 Cách bật Micro Push-to-Talk (PTT) giống TowerlineSim</h4>
          <p style="margin:0;font-size:12px;">Chạy file <code>start-server.ps1</code> (hoặc <code>start.bat</code>) để mở web qua địa chỉ <code>http://localhost:8765</code> trên <strong>Chrome / Edge</strong>. Khi đó trình duyệt sẽ cho phép quyền Micro để bạn <strong>giữ phím Space</strong> (hoặc nhấn giữ nút PTT) và nói trực tiếp bằng tiếng Anh hàng không!</p>
        </div>
        <div class="hb-card">
          <h4>🛡️ Hệ thống Cảnh báo Xâm nhập Đường băng (RIMCAS) &amp; Điểm An toàn</h4>
          <ul style="margin:4px 0 0;padding-left:18px;font-size:12px;line-height:1.6;">
            <li><strong>-25%:</strong> Cấp phép cất cánh khi đường băng 07R/25L đang bị tàu bay khác chiếm dụng.</li>
            <li><strong>-20%:</strong> Cấp phép hạ cánh hoặc cắt ngang đường băng khi có xung đột trực tiếp.</li>
            <li><strong>-12%:</strong> Quên cấp phép hạ cánh trước ngưỡng (buộc tàu bay tự động Go-Around).</li>
            <li><strong>-5%:</strong> Cảnh báo nhiễu động khí xoáy (Wake Turbulence) khi tàu hạng M cất cánh sau tàu hạng H dưới 120 giây.</li>
          </ul>
        </div>
        <div class="hb-card">
          <h4>🖥️ Mẹo thao tác nhanh</h4>
          <p style="margin:0;font-size:12px;">• Cuộn chuột để <strong>Zoom</strong> và kéo chuột để <strong>Pan</strong> cả bản đồ 2D AIP lẫn góc nhìn 3D từ Tháp KSKL (TWR/ABN).<br>• Chuyển chế độ <strong>AIP Print</strong> để luyện nhìn sơ đồ trắng đen giống tài liệu giấy tại Đài KSKL Tân Sơn Nhất.<br>• Chọn <strong>Vị trí đơn</strong> (GND 1 / GND 2 / TWR) bên trái để AI tự điều hành các tần số còn lại!</p>
        </div>
      `;
    }
  }

  // ==================== PTT VOICE BINDING ====================
  let pttDownAt = 0;
  let pttToggleMode = false;

  function setPttUi(listening, labelText) {
    const btn = document.getElementById('btn-ptt');
    const lbl = document.getElementById('ptt-btn-label');
    if (btn) btn.classList.toggle('listening', listening);
    if (lbl) lbl.textContent = labelText || (listening ? 'ĐANG NGHE... BẤM/THẢ ĐỂ GỬI' : 'BẤM HOẶC GIỮ ĐỂ NÓI (PTT / SPACE)');
  }

  function setMicMeter(level) {
    const fill = document.getElementById('ptt-meter-fill');
    if (fill) fill.style.width = `${Math.round(level * 100)}%`;
  }

  function beginPtt() {
    if (pttActive || A().getListeningState()) return;
    const tr = document.getElementById('ptt-transcript');
    const cliInp = document.getElementById('cli-input');
    pttActive = true;
    setPttUi(true, 'ĐANG GHI ÂM... NÓI TIẾNG ANH');
    if (tr) tr.textContent = 'Đang ghi âm & chuyển sang văn bản trực tiếp...';

    const ok = A().startListening(
      (interim) => {
        if (tr) tr.textContent = '» ' + interim;
        // Live dictation straight into the editable CLI textbox!
        if (cliInp) cliInp.value = interim;
      },
      (finalTxt, altList) => {
        pttActive = false;
        pttToggleMode = false;
        setPttUi(false);
        setMicMeter(0);
        if (cliInp) cliInp.value = finalTxt;
        const autoSend = document.getElementById('chk-auto-send');
        const candidates = Array.isArray(altList) && altList.length ? altList : [finalTxt];
        const check = evaluateSpokenAlternatives(candidates);
        if (check.ok && (!autoSend || autoSend.checked)) {
          if (tr) tr.textContent = `✓ Đúng lệnh — đã tự gửi: ${check.matchedText || finalTxt}`;
          executeCommand(check.cmd);
        } else if (!check.ok) {
          if (tr) tr.textContent = `⚠ ${check.reason} (chưa gửi — sửa lại hoặc nói lại!)`;
          pilotSayAgain(check.flight, check.reason);
          if (cliInp) cliInp.focus();
        } else {
          if (tr) tr.textContent = '✓ Đã ghi ra văn bản — kiểm tra rồi bấm Gửi!';
          if (cliInp) cliInp.focus();
        }
      },
      (errMsg) => {
        pttActive = false;
        pttToggleMode = false;
        setPttUi(false);
        setMicMeter(0);
        if (tr) tr.textContent = errMsg;
        logRadio('VOICE', errMsg, 'sys');
      },
      setMicMeter,
      (audioUrl) => {
        const rb = document.getElementById('btn-replay-rec');
        if (rb) {
          rb.disabled = false;
          rb.dataset.url = audioUrl;
        }
      }
    );
    if (!ok) {
      pttActive = false;
      pttToggleMode = false;
      setPttUi(false);
      setMicMeter(0);
    }
  }

  let pttWatchdog = null;

  function endPtt() {
    if (!pttActive && !A().getListeningState()) return;
    setPttUi(false, 'ĐANG CHỐT VĂN BẢN...');
    A().stopListening();
    if (pttWatchdog) clearTimeout(pttWatchdog);
    // Hard UI watchdog so the button can NEVER stay stuck on "ĐANG CHỐT VĂN BẢN..."
    pttWatchdog = setTimeout(() => {
      if (pttActive || A().getListeningState()) {
        pttActive = false;
        pttToggleMode = false;
        setPttUi(false);
        setMicMeter(0);
      }
    }, 650);
  }

  function isCommandValidForState(cmdType, f) {
    if (!f) return false;
    switch (cmdType) {
      case 'CLR_IFR':    return f.kind === 'DEP' && f.state === 'CLR_WAIT';
      case 'PUSHBACK':   return f.kind === 'DEP' && (f.state === 'CLR_WAIT' || f.state === 'PARKED');
      case 'TAXI':       return f.state === 'PUSHED' || f.state === 'HOLD_AFTER_CROSS' || f.state === 'HOLD_CROSS';
      case 'HOLD':       return !f.holdManual && (f.state === 'TAXI_OUT' || f.state === 'TAXI_IN' || f.state === 'CROSSING');
      case 'RESUME':     return f.holdManual;
      case 'CROSS_RWY':  return f.state === 'HOLD_CROSS';
      case 'LINEUP':     return f.state === 'HOLD_RWY';
      case 'TAKEOFF':    return (f.state === 'LINEUP' && !f.clearedTakeoff) || f.state === 'HOLD_RWY';
      case 'LAND':       return f.state === 'APPROACH' && !f.clearedToLand;
      case 'GOAROUND':   return f.state === 'APPROACH';
      case 'HANDOFF':    return f.state === 'AIRBORNE' || f.state === 'GOAROUND' || f.state === 'ARRIVED' || f.state === 'HOLD_AFTER_CROSS';
      default:           return false;
    }
  }

  // Character similarity (handles STT spelling swaps like "clear/cheer", "push/bus", "takeoff/takeout")
  function tokenMatches(w, tw) {
    if (w === tw) return true;
    if (w.length >= 2 && tw.length >= 2 && (tw.startsWith(w.slice(0, 2)) || w.startsWith(tw.slice(0, 2)))) return true;
    if (w.length >= 3 && tw.length >= 3 && (tw.includes(w.slice(0, 3)) || w.includes(tw.slice(0, 3)))) return true;
    return false;
  }

  // Ultra-forgiving word-overlap similarity (0..1) so accented English passes effortlessly!
  function phraseSimilarity(spoken, target) {
    const clean = s => String(s || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 2);
    const a = clean(spoken);
    const b = clean(target);
    if (!a.length || !b.length) return 0;
    let hits = 0;
    for (const word of a) {
      if (b.some(tw => tokenMatches(word, tw))) hits++;
    }
    return hits / Math.min(b.length, Math.max(2, a.length));
  }

  function evaluateSpokenAlternatives(candidates) {
    let lastFail = null;
    for (const text of candidates) {
      const res = evaluateSpokenPhrase(text);
      if (res.ok) {
        return { ...res, matchedText: text };
      }
      lastFail = res;
    }
    return lastFail || { ok: false, flight: flights.find(fl => fl.id === selectedId) || null, reason: 'Chưa nghe rõ huấn lệnh.' };
  }

  function evaluateSpokenPhrase(text) {
    const cmd = PH().parseCommand(text, flights, selectedId, getActiveRunways());
    const selFlight = flights.find(fl => fl.id === selectedId) || flights[0] || null;
    const FUZZY_MIN = 0.24; // Very forgiving (~1/4 matching tokens) so valid pronunciations never get stuck!

    if (cmd) {
      const f = flights.find(fl => fl.id === cmd.flightId) || selFlight;
      if (f && isCommandValidForState(cmd.type, f)) {
        return { ok: true, cmd, flight: f };
      }
      if (selFlight) {
        const sug = getPhraseSuggestion(selFlight);
        const recType = getRecommendedCmdType(selFlight);
        if (sug && recType && phraseSimilarity(text, sug.en) >= FUZZY_MIN) {
          return { ok: true, cmd: { type: recType, flightId: selFlight.id, flightCallsign: selFlight.cs, runway: selFlight.rwy, raw: text }, flight: selFlight };
        }
      }
      return { ok: false, flight: f || selFlight, reason: `Lệnh ${cmd.type} chưa đúng trạng thái hiện tại của ${(f || selFlight).cs} (${(f || selFlight).state}).` };
    }

    // Fallback fuzzy check against the currently selected aircraft's suggested ICAO phrase!
    if (selFlight) {
      const sug = getPhraseSuggestion(selFlight);
      const recType = getRecommendedCmdType(selFlight);
      if (sug && recType && phraseSimilarity(text, sug.en) >= FUZZY_MIN) {
        return { ok: true, cmd: { type: recType, flightId: selFlight.id, flightCallsign: selFlight.cs, runway: selFlight.rwy, raw: text }, flight: selFlight };
      }
    }

    return { ok: false, flight: selFlight, reason: 'Chưa nghe rõ huấn lệnh.' };
  }

  function getRecommendedCmdType(f) {
    if (!f) return null;
    if (f.holdManual) return 'RESUME';
    switch (f.state) {
      case 'CLR_WAIT': return 'CLR_IFR';
      case 'PARKED': return 'PUSHBACK';
      case 'PUSHED':
      case 'HOLD_AFTER_CROSS': return 'TAXI';
      case 'HOLD_RWY': return 'LINEUP';
      case 'LINEUP': return f.clearedTakeoff ? null : 'TAKEOFF';
      case 'APPROACH': return f.clearedToLand ? null : 'LAND';
      case 'HOLD_CROSS': return 'CROSS_RWY';
      default: return null;
    }
  }

  function pilotSayAgain(f, reason) {
    if (!f) {
      logRadio('VOICE', reason || 'Không hiểu huấn lệnh. Vui lòng nói lại.', 'sys');
      return;
    }
    const tel = PH().telephony(f.cs);
    const say = `Say again, ${tel}.`;
    logRadio(f.cs, say, 'pilot', `Chưa đúng/chưa rõ — Phi công nhắc lại Callsign: ${tel} (${f.cs}). ${reason}`);
    A().speak(say, f.pitchOffset, -0.02);
  }

  function handleRawPhrase(text) {
    const check = evaluateSpokenPhrase(text);
    if (!check.ok) {
      pilotSayAgain(check.flight, check.reason);
      return;
    }
    executeCommand(check.cmd);
  }

  // ==================== BOOTSTRAP & EVENT WIRING ====================
  function bindEvents() {
    // Landing Modal cards
    document.querySelectorAll('[data-start-scenario]').forEach(card => {
      card.addEventListener('click', () => {
        const key = card.dataset.startScenario;
        document.getElementById('landing-modal').classList.add('hidden');
        document.getElementById('scenario-select').value = key;
        loadScenario(key);
      });
    });

    // Scenario select
    document.getElementById('scenario-select').addEventListener('change', (e) => loadScenario(e.target.value));

    // ATIS Click -> Modal/Step 1 completion
    document.getElementById('atis-pill').addEventListener('click', () => {
      TUT().notifyEvent({ type: 'ATIS_CLICK' });
      logRadio('ATIS', `${METAR_MAP[windDir].text} • ARR RWY ${getActiveRunways().arr} / DEP RWY ${getActiveRunways().dep}`, 'sys', 'Đường băng 25R/07L ưu tiên hạ cánh; 25L/07R ưu tiên cất cánh.');
    });

    // Wind Swap
    document.getElementById('btn-wind').addEventListener('click', (e) => {
      windDir = windDir === '25' ? '07' : '25';
      atisCode = String.fromCharCode(((atisCode.charCodeAt(0) - 65 + 1) % 26) + 65);
      const act = getActiveRunways();
      e.target.textContent = `⇄ RWY ${act.arr}/${act.dep}`;
      document.getElementById('atis-code').textContent = atisCode;
      document.getElementById('atis-short').textContent = `${METAR_MAP[windDir].text.slice(12, 20)} Q${qnh} • ${act.arr}/${act.dep}`;
      flights.forEach(f => {
        if (f.state === 'CLR_WAIT' || f.state === 'PARKED' || f.state === 'PUSHED') f.rwy = act.dep;
      });
      logRadio('ATIS', `INFO ${atisCode} UPDATED: ${METAR_MAP[windDir].text} • Active RWY ${act.arr}/${act.dep}`, 'sys', 'Đã đảo hướng gió & cập nhật đường băng khai thác!');
      renderStrips();
    });

    // Pause & Speed & Mute
    document.getElementById('btn-pause').addEventListener('click', (e) => {
      paused = !paused;
      e.target.textContent = paused ? '▶ Tiếp tục' : '⏸ Tạm dừng';
      e.target.classList.toggle('btn-active', paused);
    });
    document.getElementById('btn-speed').addEventListener('click', (e) => {
      simSpeed = simSpeed === 1 ? 2 : (simSpeed === 2 ? 4 : 1);
      e.target.textContent = simSpeed + 'x';
    });
    document.getElementById('btn-mute').addEventListener('click', (e) => {
      const m = !A().isMuted();
      A().setMuted(m);
      e.target.textContent = m ? '🔇 Tắt tiếng' : '🔊 Thoại';
    });

    // Voice Gender Selector (giọng Nam cũ / giọng Nữ)
    const voiceSel = document.getElementById('voice-gender-select');
    if (voiceSel && A().getVoiceGender && A().setVoiceGender) {
      voiceSel.value = A().getVoiceGender();
      voiceSel.addEventListener('change', (e) => {
        A().setVoiceGender(e.target.value);
        const label = e.target.value === 'female' ? 'Nữ' : 'Nam';
        logRadio('VOICE', `Đã chuyển giọng đọc radio sang: ${label}.`, 'sys');
      });
    }

    // Theme Toggle (Dark Radar <-> Light AIP Print)
    document.getElementById('btn-theme').addEventListener('click', (e) => {
      document.body.classList.toggle('theme-aip');
      const light = document.body.classList.contains('theme-aip');
      e.target.textContent = light ? '🌙 Radar Tối' : '🗺️ AIP Sáng';
      R2().rebuildStaticChart();
    });

    // View Mode Toggle (2D AIP <-> 3D Tower)
    document.getElementById('btn-view-2d').addEventListener('click', () => switchView('2d'));
    document.getElementById('btn-view-3d').addEventListener('click', () => switchView('3d'));

    // 3D Time of Day buttons (also sync simulation clock!)
    document.querySelectorAll('[data-tod]').forEach(btn => {
      btn.addEventListener('click', () => {
        applyTimeOfDay(btn.dataset.tod, true);
      });
    });

    // 3D Tower Camera Presets, Follow Mode, Close-Up Inspect & Zoom Buttons
    document.querySelectorAll('[data-3d-cam]').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-3d-cam]').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const flw = document.getElementById('btn-3d-follow');
        if (flw) flw.classList.remove('active');
        const insp = document.getElementById('btn-3d-inspect');
        if (insp) insp.classList.remove('active');
        R3().setPreset(btn.dataset['3dCam']);
      });
    });
    const followBtn = document.getElementById('btn-3d-follow');
    if (followBtn) {
      followBtn.addEventListener('click', () => {
        const on = !followBtn.classList.contains('active');
        followBtn.classList.toggle('active', on);
        if (on) {
          const insp = document.getElementById('btn-3d-inspect');
          if (insp) insp.classList.remove('active');
          if (R3().setInspect) R3().setInspect(false);
        }
        R3().setFollow(on);
      });
    }
    const inspectBtn = document.getElementById('btn-3d-inspect');
    if (inspectBtn) {
      inspectBtn.addEventListener('click', () => {
        const on = !inspectBtn.classList.contains('active');
        inspectBtn.classList.toggle('active', on);
        if (on) {
          document.querySelectorAll('[data-3d-cam]').forEach(b => b.classList.remove('active'));
          if (followBtn) followBtn.classList.remove('active');
        }
        if (R3().setInspect) R3().setInspect(on);
      });
    }
    const zinBtn = document.getElementById('btn-3d-zin');
    if (zinBtn) zinBtn.addEventListener('click', () => R3().zoomBy(1.22));
    const zoutBtn = document.getElementById('btn-3d-zout');
    if (zoutBtn) zoutBtn.addEventListener('click', () => R3().zoomBy(0.82));
    const cabBtn = document.getElementById('btn-3d-cab');
    if (cabBtn) {
      cabBtn.addEventListener('click', () => {
        const on = !cabBtn.classList.contains('active');
        cabBtn.classList.toggle('active', on);
        R3().setCabVisible(on);
      });
    }
    const hqBtn = document.getElementById('btn-3d-hq');
    if (hqBtn) {
      hqBtn.addEventListener('click', () => {
        const on = !hqBtn.classList.contains('active');
        hqBtn.classList.toggle('active', on);
        hqBtn.textContent = on ? 'HD' : 'Nhẹ';
        R3().setQuality(on);
      });
    }

    // Smooth keyboard arrow pan when in 3D Tower View (ignored inside inputs)
    window.addEventListener('keydown', (e) => {
      if (viewMode !== '3d') return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'ArrowLeft') R3().panBy(-0.14, 0);
      else if (e.code === 'ArrowRight') R3().panBy(0.14, 0);
      else if (e.code === 'ArrowUp') R3().panBy(0, 0.06);
      else if (e.code === 'ArrowDown') R3().panBy(0, -0.06);
      else if (e.code === 'KeyI' && inspectBtn) inspectBtn.click();
      else if (e.code === 'Escape' && R3().isInspecting && R3().isInspecting()) {
        if (inspectBtn) inspectBtn.classList.remove('active');
        R3().setInspect(false);
        R3().setPreset('center');
      }
    });

    // Layer toggles
    document.getElementById('chk-hs').addEventListener('change', (e) => R2().setLayerVisible('hotspots', e.target.checked));
    document.getElementById('chk-gnd').addEventListener('change', (e) => R2().setLayerVisible('boundary', e.target.checked));
    document.getElementById('chk-labels').addEventListener('change', (e) => R2().setLayerVisible('labels', e.target.checked));

    // Camera Presets
    document.querySelectorAll('[data-cam]').forEach(btn => {
      btn.addEventListener('click', () => {
        switchView('2d');
        const [x, y, w, h] = btn.dataset.cam.split(',').map(Number);
        R2().setCamera(x, y, w, h);
      });
    });

    // Role picker buttons on Landing Modal
    document.querySelectorAll('.role-pick-btn').forEach(btn => {
      btn.addEventListener('click', () => setActivePosition(btn.dataset.pickPos, false));
    });

    // Position filter bar
    document.querySelectorAll('.pos-btn').forEach(btn => {
      btn.addEventListener('click', () => setActivePosition(btn.dataset.pos, true));
    });

    // Strip tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        stripFilter = btn.dataset.filter;
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        renderStrips();
      });
    });

    document.getElementById('btn-spawn').addEventListener('click', spawnRandomFlight);

    // Clearance buttons
    const cmdMap = {
      'btn-cmd-clr': 'CLR_IFR',
      'btn-cmd-push': 'PUSHBACK',
      'btn-cmd-taxi': 'TAXI',
      'btn-cmd-hold': 'HOLD',
      'btn-cmd-resume': 'RESUME',
      'btn-cmd-cross': 'CROSS_RWY',
      'btn-cmd-lineup': 'LINEUP',
      'btn-cmd-takeoff': 'TAKEOFF',
      'btn-cmd-land': 'LAND',
      'btn-cmd-goaround': 'GOAROUND'
    };
    Object.entries(cmdMap).forEach(([btnId, cmdType]) => {
      const btn = document.getElementById(btnId);
      if (btn) btn.addEventListener('click', () => executeCommand({ type: cmdType }));
    });

    // CLI form
    document.getElementById('cli-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const inp = document.getElementById('cli-input');
      const val = inp.value.trim();
      if (!val) return;
      handleRawPhrase(val);
      inp.value = '';
    });

    // PTT Button — Supports BOTH quick click (toggle on/off) AND press-and-hold (>250ms)!
    const pttBtn = document.getElementById('btn-ptt');
    pttBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (pttActive && pttToggleMode) {
        pttToggleMode = false;
        endPtt();
        return;
      }
      pttDownAt = performance.now();
      beginPtt();
    });
    window.addEventListener('pointerup', () => {
      if (!pttActive || pttToggleMode || !pttDownAt) return;
      const heldMs = performance.now() - pttDownAt;
      pttDownAt = 0;
      if (heldMs < 260) {
        // Quick click -> stay listening in toggle mode until user clicks again!
        pttToggleMode = true;
        setPttUi(true, 'ĐANG NGHE (BẤM LẦN NỮA ĐỂ GỬI)');
      } else {
        endPtt();
      }
    });

    // PTT Spacebar Hold (ignored inside inputs/textareas)
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'Space') return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      if (!pttSpaceHeld) { pttSpaceHeld = true; pttToggleMode = false; beginPtt(); }
    });
    window.addEventListener('keyup', (e) => {
      if (e.code !== 'Space') return;
      if (pttSpaceHeld) { pttSpaceHeld = false; endPtt(); }
    });

    // Coach controls
    document.getElementById('coach-prev-btn').addEventListener('click', () => TUT().prevStep());
    document.getElementById('coach-next-btn').addEventListener('click', () => TUT().nextStep());
    document.getElementById('coach-auto-btn').addEventListener('click', runCoachAutoAction);
    document.getElementById('coach-close-btn').addEventListener('click', () => TUT().stop());
    document.getElementById('btn-start-guide').addEventListener('click', () => loadScenario('guided'));

    // Handbook Modal
    const hbModal = document.getElementById('handbook-modal');
    document.getElementById('btn-handbook').addEventListener('click', () => {
      hbModal.classList.remove('hidden');
      renderHandbookTab('steps');
      TUT().notifyEvent({ type: 'HANDBOOK_OPEN' });
    });
    document.querySelectorAll('.hb-tab').forEach(btn => {
      btn.addEventListener('click', () => renderHandbookTab(btn.dataset.hb));
    });
    document.getElementById('close-handbook').addEventListener('click', () => hbModal.classList.add('hidden'));

    // Import Modal
    const impModal = document.getElementById('import-modal');
    document.getElementById('btn-import').addEventListener('click', () => impModal.classList.remove('hidden'));
    document.getElementById('close-import').addEventListener('click', () => impModal.classList.add('hidden'));
    document.getElementById('btn-cancel-import').addEventListener('click', () => impModal.classList.add('hidden'));
    document.getElementById('btn-confirm-import').addEventListener('click', () => {
      const txt = document.getElementById('import-textarea').value.trim();
      let count = 0;
      if (txt.startsWith('[') || txt.startsWith('{')) {
        try {
          const arr = JSON.parse(txt);
          (Array.isArray(arr) ? arr : [arr]).forEach(item => {
            if (item.cs) { createFlight({ cs: item.cs.toUpperCase(), ac: item.ac || 'A321', kind: item.kind === 'ARR' ? 'ARR' : 'DEP', gate: String(item.gate || '75') }); count++; }
          });
        } catch (err) {
          alert('JSON không hợp lệ: ' + err.message);
          return;
        }
      } else {
        txt.split('\n').forEach(line => {
          const parts = line.split(',').map(s => s.trim().toUpperCase());
          if (parts[0] && parts.length >= 2) {
            createFlight({
              cs: parts[0],
              ac: parts[1] || 'A321',
              kind: parts[2] === 'ARR' ? 'ARR' : 'DEP',
              gate: parts[3] || (parts[2] === 'ARR' ? '18' : '75')
            });
            count++;
          }
        });
      }
      logRadio('IMPORT', `Đã nạp ${count} chuyến bay thực tế vào radar VVTS.`, 'sys');
      impModal.classList.add('hidden');
    });

    // Replay last recorded voice clip
    const replayBtn = document.getElementById('btn-replay-rec');
    if (replayBtn) {
      replayBtn.addEventListener('click', () => {
        const url = replayBtn.dataset.url || A().getLastAudioUrl();
        if (!url) return;
        const audio = new Audio(url);
        audio.play().catch(() => {});
      });
    }

    // Dismiss Safety Alert (VHF log UI removed — keep null-safe guard if ever re-added)
    const btnClearLog = document.getElementById('btn-clear-log');
    if (btnClearLog) {
      btnClearLog.addEventListener('click', () => {
        const logEl = document.getElementById('vhf-log');
        if (logEl) logEl.innerHTML = '';
      });
    }
    document.getElementById('btn-dismiss-rimcas').addEventListener('click', () => {
      document.getElementById('rimcas-banner').classList.add('hidden');
      if (conflictIds.size === 0 && safetyScore < 100) {
        safetyScore = 100;
        safeRecoveryTimer = 0;
        updateStats();
      }
    });

    // Phrase Guide Card helper buttons (Fill CLI & Listen Sample)
    const pgFill = document.getElementById('pg-fill-btn');
    if (pgFill) {
      pgFill.addEventListener('click', () => {
        const cli = pgFill.dataset.cli || '';
        const inp = document.getElementById('cli-input');
        if (inp && cli) { inp.value = cli; inp.focus(); }
      });
    }
    const pgListen = document.getElementById('pg-listen-btn');
    if (pgListen) {
      pgListen.addEventListener('click', () => {
        const en = pgListen.dataset.en || '';
        if (en) A().speak(en, 0, -0.04);
      });
    }

    // Show / Hide Spoken Phraseology Guide Card (persisted in localStorage)
    const pgCard = document.getElementById('phrase-guide-card');
    const btnHidePg = document.getElementById('btn-hide-pg');
    const btnShowPg = document.getElementById('btn-show-pg');
    const setPhraseGuideHidden = (hidden) => {
      if (pgCard) pgCard.classList.toggle('hidden', !!hidden);
      if (btnShowPg) btnShowPg.classList.toggle('hidden', !hidden);
      try { localStorage.setItem('vvts_hide_phrase_guide', hidden ? '1' : '0'); } catch (_) {}
    };
    if (btnHidePg) btnHidePg.addEventListener('click', () => setPhraseGuideHidden(true));
    if (btnShowPg) btnShowPg.addEventListener('click', () => setPhraseGuideHidden(false));
    try {
      if (localStorage.getItem('vvts_hide_phrase_guide') === '1') setPhraseGuideHidden(true);
    } catch (_) {}

    // Show / Hide 3D Tower Control Bar (#tower3d-overlay, persisted in localStorage)
    const btnHide3dBar = document.getElementById('btn-hide-3d-bar');
    const btnShow3dBar = document.getElementById('btn-show-3d-bar');
    const set3dBarHidden = (hidden) => {
      try { localStorage.setItem('vvts_hide_3d_overlay', hidden ? '1' : '0'); } catch (_) {}
      const ov3 = document.getElementById('tower3d-overlay');
      const is3d = viewMode === '3d';
      if (ov3) ov3.classList.toggle('hidden', !is3d || !!hidden);
      if (btnShow3dBar) btnShow3dBar.classList.toggle('hidden', !is3d || !hidden);
    };
    if (btnHide3dBar) btnHide3dBar.addEventListener('click', () => set3dBarHidden(true));
    if (btnShow3dBar) btnShow3dBar.addEventListener('click', () => set3dBarHidden(false));
  }

  function switchView(mode) {
    viewMode = mode === '3d' ? '3d' : '2d';
    const svg = document.getElementById('radar-svg');
    const c3d = document.getElementById('tower3d-canvas');
    const ov3 = document.getElementById('tower3d-overlay');
    const btnShow3dBar = document.getElementById('btn-show-3d-bar');
    const is3d = viewMode === '3d';
    let hide3dBar = false;
    try { hide3dBar = localStorage.getItem('vvts_hide_3d_overlay') === '1'; } catch (_) {}
    svg.classList.toggle('hidden', is3d);
    c3d.classList.toggle('hidden', !is3d);
    ov3.classList.toggle('hidden', !is3d || hide3dBar);
    if (btnShow3dBar) btnShow3dBar.classList.toggle('hidden', !is3d || !hide3dBar);
    svg.style.width = '';
    svg.style.left = '';
    c3d.style.width = '';
    c3d.style.left = '';
    const fxWrap = document.getElementById('twr3d-fx-wrap');
    if (fxWrap) {
      fxWrap.style.width = '';
      fxWrap.style.left = '';
    }
    document.getElementById('btn-view-2d').classList.toggle('active', !is3d);
    document.getElementById('btn-view-3d').classList.toggle('active', is3d);
    R3().setActive(is3d);
  }

  function init() {
    R2().init('radar-svg', {
      onSelectFlight: (id) => selectFlight(id, true),
      onHotSpotClick: (hs) => {
        TUT().notifyEvent({ type: 'HS_CLICK' });
        logRadio(hs.id, hs.title + ' — ' + hs.rule, 'sys');
      }
    });
    R3().init('tower3d-canvas', { onSelectFlight: (id) => selectFlight(id, true) });
    TUT().init(updateCoachBar);
    bindEvents();
    // Warn immediately if opened via file:// where browsers block microphone access
    const tr = document.getElementById('ptt-transcript');
    if (tr && (location.protocol === 'file:' || !A().isSecureForMic())) {
      tr.textContent = '⚠ Đang mở file:// — trình duyệt chặn Micro. Hãy chạy start.bat để mở http://localhost:8765!';
    }
    // Seed guided scenario silently behind landing modal so canvas looks alive right away
    loadScenario('guided');
    // Fetch real-time live weather & sync real HCMC clock/lighting on every visit
    syncRealWorldTime();
    refreshLiveWeather();
    setInterval(refreshLiveWeather, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshLiveWeather();
    });
    requestAnimationFrame(tick);
  }

  function syncRealWorldTime() {
    const now = new Date();
    const hr = now.getHours();
    const min = now.getMinutes();
    const sec = now.getSeconds();
    simClockSec = hr * 3600 + min * 60 + sec;
    const clk = document.getElementById('sim-clock');
    if (clk) clk.textContent = formatClock(simClockSec);
    const tod = (hr >= 6 && hr < 17) ? 'day' : ((hr >= 17 && hr < 18.5) ? 'sunset' : 'night');
    applyTimeOfDay(tod, false);
  }

  async function refreshLiveWeather() {
    const W = window.VVTS.WEATHER;
    if (!W || !W.fetchLiveWeather) return;
    try {
      const wx = await W.fetchLiveWeather();
      qnh = wx.qnh;
      const wDirPad = String(Math.round(wx.windDirDeg)).padStart(3, '0');
      const wKtPad = String(Math.round(wx.windKt)).padStart(2, '0');
      const windSpoken = wx.windKt < 2 ? 'calm' : `${wDirPad} degrees ${Math.round(wx.windKt)} knots`;
      // Update real METAR/QNH/wind display WITHOUT forcibly flipping the active runway mid-session
      METAR_MAP[windDir] = { text: wx.metar, qnh: wx.qnh, wind: `${wDirPad}${wKtPad}KT`, windSpoken };
      const act = getActiveRunways();
      const shortEl = document.getElementById('atis-short');
      if (shortEl) {
        shortEl.textContent = `${METAR_MAP[windDir].wind} Q${wx.qnh} • ${wx.label} ${Math.round(wx.tempC)}°C • ${act.arr}/${act.dep}`;
      }
      const pill = document.getElementById('atis-pill');
      if (pill) {
        pill.title = `LIVE VVTS (${wx.source}): ${wx.metar}`;
      }
      const wBtn = document.getElementById('btn-wind');
      if (wBtn) wBtn.textContent = `⇄ RWY ${act.arr}/${act.dep}`;
      if (R3() && R3().setWeather) R3().setWeather(wx);
      const rwyHint = wx.rwyDir !== windDir
        ? ` Gió thật hợp RWY ${wx.rwyDir === '25' ? '25R/25L' : '07L/07R'} (bấm ⇄ nếu muốn đổi).`
        : '';
      logRadio('ATIS LIVE', `${wx.metar} (${wx.label} • ${Math.round(wx.tempC)}°C)`, 'sys', `Đã cập nhật thời tiết thực tế tại Tân Sơn Nhất (VVTS).${rwyHint}`);
    } catch (err) {
      // Offline / blocked -> keep built-in default weather gracefully
      console.warn('Live weather fallback:', err && err.message);
    }
  }

  document.addEventListener('DOMContentLoaded', init);

  window.VVTS.SIM = {
    loadScenario,
    executeCommand,
    spawnRandomFlight,
    getFlights: () => flights,
    selectFlight
  };
})();
