/* ============================================================================
   VVTS TowerLineSim — ICAO Phraseology NLP Parser & Readback Generator
   Supports spoken phonetic English, typed shorthand, and Vietnamese commands
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  const PHONETIC_WORDS = {
    zero: '0', oh: '0', one: '1', wun: '1', won: '1',
    two: '2', too: '2', to: '2',
    three: '3', tree: '3', free: '3',
    four: '4', fower: '4', for: '4',
    five: '5', fife: '5', fly: '5',
    six: '6', sick: '6', seven: '7',
    eight: '8', ait: '8', ate: '8',
    nine: '9', niner: '9', night: '9',
    left: 'L', right: 'R', center: 'C', decimal: '.', point: '.',
    sierra: 'S', victor: 'V', papa: 'P', yankee: 'Y'
  };

  const AIRLINE_PREFIX = [
    ['vietnam airlines', 'HVN'], ['vietnam', 'HVN'], ['viet nam', 'HVN'], ['vietnom', 'HVN'], ['hvn', 'HVN'], ['vn', 'HVN'],
    ['vietjet air', 'VJC'], ['vietjet', 'VJC'], ['viet jet', 'VJC'], ['vjet', 'VJC'], ['vjc', 'VJC'], ['vj', 'VJC'],
    ['bamboo airways', 'BAV'], ['bamboo', 'BAV'], ['bam boo', 'BAV'], ['bambu', 'BAV'], ['bav', 'BAV'], ['qh', 'BAV'],
    ['vietravel airlines', 'VAG'], ['vietravel', 'VAG'], ['vag', 'VAG'], ['vu', 'VAG'],
    ['pacific airlines', 'PIC'], ['pacific', 'PIC'], ['pic', 'PIC'], ['bl', 'PIC'],
    ['singapore airlines', 'SIA'], ['singapore', 'SIA'], ['sing a pore', 'SIA'], ['singapo', 'SIA'], ['sia', 'SIA'], ['sq', 'SIA'],
    ['korean air', 'KAL'], ['korean', 'KAL'], ['korea', 'KAL'], ['kal', 'KAL'], ['ke', 'KAL'],
    ['eva air', 'EVA'], ['eva', 'EVA'], ['br', 'EVA'],
    ['cathay pacific', 'CPA'], ['cathay', 'CPA'], ['cpa', 'CPA'], ['cx', 'CPA'],
    ['all nippon', 'ANA'], ['ana', 'ANA'], ['nh', 'ANA'],
    ['emirates', 'UAE'], ['uae', 'UAE'], ['ek', 'UAE'],
    ['airasia', 'AXM'], ['red cap', 'AXM'], ['axm', 'AXM'], ['ak', 'AXM'],
    ['fedex', 'FDX'], ['fed ex', 'FDX'], ['fdx', 'FDX'], ['fx', 'FDX']
  ];

  function normalizeText(raw) {
    let s = String(raw || '').toLowerCase().trim();
    s = s.replace(/[,;!?]/g, ' ').replace(/\s+/g, ' ');
    // Normalize spoken runway numbers e.g. "two five left" -> "25L", "zero seven right" -> "07R"
    const words = s.split(' ').map(w => PHONETIC_WORDS[w] !== undefined ? PHONETIC_WORDS[w] : w);
    s = words.join(' ');
    s = s.replace(/\b0 7 l\b/g, '07L').replace(/\b0 7 r\b/g, '07R')
         .replace(/\b2 5 l\b/g, '25L').replace(/\b2 5 r\b/g, '25R')
         .replace(/\b07 l\b/g, '07L').replace(/\b07 r\b/g, '07R')
         .replace(/\b25 l\b/g, '25L').replace(/\b25 r\b/g, '25R')
         .replace(/\b1 1 8 \. 7\b/g, '118.7')
         .replace(/\b1 2 1 \. 9\b/g, '121.9')
         .replace(/\b1 2 1 \. 6\b/g, '121.6')
         .replace(/\b1 2 1 \. 7 5\b/g, '121.75')
         .replace(/\b1 2 1 \. 8\b/g, '121.8')
         .replace(/\b1 2 0 \. 5\b/g, '120.5');
    // Join standalone digits in callsigns e.g. "vietnam 2 4 4" -> "vietnam 244"
    s = s.replace(/\b(\d) (\d) (\d) (\d)\b/g, '$1$2$3$4')
         .replace(/\b(\d) (\d) (\d)\b/g, '$1$2$3');
    // Join phonetic taxiway numbers e.g. "S 3" -> "S3", "Y 5" -> "Y5"
    s = s.replace(/\b([svpy]) (\d{1,2})\b/g, '$1$2');
    return s;
  }

  function detectFlight(normText, flights, selectedFlightId) {
    const compact = normText.replace(/\s+/g, '');
    // Direct ICAO / IATA callsign match
    for (const f of flights) {
      const csLow = f.cs.toLowerCase();
      if (normText.includes(csLow) || compact.includes(csLow)) return f;
    }
    // Spoken airline name + flight number match
    for (const [phrase, icao] of AIRLINE_PREFIX) {
      if (normText.includes(phrase)) {
        const match = normText.match(new RegExp(phrase + '\\s*(\\d{2,4})'));
        if (match) {
          const candidate = (icao + match[1]).toLowerCase();
          const f = flights.find(fl => fl.cs.toLowerCase() === candidate);
          if (f) return f;
        }
        // Fallback: match flight number digits with same airline
        const f = flights.find(fl => fl.cs.startsWith(icao) && normText.includes(fl.cs.slice(3)));
        if (f) return f;
      }
    }
    // Match bare flight number if unique
    const nums = normText.match(/\b(\d{3,4})\b/g);
    if (nums) {
      for (const n of nums) {
        if (['118', '121', '120', '5000', '4000', '6000', '3000'].includes(n)) continue;
        const found = flights.filter(fl => fl.cs.endsWith(n));
        if (found.length === 1) return found[0];
      }
    }
    return flights.find(fl => fl.id === selectedFlightId) || null;
  }

  function extractRunway(normText) {
    const m = normText.match(/\b(07L|07R|25L|25R)\b/i);
    return m ? m[1].toUpperCase() : null;
  }

  function extractTaxiways(normText) {
    const viaMatch = normText.match(/(?:via|qua)\s+([a-z0-9\s,]+?)(?:\s+(?:hold|stop|runway|rwy|stand|gate|to|dừng|chờ|ra|về)\b|$)/i);
    const source = viaMatch ? viaMatch[1] : '';
    const tokens = source.toUpperCase().match(/\b(S10|S[1-9]|P[2-6]|V1|V|Y[1-8]|Y|S)\b/g);
    return tokens || [];
  }

  function extractHoldOrIntersection(normText) {
    const m = normText.match(/\b(S10|S[1-9]|P[2-6])\b/i);
    return m ? m[1].toUpperCase() : null;
  }

  function extractStand(normText) {
    const m = normText.match(/(?:stand|gate|bay|bãi)\s*(1H|2H|3H|\d{1,2})/i);
    return m ? m[1].toUpperCase() : null;
  }

  function extractHandoffTarget(normText) {
    if (normText.includes('118.7') || /\b(tower|twr)\b/i.test(normText) || normText.includes('tháp')) return 'TWR';
    if (normText.includes('121.9') || /\b(ground 1|ground one|gnd1)\b/i.test(normText)) return 'GND1';
    if (normText.includes('121.6') || normText.includes('121.75') || normText.includes('121.8') || /\b(ground 2|ground two|gnd2)\b/i.test(normText)) return 'GND2';
    if (normText.includes('120.5') || /\b(approach|departure|app)\b/i.test(normText)) return 'APP';
    if (/\bground\b/i.test(normText) || normText.includes('mặt đất')) return 'GND';
    return null;
  }

  // Main NLP Command Parser — Recognizes all 11 ICAO ATC Command Types
  function parseCommand(rawText, flights = [], selectedFlightId = null, activeRunways = { arr: '25R', dep: '25L' }) {
    const norm = normalizeText(rawText);
    if (!norm) return null;

    const flight = detectFlight(norm, flights, selectedFlightId);
    const runway = extractRunway(norm);
    const taxiways = extractTaxiways(norm);
    const intersection = extractHoldOrIntersection(norm);
    const stand = extractStand(norm);
    const handoff = extractHandoffTarget(norm);

    // Very relaxed / Vietnamese-accent-tolerant ICAO command matching
    let type = null;
    if (/(go\s?a?round|grow\s?a?round|missed\s?approach|abort|bay lại|vòng 2)/i.test(norm)) {
      type = 'GOAROUND';
    } else if (/(take\s?off|take\s?of\b|tek\s?off|tech\s?off|take\s?out|cất cánh|departure)/i.test(norm)) {
      type = 'TAKEOFF';
    } else if (/(clear(ed|s)?\s*(to\s*|2\s*|for\s*)?land|\blanding\b|\bland\b|\blend\b|\blane\b|\bplan\b|hạ cánh)/i.test(norm)) {
      type = 'LAND';
    } else if (/(line\s?up|lie\s?up|light\s?up|nine\s?up|align|live\s?up|lên đường băng|xếp hàng)/i.test(norm)) {
      type = 'LINEUP';
    } else if (/(\bcross|across|crossing|crush|clot|crot|clothes|cắt đường băng|cắt qua)/i.test(norm)) {
      type = 'CROSS_RWY';
    } else if (/(continue|resume|proceed|go ahead|go on|carry on|keep going|tiếp tục)/i.test(norm)) {
      type = 'RESUME';
    } else if ((/(hold\s*pos|hold\s*short|hold\s*on|\bhold\b|\bhole\b|\bholl\b|\bold\b|\bstop\b|\bwait\b|\bfreeze\b|dừng chờ|giữ vị trí)/i.test(norm)) && !/(taxi|taksi|taxy|take\s?see|line\s?up)/i.test(norm)) {
      type = 'HOLD';
    } else if (/(push\s?back|put\s?back|bus\s?back|book\s?back|\bpush\b|start\s?up|startup|start\s?engine|engine|đẩy lùi|nổ máy)/i.test(norm)) {
      type = 'PUSHBACK';
    } else if (/(taxi|taksi|taxy|take\s?see|tax\s?see|sexy|\btax\b|roll to|lăn)/i.test(norm)) {
      type = 'TAXI';
    } else if (/(contact|switch\s*to|monitor|hand\s?off|chuyển tần số|liên lạc)/i.test(norm)) {
      type = 'HANDOFF';
    } else if (/(clear(ed|s)?|dear\s+to|ifr|squawk|sqawk|squad|score|swap|square|climb|flight\s?plan|route|tanson|hanoi|ha noi|da nang|danang|singapore|phu quoc|cấp đường bay|\bclr\b)/i.test(norm)) {
      type = 'CLR_IFR';
    }

    if (!type) return null;

    return {
      type,
      flightId: flight ? flight.id : null,
      flightCallsign: flight ? flight.cs : null,
      runway: runway || (type === 'LAND' || type === 'GOAROUND' ? activeRunways.arr : activeRunways.dep),
      taxiways,
      intersection,
      stand,
      handoff,
      raw: rawText
    };
  }

  function telephony(cs) {
    if (!cs) return 'Aircraft';
    const prefix = cs.slice(0, 3).toUpperCase();
    const num = cs.slice(3);
    const info = window.VVTS.DATA.AIRLINES[prefix];
    return info ? `${info.telephony} ${num}` : cs;
  }

  function speakableTwy(twys) {
    const map = { S: 'Sierra', V: 'Victor', P: 'Papa', Y: 'Yankee' };
    return (twys || []).map(t => {
      const ch = t[0];
      const rest = t.slice(1);
      return `${map[ch] || ch}${rest ? ' ' + rest : ''}`;
    }).join(', ');
  }

  function formatATC(cmd, flight, ctx = {}) {
    const cs = telephony(flight.cs);
    const rwy = cmd.runway || flight.rwy || '25L';
    const windStr = ctx.windStr || '250 degrees 12 knots';
    const twyStr = ctx.routeTaxiways && ctx.routeTaxiways.length
      ? speakableTwy(ctx.routeTaxiways)
      : (cmd.taxiways && cmd.taxiways.length ? speakableTwy(cmd.taxiways) : 'Sierra');
    const holdPt = cmd.intersection || ctx.holdLabel || rwy;

    switch (cmd.type) {
      case 'CLR_IFR':
        return {
          en: `${cs}, cleared to ${flight.destName || 'destination'} via ${flight.sid || 'TANSON1A'}, climb initially ${flight.alt || 5000} feet, QNH ${ctx.qnh || 1010}, squawk ${flight.squawk}.`,
          vi: `Cấp phép IFR đi ${flight.destName || 'đích'} theo ${flight.sid || 'TANSON1A'}, leo ${flight.alt || 5000}ft, Squawk ${flight.squawk}.`
        };
      case 'PUSHBACK':
        return {
          en: `${cs}, pushback and start-up approved, facing ${flight.terminal === 'T3' ? 'West' : 'South'}.`,
          vi: `Phê duyệt đẩy lùi và khởi động động cơ tại bãi ${flight.gate}.`
        };
      case 'TAXI':
        if (flight.kind === 'ARR' || cmd.stand) {
          const st = cmd.stand || flight.gate;
          return {
            en: `${cs}, taxi to stand ${st} via ${twyStr}.`,
            vi: `Lăn về vị trí đỗ ${st} theo đường lăn ${twyStr.replace(/Sierra/g,'S').replace(/Victor/g,'V').replace(/Yankee/g,'Y')}.`
          };
        }
        return {
          en: `${cs}, taxi to holding point ${holdPt} Runway ${rwy} via ${twyStr}.`,
          vi: `Lăn ra điểm dừng chờ ${holdPt} ĐCHC ${rwy} theo đường lăn ${ctx.routeTaxiways ? ctx.routeTaxiways.join(', ') : twyStr}.`
        };
      case 'HOLD':
        return {
          en: `${cs}, hold position!`,
          vi: `Dừng chờ ngay tại vị trí hiện tại!`
        };
      case 'RESUME':
        return {
          en: `${cs}, continue taxi.`,
          vi: `Tiếp tục lăn theo lộ trình.`
        };
      case 'CROSS_RWY':
        return {
          en: `${cs}, cross Runway ${rwy}, report vacated, then contact Ground 121.6.`,
          vi: `Cho phép cắt ngang ĐCHC ${rwy}, báo khi đã thoát và liên lạc GND 2 (121.6).`
        };
      case 'LINEUP':
        return {
          en: `${cs}, Runway ${rwy}, line up and wait.`,
          vi: `Lên ĐCHC ${rwy} dừng chờ huấn lệnh cất cánh.`
        };
      case 'TAKEOFF':
        return {
          en: `${cs}, wind ${windStr}, Runway ${rwy}, cleared for takeoff.`,
          vi: `Gió ${windStr}, cho phép cất cánh ĐCHC ${rwy}.`
        };
      case 'LAND':
        return {
          en: `${cs}, wind ${windStr}, Runway ${rwy}, cleared to land.`,
          vi: `Gió ${windStr}, cho phép hạ cánh ĐCHC ${rwy}.`
        };
      case 'GOAROUND':
        return {
          en: `${cs}, GO AROUND! Climb straight ahead to 3000 feet, contact Approach 120.5.`,
          vi: `Bay lại vòng 2! Leo thẳng 3000ft và liên lạc APP 120.5.`
        };
      case 'HANDOFF': {
        const tgt = cmd.handoff || ctx.handoffTarget || 'TWR';
        const fMap = {
          TWR: ['Tower 118.7', 'Tháp TWR 118.7'],
          GND1: ['Ground One 121.9', 'Mặt đất GND 1 (121.9)'],
          GND2: ['Ground Two 121.6', 'Mặt đất GND 2 (121.6)'],
          GND: ['Ground 121.6', 'Mặt đất GND 2 (121.6)'],
          APP: ['Ho Chi Minh Approach 120.5', 'Tiếp cận HCM 120.5']
        };
        const pair = fMap[tgt] || fMap.TWR;
        return {
          en: `${cs}, contact ${pair[0]}. Good day.`,
          vi: `Chuyển liên lạc sang ${pair[1]}.`
        };
      }
      default:
        return { en: `${cs}, roger.`, vi: 'Đã nhận.' };
    }
  }

  function formatPilotReadback(cmd, flight, ctx = {}) {
    const cs = telephony(flight.cs);
    const rwy = cmd.runway || flight.rwy || '25L';
    const twyStr = ctx.routeTaxiways && ctx.routeTaxiways.length ? speakableTwy(ctx.routeTaxiways) : 'Sierra';

    switch (cmd.type) {
      case 'CLR_IFR':
        return `Cleared to ${flight.destName || 'destination'} ${flight.sid || 'TANSON1A'}, climb ${flight.alt || 5000}, squawk ${flight.squawk}, ${cs}.`;
      case 'PUSHBACK':
        return `Pushback and start-up approved, ${cs}.`;
      case 'TAXI':
        if (flight.kind === 'ARR' || cmd.stand) return `Taxi to stand ${cmd.stand || flight.gate} via ${twyStr}, ${cs}.`;
        return `Taxi holding point ${ctx.holdLabel || rwy} Runway ${rwy} via ${twyStr}, ${cs}.`;
      case 'HOLD':
        return `Holding position, ${cs}.`;
      case 'RESUME':
        return `Continuing taxi, ${cs}.`;
      case 'CROSS_RWY':
        return `Crossing Runway ${rwy}, ${cs}.`;
      case 'LINEUP':
        return `Line up and wait Runway ${rwy}, ${cs}.`;
      case 'TAKEOFF':
        return `Cleared for takeoff Runway ${rwy}, ${cs}.`;
      case 'LAND':
        return `Cleared to land Runway ${rwy}, ${cs}.`;
      case 'GOAROUND':
        return `Going around, climbing 3000 feet, ${cs}!`;
      case 'HANDOFF': {
        const freq = (cmd.handoff || ctx.handoffTarget) === 'APP' ? '120.5'
                   : (cmd.handoff || ctx.handoffTarget) === 'GND1' ? '121.9'
                   : (cmd.handoff || ctx.handoffTarget) === 'GND2' || (cmd.handoff || ctx.handoffTarget) === 'GND' ? '121.6'
                   : '118.7';
        return `Contacting ${freq}, good day, ${cs}.`;
      }
      default:
        return `Roger, ${cs}.`;
    }
  }

  window.VVTS.PHRASEOLOGY = {
    normalizeText,
    parseCommand,
    telephony,
    formatATC,
    formatPilotReadback
  };
})();
