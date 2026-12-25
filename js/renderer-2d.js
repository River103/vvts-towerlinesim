/* ============================================================================
   VVTS TowerLineSim — High-Precision 2D AIP Aerodrome Chart SVG Renderer
   Supports Dark Radar Mode & Light AIP Print Mode + Smooth Pan/Zoom
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const VW = 1920;
  const VH = 940;

  let svgEl = null;
  let vb = { x: 0, y: 0, w: VW, h: VH };
  let dragging = false;
  let dragStart = { x: 0, y: 0 };
  let vbStart = { x: 0, y: 0 };

  let layers = {};
  let acDomMap = new Map(); // flightId -> SVG elements
  let onSelectFlight = null;
  let onHotSpotClick = null;

  function make(tag, attrs = {}, parent = null) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  }

  function text(str, attrs = {}, parent = null) {
    const n = make('text', attrs, parent);
    n.textContent = str;
    return n;
  }

  function isAipLight() {
    return document.body.classList.contains('theme-aip');
  }

  function palette() {
    if (isAipLight()) {
      return {
        bg: '#e8eef5',
        turf: '#d9e5d6',
        turfStroke: '#64748b',
        apron: '#cbd5e1',
        apronStroke: '#475569',
        twyPave: '#94a3b8',
        twyLine: '#b45309',
        rwyPave: '#1e293b',
        rwyStroke: '#0f172a',
        rwyCenter: '#f8fafc',
        bldgFill: '#334155',
        bldgStroke: '#0f172a',
        bldgText: '#ffffff',
        labelText: '#0f172a',
        signBg: '#0f172a',
        signFg: '#facc15',
        boundary: '#7c3aed',
        tagBg: 'rgba(255,255,255,0.92)'
      };
    }
    return {
      bg: '#060a11',
      turf: '#0e1b17',
      turfStroke: '#1e352d',
      apron: '#17202e',
      apronStroke: '#334155',
      twyPave: '#222d3d',
      twyLine: '#eab308',
      rwyPave: '#101620',
      rwyStroke: '#64748b',
      rwyCenter: '#e2e8f0',
      bldgFill: '#1e293b',
      bldgStroke: '#475569',
      bldgText: '#f1f5f9',
      labelText: '#cbd5e1',
      signBg: '#090d14',
      signFg: '#facc15',
      boundary: '#a78bfa',
      tagBg: 'rgba(7,11,18,0.9)'
    };
  }

  function init(svgId, callbacks = {}) {
    svgEl = document.getElementById(svgId);
    onSelectFlight = callbacks.onSelectFlight || null;
    onHotSpotClick = callbacks.onHotSpotClick || null;

    bindPanZoom();
    rebuildStaticChart();
  }

  function rebuildStaticChart() {
    if (!svgEl) return;
    const D = window.VVTS.DATA;
    const P = palette();
    svgEl.innerHTML = '';
    acDomMap.clear();

    const defs = make('defs', {}, svgEl);
    const acShape = make('g', { id: 'vvts-ac-shape' }, defs);
    // Detailed realistic twinjet silhouette with swept wings, engines & winglets
    make('path', {
      d: 'M 15.5,0 C 13.8,-1.8 10.5,-2.2 4.8,-2.2 L -1.8,-14.8 L -4.2,-14.8 L -0.8,-2.2 L -9.6,-1.9 L -13.2,-6.8 L -15.2,-6.8 L -12.6,0 L -15.2,6.8 L -13.2,6.8 L -9.6,1.9 L -0.8,2.2 L -4.2,14.8 L -1.8,14.8 L 4.8,2.2 C 10.5,2.2 13.8,1.8 15.5,0 Z'
    }, acShape);
    // Under-wing engine nacelles (subtle dark pods)
    make('rect', { x: 0.2, y: -7.1, width: 4.2, height: 2.1, rx: 0.9, fill: '#0f172a', opacity: 0.85 }, acShape);
    make('rect', { x: 0.2, y: 5.0,  width: 4.2, height: 2.1, rx: 0.9, fill: '#0f172a', opacity: 0.85 }, acShape);

    const glow = make('filter', { id: 'rwy-glow', x: '-5%', y: '-30%', width: '110%', height: '160%' }, defs);
    make('feGaussianBlur', { stdDeviation: '4', result: 'blur' }, glow);
    const merge = make('feMerge', {}, glow);
    make('feMergeNode', { in: 'blur' }, merge);
    make('feMergeNode', { in: 'SourceGraphic' }, merge);

    // Base Layers
    layers.bg = make('g', {}, svgEl);
    layers.boundary = make('g', { id: 'layer-gnd-boundary' }, svgEl);
    layers.aprons = make('g', {}, svgEl);
    layers.taxiways = make('g', {}, svgEl);
    layers.runways = make('g', {}, svgEl);
    layers.rwyGlow = make('g', {}, svgEl);
    layers.holdBars = make('g', {}, svgEl);
    layers.routePreview = make('g', {}, svgEl);
    layers.stands = make('g', {}, svgEl);
    layers.buildings = make('g', {}, svgEl);
    layers.labels = make('g', {}, svgEl);
    layers.hotspots = make('g', { id: 'layer-hotspots' }, svgEl);
    layers.aircraft = make('g', {}, svgEl);

    // Background & Airfield Turf Polygon (expanded 1920 x 940 frame for 2026-10-29-AIRAC)
    make('rect', { x: -500, y: -260, width: 2920, height: 1500, fill: P.bg }, layers.bg);
    make('path', {
      d: 'M 40,88 L 1880,88 L 1880,620 L 1460,620 L 1180,650 L 1050,895 L 610,895 L 40,640 Z',
      fill: P.turf, stroke: P.turfStroke, 'stroke-width': 1.5
    }, layers.bg);

    // Subtle North / Golf Course Outline
    make('path', {
      d: 'M 150,28 L 1140,28 L 1175,88 L 120,88 Z',
      fill: isAipLight() ? '#cde0cb' : '#0b1e16', stroke: isAipLight() ? '#4d7c0f' : '#14532d', 'stroke-width': 1
    }, layers.bg);
    text('SÂN GOLF TÂN SƠN NHẤT (PHÍA BẮC 07L/25R)', {
      x: 650, y: 63, fill: isAipLight() ? '#166534' : '#4ade80', 'fill-opacity': isAipLight() ? 0.65 : 0.38,
      'font-size': 13, 'font-weight': 800, 'text-anchor': 'middle', 'letter-spacing': 1.5
    }, layers.bg);

    // Title block matching official VATM 2026-10-29-AIRAC chart style
    text('HO CHI MINH / TAN SON NHAT INTL (VVTS) — AERODROME & PARKING CHART (2026-10-29-AIRAC)', {
      x: 24, y: 22, fill: P.labelText, 'font-size': 12.2, 'font-weight': 800, 'font-family': 'monospace', opacity: 0.88
    }, layers.bg);
    text('APRON ELEV 10M  |  TWR: 118.7  |  GND 1: 121.9  |  GND 2: 121.6  |  VAR 1°W', {
      x: 1896, y: 22, fill: isAipLight() ? '#0369a1' : '#38bdf8', 'font-size': 11, 'font-weight': 700, 'font-family': 'monospace', 'text-anchor': 'end'
    }, layers.bg);

    // GND 1 / GND 2 Boundary Overlay (along x=960, S5 / OLD TWR divide)
    make('line', {
      x1: 960, y1: 300, x2: 960, y2: 880,
      stroke: P.boundary, 'stroke-width': 2.2, 'stroke-dasharray': '9 6'
    }, layers.boundary);
    make('rect', { x: 470, y: 636, width: 225, height: 34, rx: 6, fill: P.bg, 'fill-opacity': 0.85, stroke: '#14b8a6', 'stroke-width': 1.5 }, layers.boundary);
    text('TAN SON NHAT GROUND 1', { x: 582, y: 650, fill: '#2dd4bf', 'font-size': 10.5, 'font-weight': 800, 'text-anchor': 'middle' }, layers.boundary);
    text('121.9 MHz PRI (T3 • S6–S10 • V)', { x: 582, y: 664, fill: P.labelText, 'font-size': 9.2, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.boundary);

    make('rect', { x: 1150, y: 662, width: 235, height: 34, rx: 6, fill: P.bg, 'fill-opacity': 0.85, stroke: '#fbbf24', 'stroke-width': 1.5 }, layers.boundary);
    text('TAN SON NHAT GROUND 2', { x: 1267, y: 676, fill: '#fbbf24', 'font-size': 10.5, 'font-weight': 800, 'text-anchor': 'middle' }, layers.boundary);
    text('121.6 PRI / 121.75 SRY (T1•T2•Cargo)', { x: 1267, y: 690, fill: P.labelText, 'font-size': 9.0, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.boundary);

    // Concrete Aprons (aligned with 1920 x 940 2026-10-29-AIRAC frame)
    // T3 Horizontal Apron + West Remote Stands (91–104B, 71–86, 77A–81A)
    make('rect', { x: 56, y: 424, width: 856, height: 170, rx: 8, fill: P.apron, stroke: P.apronStroke, 'stroke-width': 1.2 }, layers.aprons);
    // T1 & Cargo Diagonal Angled Apron (1A, 1–8, 23–54)
    make('polygon', { points: '912,424 1110,424 1020,868 665,868', fill: P.apron, stroke: P.apronStroke, 'stroke-width': 1.2 }, layers.aprons);
    // Unified T2 International + Relocated VAECO East Apron (flush with S1/1E, no detached island!)
    make('polygon', { points: '1126,424 1470,424 1648,376 1656,576 1126,592', fill: P.apron, stroke: P.apronStroke, 'stroke-width': 1.2 }, layers.aprons);

    // Perimeter Service Road along apron north edge
    make('line', {
      x1: 66, y1: 424, x2: 1470, y2: 424,
      stroke: isAipLight() ? '#64748b' : '#475569', 'stroke-width': 3, 'stroke-dasharray': '6 5', opacity: 0.65
    }, layers.aprons);
    make('line', {
      x1: 1470, y1: 424, x2: 1648, y2: 376,
      stroke: isAipLight() ? '#64748b' : '#475569', 'stroke-width': 3, 'stroke-dasharray': '6 5', opacity: 0.65
    }, layers.aprons);

    // Taxiway Network — Single Source of Truth from D.TAXIWAY_RIBBONS (ZERO S2, zero double-drawing!)
    const ribbons = D.TAXIWAY_RIBBONS || [];
    const ptsToPath = (pts) => pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');

    // Pass 1: Curb/Shoulder outline
    ribbons.forEach(r => {
      make('path', {
        d: ptsToPath(r.pts), fill: 'none', stroke: P.apronStroke,
        'stroke-width': r.widthPx + 2.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }, layers.taxiways);
    });
    // Pass 2: Asphalt/Concrete fill
    ribbons.forEach(r => {
      make('path', {
        d: ptsToPath(r.pts), fill: 'none', stroke: P.twyPave,
        'stroke-width': r.widthPx, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }, layers.taxiways);
    });
    // Pass 3: Contrast dark backing + crisp yellow ICAO centerline
    ribbons.forEach(r => {
      const dStr = ptsToPath(r.pts);
      make('path', {
        d: dStr, fill: 'none', stroke: '#0f172a',
        'stroke-width': 2.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0.55
      }, layers.taxiways);
      make('path', {
        d: dStr, fill: 'none', stroke: P.twyLine,
        'stroke-width': r.mainLine ? 1.55 : 1.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
        'stroke-dasharray': r.conditional ? '6 3' : 'none', opacity: 0.94
      }, layers.taxiways);
    });

    // Closed Taxiway Stubs (P2-north & N1 U/S — Red X from D.CLOSED_TWYS)
    (D.CLOSED_TWYS || []).forEach(cl => {
      make('line', {
        x1: cl.from[0], y1: cl.from[1], x2: cl.to[0], y2: cl.to[1],
        stroke: P.twyPave, 'stroke-width': 12, 'stroke-linecap': 'butt', opacity: 0.55
      }, layers.taxiways);
      const [cx, cy] = cl.xPos;
      make('line', { x1: cx - 7, y1: cy - 7, x2: cx + 7, y2: cy + 7, stroke: '#ef4444', 'stroke-width': 2.6 }, layers.taxiways);
      make('line', { x1: cx + 7, y1: cy - 7, x2: cx - 7, y2: cy + 7, stroke: '#ef4444', 'stroke-width': 2.6 }, layers.taxiways);
      text(cl.label, {
        x: cx + 12, y: cy + 3, fill: '#f87171',
        'font-size': 8.5, 'font-weight': 800, 'font-family': 'monospace'
      }, layers.labels);
    });

    // Runways (07L/25R & 07R/25L) + SWY / CWY / RESA from 2026-10-29-AIRAC
    Object.values(D.RUNWAYS).forEach(rwy => {
      const h = 34;
      const yt = rwy.y - h / 2;

      // CWY (Clearway) dashed outline
      if (rwy.cwy) {
        make('rect', { x: rwy.xStart - rwy.cwy, y: rwy.y - 28, width: rwy.cwy, height: 56, fill: 'none', stroke: P.apronStroke, 'stroke-width': 0.9, 'stroke-dasharray': '4 3', opacity: 0.55 }, layers.runways);
        make('rect', { x: rwy.xEnd, y: rwy.y - 28, width: rwy.cwy, height: 56, fill: 'none', stroke: P.apronStroke, 'stroke-width': 0.9, 'stroke-dasharray': '4 3', opacity: 0.55 }, layers.runways);
      }
      // SWY (Stopway) tinted shoulder blocks
      if (rwy.swyW) make('rect', { x: rwy.xStart - rwy.swyW, y: yt, width: rwy.swyW, height: h, fill: P.twyPave, opacity: 0.45, stroke: P.rwyStroke, 'stroke-width': 0.8 }, layers.runways);
      if (rwy.swyE) make('rect', { x: rwy.xEnd, y: yt, width: rwy.swyE, height: h, fill: P.twyPave, opacity: 0.45, stroke: P.rwyStroke, 'stroke-width': 0.8 }, layers.runways);
      // RESA box outline
      if (rwy.resaW) make('rect', { x: rwy.xStart - (rwy.swyW || 0) - rwy.resaW, y: rwy.y - 18, width: rwy.resaW, height: 36, fill: 'none', stroke: '#94a3b8', 'stroke-width': 0.8, opacity: 0.5 }, layers.runways);
      if (rwy.resaE) make('rect', { x: rwy.xEnd + (rwy.swyE || 0), y: rwy.y - 18, width: rwy.resaE, height: 36, fill: 'none', stroke: '#94a3b8', 'stroke-width': 0.8, opacity: 0.5 }, layers.runways);

      make('rect', {
        x: rwy.xStart, y: yt, width: rwy.xEnd - rwy.xStart, height: h,
        fill: P.rwyPave, stroke: P.rwyStroke, 'stroke-width': 1.8
      }, layers.runways);
      // Runway glow bar holder (hidden unless occupied)
      const gBar = make('rect', {
        id: 'rwy-glow-' + rwy.id.replace('/', '_'),
        x: rwy.xStart, y: yt - 2, width: rwy.xEnd - rwy.xStart, height: h + 4,
        fill: 'none', stroke: '#ef4444', 'stroke-width': 3.5, filter: 'url(#rwy-glow)', visibility: 'hidden'
      }, layers.rwyGlow);
      gBar.setAttribute('data-rwy', rwy.id);

      // Centerline
      make('line', {
        x1: rwy.dthrWestX + 35, y1: rwy.y, x2: rwy.thrEastX - 35, y2: rwy.y,
        stroke: P.rwyCenter, 'stroke-width': 1.8, 'stroke-dasharray': '16 12', opacity: 0.78
      }, layers.runways);

      // Piano keys
      [-12, -8, -4, 4, 8, 12].forEach(dy => {
        make('line', { x1: rwy.dthrWestX + 4, y1: rwy.y + dy, x2: rwy.dthrWestX + 24, y2: rwy.y + dy, stroke: '#f8fafc', 'stroke-width': 2 }, layers.runways);
        make('line', { x1: rwy.thrEastX - 24, y1: rwy.y + dy, x2: rwy.thrEastX - 4, y2: rwy.y + dy, stroke: '#f8fafc', 'stroke-width': 2 }, layers.runways);
      });

      // DTHR 07R (769m displaced threshold white arrows)
      if (rwy.dthrWestX > rwy.xStart) {
        for (let ax = rwy.xStart + 28; ax < rwy.dthrWestX - 18; ax += 44) {
          make('path', {
            d: `M ${ax},${rwy.y} L ${ax + 24},${rwy.y} M ${ax + 18},${rwy.y - 5} L ${ax + 25},${rwy.y} L ${ax + 18},${rwy.y + 5}`,
            fill: 'none', stroke: '#f8fafc', 'stroke-width': 1.5, opacity: 0.75
          }, layers.runways);
        }
        text('DTHR 07R (769M • ELEV 7.0M)', { x: (rwy.xStart + rwy.dthrWestX) / 2, y: yt - 7, fill: '#fbbf24', 'font-size': 9, 'font-weight': 800, 'text-anchor': 'middle', 'font-family': 'monospace' }, layers.labels);
      }

      // Designator Labels
      const [leftId, rightId] = rwy.id.split('/');
      text(leftId, { x: rwy.dthrWestX + 48, y: rwy.y + 5, fill: '#38bdf8', 'font-size': 12.5, 'font-weight': 900, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.runways);
      text(rightId, { x: rwy.thrEastX - 48, y: rwy.y + 5, fill: '#fbbf24', 'font-size': 12.5, 'font-weight': 900, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.runways);

      // Dimensions Label
      text(`${rwy.lengthM} × ${rwy.widthM} M  ${rwy.surface}  •  PCR ${rwy.pcr}`, {
        x: (rwy.dthrWestX + rwy.thrEastX) / 2, y: rwy.y + 4,
        fill: '#cbd5e1', 'font-size': 9.2, 'font-weight': 700, 'font-family': 'monospace', 'text-anchor': 'middle', opacity: 0.78
      }, layers.runways);
    });

    // ARP Crosshair at intersection 07R/25L x S5/P2
    const arp = D.META.arpCoords || { x: 1035, y: 272 };
    make('circle', { cx: arp.x, cy: arp.y, r: 9, fill: 'none', stroke: '#facc15', 'stroke-width': 1.4 }, layers.labels);
    make('line', { x1: arp.x - 13, y1: arp.y, x2: arp.x + 13, y2: arp.y, stroke: '#facc15', 'stroke-width': 1.2 }, layers.labels);
    make('line', { x1: arp.x, y1: arp.y - 13, x2: arp.x, y2: arp.y + 13, stroke: '#facc15', 'stroke-width': 1.2 }, layers.labels);
    text('ARP', { x: arp.x + 14, y: arp.y - 9, fill: '#facc15', 'font-size': 7.5, 'font-weight': 900, 'font-family': 'monospace' }, layers.labels);

    // INT TKOF, DVOR/DME TSH 116.8 & WDI Windsock markers from 2026-10-29-AIRAC
    text('INT TKOF RWY 25R - TWY P2', { x: 1110, y: 118, fill: '#fde68a', 'font-size': 8.5, 'font-weight': 800, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.labels);
    text('INT TKOF RWY 07R - TWY S8', { x: 392, y: 230, fill: '#fde68a', 'font-size': 8.0, 'font-weight': 800, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.labels);
    text('INT TKOF RWY 25L - TWY S3', { x: 1320, y: 232, fill: '#fde68a', 'font-size': 8.0, 'font-weight': 800, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.labels);

    [ { x: 740, y: 210, lbl: 'DVOR/DME TSH 116.8' }, { x: 174, y: 210, lbl: 'VOR TSH' }, { x: 1455, y: 185, lbl: 'VOR TSH' } ].forEach(v => {
      make('circle', { cx: v.x, cy: v.y, r: 5.5, fill: 'none', stroke: '#38bdf8', 'stroke-width': 1.4 }, layers.labels);
      make('circle', { cx: v.x, cy: v.y, r: 1.8, fill: '#38bdf8' }, layers.labels);
      text(v.lbl, { x: v.x, y: v.y - 9, fill: '#38bdf8', 'font-size': 7.5, 'font-weight': 700, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.labels);
    });

    // WDI Windsock markers near all 4 thresholds
    [ [275, 180], [1248, 182], [295, 240], [1465, 240] ].forEach(([wx, wy]) => {
      make('polygon', { points: `${wx},${wy - 4} ${wx + 9},${wy - 2} ${wx + 9},${wy + 2} ${wx},${wy + 4}`, fill: '#f97316', stroke: '#fff', 'stroke-width': 0.6 }, layers.labels);
    });

    // Holding Position Bars (Pattern A: 2 solid + 2 dashed yellow perpendicular + 3 red Stop-Bar dots!)
    Object.values(D.NODES).filter(n => n.hold).forEach(n => {
      const rot = (n.angleDeg !== undefined ? (n.angleDeg - 90) : 0);
      const hg = make('g', { transform: `translate(${n.x},${n.y}) rotate(${rot})` }, layers.holdBars);
      const side = n.cross ? 1 : -1; // solid lines on taxiway side, dashed on runway side
      make('line', { x1: -10, y1: side * 2.2, x2: 10, y2: side * 2.2, stroke: '#facc15', 'stroke-width': 1.6 }, hg);
      make('line', { x1: -10, y1: 0, x2: 10, y2: 0, stroke: '#facc15', 'stroke-width': 1.6 }, hg);
      make('line', { x1: -10, y1: -side * 2.2, x2: 10, y2: -side * 2.2, stroke: '#facc15', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }, hg);
      make('line', { x1: -10, y1: -side * 4.4, x2: 10, y2: -side * 4.4, stroke: '#facc15', 'stroke-width': 1.4, 'stroke-dasharray': '3 2' }, hg);
      // 3 Red Stop-Bar lights
      [-6, 0, 6].forEach(lx => make('circle', { cx: lx, cy: side * 5.6, r: 1.5, fill: '#ef4444' }, hg));
    });

    // Render ALL 94 Official Stands from AD 2-VVTS-4-1 (15 MAY 2025) Single Source of Truth!
    const officialStands = (window.VVTS.WGS84 && window.VVTS.WGS84.OFFICIAL_STAND_LAYOUT) || [];
    const standSpecs = (window.VVTS.WGS84 && window.VVTS.WGS84.STAND_SPECS) || {};
    const codeColor = (st) => {
      if (!st) return '#ef4444';
      if (st.apron === 'EMERG') return '#ef4444';
      if (st.vdgs) return '#22c55e';
      if (st.maxCode === 'F') return '#a855f7';
      if (st.maxCode === 'E') return '#38bdf8';
      if (st.maxCode === 'B') return '#94a3b8';
      return '#f59e0b';
    };

    const drawStandBox = (id, x, y, sz, st, isNodeLabelBelow = true) => {
      const col = codeColor(st);
      const sg = make('g', { style: st ? 'cursor:help;' : '' }, layers.stands);
      make('rect', {
        x: x - sz / 2, y: y - sz / 2, width: sz, height: sz, rx: 1.5,
        fill: col, 'fill-opacity': 0.14, stroke: col, 'stroke-width': 1.0, opacity: 0.92
      }, sg);
      text(id, {
        x, y: y + (isNodeLabelBelow ? (sz / 2 + 6.5) : (-sz / 2 - 2.5)),
        fill: col, 'font-size': sz >= 14 ? 7.5 : 6.0, 'font-weight': 800, 'font-family': 'monospace', 'text-anchor': 'middle'
      }, sg);
      if (st) {
        sg.addEventListener('mouseenter', (e) => {
          const tip = document.getElementById('hs-tooltip');
          if (!tip) return;
          tip.innerHTML = `<strong>BẾN ${id} — ${st.apron} (${st.zone})</strong>` +
            `<div>• <b>Code tối đa:</b> ${st.maxCode} (≤ ${st.maxSpanM} m) — ${st.maxAcft}</div>` +
            `<div>• <b>Chịu tải (PCR):</b> ${st.pcr}</div>` +
            `<div style="color:${st.vdgs ? '#4ade80' : '#94a3b8'};">• <b>VDGS:</b> ${st.vdgs ? 'Có trang bị' : 'Không'}</div>`;
          tip.classList.remove('hidden');
          moveTooltip(e);
        });
        sg.addEventListener('mousemove', moveTooltip);
        sg.addEventListener('mouseleave', hideTooltip);
      }
    };

    officialStands.forEach(s => {
      drawStandBox(s.id, s.x, s.y, s.size || 12, s, true);
    });

    // Compact Official Stand Code Color Legend (Bottom-Center)
    const lg = make('g', { transform: 'translate(465, 896)' }, layers.labels);
    make('rect', { x: -8, y: -12, width: 492, height: 24, rx: 4, fill: P.signBg, 'fill-opacity': 0.80, stroke: P.apronStroke, 'stroke-width': 0.9 }, lg);
    [
      { c: '#22c55e', t: 'VDGS (9–22)' },
      { c: '#a855f7', t: 'Code F (33–34)' },
      { c: '#38bdf8', t: 'Code E (≤65m)' },
      { c: '#f59e0b', t: 'Code C (≤36m)' },
      { c: '#94a3b8', t: 'Code B (1A)' },
      { c: '#ef4444', t: 'EMERG (1E/2E)' }
    ].forEach((item, idx) => {
      const ix = idx * 80;
      make('rect', { x: ix, y: -5, width: 9, height: 9, rx: 1.5, fill: item.c, 'fill-opacity': 0.3, stroke: item.c, 'stroke-width': 1.2 }, lg);
      text(item.t, { x: ix + 13, y: 2.8, fill: '#e2e8f0', 'font-size': 7.5, 'font-weight': 700, 'font-family': 'monospace' }, lg);
    });

    // Terminal Buildings & TWR/ABN / OLD TWR (synced to 1920 x 940 frame)
    // DOM PAX TERMINAL T3 (East edge trimmed to x=805 clear of CARGO Stand 1 @ 874,596)
    make('rect', { x: 420, y: 580, width: 385, height: 34, rx: 4, fill: P.bldgFill, stroke: '#14b8a6', 'stroke-width': 1.6 }, layers.buildings);
    text('DOM PAX TERMINAL T3 (STANDS 71–86)', { x: 612, y: 601, fill: P.bldgText, 'font-size': 10.5, 'font-weight': 800, 'text-anchor': 'middle' }, layers.buildings);

    // DOM PAX TERMINAL T1 (Diagonal SW, shifted East clear of 33–46)
    make('polygon', { points: '1064,498 1118,524 1034,730 978,704', fill: P.bldgFill, stroke: '#38bdf8', 'stroke-width': 1.6 }, layers.buildings);
    text('DOM PAX T1', { x: 1051, y: 620, fill: P.bldgText, 'font-size': 11, 'font-weight': 800, 'text-anchor': 'middle', transform: 'rotate(-67, 1051, 620)' }, layers.buildings);

    // INTL PAX TERMINAL T2 (East, compact 23px pitch leaving clean gap before VAECO)
    make('rect', { x: 1152, y: 572, width: 304, height: 40, rx: 4, fill: '#1e3a8a', stroke: '#60a5fa', 'stroke-width': 1.6 }, layers.buildings);
    text('INTL PAX TERMINAL T2', { x: 1304, y: 589, fill: '#fff', 'font-size': 10.5, 'font-weight': 800, 'text-anchor': 'middle' }, layers.buildings);
    text('VDGS STANDS 9–22 (23px pitch)', { x: 1304, y: 604, fill: '#bfdbfe', 'font-size': 8.0, 'font-weight': 700, 'text-anchor': 'middle' }, layers.buildings);

    // CARGO TERMINAL (SW, shifted West clear of 47–54)
    make('polygon', { points: '691,574 764,608 681,786 609,753', fill: '#0c4a6e', stroke: '#38bdf8', 'stroke-width': 1.5 }, layers.buildings);
    text('CARGO TERMINAL', { x: 687, y: 684, fill: '#e0f2fe', 'font-size': 10, 'font-weight': 800, 'text-anchor': 'middle', transform: 'rotate(-65, 687, 684)' }, layers.buildings);

    // APN (VAECO — 1H, 2H, 3H PCR 300 • 6H PCR 370, relocated flush east of T2)
    make('rect', { x: 1478, y: 544, width: 168, height: 28, rx: 3, fill: P.bldgFill, stroke: '#14b8a6', 'stroke-width': 1.4 }, layers.buildings);
    text('VAECO APN (1H–3H, 6H)', { x: 1562, y: 562, fill: P.bldgText, 'font-size': 8.6, 'font-weight': 800, 'text-anchor': 'middle' }, layers.buildings);

    // OLD TWR marker (per 2026-10-29-AIRAC near HS 4)
    const oldTwr = D.META.oldTowerCoords || { x: 992, y: 444 };
    make('rect', { x: oldTwr.x - 8, y: oldTwr.y - 8, width: 16, height: 16, rx: 2, fill: '#1e293b', stroke: '#94a3b8', 'stroke-width': 1.2 }, layers.buildings);
    text('OLD TWR', { x: oldTwr.x, y: oldTwr.y + 18, fill: P.labelText, 'font-size': 7.0, 'font-weight': 700, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.labels);

    // TWR / ABN (Control Tower!)
    const twr = D.META.towerCoords || { x: 1135, y: 588 };
    make('circle', { cx: twr.x, cy: twr.y, r: 16, fill: '#0f172a', stroke: '#38bdf8', 'stroke-width': 2.2 }, layers.buildings);
    make('circle', { cx: twr.x, cy: twr.y, r: 5.5, fill: '#38bdf8' }, layers.buildings);
    text('TWR/ABN', { x: twr.x, y: twr.y + 27, fill: isAipLight() ? '#0f172a' : '#7dd3fc', 'font-size': 9.5, 'font-weight': 900, 'text-anchor': 'middle', 'font-family': 'monospace' }, layers.labels);

    // Taxiway Designator Badges (ZERO S2 — official 2026-10-29-AIRAC labels!)
    const signs = [
      { x: 132, y: 210, t: 'P6' }, { x: 212, y: 210, t: 'P4' }, { x: 392, y: 210, t: 'P5' },
      { x: 485, y: 210, t: 'P4' }, { x: 968, y: 210, t: 'P3' }, { x: 1092, y: 210, t: 'P2' },
      { x: 1208, y: 210, t: 'P3' }, { x: 1268, y: 210, t: 'P1' },
      { x: 106, y: 320, t: 'S10' }, { x: 212, y: 320, t: 'S9' }, { x: 392, y: 320, t: 'S8' },
      { x: 638, y: 320, t: 'S7' }, { x: 874, y: 320, t: 'S6' }, { x: 996, y: 320, t: 'S5' },
      { x: 1122, y: 320, t: 'S4' }, { x: 1345, y: 320, t: 'S3' }, { x: 1522, y: 318, t: 'S1' }, { x: 1630, y: 318, t: '1E' },
      { x: 525, y: 336, t: 'TWY S' }, { x: 1235, y: 336, t: 'TWY S' }, { x: 1425, y: 326, t: 'TWY S' },
      { x: 1384, y: 372, t: '3T' }, { x: 1436, y: 370, t: '2T' }, { x: 1484, y: 360, t: '1T' },
      { x: 330, y: 404, t: 'TWY V' }, { x: 775, y: 404, t: 'V1' }, { x: 1225, y: 404, t: 'TWY V' }
    ];
    signs.forEach(s => {
      const w = s.t.length * 6.5 + 8;
      make('rect', { x: s.x - w / 2, y: s.y - 7, width: w, height: 14, rx: 2, fill: P.signBg, stroke: '#facc15', 'stroke-width': 0.9 }, layers.labels);
      text(s.t, { x: s.x, y: s.y + 3.5, fill: P.signFg, 'font-size': 8.5, 'font-weight': 800, 'font-family': 'monospace', 'text-anchor': 'middle' }, layers.labels);
    });

    // Hot Spots (HS 1 through HS 6)
    D.HOT_SPOTS.forEach(hs => {
      const hg = make('g', { style: 'cursor:pointer;' }, layers.hotspots);
      make('circle', {
        cx: hs.x, cy: hs.y, r: hs.r,
        fill: '#ef4444', 'fill-opacity': 0.14, stroke: '#ef4444', 'stroke-width': 1.8, 'stroke-dasharray': '5 3'
      }, hg);
      make('rect', { x: hs.x - 16, y: hs.y - hs.r - 12, width: 32, height: 13, rx: 6, fill: '#991b1b', stroke: '#fca5a5', 'stroke-width': 0.9 }, hg);
      text(hs.id, { x: hs.x, y: hs.y - hs.r - 2.5, fill: '#ffffff', 'font-size': 8.5, 'font-weight': 800, 'font-family': 'monospace', 'text-anchor': 'middle' }, hg);

      hg.addEventListener('mouseenter', (e) => showTooltip(hs, e));
      hg.addEventListener('mousemove', (e) => moveTooltip(e));
      hg.addEventListener('mouseleave', hideTooltip);
      hg.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onHotSpotClick) onHotSpotClick(hs);
      });
    });

    // Compass Arrow (Top-right True North + VAR 1°W magnetic)
    const cg = make('g', { transform: 'translate(1852, 76)' }, layers.labels);
    make('circle', { cx: 0, cy: 0, r: 26, fill: P.signBg, 'fill-opacity': 0.84, stroke: P.rwyStroke, 'stroke-width': 1.2 }, cg);
    make('g', { transform: 'rotate(-1)' }, cg);
    make('path', { d: 'M 0,-18 L 5,4 L 0,0 L -5,4 Z', fill: '#38bdf8' }, cg);
    text('N', { x: 0, y: 15, fill: '#f1f5f9', 'font-size': 9.5, 'font-weight': 900, 'text-anchor': 'middle' }, cg);
    text('VAR 1°W', { x: 0, y: 38, fill: P.labelText, 'font-size': 7.5, 'font-weight': 700, 'font-family': 'monospace', 'text-anchor': 'middle' }, cg);

    // Calibrated METRES / FEET Scale Bar (scaleMPerPx = 2.63 -> 1000m ≈ 380px)
    const sg = make('g', { transform: 'translate(48, 892)' }, layers.labels);
    make('rect', { x: -8, y: -18, width: 400, height: 42, rx: 4, fill: P.signBg, 'fill-opacity': 0.72, stroke: P.apronStroke, 'stroke-width': 0.9 }, sg);
    make('rect', { x: 0, y: 0, width: 190, height: 5, fill: '#f8fafc' }, sg);
    make('rect', { x: 190, y: 0, width: 190, height: 5, fill: '#38bdf8' }, sg);
    text('0', { x: 0, y: -5, fill: '#e2e8f0', 'font-size': 8.5, 'font-family': 'monospace', 'font-weight': 700 }, sg);
    text('500 m', { x: 190, y: -5, fill: '#e2e8f0', 'font-size': 8.5, 'font-family': 'monospace', 'font-weight': 700, 'text-anchor': 'middle' }, sg);
    text('1000 m', { x: 380, y: -5, fill: '#e2e8f0', 'font-size': 8.5, 'font-family': 'monospace', 'font-weight': 700, 'text-anchor': 'end' }, sg);
    text('0 ft', { x: 0, y: 17, fill: '#94a3b8', 'font-size': 7.5, 'font-family': 'monospace' }, sg);
    text('1640 ft', { x: 190, y: 17, fill: '#94a3b8', 'font-size': 7.5, 'font-family': 'monospace', 'text-anchor': 'middle' }, sg);
    text('3281 ft', { x: 380, y: 17, fill: '#94a3b8', 'font-size': 7.5, 'font-family': 'monospace', 'text-anchor': 'end' }, sg);

    // Compact Official AIRAC Header Tag
    text('VATM 2026-10-29-AIRAC (VVTS_ADC_V1) • NO S2 • 1H–3H/6H PCR UPDATED', { x: 66, y: 444, fill: '#94a3b8', 'font-size': 8.2, 'font-weight': 800, 'font-family': 'monospace' }, layers.labels);
  }

  function showTooltip(hs, e) {
    const tip = document.getElementById('hs-tooltip');
    if (!tip) return;
    tip.innerHTML = `<strong>${hs.title}</strong><div>${hs.risk}</div><div style="margin-top:3px;color:#fde68a;"><b>Quy tắc:</b> ${hs.rule}</div>`;
    tip.classList.remove('hidden');
    moveTooltip(e);
  }

  function moveTooltip(e) {
    const tip = document.getElementById('hs-tooltip');
    const stage = document.getElementById('viewport-stage');
    if (!tip || !stage) return;
    const rect = stage.getBoundingClientRect();
    let x = e.clientX - rect.left + 14;
    let y = e.clientY - rect.top + 14;
    if (x + 280 > rect.width) x = e.clientX - rect.left - 290;
    if (y + 120 > rect.height) y = e.clientY - rect.top - 125;
    tip.style.left = Math.max(6, x) + 'px';
    tip.style.top = Math.max(6, y) + 'px';
  }

  function hideTooltip() {
    const tip = document.getElementById('hs-tooltip');
    if (tip) tip.classList.add('hidden');
  }

  function updateAircraft(flights, selectedId, conflictIds = new Set(), occupiedRwys = new Set()) {
    if (!layers.aircraft) return;
    const P = palette();

    // Update Runway Occupancy Glow Bars
    ['07L/25R', '07R/25L'].forEach(rwyId => {
      const bar = document.getElementById('rwy-glow-' + rwyId.replace('/', '_'));
      if (bar) bar.setAttribute('visibility', occupiedRwys.has(rwyId) ? 'visible' : 'hidden');
    });

    // Update Active Route Preview Polyline
    layers.routePreview.innerHTML = '';
    const sel = flights.find(f => f.id === selectedId);
    if (sel && sel.waypoints && sel.waypoints.length > sel.wpIdx) {
      const pts = [`${sel.x.toFixed(1)},${sel.y.toFixed(1)}`];
      if (sel.state === 'TAKEOFF') {
        // Always preview straight down runway centerline during takeoff roll
        const rwyY = window.VVTS.DATA.RUNWAYS['07R/25L'].y;
        const nEnd = window.VVTS.DATA.NODES[sel.waypoints[sel.waypoints.length - 1]];
        if (nEnd) pts.push(`${nEnd.x},${rwyY}`);
      } else {
        for (let i = sel.wpIdx; i < sel.waypoints.length; i++) {
          const n = window.VVTS.DATA.NODES[sel.waypoints[i]];
          if (n) pts.push(`${n.x},${n.y}`);
        }
      }
      if (pts.length > 1) {
        make('polyline', {
          points: pts.join(' '),
          fill: 'none',
          stroke: sel.kind === 'ARR' ? '#38bdf8' : '#fbbf24',
          'stroke-width': 3.5,
          'stroke-dasharray': '7 5',
          opacity: 0.85,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round'
        }, layers.routePreview);
      }
    }

    // Reconcile aircraft DOM elements
    const activeIds = new Set(flights.map(f => f.id));
    for (const [id, entry] of acDomMap.entries()) {
      if (!activeIds.has(id)) {
        entry.group.remove();
        acDomMap.delete(id);
      }
    }

    flights.forEach(f => {
      let entry = acDomMap.get(f.id);
      if (!entry) {
        const group = make('g', { style: 'cursor:pointer;', 'data-ac-id': f.id }, layers.aircraft);
        const selRing = make('circle', { cx: 0, cy: 0, r: 19, fill: 'none', stroke: '#ffffff', 'stroke-width': 1.5, 'stroke-dasharray': '4 3' }, group);
        const warnRing = make('circle', { cx: 0, cy: 0, r: 24, fill: 'rgba(239,68,68,0.16)', stroke: '#ef4444', 'stroke-width': 2.2 }, group);
        const body = make('g', {}, group);
        const use = make('use', { href: '#vvts-ac-shape', stroke: '#0f172a', 'stroke-width': 0.9 }, body);
        const tag = make('g', { transform: 'translate(16, -24)' }, group);
        const tagRect = make('rect', { x: 0, y: 0, width: 92, height: 29, rx: 3, 'stroke-width': 1.1 }, tag);
        const line1 = text('', { x: 5, y: 11, 'font-size': 9.2, 'font-weight': 800, 'font-family': 'monospace' }, tag);
        const line2 = text('', { x: 5, y: 22, 'font-size': 8.2, 'font-family': 'monospace' }, tag);

        group.addEventListener('click', (e) => {
          e.stopPropagation();
          if (onSelectFlight) onSelectFlight(f.id);
        });
        entry = { group, selRing, warnRing, body, use, tag, tagRect, line1, line2 };
        acDomMap.set(f.id, entry);
      }

      const isSel = f.id === selectedId;
      const isConflict = conflictIds.has(f.id);
      const isHold = f.holdManual || f.state === 'HOLD_RWY' || f.state === 'HOLD_CROSS';
      const fillCol = isConflict ? '#ef4444' : (f.kind === 'ARR' ? '#38bdf8' : '#fbbf24');
      const strokeCol = isConflict ? '#ef4444' : (isHold ? '#f97316' : fillCol);
      const scale = (f.ac || '').match(/74|38/) ? 1.28 : (f.wtc === 'H' ? 1.16 : 0.92);

      // Clamp far-out inbound aircraft to the expanded 1920 radar edge so controllers ALWAYS see them coming!
      const isOffEast = f.x > 1885;
      const isOffWest = f.x < 35;
      const drawX = isOffEast ? 1875 : (isOffWest ? 38 : f.x);
      const drawY = f.y;

      entry.group.setAttribute('transform', `translate(${drawX.toFixed(1)}, ${drawY.toFixed(1)})`);
      entry.body.setAttribute('transform', `rotate(${f.deg.toFixed(1)}) scale(${scale})`);
      entry.use.setAttribute('fill', fillCol);
      entry.selRing.setAttribute('visibility', isSel ? 'visible' : 'hidden');
      entry.selRing.setAttribute('stroke', isAipLight() ? '#0284c7' : '#ffffff');
      entry.warnRing.setAttribute('visibility', isConflict ? 'visible' : 'hidden');

      entry.tagRect.setAttribute('fill', P.tagBg);
      entry.tagRect.setAttribute('stroke', isSel ? (isAipLight() ? '#0284c7' : '#fff') : strokeCol);
      entry.line1.setAttribute('fill', isConflict ? '#ef4444' : (isAipLight() && f.kind === 'DEP' ? '#b45309' : (isAipLight() && f.kind === 'ARR' ? '#0369a1' : fillCol)));
      entry.line1.textContent = `${f.cs} ${f.ac}/${f.wtc}`;

      const gsText = Math.round(f.speedKt || 0);
      const r1 = window.VVTS.DATA.RUNWAYS['07L/25R'];
      const thrX = f.deg > 90 || f.deg < -90 ? r1.thrEastX : r1.dthrWestX;
      const nmOut = f.state === 'APPROACH' ? `${(Math.abs(f.x - thrX) / 162).toFixed(1)}NM` : '';
      const altText = nmOut ? ` ${nmOut}` : (f.altFt > 40 ? ` ${Math.round(f.altFt)}ft` : ` ${gsText}kt`);
      entry.line2.setAttribute('fill', isAipLight() ? '#334155' : '#cbd5e1');
      entry.line2.textContent = `${(isOffEast || isOffWest) && f.state === 'APPROACH' ? 'APP ←' : (f.holdManual ? 'HOLD' : f.state.slice(0, 6))}${altText}`;

      // Keep tag neatly inside canvas near East/West edges (1920 wide)
      const flipX = drawX > 1760 ? -110 : 16;
      const flipY = drawY < 140 ? 12 : -28;
      entry.tag.setAttribute('transform', `translate(${flipX}, ${flipY})`);
    });
  }

  function setLayerVisible(name, visible) {
    if (layers[name]) layers[name].style.display = visible ? '' : 'none';
  }

  function setCamera(x, y, w, h) {
    vb = { x, y, w, h };
    applyVB();
  }

  function applyVB() {
    if (!svgEl) return;
    vb.w = Math.max(384, Math.min(VW, vb.w));
    vb.h = vb.w * (VH / VW);
    vb.x = Math.max(-80, Math.min(VW - vb.w + 80, vb.x));
    vb.y = Math.max(-50, Math.min(VH - vb.h + 50, vb.y));
    svgEl.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`);
  }

  function bindPanZoom() {
    svgEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = svgEl.getBoundingClientRect();
      const mx = (e.clientX - rect.left) / rect.width;
      const my = (e.clientY - rect.top) / rect.height;
      const factor = e.deltaY > 0 ? 1.15 : 0.87;
      const nw = Math.max(384, Math.min(VW, vb.w * factor));
      const nh = nw * (VH / VW);
      vb.x += (vb.w - nw) * mx;
      vb.y += (vb.h - nh) * my;
      vb.w = nw; vb.h = nh;
      applyVB();
    }, { passive: false });

    svgEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      // Never hijack click/pointer on an aircraft node or hot spot with pan capture!
      if (e.target && e.target.closest && (e.target.closest('[data-ac-id]') || e.target.closest('#layer-hotspots'))) {
        return;
      }
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY };
      vbStart = { x: vb.x, y: vb.y };
      svgEl.setPointerCapture(e.pointerId);
    });
    svgEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const rect = svgEl.getBoundingClientRect();
      vb.x = vbStart.x - (e.clientX - dragStart.x) * (vb.w / rect.width);
      vb.y = vbStart.y - (e.clientY - dragStart.y) * (vb.h / rect.height);
      applyVB();
    });
    svgEl.addEventListener('pointerup', () => { dragging = false; });
  }

  window.VVTS.RENDER2D = {
    init,
    rebuildStaticChart,
    updateAircraft,
    setLayerVisible,
    setCamera
  };
})();
