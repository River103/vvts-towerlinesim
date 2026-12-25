/* ============================================================================
   VVTS TowerLineSim — Parametric Real-World Aircraft Specifications (Meters)
   1 local unit = 1 real meter • Uniform world scale M2W = 0.56 applied at rig root
   Covers all 13 active VVTS fleet types + A388 for easy future expansion.
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  // Uniform world scale: preserves exact real-world ratios (A359 vs B76F vs A321)
  // while fitting VVTS runway widths & gate pitches cleanly.
  const M2W = 0.56;

  // All linear measurements in REAL METERS (manufacturer / ICAO Annex 14 figures)
  const AIRCRAFT_SPECS = {
    // --- Flagship Trio ---
    A359: {
      label: 'Airbus A350-900',
      family: 'airbus',
      len: 66.80, span: 64.75, widthM: 5.96, heightM: 6.09, tailH: 17.05,
      engines: 2, engR: 1.72, engL: 5.65, engSpan: 0.31, bladeCount: 22, chinFlat: 0.04, chevron: false,
      wingPos: 0.015, rootChord: 13.8, tipChord: 2.35, sweepDeg: 31.9, dihedralDeg: 5.5,
      tip: 'scimitar', flapTracks: 5, doors: 4,
      gearH: 3.45, noseGearX: 25.8, mainGearX: -2.2, mainGearZ: 5.30,
      tireR: 0.68, noseTireR: 0.48, bogie: 'quad', bogieTiltDeg: 11,
      mask: true, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.025, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B76F: {
      label: 'Boeing 767-300F',
      family: 'boeing',
      len: 54.94, span: 47.57, // 50.90 m with blended winglets variant
      widthM: 5.03, heightM: 5.41, tailH: 15.85,
      engines: 2, engR: 1.32, engL: 4.55, engSpan: 0.32, bladeCount: 24, chinFlat: 0.0, chevron: false,
      wingPos: 0.02, rootChord: 10.6, tipChord: 2.15, sweepDeg: 31.5, dihedralDeg: 5.0,
      tip: 'none', flapTracks: 5, doors: 1,
      gearH: 3.05, noseGearX: 21.4, mainGearX: -1.6, mainGearZ: 4.65,
      tireR: 0.62, noseTireR: 0.44, bogie: 'quad', bogieTiltDeg: 12,
      mask: false, satcom: false, cargo: true, mainCargoDoorPort: true,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    A321: {
      label: 'Airbus A321',
      family: 'airbus',
      len: 44.51, span: 35.80, // 34.10 m w/ wingtip fence; 35.80 m sharklet
      widthM: 3.95, heightM: 4.14, tailH: 11.76,
      engines: 2, engR: 0.98, engL: 3.55, engSpan: 0.31, bladeCount: 20, chinFlat: 0.0, chevron: false,
      wingPos: 0.03, rootChord: 7.4, tipChord: 1.55, sweepDeg: 25.0, dihedralDeg: 5.1,
      tip: 'sharklet', flapTracks: 4, doors: 4,
      gearH: 2.35, noseGearX: 16.8, mainGearX: -1.1, mainGearZ: 3.80,
      tireR: 0.56, noseTireR: 0.38, bogie: 'twin', bogieTiltDeg: 0,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.035, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },

    // --- Other Active VVTS Fleet Types ---
    A320: {
      label: 'Airbus A320',
      family: 'airbus',
      len: 37.57, span: 35.80, widthM: 3.95, heightM: 4.14, tailH: 11.76,
      engines: 2, engR: 0.94, engL: 3.35, engSpan: 0.30, bladeCount: 20, chinFlat: 0.0, chevron: false,
      wingPos: 0.03, rootChord: 6.8, tipChord: 1.48, sweepDeg: 25.0, dihedralDeg: 5.1,
      tip: 'sharklet', flapTracks: 4, doors: 2,
      gearH: 2.30, noseGearX: 13.6, mainGearX: -0.9, mainGearZ: 3.80,
      tireR: 0.55, noseTireR: 0.37, bogie: 'twin', bogieTiltDeg: 0,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.035, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B738: {
      label: 'Boeing 737-800',
      family: 'boeing',
      len: 39.47, span: 35.79, widthM: 3.76, heightM: 4.01, tailH: 12.55,
      engines: 2, engR: 0.88, engL: 3.20, engSpan: 0.28, bladeCount: 24, chinFlat: 0.09, chevron: false,
      wingPos: 0.02, rootChord: 7.1, tipChord: 1.45, sweepDeg: 25.0, dihedralDeg: 6.0,
      tip: 'blended', flapTracks: 4, doors: 2,
      gearH: 2.05, noseGearX: 14.5, mainGearX: -1.0, mainGearZ: 2.86,
      tireR: 0.53, noseTireR: 0.35, bogie: 'twin', bogieTiltDeg: 0,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    AT72: {
      label: 'ATR 72-500/600',
      family: 'airbus',
      len: 27.17, span: 27.05, widthM: 2.87, heightM: 2.80, tailH: 7.65,
      engines: 2, engR: 0.44, engL: 3.05, engSpan: 0.30, bladeCount: 6, chinFlat: 0.0, chevron: false,
      wingPos: 0.05, rootChord: 2.65, tipChord: 1.40, sweepDeg: 2.5, dihedralDeg: 0.0,
      tip: 'none', flapTracks: 3, doors: 2,
      gearH: 1.55, noseGearX: 10.6, mainGearX: -0.6, mainGearZ: 2.05,
      tireR: 0.42, noseTireR: 0.29, bogie: 'twin', bogieTiltDeg: 0,
      mask: false, satcom: false, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.0, highWing: true, tTail: true, prop: true, hump: false, doubleDeck: false
    },
    A333: {
      label: 'Airbus A330-300',
      family: 'airbus',
      len: 63.66, span: 60.30, widthM: 5.64, heightM: 5.64, tailH: 16.79,
      engines: 2, engR: 1.52, engL: 5.05, engSpan: 0.31, bladeCount: 22, chinFlat: 0.0, chevron: false,
      wingPos: 0.025, rootChord: 12.2, tipChord: 2.25, sweepDeg: 30.0, dihedralDeg: 5.6,
      tip: 'winglet', flapTracks: 5, doors: 4,
      gearH: 3.25, noseGearX: 24.4, mainGearX: -1.9, mainGearZ: 5.34,
      tireR: 0.66, noseTireR: 0.46, bogie: 'quad', bogieTiltDeg: 10,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.025, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    A339: {
      label: 'Airbus A330-900neo',
      family: 'airbus',
      len: 63.66, span: 64.00, widthM: 5.64, heightM: 5.64, tailH: 16.79,
      engines: 2, engR: 1.62, engL: 5.25, engSpan: 0.31, bladeCount: 20, chinFlat: 0.0, chevron: false,
      wingPos: 0.025, rootChord: 12.4, tipChord: 2.25, sweepDeg: 30.0, dihedralDeg: 5.6,
      tip: 'scimitar', flapTracks: 5, doors: 4,
      gearH: 3.25, noseGearX: 24.4, mainGearX: -1.9, mainGearZ: 5.34,
      tireR: 0.66, noseTireR: 0.46, bogie: 'quad', bogieTiltDeg: 10,
      mask: true, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.025, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B789: {
      label: 'Boeing 787-9',
      family: 'boeing',
      len: 62.81, span: 60.12, widthM: 5.77, heightM: 5.97, tailH: 17.02,
      engines: 2, engR: 1.62, engL: 5.20, engSpan: 0.31, bladeCount: 20, chinFlat: 0.0, chevron: true,
      wingPos: 0.015, rootChord: 12.4, tipChord: 2.10, sweepDeg: 32.2, dihedralDeg: 6.2,
      tip: 'raked', flapTracks: 5, doors: 4,
      gearH: 3.30, noseGearX: 24.2, mainGearX: -1.9, mainGearZ: 4.90,
      tireR: 0.66, noseTireR: 0.45, bogie: 'quad', bogieTiltDeg: 9,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B78X: {
      label: 'Boeing 787-10',
      family: 'boeing',
      len: 68.28, span: 60.12, widthM: 5.77, heightM: 5.97, tailH: 17.02,
      engines: 2, engR: 1.65, engL: 5.25, engSpan: 0.31, bladeCount: 20, chinFlat: 0.0, chevron: true,
      wingPos: 0.015, rootChord: 12.6, tipChord: 2.10, sweepDeg: 32.2, dihedralDeg: 6.2,
      tip: 'raked', flapTracks: 5, doors: 4,
      gearH: 3.32, noseGearX: 26.8, mainGearX: -2.0, mainGearZ: 4.90,
      tireR: 0.66, noseTireR: 0.45, bogie: 'quad', bogieTiltDeg: 9,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B788: {
      label: 'Boeing 787-8',
      family: 'boeing',
      len: 56.72, span: 60.12, widthM: 5.77, heightM: 5.97, tailH: 16.92,
      engines: 2, engR: 1.56, engL: 5.05, engSpan: 0.31, bladeCount: 20, chinFlat: 0.0, chevron: true,
      wingPos: 0.015, rootChord: 12.0, tipChord: 2.05, sweepDeg: 32.2, dihedralDeg: 6.2,
      tip: 'raked', flapTracks: 5, doors: 4,
      gearH: 3.30, noseGearX: 21.8, mainGearX: -1.8, mainGearZ: 4.90,
      tireR: 0.66, noseTireR: 0.45, bogie: 'quad', bogieTiltDeg: 9,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B77W: {
      label: 'Boeing 777-300ER',
      family: 'boeing',
      len: 73.86, span: 64.80, widthM: 6.20, heightM: 6.20, tailH: 18.50,
      engines: 2, engR: 1.92, engL: 6.00, engSpan: 0.31, bladeCount: 22, chinFlat: 0.0, chevron: false,
      wingPos: 0.02, rootChord: 14.2, tipChord: 2.20, sweepDeg: 31.6, dihedralDeg: 5.2,
      tip: 'raked', flapTracks: 5, doors: 5,
      gearH: 3.65, noseGearX: 29.5, mainGearX: -2.4, mainGearZ: 5.49,
      tireR: 0.68, noseTireR: 0.49, bogie: 'hex', bogieTiltDeg: 11,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B77F: {
      label: 'Boeing 777F',
      family: 'boeing',
      len: 63.73, span: 64.80, widthM: 6.20, heightM: 6.20, tailH: 18.60,
      engines: 2, engR: 1.88, engL: 5.85, engSpan: 0.31, bladeCount: 22, chinFlat: 0.0, chevron: false,
      wingPos: 0.02, rootChord: 13.8, tipChord: 2.15, sweepDeg: 31.6, dihedralDeg: 5.2,
      tip: 'raked', flapTracks: 5, doors: 1,
      gearH: 3.65, noseGearX: 24.8, mainGearX: -2.1, mainGearZ: 5.49,
      tireR: 0.68, noseTireR: 0.49, bogie: 'hex', bogieTiltDeg: 11,
      mask: false, satcom: false, cargo: true, mainCargoDoorPort: true,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B763: {
      label: 'Boeing 767-300ER',
      family: 'boeing',
      len: 54.94, span: 47.57, widthM: 5.03, heightM: 5.41, tailH: 15.85,
      engines: 2, engR: 1.32, engL: 4.55, engSpan: 0.32, bladeCount: 24, chinFlat: 0.0, chevron: false,
      wingPos: 0.02, rootChord: 10.6, tipChord: 2.15, sweepDeg: 31.5, dihedralDeg: 5.0,
      tip: 'none', flapTracks: 5, doors: 3,
      gearH: 3.05, noseGearX: 21.4, mainGearX: -1.6, mainGearZ: 4.65,
      tireR: 0.62, noseTireR: 0.44, bogie: 'quad', bogieTiltDeg: 12,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: false
    },
    B748: {
      label: 'Boeing 747-8F',
      family: 'boeing',
      len: 76.25, span: 68.45, widthM: 6.50, heightM: 6.50, tailH: 19.40,
      engines: 4, engR: 1.52, engL: 4.95, engSpan: 0.30, bladeCount: 20, chinFlat: 0.0, chevron: true,
      wingPos: 0.00, rootChord: 16.5, tipChord: 2.40, sweepDeg: 37.5, dihedralDeg: 5.0,
      tip: 'raked', flapTracks: 5, doors: 1,
      gearH: 3.70, noseGearX: 30.2, mainGearX: -2.0, mainGearZ: 5.50,
      tireR: 0.68, noseTireR: 0.50, bogie: 'quad', bogieTiltDeg: 10,
      mask: false, satcom: false, cargo: true, mainCargoDoorPort: true,
      bubblePinch: 0.0, highWing: false, tTail: false, prop: false, hump: true, doubleDeck: false
    },
    A388: {
      label: 'Airbus A380-800',
      family: 'airbus',
      len: 72.72, span: 79.75, widthM: 7.14, heightM: 8.41, tailH: 24.09,
      engines: 4, engR: 1.68, engL: 5.20, engSpan: 0.30, bladeCount: 24, chinFlat: 0.0, chevron: false,
      wingPos: -0.02, rootChord: 17.5, tipChord: 3.20, sweepDeg: 33.5, dihedralDeg: 5.6,
      tip: 'winglet', flapTracks: 5, doors: 5,
      gearH: 3.85, noseGearX: 28.8, mainGearX: -2.2, mainGearZ: 6.20,
      tireR: 0.70, noseTireR: 0.52, bogie: 'quad', bogieTiltDeg: 9,
      mask: false, satcom: true, cargo: false, mainCargoDoorPort: false,
      bubblePinch: 0.02, highWing: false, tTail: false, prop: false, hump: false, doubleDeck: true
    }
  };

  /**
   * Generate smooth longitudinal fuselage loft stations from any entry in AIRCRAFT_SPECS.
   * Returned stations run strictly from tail (-len/2) to nose (+len/2) in meters.
   */
  function buildFuselageStations(spec, fuseCenterY) {
    const L = spec.len;
    const halfL = L * 0.5;
    const rx = spec.widthM * 0.5;
    const ryTop = spec.heightM * 0.52;
    const ryBot = spec.heightM * 0.48;
    const bp = spec.bubblePinch || 0;
    const isB748 = !!spec.hump;
    const isA388 = !!spec.doubleDeck;
    const isA359 = spec.mask;
    const isAirbus = spec.family === 'airbus';

    // Wing-body belly fairing center region (normalized u along fuselage)
    const wp = 0.5 + (spec.wingPos || 0);
    const fStart = wp - 0.17;
    const fPeak  = wp;
    const fEnd   = wp + 0.15;

    function fairingFactors(u) {
      if (spec.highWing || u < fStart || u > fEnd) return { out: 0, drop: 0 };
      const t = u < fPeak
        ? (u - fStart) / Math.max(0.01, fPeak - fStart)
        : (fEnd - u) / Math.max(0.01, fEnd - fPeak);
      const smooth = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI * 0.5);
      return {
        out: rx * 0.17 * smooth * smooth,
        drop: ryBot * 0.24 * smooth * smooth
      };
    }

    function humpFactor(u) {
      if (isB748) {
        if (u < 0.58 || u > 0.94) return 0;
        if (u > 0.86) return ryTop * 0.54 * Math.sin(((0.94 - u) / 0.08) * Math.PI * 0.5);
        if (u < 0.72) return ryTop * 0.54 * Math.sin(((u - 0.58) / 0.14) * Math.PI * 0.5);
        return ryTop * 0.54;
      }
      if (isA388) {
        if (u < 0.12 || u > 0.90) return 0;
        if (u < 0.24) return ryTop * 0.22 * ((u - 0.12) / 0.12);
        if (u > 0.82) return ryTop * 0.22 * ((0.90 - u) / 0.08);
        return ryTop * 0.22;
      }
      return 0;
    }

    // Normalized longitudinal profile [u, rxScale, ryTopScale, ryBotScale, yLiftFrac, cockpitFlat]
    const layout = [
      [0.000, 0.06, 0.09, 0.07,  0.46, 0.00], // APU exhaust cone tip
      [0.028, 0.22, 0.26, 0.20,  0.42, 0.00],
      [0.075, 0.44, 0.48, 0.36,  0.34, 0.00],
      [0.145, 0.71, 0.72, 0.60,  0.22, 0.00],
      [0.215, 0.90, 0.90, 0.84,  0.10, 0.00],
      [0.285, 0.99, 0.99, 0.98,  0.02, 0.00],
      [fStart, 1.00, 1.00, 1.00, 0.00, 0.00],
      [fPeak - 0.05, 1.00, 1.00, 1.00, 0.00, 0.00],
      [fPeak + 0.04, 1.00, 1.00, 1.00, 0.00, 0.00],
      [fEnd,  1.00, 1.00, 1.00,  0.00, 0.00],
      [0.775, 1.00, 1.00, 1.00,  0.00, 0.00],
      [0.835, 0.98, 0.98, 0.98, -0.01, 0.02],
      [0.885, 0.90, 0.89, 0.92, -0.04, isA359 ? 0.14 : (isAirbus ? 0.10 : 0.16)], // Cockpit windshield brow
      [0.925, 0.76, 0.68, 0.78, -0.09, 0.12],
      [0.960, 0.56, 0.48, 0.56, -0.14, 0.04], // Radome collar
      [0.986, 0.31, 0.28, 0.30, -0.16, 0.00],
      [1.000, 0.05, 0.05, 0.05, -0.17, 0.00]  // Rounded nose tip
    ];

    // Sort by u and remove duplicates if wing fairing sits close to another station
    layout.sort((a, b) => a[0] - b[0]);
    const clean = [];
    for (let i = 0; i < layout.length; i++) {
      if (clean.length && Math.abs(layout[i][0] - clean[clean.length - 1][0]) < 0.012) continue;
      clean.push(layout[i]);
    }

    return clean.map(row => {
      const u = row[0];
      const ff = fairingFactors(u);
      const isConstant = u >= 0.28 && u <= 0.79;
      return {
        x: -halfL + u * L,
        u,
        yCenter: fuseCenterY + row[4] * ryTop,
        rx: rx * row[1],
        ryTop: ryTop * row[2],
        ryBot: ryBot * row[3],
        sideExp: isConstant ? (isAirbus ? 2.15 : 2.08) : 2.0,
        topExp:  isConstant ? (isAirbus ? 2.12 : 2.05) : 2.0,
        botExp:  isConstant ? (isAirbus ? 2.10 : 2.08) : 2.0,
        bubblePinch: isConstant ? bp : 0,
        cockpitFlat: row[5],
        humpH: humpFactor(u),
        humpW: isB748 ? 0.68 : 0.85,
        fairingOut: ff.out,
        fairingDrop: ff.drop
      };
    });
  }

  window.VVTS.AIRCRAFT_SPECS = {
    M2W,
    AIRCRAFT_SPECS,
    buildFuselageStations
  };
})();
