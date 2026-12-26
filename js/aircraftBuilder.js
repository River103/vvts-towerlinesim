/* ============================================================================
   VVTS TowerLineSim — Upgraded Parametric PBR 3D Aircraft Builder (v55)
   Sketchfab-referenced geometry synced with the 15-aircraft standalone fleet:
   • All 15 active VVTS types + A388 • Wired to ALL 69 airline liveries
   • Lofted fuselage & supercritical airfoil wings • Exact y = 0.000m tires
   • Airframe-specific noses, B777 blade tail, B748 short hump, AT72 T-tail
   • Teardrop flap canoes, dual chevrons, extruded pylons, B738 wheel wells
   • Scissor torque links, airborne bogie tilt, 3-level LOD, fixed port UV
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  'use strict';

  const M2W = (window.VVTS.AIRCRAFT_SPECS && window.VVTS.AIRCRAFT_SPECS.M2W) || 0.56;

  // Calibrated ground-to-belly clearance (meters) from approved 15-aircraft preview
  const GEAR_CLEAR_H = {
    A359: 2.65, A333: 2.55, A339: 2.58, A321: 1.88, A320: 1.84,
    AT72: 1.25, B789: 2.55, B788: 2.52, B78X: 2.58, B77W: 2.85,
    B77F: 2.85, B763: 2.38, B76F: 2.38, B738: 1.66, B748: 2.88, A388: 3.05
  };

  // Sketchfab-verified flap track canoe counts per airframe (0 on high-wing AT72)
  const FLAP_TRACK_COUNTS = {
    A359: 3, A333: 4, A339: 4, A321: 4, A320: 4, AT72: 0,
    B789: 3, B78X: 3, B788: 3, B77W: 4, B77F: 4, B763: 3,
    B76F: 3, B738: 4, B748: 4, A388: 5
  };

  // GPU & texture caches
  const geoCache = new Map();
  const matCache = new Map();
  const texCache = new Map();
  const externalGlbCache = new Map();
  const externalGlbStatus = new Map(); // 'loading' | 'ready' | 'missing'
  const cabinEmissiveMats = new Set();
  const tailEmissiveMats = new Set();

  const _tmpWorldPos = new THREE.Vector3();
  let sharedGlowTex = null;
  let sharedConeTex = null;
  let currentTod = 'day';

  function getCachedGeo(key, factory) {
    if (!geoCache.has(key)) geoCache.set(key, factory());
    return geoCache.get(key);
  }
  function getCachedMat(key, factory) {
    if (!matCache.has(key)) matCache.set(key, factory());
    return matCache.get(key);
  }

  function getGlowTex() {
    if (sharedGlowTex) return sharedGlowTex;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.78)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    sharedGlowTex = new THREE.CanvasTexture(c);
    return sharedGlowTex;
  }

  function getConeTex() {
    if (sharedConeTex) return sharedConeTex;
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,248,205,0.44)');
    g.addColorStop(1, 'rgba(255,248,205,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 128);
    sharedConeTex = new THREE.CanvasTexture(c);
    return sharedConeTex;
  }

  function setTimeOfDay(tod) {
    currentTod = tod || 'day';
    const cabInt = currentTod === 'night' ? 1.05 : (currentTod === 'sunset' ? 0.45 : 0.0);
    const tailInt = currentTod === 'night' ? 0.30 : (currentTod === 'sunset' ? 0.14 : 0.0);
    cabinEmissiveMats.forEach(m => { m.emissiveIntensity = cabInt; });
    tailEmissiveMats.forEach(m => { m.emissiveIntensity = tailInt; });
    if (window.VVTS.GLB_ENGINE && window.VVTS.GLB_ENGINE.setTimeOfDay) {
      window.VVTS.GLB_ENGINE.setTimeOfDay(currentTod);
    }
  }

  function getCockpitStyle(typeKey, spec) {
    if (typeKey === 'A359' || typeKey === 'A339') return 'a350_mask';
    if (typeKey === 'B788' || typeKey === 'B789' || typeKey === 'B78X') return 'b787_4';
    if (typeKey === 'B748' || spec.hump) return 'b747_hump';
    if (typeKey === 'AT72' || spec.highWing) return 'atr_6';
    return spec.family === 'airbus' ? 'airbus_6' : 'boeing_6';
  }

  function getEngSpans(typeKey, spec) {
    if (typeKey === 'B748') return [0.34, 0.65];
    if (typeKey === 'A388') return [0.32, 0.60];
    if (spec.engines === 4) return [0.33, 0.64];
    if (typeKey === 'B738') return [0.285];
    if (typeKey === 'AT72') return [0.30];
    return [0.315];
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function getSharedMats(renderer) {
    const maxAniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    return {
      maxAniso,
      wing: getCachedMat('pbr_wing', () => {
        const wc = document.createElement('canvas'); wc.width = 512; wc.height = 512;
        const wctx = wc.getContext('2d');
        wctx.fillStyle = '#dce3ea'; wctx.fillRect(0, 0, 512, 512);
        const sg = wctx.createLinearGradient(80, 0, 370, 0);
        sg.addColorStop(0.0, '#dce3ea'); sg.addColorStop(0.08, '#c5ced9');
        sg.addColorStop(0.85, '#c1cbd6'); sg.addColorStop(1.0, '#d8dfe7');
        wctx.fillStyle = sg; wctx.fillRect(80, 0, 290, 512);
        wctx.strokeStyle = 'rgba(40,52,68,0.22)'; wctx.lineWidth = 1.2;
        wctx.beginPath(); wctx.moveTo(59, 0); wctx.lineTo(59, 512); wctx.stroke();
        wctx.strokeStyle = 'rgba(45,55,70,0.13)'; wctx.lineWidth = 0.8;
        for (let x = 110; x < 360; x += 65) { wctx.beginPath(); wctx.moveTo(x, 0); wctx.lineTo(x, 512); wctx.stroke(); }
        for (let y = 45; y < 512; y += 59) { wctx.beginPath(); wctx.moveTo(59, y); wctx.lineTo(372, y); wctx.stroke(); }
        // Clean spoiler/flap hinge lines
        wctx.strokeStyle = 'rgba(30,41,59,0.30)'; wctx.lineWidth = 1.1;
        wctx.beginPath(); wctx.moveTo(367, 0); wctx.lineTo(367, 380); wctx.stroke();
        wctx.strokeStyle = 'rgba(30,41,59,0.22)'; wctx.lineWidth = 0.9;
        wctx.beginPath(); wctx.moveTo(407, 0); wctx.lineTo(407, 460); wctx.stroke();
        [90, 160, 230, 305, 380].forEach(yy => { wctx.beginPath(); wctx.moveTo(367, yy); wctx.lineTo(512, yy); wctx.stroke(); });
        // Delicate grey NO STEP stencil (NO harsh red box!)
        wctx.strokeStyle = 'rgba(71,85,105,0.38)'; wctx.lineWidth = 0.8; wctx.setLineDash([6, 4]);
        wctx.beginPath(); wctx.moveTo(376, 20); wctx.lineTo(376, 370); wctx.stroke(); wctx.setLineDash([]);
        const wingTex = new THREE.CanvasTexture(wc);
        wingTex.anisotropy = maxAniso; wingTex.encoding = THREE.sRGBEncoding;
        return new THREE.MeshPhysicalMaterial({ map: wingTex, roughness: 0.34, metalness: 0.12, clearcoat: 0.45, clearcoatRoughness: 0.24 });
      }),
      fairing: getCachedMat('pbr_fairing', () => new THREE.MeshPhysicalMaterial({ color: 0xd5dde6, roughness: 0.34, metalness: 0.12, clearcoat: 0.45 })),
      spoiler: getCachedMat('pbr_spoiler', () => new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.38 })),
      chrome: getCachedMat('pbr_chrome', () => new THREE.MeshStandardMaterial({ color: 0xe6ecf2, metalness: 0.94, roughness: 0.10 })),
      titanium: getCachedMat('pbr_titanium', () => new THREE.MeshStandardMaterial({ color: 0x8b95a5, metalness: 0.82, roughness: 0.28 })),
      exhaust: getCachedMat('pbr_exhaust', () => new THREE.MeshStandardMaterial({ color: 0x4b5362, metalness: 0.88, roughness: 0.32 })),
      heatCore: getCachedMat('pbr_heatcore', () => new THREE.MeshStandardMaterial({ color: 0x3a3f54, metalness: 0.90, roughness: 0.26 })),
      blade: getCachedMat('pbr_blade', () => new THREE.MeshStandardMaterial({ color: 0x1d232c, metalness: 0.78, roughness: 0.24 })),
      propBlade: getCachedMat('pbr_propblade', () => new THREE.MeshStandardMaterial({ color: 0x181c22, metalness: 0.35, roughness: 0.40 })),
      propTip: getCachedMat('pbr_proptip', () => new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45, metalness: 0.05 })),
      acoustic: getCachedMat('pbr_acoustic', () => new THREE.MeshStandardMaterial({ color: 0x161a22, roughness: 0.90, metalness: 0.15, side: THREE.DoubleSide })),
      spinner: getCachedMat('pbr_spinner', () => {
        const sc = document.createElement('canvas'); sc.width = 128; sc.height = 128;
        const sctx = sc.getContext('2d');
        sctx.fillStyle = '#141820'; sctx.fillRect(0, 0, 128, 128);
        sctx.strokeStyle = '#f8fafc'; sctx.lineWidth = 14;
        sctx.beginPath(); sctx.moveTo(0, 15); sctx.bezierCurveTo(45, 45, 80, 75, 128, 115); sctx.stroke();
        const spinTex = new THREE.CanvasTexture(sc);
        spinTex.wrapS = THREE.RepeatWrapping; spinTex.encoding = THREE.sRGBEncoding;
        return new THREE.MeshStandardMaterial({ map: spinTex, roughness: 0.35, metalness: 0.4 });
      }),
      rubber: getCachedMat('pbr_rubber', () => new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.96, metalness: 0.0 })),
      strutWhite: getCachedMat('pbr_strut', () => new THREE.MeshStandardMaterial({ color: 0xd4dae2, roughness: 0.38, metalness: 0.35 })),
      wheelBay: getCachedMat('pbr_bay', () => new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.95, metalness: 0.05 })),
      taxiBulb: getCachedMat('pbr_taxibulb', () => new THREE.MeshBasicMaterial({ color: 0xfff8dc }))
    };
  }

  // =========================================================================
  // PARAMETRIC LOFTED FUSELAGE & AIRFOIL WING GEOMETRY
  // =========================================================================
  function buildLoftedFuselageGeo(spec, fuseY, radialSegs, lodTier) {
    const L = spec.len;
    const halfL = L * 0.5;
    const rz0 = spec.widthM * 0.5;
    const ryT0 = spec.heightM * 0.51;
    const ryB0 = spec.heightM * 0.49;
    const isHump = !!spec.hump;
    const isDoubleDeck = !!spec.doubleDeck;
    const isAirbus = spec.family === 'airbus';
    const isHighWing = !!spec.highWing;
    const wp = 0.5 + (spec.wingPos || 0);
    const typeKey = spec._typeKey || '';
    const isB787 = typeKey === 'B788' || typeKey === 'B789' || typeKey === 'B78X';
    const isB777 = typeKey === 'B77W' || typeKey === 'B77F';
    const isA350 = typeKey === 'A359';
    const isSteppedBoeing = typeKey === 'B738' || typeKey === 'B763' || typeKey === 'B76F';

    const uTable = lodTier >= 2
      ? [0.00, 0.08, 0.20, 0.30, 0.46, 0.62, 0.78, 0.87, 0.93, 0.975, 1.00]
      : [
          0.000, 0.025, 0.065, 0.125, 0.195, 0.265, 0.34,
          0.42, 0.50, 0.58, 0.66, 0.74, 0.80, 0.845,
          0.875, 0.898, 0.918, 0.936, 0.954, 0.972, 0.988, 1.000
        ];

    const stations = uTable.map(u => {
      let rz = rz0, ryT = ryT0, ryB = ryB0, yOff = 0, pinch = 0, brow = 0, belly = 0, bellySide = 0, humpH = 0, dorsalWingH = 0;

      // Tail upsweep (u < 0.27) + Sketchfab B777 flat chisel/blade tailcone
      if (u < 0.27) {
        const t = u / 0.27;
        const s = Math.pow(t, 0.72);
        rz = Math.max(0.05, rz0 * s);
        ryT = Math.max(0.06, ryT0 * Math.pow(t, 0.68));
        ryB = Math.max(0.05, ryB0 * Math.pow(t, 0.82));
        yOff = (1 - t) * (1 - t * 0.35) * ryT0 * (isHighWing ? 0.62 : (isB777 ? 0.84 : 0.76));
        if (isB777 && u < 0.09) {
          const bt = 1 - u / 0.09;
          rz *= (1 + 0.36 * bt);
          ryT *= (1 - 0.56 * bt);
          ryB *= (1 - 0.56 * bt);
        }
      }
      // Airframe-specific nose cone & cockpit brow profiles (Sketchfab references)
      if (u > 0.80) {
        const t = (1 - u) / 0.20;
        const pExp = isB787 ? 0.56 : (isA350 ? 0.52 : (isSteppedBoeing ? 0.62 : (isAirbus ? 0.51 : 0.59)));
        const s = Math.pow(Math.max(0.0001, t), pExp);
        rz = Math.max(0.02, rz0 * s);
        ryT = Math.max(0.02, ryT0 * Math.pow(Math.max(0.0001, t), pExp + (isB787 ? 0.02 : 0.05)));
        ryB = Math.max(0.02, ryB0 * Math.pow(Math.max(0.0001, t), pExp - 0.03));
        yOff = -(1 - t) * ryB0 * (isHighWing ? 0.36 : (isA350 ? 0.34 : 0.29));
        if (u > 0.87 && u < 0.955) {
          const bt = Math.sin(((u - 0.87) / 0.085) * Math.PI);
          brow = (isB787 ? 0.0 : (isA350 ? 0.025 : (isSteppedBoeing ? 0.16 : (isAirbus ? 0.06 : 0.10)))) * bt;
        }
      }
      if (isAirbus && !isHighWing && u >= 0.26 && u <= 0.82) pinch = 0.026;
      if (!isHighWing) {
        const fStart = wp - 0.16, fEnd = wp + 0.14;
        if (u > fStart && u < fEnd) {
          const ft = Math.sin(((u - fStart) / (fEnd - fStart)) * Math.PI);
          belly = ryB0 * (isHump ? 0.28 : 0.22) * ft * ft;
          bellySide = (isHump ? 0.16 : 0.13) * ft * ft;
        }
      } else if (u > 0.38 && u < 0.64) {
        // AT72 smooth upper dorsal wing-root hump
        const dt = Math.sin(((u - 0.38) / 0.26) * Math.PI);
        dorsalWingH = ryT0 * 0.24 * dt * dt;
      }
      // Authentic Boeing 747-8F SHORT freighter upper-deck hump (u = 0.67..0.955)
      if (isHump && u > 0.67 && u < 0.955) {
        let ht = 1.0;
        if (u < 0.76) ht = Math.sin(((u - 0.67) / 0.09) * Math.PI * 0.5);
        else if (u > 0.885) ht = Math.sin(((0.955 - u) / 0.07) * Math.PI * 0.5);
        humpH = ryT0 * 0.56 * ht;
      } else if (isDoubleDeck && u > 0.14 && u < 0.92) {
        let ht = 1.0;
        if (u < 0.24) ht = (u - 0.14) / 0.10;
        else if (u > 0.84) ht = (0.92 - u) / 0.08;
        humpH = ryT0 * 0.22 * ht;
      }

      return { x: -halfL + u * L, u, cy: fuseY + yOff, rz, ryT, ryB, pinch, brow, belly, bellySide, humpH, dorsalWingH };
    });

    const cols = radialSegs + 1;
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i < stations.length; i++) {
      const s = stations[i];
      for (let j = 0; j <= radialSegs; j++) {
        const v = j / radialSegs;
        const theta = v * Math.PI * 2;
        const st = Math.sin(theta), ct = Math.cos(theta);
        let z = s.rz * st;
        let y = (ct >= 0 ? s.ryT : s.ryB) * ct;
        if (s.pinch && ct < 0.08 && ct > -0.25) {
          const f = 1 - Math.abs(ct + 0.085) / 0.165;
          z *= (1 - s.pinch * f * f);
        }
        if (s.brow && ct > 0.25) y *= (1 - s.brow * (ct - 0.25));
        if (s.belly && ct < 0.14) {
          const bf = Math.min(1, Math.max(0, (0.14 - ct) / 0.72));
          const sf = Math.abs(st);
          y -= s.belly * bf * (0.45 + 0.55 * (1 - sf * 0.6));
          z *= (1 + s.bellySide * bf * sf);
        }
        if (s.humpH > 0 && ct > 0.05) {
          const hf = Math.pow(ct, 1.35);
          y += s.humpH * hf;
          if (ct > 0.35 && isHump) z *= (1 - 0.12 * (ct - 0.35) * (s.humpH / (ryT0 * 0.56)));
        }
        if (s.dorsalWingH > 0 && ct > 0.20) {
          y += s.dorsalWingH * Math.pow((ct - 0.20) / 0.80, 1.25);
        }
        positions.push(s.x, s.cy + y, z);
        uvs.push(s.u, v);
      }
    }
    for (let i = 0; i < stations.length - 1; i++) {
      for (let j = 0; j < radialSegs; j++) {
        const a = i * cols + j, b = (i + 1) * cols + j;
        const c = (i + 1) * cols + (j + 1), d = i * cols + (j + 1);
        indices.push(a, d, b, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function airfoilUpperLower(t, thickness, camber) {
    const yt = 5 * thickness * (
      0.2969 * Math.sqrt(Math.max(0, t)) - 0.1260 * t - 0.3516 * t * t + 0.2843 * t * t * t - 0.1036 * t * t * t * t
    );
    const yc = camber * Math.sin(Math.PI * Math.pow(t, 0.85)) * (1 - 0.18 * t);
    return { yu: yc + yt, yl: yc - yt * 0.82 };
  }

  function buildWingLoftGeo(sections, side, profSegs) {
    const loopPts = [];
    for (let k = profSegs; k >= 0; k--) loopPts.push({ t: 0.5 * (1 - Math.cos(Math.PI * k / profSegs)), side: 1 });
    for (let k = 1; k <= profSegs; k++) loopPts.push({ t: 0.5 * (1 - Math.cos(Math.PI * k / profSegs)), side: -1 });
    const ringCount = sections.length, cols = loopPts.length;
    const positions = [], uvs = [], indices = [];
    for (let i = 0; i < ringCount; i++) {
      const s = sections[i];
      const vSpan = i / (ringCount - 1);
      const twist = (s.twistDeg || 0) * Math.PI / 180;
      const cant = (s.cantDeg || 0) * Math.PI / 180;
      const cosT = Math.cos(twist), sinT = Math.sin(twist);
      const cosC = Math.cos(cant), sinC = Math.sin(cant);
      for (let j = 0; j < cols; j++) {
        const lp = loopPts[j];
        const { yu, yl } = airfoilUpperLower(lp.t, s.thick, s.camber);
        const lx = -lp.t * s.chord;
        const ly = (lp.side > 0 ? yu : yl) * s.chord;
        const rx = lx * cosT - ly * sinT;
        const ry = lx * sinT + ly * cosT;
        positions.push(s.xLE + rx, s.y + ry * cosC, side * s.z - ry * sinC * side);
        uvs.push(lp.t, vSpan);
      }
    }
    for (let i = 0; i < ringCount - 1; i++) {
      for (let j = 0; j < cols - 1; j++) {
        const a = i * cols + j, b = (i + 1) * cols + j;
        const c = (i + 1) * cols + (j + 1), d = i * cols + (j + 1);
        if (side === 1) indices.push(a, b, d, b, c, d);
        else indices.push(a, d, b, b, d, c);
      }
    }
    const tipBase = (ringCount - 1) * cols;
    const tipCenterIdx = positions.length / 3;
    let cx = 0, cy = 0, cz = 0;
    for (let j = 0; j < cols; j++) {
      cx += positions[(tipBase + j) * 3];
      cy += positions[(tipBase + j) * 3 + 1];
      cz += positions[(tipBase + j) * 3 + 2];
    }
    positions.push(cx / cols, cy / cols, cz / cols);
    uvs.push(0.5, 1.0);
    for (let j = 0; j < cols - 1; j++) {
      if (side === 1) indices.push(tipBase + j, tipCenterIdx, tipBase + j + 1);
      else indices.push(tipBase + j, tipBase + j + 1, tipCenterIdx);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  function buildRevolvedGeo(points2D, segs, chinFlat) {
    const pts = points2D.map(([r, x]) => new THREE.Vector2(Math.max(0.001, r), x));
    const geo = new THREE.LatheGeometry(pts, segs);
    geo.rotateZ(-Math.PI / 2);
    if (chinFlat > 0) {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i), z = pos.getZ(i);
        if (y < -0.15) {
          pos.setY(i, y * (1 - chinFlat * 1.4));
          pos.setZ(i, z * (1 + chinFlat * 0.45));
        }
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  // =========================================================================
  // FULL 69-AIRLINE FLAGS, LOGOS & PBR TEXTURES (FIXED scale(sgn, -sgn)!)
  // =========================================================================
  function drawGoldenLotus(ctx, cx, cy, r, color) {
    ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.bezierCurveTo(r * 0.38, -r * 0.4, r * 0.34, r * 0.25, 0, r * 0.55);
    ctx.bezierCurveTo(-r * 0.34, r * 0.25, -r * 0.38, -r * 0.4, 0, -r);
    ctx.fill();
    [-1, 1].forEach(s => {
      ctx.beginPath();
      ctx.moveTo(s * r * 0.12, r * 0.42);
      ctx.bezierCurveTo(s * r * 0.55, -r * 0.05, s * r * 0.85, -r * 0.52, s * r * 0.92, -r * 0.62);
      ctx.bezierCurveTo(s * r * 0.72, r * 0.18, s * r * 0.42, r * 0.56, s * r * 0.06, r * 0.62);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(s * r * 0.18, r * 0.56);
      ctx.bezierCurveTo(s * r * 0.68, r * 0.32, s * r * 1.1, r * 0.05, s * r * 1.2, -r * 0.08);
      ctx.bezierCurveTo(s * r * 0.96, r * 0.45, s * r * 0.58, r * 0.72, s * r * 0.1, r * 0.68);
      ctx.fill();
    });
    ctx.restore();
  }

  function drawFlag(ctx, x, y, w, h, code) {
    ctx.save();
    if (code === 'VN') {
      ctx.fillStyle = '#da251d'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffcd00'; ctx.beginPath();
      const cx = x + w * 0.5, cy = y + h * 0.5, r = h * 0.32;
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 === 0 ? r : r * 0.4;
        if (i === 0) ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
        else ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      ctx.closePath(); ctx.fill();
    } else if (code === 'SG') {
      ctx.fillStyle = '#ef3340'; ctx.fillRect(x, y, w, h * 0.5);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h * 0.5, w, h * 0.5);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + w * 0.26, y + h * 0.25, h * 0.16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ef3340'; ctx.beginPath(); ctx.arc(x + w * 0.31, y + h * 0.25, h * 0.13, 0, Math.PI * 2); ctx.fill();
    } else if (code === 'US') {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#b22234';
      for (let i = 0; i < 7; i += 2) ctx.fillRect(x, y + (i / 7) * h, w, h / 7);
      ctx.fillStyle = '#3c3b6e'; ctx.fillRect(x, y, w * 0.44, h * 0.55);
    } else if (code === 'JP') {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#bc002d'; ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.30, 0, Math.PI * 2); ctx.fill();
    } else if (code === 'KR') {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#cd2e3a'; ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.26, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#0047a0'; ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.26, 0, Math.PI); ctx.fill();
    } else if (code === 'AE') {
      ctx.fillStyle = '#00732f'; ctx.fillRect(x, y, w, h / 3);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h / 3, w, h / 3);
      ctx.fillStyle = '#000000'; ctx.fillRect(x, y + 2 * h / 3, w, h / 3);
      ctx.fillStyle = '#ff0000'; ctx.fillRect(x, y, w * 0.28, h);
    } else if (code === 'QA') {
      ctx.fillStyle = '#8a1538'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w * 0.32, h);
    } else if (code === 'TH') {
      ctx.fillStyle = '#a51931'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#f4f5f8'; ctx.fillRect(x, y + h * 0.17, w, h * 0.66);
      ctx.fillStyle = '#2d2a4a'; ctx.fillRect(x, y + h * 0.33, w, h * 0.34);
    } else if (code === 'MY') {
      ctx.fillStyle = '#cc0001'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffffff';
      for (let i = 1; i < 6; i += 2) ctx.fillRect(x, y + (i / 6) * h, w, h / 6);
      ctx.fillStyle = '#010066'; ctx.fillRect(x, y, w * 0.45, h * 0.58);
      ctx.fillStyle = '#ffcc00'; ctx.beginPath(); ctx.arc(x + w * 0.22, y + h * 0.29, h * 0.16, 0, Math.PI * 2); ctx.fill();
    } else if (code === 'CN' || code === 'HK') {
      ctx.fillStyle = '#de2910'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = code === 'HK' ? '#ffffff' : '#ffde00';
      ctx.beginPath(); ctx.arc(x + (code === 'HK' ? w * 0.5 : w * 0.24), y + (code === 'HK' ? h * 0.5 : h * 0.28), h * 0.18, 0, Math.PI * 2); ctx.fill();
    } else if (code === 'TW') {
      ctx.fillStyle = '#fe0000'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#000095'; ctx.fillRect(x, y, w * 0.5, h * 0.5);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + w * 0.25, y + h * 0.25, h * 0.14, 0, Math.PI * 2); ctx.fill();
    } else if (code === 'FR') {
      ctx.fillStyle = '#002395'; ctx.fillRect(x, y, w / 3, h);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x + w / 3, y, w / 3, h);
      ctx.fillStyle = '#ed2939'; ctx.fillRect(x + 2 * w / 3, y, w / 3, h);
    } else if (code === 'DE') {
      ctx.fillStyle = '#000000'; ctx.fillRect(x, y, w, h / 3);
      ctx.fillStyle = '#dd0000'; ctx.fillRect(x, y + h / 3, w, h / 3);
      ctx.fillStyle = '#ffce00'; ctx.fillRect(x, y + 2 * h / 3, w, h / 3);
    } else if (code === 'TR') {
      ctx.fillStyle = '#e30a17'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + w * 0.38, y + h * 0.5, h * 0.24, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e30a17'; ctx.beginPath(); ctx.arc(x + w * 0.44, y + h * 0.5, h * 0.19, 0, Math.PI * 2); ctx.fill();
    } else if (code === 'ID') {
      ctx.fillStyle = '#ce1126'; ctx.fillRect(x, y, w, h * 0.5);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h * 0.5, w, h * 0.5);
    } else if (code === 'IN') {
      ctx.fillStyle = '#ff9933'; ctx.fillRect(x, y, w, h / 3);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h / 3, w, h / 3);
      ctx.fillStyle = '#138808'; ctx.fillRect(x, y + 2 * h / 3, w, h / 3);
    } else if (code === 'PH') {
      ctx.fillStyle = '#0038a8'; ctx.fillRect(x, y, w, h * 0.5);
      ctx.fillStyle = '#ce1126'; ctx.fillRect(x, y + h * 0.5, w, h * 0.5);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w * 0.4, y + h * 0.5); ctx.lineTo(x, y + h); ctx.closePath(); ctx.fill();
    } else if (code === 'AU') {
      ctx.fillStyle = '#00008b'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h * 0.2, w * 0.45, h * 0.1);
      ctx.fillStyle = '#ff0000'; ctx.fillRect(x + w * 0.18, y, w * 0.08, h * 0.5);
    } else if (code === 'BN') {
      ctx.fillStyle = '#f7e017'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h * 0.35, w, h * 0.16);
      ctx.fillStyle = '#000000'; ctx.fillRect(x, y + h * 0.51, w, h * 0.16);
    } else if (code === 'KH' || code === 'LA') {
      ctx.fillStyle = '#032ea1'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#e00025'; ctx.fillRect(x, y + h * 0.25, w, h * 0.5);
      if (code === 'LA') { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + w * 0.5, y + h * 0.5, h * 0.18, 0, Math.PI * 2); ctx.fill(); }
    } else {
      ctx.fillStyle = '#003399'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffcc00'; ctx.fillRect(x + w * 0.25, y + h * 0.35, w * 0.5, h * 0.3);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.22)'; ctx.lineWidth = 0.8; ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function getFuselagePbrTextures(typeKey, spec, liv, renderer) {
    const cacheKey = `fuse_v55_${typeKey}_${liv.name}_${liv.body}_${liv.tail}`;
    if (texCache.has(cacheKey)) return texCache.get(cacheKey);

    const maxAniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    const W = 1024, H = 512;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    const bump = document.createElement('canvas'); bump.width = W; bump.height = H;
    const bctx = bump.getContext('2d');
    const rough = document.createElement('canvas'); rough.width = W; rough.height = H;
    const rctx = rough.getContext('2d');
    const em = document.createElement('canvas'); em.width = W; em.height = H;
    const ectx = em.getContext('2d');

    ctx.fillStyle = liv.body || '#f5f7fa'; ctx.fillRect(0, 0, W, H);
    bctx.fillStyle = '#808080'; bctx.fillRect(0, 0, W, H);
    rctx.fillStyle = '#3d3d3d'; rctx.fillRect(0, 0, W, H);
    ectx.fillStyle = '#000000'; ectx.fillRect(0, 0, W, H);

    // Belly gradient (centered at canvasY = H/2)
    const bellyGrad = ctx.createLinearGradient(0, H * 0.375, 0, H * 0.625);
    bellyGrad.addColorStop(0.0, liv.body || '#f5f7fa');
    bellyGrad.addColorStop(0.26, liv.belly || '#e2e8f0');
    bellyGrad.addColorStop(0.74, liv.belly || '#e2e8f0');
    bellyGrad.addColorStop(1.0, liv.body || '#f5f7fa');
    ctx.fillStyle = bellyGrad;
    ctx.fillRect(0, H * 0.375, W, H * 0.25);

    // Accent cheatlines
    ctx.fillStyle = liv.accent || '#d8a63c';
    ctx.fillRect(0, H * 0.652, W, 4);
    ctx.fillRect(0, H * 0.340, W, 4);

    // Subtle belly weathering
    const grime = ctx.createLinearGradient(0, H * 0.435, 0, H * 0.565);
    grime.addColorStop(0, 'rgba(0,0,0,0)');
    grime.addColorStop(0.5, 'rgba(18,20,24,0.16)');
    grime.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grime;
    ctx.fillRect(W * 0.12, H * 0.435, W * 0.64, H * 0.13);

    // Matte radome dielectric seam (+ B748 hinged nose cargo door outline)
    const noseSeamU = spec.highWing ? 0.945 : 0.962;
    const noseX = W * noseSeamU;
    ctx.strokeStyle = 'rgba(0,0,0,0.11)'; ctx.lineWidth = 1.0;
    ctx.beginPath(); ctx.moveTo(noseX, 0); ctx.lineTo(noseX, H); ctx.stroke();
    rctx.fillStyle = '#888888'; rctx.fillRect(noseX, 0, W - noseX, H);
    if (spec.hump) {
      const nDoorX = W * 0.905;
      ctx.strokeStyle = 'rgba(15,23,42,0.34)'; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(nDoorX, H * 0.26); ctx.lineTo(nDoorX, H * 0.74); ctx.stroke();
      bctx.strokeStyle = '#3c3c3c'; bctx.lineWidth = 1.4;
      bctx.beginPath(); bctx.moveTo(nDoorX, H * 0.26); bctx.lineTo(nDoorX, H * 0.74); bctx.stroke();
    }

    // Fine panel lines
    bctx.strokeStyle = '#6d6d6d'; bctx.lineWidth = 0.8;
    ctx.strokeStyle = 'rgba(0,0,0,0.04)'; ctx.lineWidth = 0.6;
    for (let x = 70; x < W - 55; x += 34) {
      bctx.beginPath(); bctx.moveTo(x, 0); bctx.lineTo(x, H); bctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    }

    // Compact, neat, real-meter-scaled cockpit windshield (clamped du: 0.020..0.038!)
    const style = getCockpitStyle(typeKey, spec);
    const uFront = style === 'b747_hump' ? 0.916 : (spec.highWing ? 0.926 : 0.946);
    const winLenM = style === 'b747_hump' ? 1.55 : (spec.widthM > 4.5 ? 1.50 : (spec.highWing ? 0.95 : 1.18));
    const du = Math.min(0.038, Math.max(0.020, winLenM / spec.len));
    const uBack = uFront - du;
    const maxDeg = style === 'a350_mask' ? 30 : (style === 'b787_4' ? 30 : (style === 'b747_hump' ? 24 : 29));

    const drawCockpitHalf = (isTopEdge) => {
      const sgn = isTopEdge ? 1 : -1;
      const yBase = isTopEdge ? 0 : H;
      ctx.save(); rctx.save(); bctx.save();
      ctx.translate(0, yBase); ctx.scale(1, sgn);
      rctx.translate(0, yBase); rctx.scale(1, sgn);
      bctx.translate(0, yBase); bctx.scale(1, sgn);

      const u2x = u => u * W;
      const d2y = deg => (deg / 360) * H;
      const tracePoly = (c2, pts) => {
        c2.beginPath(); c2.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) c2.lineTo(pts[i][0], pts[i][1]);
        c2.closePath();
      };

      if (style === 'a350_mask') {
        const padU = du * 0.11;
        const traceMask = c2 => {
          c2.beginPath();
          c2.moveTo(u2x(uFront + padU * 0.8), d2y(0));
          c2.lineTo(u2x(uFront + padU * 0.5), d2y(maxDeg * 0.38));
          c2.bezierCurveTo(u2x(uFront - du * 0.14), d2y(maxDeg * 0.78), u2x(uBack + du * 0.24), d2y(maxDeg + 1.8), u2x(uBack - padU * 0.35), d2y(maxDeg + 1.2));
          c2.bezierCurveTo(u2x(uBack - padU * 0.75), d2y(maxDeg - 2.6), u2x(uBack - padU * 0.25), d2y(maxDeg * 0.68), u2x(uBack + du * 0.28), d2y(maxDeg * 0.35));
          c2.lineTo(u2x(uBack + du * 0.36), d2y(0));
          c2.closePath();
        };
        ctx.fillStyle = '#0d1117'; traceMask(ctx); ctx.fill();
        rctx.fillStyle = '#606060'; traceMask(rctx); rctx.fill();
      }

      let panes = [];
      if (style === 'b787_4') {
        panes = [
          [[u2x(uFront), d2y(1.4)], [u2x(uFront - du * 0.22), d2y(maxDeg * 0.50)], [u2x(uFront - du * 0.72), d2y(maxDeg * 0.53)], [u2x(uFront - du * 0.54), d2y(1.4)]],
          [[u2x(uFront - du * 0.27), d2y(maxDeg * 0.57)], [u2x(uBack + du * 0.24), d2y(maxDeg)], [u2x(uBack), d2y(maxDeg - 1.4)], [u2x(uFront - du * 0.76), d2y(maxDeg * 0.60)]]
        ];
      } else {
        const isV = style === 'boeing_6' || style === 'b747_hump';
        const d1 = maxDeg * 0.35, d2 = maxDeg * 0.68, d3 = maxDeg;
        const pH = du * (style === 'a350_mask' ? 0.44 : 0.48);
        panes = [
          [[u2x(uFront), d2y(1.4)], [u2x(uFront - (isV ? du * 0.14 : du * 0.08)), d2y(d1)], [u2x(uFront - pH - (isV ? du * 0.10 : du * 0.04)), d2y(d1 + 0.5)], [u2x(uFront - pH), d2y(1.4)]],
          [[u2x(uFront - (isV ? du * 0.18 : du * 0.12)), d2y(d1 + 1.6)], [u2x(uFront - du * 0.36), d2y(d2)], [u2x(uFront - pH - du * 0.34), d2y(d2 + 0.4)], [u2x(uFront - pH - (isV ? du * 0.14 : du * 0.09)), d2y(d1 + 2.0)]],
          [[u2x(uFront - du * 0.40), d2y(d2 + 1.6)], [u2x(uBack + du * 0.32), d2y(d3)], [u2x(uBack), d2y(d3 - 1.8)], [u2x(uFront - pH - du * 0.39), d2y(d2 + 2.0)]]
        ];
      }

      panes.forEach(pts => {
        const minX = Math.min(...pts.map(p => p[0])), maxX = Math.max(...pts.map(p => p[0]));
        const minY = Math.min(...pts.map(p => p[1])), maxY = Math.max(...pts.map(p => p[1]));
        const gg = ctx.createLinearGradient(minX, minY, maxX, maxY);
        gg.addColorStop(0.0, '#1e3e66'); gg.addColorStop(0.45, '#0e2038'); gg.addColorStop(1.0, '#050a14');
        ctx.fillStyle = gg; tracePoly(ctx, pts); ctx.fill();
        ctx.strokeStyle = style === 'a350_mask' ? 'rgba(180,210,245,0.24)' : 'rgba(45,58,76,0.85)';
        ctx.lineWidth = style === 'a350_mask' ? 0.8 : 1.2; ctx.stroke();
        rctx.fillStyle = '#080808'; tracePoly(rctx, pts); rctx.fill();
        bctx.fillStyle = '#585858'; tracePoly(bctx, pts); bctx.fill();
      });

      ctx.restore(); rctx.restore(); bctx.restore();
    };
    drawCockpitHalf(true);
    drawCockpitHalf(false);

    // Side bands — FIXED scale(sgn, -sgn) so BOTH Port and Starboard read upright L->R!
    const drawSideBand = (side) => {
      const isStb = side === 'starboard';
      const midY = isStb ? H * 0.75 : H * 0.25;
      const sgn = isStb ? 1 : -1;

      ctx.save(); bctx.save(); ectx.save();
      ctx.translate(W / 2, midY); ctx.scale(sgn, -sgn);
      bctx.translate(W / 2, midY); bctx.scale(sgn, -sgn);
      ectx.translate(W / 2, midY); ectx.scale(sgn, -sgn);

      const u2lx = u => sgn * (u - 0.5) * W;
      const doorUs = spec.cargo
        ? [0.855]
        : (spec.doors >= 5 ? [0.19, 0.36, 0.52, 0.69, 0.855]
          : (spec.doors === 4 ? [0.22, 0.43, 0.65, 0.855]
            : (spec.doors === 3 ? [0.23, 0.55, 0.85] : [0.24, 0.84])));

      if (!spec.cargo) {
        const stepU = 0.62 / spec.len;
        for (let u = 0.25; u <= 0.83; u += stepU) {
          if (doorUs.some(du0 => Math.abs(u - du0) < 0.022)) continue;
          const lx = u2lx(u);
          const shaded = Math.sin(u * 190) > 0.72;
          const ww = Math.max(2.8, (0.30 / spec.len) * W);
          const wh = spec.widthM > 4.5 ? 7.0 : 8.0;
          ctx.fillStyle = shaded ? '#3b4a5e' : '#0f172a';
          roundRect(ctx, lx - ww * 0.5, -4, ww, wh, ww * 0.42); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.20)'; ctx.lineWidth = 0.5; ctx.stroke();
          bctx.fillStyle = '#4c4c4c'; roundRect(bctx, lx - ww * 0.5, -4, ww, wh, ww * 0.42); bctx.fill();
          ectx.fillStyle = shaded ? '#3a2b1c' : '#ffcf70';
          roundRect(ectx, lx - ww * 0.5, -4, ww, wh, ww * 0.42); ectx.fill();
        }
      } else {
        if (!isStb) {
          const cx = u2lx(0.69);
          ctx.strokeStyle = 'rgba(30,41,59,0.52)'; ctx.lineWidth = 1.4;
          ctx.strokeRect(cx - 21, -15, 42, 29);
          bctx.strokeStyle = '#262626'; bctx.lineWidth = 1.6;
          bctx.strokeRect(cx - 21, -15, 42, 29);
        }
        if (spec.hump) {
          for (let k = 0; k < 5; k++) {
            const lx = u2lx(0.75 + k * 0.022);
            ctx.fillStyle = '#0f172a'; roundRect(ctx, lx - 2, -26, 4, 5.5, 1.5); ctx.fill();
            ectx.fillStyle = '#ffd27a'; roundRect(ectx, lx - 2, -26, 4, 5.5, 1.5); ectx.fill();
          }
        }
      }

      // Doors
      const darkBody = (liv.body || '').toUpperCase().startsWith('#00');
      doorUs.forEach(du0 => {
        const dx = u2lx(du0);
        const dw = Math.max(8, (1.05 / spec.len) * W);
        ctx.strokeStyle = darkBody ? 'rgba(255,255,255,0.44)' : 'rgba(15,23,42,0.42)';
        ctx.lineWidth = 1.0; roundRect(ctx, dx - dw * 0.5, -11, dw, 30, 3); ctx.stroke();
        ctx.fillStyle = '#0f172a'; roundRect(ctx, dx - 1.8, -5.5, 3.6, 5.5, 1.2); ctx.fill();
        ectx.fillStyle = '#ffd27a'; roundRect(ectx, dx - 1.8, -5.5, 3.6, 5.5, 1.2); ectx.fill();
        bctx.strokeStyle = '#2a2a2a'; bctx.lineWidth = 1.2; roundRect(bctx, dx - dw * 0.5, -11, dw, 30, 3); bctx.stroke();
      });

      if (isStb) {
        [0.68, 0.35].forEach(cu => {
          const cx = u2lx(cu);
          ctx.strokeStyle = 'rgba(20,20,20,0.34)'; ctx.lineWidth = 0.8;
          ctx.strokeRect(cx - 12, 17, 24, 16);
        });
      }

      // Upright Airline Title, Emblem, Flag & Registration on BOTH sides!
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      const titleFontPx = spec.cargo ? 26 : (spec.widthM > 4.5 ? 20 : 17);
      const serif = liv.logo === 'lotus' || liv.logo === 'emirates' || liv.logo === 'sia';
      ctx.font = `800 ${titleFontPx}px ${serif ? '"Georgia", serif' : '"Segoe UI", Arial, sans-serif'}`;
      const titleU = spec.cargo ? 0.62 : 0.72;
      const titleY = spec.cargo ? 6 : -8.5;

      if (liv.logo === 'fedex') {
        ctx.textAlign = 'right'; ctx.fillStyle = '#4d148c';
        ctx.font = '900 28px "Segoe UI", Arial, sans-serif';
        ctx.fillText('Fed', u2lx(0.62) + 3, titleY);
        ctx.textAlign = 'left'; ctx.fillStyle = '#ff6600';
        ctx.fillText('Ex', u2lx(0.62) + 3, titleY);
        ctx.textAlign = 'center';
      } else {
        ctx.fillStyle = liv.textColor || '#1e293b';
        ctx.fillText(liv.name || '', u2lx(titleU), titleY);
      }

      if (liv.logo === 'lotus') {
        drawGoldenLotus(ctx, u2lx(0.56), -18, 10, liv.accent || '#d8a63c');
      }

      ctx.fillStyle = darkBody ? '#ffffff' : '#1e293b';
      ctx.font = '700 9px ui-monospace, monospace';
      ctx.fillText(liv.reg || '', u2lx(0.29), -10);
      drawFlag(ctx, u2lx(0.345) - 6.5, -18.5, 13, 8.5, liv.flag || 'VN');

      ctx.restore(); bctx.restore(); ectx.restore();
    };
    drawSideBand('starboard');
    drawSideBand('port');

    const map = new THREE.CanvasTexture(c); map.anisotropy = maxAniso; map.encoding = THREE.sRGBEncoding;
    const bumpMap = new THREE.CanvasTexture(bump); bumpMap.anisotropy = 4;
    const roughnessMap = new THREE.CanvasTexture(rough); roughnessMap.anisotropy = 4;
    const emissiveMap = new THREE.CanvasTexture(em); emissiveMap.encoding = THREE.sRGBEncoding;

    const bundle = { map, bumpMap, roughnessMap, emissiveMap };
    texCache.set(cacheKey, bundle);
    return bundle;
  }

  function getTailPbrTexture(liv, renderer) {
    const cacheKey = `tail_v55_${liv.name}_${liv.tail}_${liv.logo}_${liv.accent}`;
    if (texCache.has(cacheKey)) return texCache.get(cacheKey);
    const maxAniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = liv.tail || '#1e293b'; ctx.fillRect(0, 0, 256, 256);
    const g = ctx.createLinearGradient(0, 0, 256, 256);
    g.addColorStop(0, 'rgba(255,255,255,0.14)'); g.addColorStop(1, 'rgba(0,0,0,0.20)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);

    if (liv.logo === 'lotus') {
      drawGoldenLotus(ctx, 128, 125, 62, liv.accent || '#d8a63c');
    } else if (liv.logo === 'vietjet') {
      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.moveTo(0, 190); ctx.lineTo(256, 65); ctx.lineTo(256, 115); ctx.lineTo(0, 240); ctx.closePath(); ctx.fill();
    } else if (liv.logo === 'bamboo') {
      ctx.fillStyle = '#16a34a';
      ctx.beginPath(); ctx.moveTo(75, 210); ctx.quadraticCurveTo(130, 130, 190, 45); ctx.lineTo(210, 70); ctx.quadraticCurveTo(148, 150, 105, 220); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath(); ctx.moveTo(110, 220); ctx.quadraticCurveTo(160, 155, 215, 95); ctx.lineTo(228, 118); ctx.quadraticCurveTo(172, 172, 135, 228); ctx.closePath(); ctx.fill();
    } else if (liv.logo === 'sia') {
      ctx.fillStyle = liv.accent || '#f99f1c';
      ctx.beginPath();
      ctx.moveTo(55, 185); ctx.bezierCurveTo(95, 130, 140, 85, 205, 50);
      ctx.bezierCurveTo(170, 105, 155, 135, 195, 175); ctx.bezierCurveTo(140, 158, 115, 165, 55, 185); ctx.fill();
    } else if (liv.logo === 'emirates') {
      ctx.fillStyle = '#00732f'; ctx.fillRect(70, 60, 170, 31);
      ctx.fillStyle = '#ffffff'; ctx.fillRect(70, 91, 170, 31);
      ctx.fillStyle = '#111827'; ctx.fillRect(70, 122, 170, 31);
    } else if (liv.logo === 'fedex') {
      ctx.fillStyle = '#ffffff'; ctx.font = '900 54px Arial, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('Fed', 98, 150);
      ctx.fillStyle = '#ff6600'; ctx.fillText('Ex', 178, 150);
    } else if (liv.logo === 'jal') {
      ctx.fillStyle = '#c8102e'; ctx.beginPath(); ctx.arc(130, 125, 60, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = '800 27px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('JAL', 130, 134);
    } else if (liv.logo === 'ups') {
      ctx.fillStyle = '#ffb500';
      ctx.beginPath(); ctx.moveTo(75, 65); ctx.lineTo(180, 65); ctx.lineTo(180, 145); ctx.quadraticCurveTo(128, 202, 75, 145); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#3b200f'; ctx.font = '900 38px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('UPS', 128, 142);
    } else if (liv.logo === 'afr') {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#002157'; ctx.fillRect(42, 48, 26, 170);
      ctx.fillStyle = '#ff0000';
      ctx.beginPath(); ctx.moveTo(118, 220); ctx.lineTo(212, 42); ctx.lineTo(238, 42); ctx.lineTo(156, 220); ctx.closePath(); ctx.fill();
    } else if (liv.logo === 'pacific') {
      ctx.fillStyle = liv.accent || '#fca741';
      ctx.beginPath(); ctx.moveTo(0, 220); ctx.quadraticCurveTo(110, 140, 256, 65); ctx.lineTo(256, 125); ctx.quadraticCurveTo(120, 195, 0, 256); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(140, 118, 18, 0, Math.PI * 2); ctx.fill();
    } else if (liv.logo === 'korean') {
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(132, 128, 52, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.arc(132, 128, 42, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#005a8b'; ctx.beginPath(); ctx.arc(132, 128, 42, 0, Math.PI); ctx.fill();
    } else if (liv.logo === 'eva' || liv.logo === 'cathay' || liv.logo === 'ceb' || liv.logo === 'qantas' || liv.logo === 'thy' || liv.logo === 'airasia') {
      ctx.fillStyle = liv.accent || '#f59e0b';
      ctx.beginPath(); ctx.moveTo(0, 200); ctx.lineTo(256, 60); ctx.lineTo(256, 130); ctx.lineTo(0, 256); ctx.closePath(); ctx.fill();
      if (liv.logo === 'thy' || liv.logo === 'qantas') {
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(130, 125, 42, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.fillStyle = liv.accent || '#38bdf8';
      ctx.beginPath(); ctx.moveTo(0, 210); ctx.lineTo(256, 65); ctx.lineTo(256, 130); ctx.lineTo(0, 256); ctx.closePath(); ctx.fill();
    }

    // Crisp vertical tail rudder hinge line & horizontal panel seams (Sketchfab detail)
    ctx.strokeStyle = 'rgba(15,23,42,0.28)'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(256 * 0.26, 0); ctx.lineTo(256 * 0.26, 256); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)'; ctx.lineWidth = 0.9;
    for (let y = 48; y < 256; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = maxAniso; tex.encoding = THREE.sRGBEncoding;
    texCache.set(cacheKey, tex);
    return tex;
  }

  // =========================================================================
  // BUILD ONE LOD TIER (0 = Full detail, 1 = Medium TWR, 2 = Distant silhouette)
  // =========================================================================
  function buildWingSectionsForSpec(spec, fuseY) {
    const halfSpan = spec.span * 0.5;
    const rootZ = spec.widthM * 0.40;
    const wingY0 = spec.highWing ? (fuseY + spec.heightM * 0.44) : (fuseY - spec.heightM * 0.25);
    const xRootLE = spec.len * (spec.wingPos || 0.02) + spec.rootChord * 0.56;
    const sweepTan = Math.tan(spec.sweepDeg * Math.PI / 180);
    const dihTan = Math.tan(spec.dihedralDeg * Math.PI / 180);

    const tipBaseFrac = (spec.tip === 'scimitar' || spec.tip === 'raked') ? 0.90 : (spec.tip === 'none' ? 1.0 : 0.965);
    const tipBaseZ = halfSpan * tipBaseFrac;
    const wingSections = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      const z = rootZ + (tipBaseZ - rootZ) * t;
      const dz = z - rootZ;
      const xLE = xRootLE - dz * sweepTan;
      const isB787 = spec._typeKey === 'B788' || spec._typeKey === 'B789' || spec._typeKey === 'B78X';
      const y = wingY0 + dz * dihTan + (spec.tip === 'raked' ? Math.pow(t, 2.1) * (isB787 ? 1.15 : 0.65) : 0);
      const chord = spec.rootChord * (1 - t) + spec.tipChord * t - (t > 0.25 ? (t - 0.25) * spec.rootChord * 0.16 * (1 - t) : 0);
      const thick = 0.142 - 0.052 * t;
      wingSections.push({ xLE, y, z, chord, thick, camber: spec.highWing ? 0.018 : 0.022 * (1 - 0.45 * t), twistDeg: 1.2 - 3.4 * t, cantDeg: 0 });
    }
    const last = wingSections[5];
    if (spec.tip === 'scimitar') {
      const remZ = halfSpan - last.z;
      wingSections.push(
        { xLE: last.xLE - remZ * 0.45, y: last.y + remZ * 0.16, z: last.z + remZ * 0.52, chord: last.chord * 0.78, thick: 0.080, camber: 0.005, twistDeg: -1.8, cantDeg: 18 },
        { xLE: last.xLE - remZ * 0.88, y: last.y + remZ * 0.50, z: last.z + remZ * 0.84, chord: last.chord * 0.58, thick: 0.072, camber: 0.002, twistDeg: -1.2, cantDeg: 45 },
        { xLE: last.xLE - remZ * 1.24, y: last.y + remZ * 1.02, z: last.z + remZ * 0.97, chord: last.chord * 0.40, thick: 0.064, camber: 0.000, twistDeg: -0.6, cantDeg: 68 },
        { xLE: last.xLE - remZ * 1.48, y: last.y + remZ * 1.48, z: halfSpan, chord: last.chord * 0.24, thick: 0.058, camber: 0.000, twistDeg: -0.2, cantDeg: 78 }
      );
    } else if (spec.tip === 'raked') {
      const remZ = halfSpan - last.z;
      wingSections.push(
        { xLE: last.xLE - remZ * 0.65, y: last.y + remZ * 0.18, z: last.z + remZ * 0.50, chord: last.chord * 0.68, thick: 0.080, camber: 0.006, twistDeg: -2.0, cantDeg: 4 },
        { xLE: last.xLE - remZ * 1.45, y: last.y + remZ * 0.42, z: halfSpan, chord: last.chord * 0.26, thick: 0.065, camber: 0.000, twistDeg: -1.5, cantDeg: 8 }
      );
    } else if (spec.tip === 'sharklet' || spec.tip === 'blended' || spec.tip === 'winglet') {
      const hWL = spec.tip === 'blended' ? 2.55 : (spec.tip === 'sharklet' ? 2.40 : 2.75);
      const remZ = Math.max(0.45, halfSpan - last.z);
      wingSections.push(
        { xLE: last.xLE - remZ * 0.55, y: last.y + hWL * 0.22, z: last.z + remZ * 0.65, chord: last.chord * 0.78, thick: 0.075, camber: 0.0, twistDeg: -1.0, cantDeg: 38 },
        { xLE: last.xLE - remZ * 1.10, y: last.y + hWL * 0.68, z: last.z + remZ * 0.90, chord: last.chord * 0.54, thick: 0.066, camber: 0.0, twistDeg: -0.5, cantDeg: 74 },
        { xLE: last.xLE - remZ * 1.55, y: last.y + hWL, z: halfSpan, chord: last.chord * 0.34, thick: 0.058, camber: 0.0, twistDeg: 0.0, cantDeg: 82 }
      );
    }
    return { wingSections, halfSpan, rootZ, tipBaseZ, wingY0, xRootLE };
  }

  function sampleWing(wingSections, zAbs) {
    if (zAbs <= wingSections[0].z) {
      const a = wingSections[0];
      return { xLE: a.xLE, xTE: a.xLE - a.chord, y: a.y, chord: a.chord, thick: a.thick };
    }
    for (let i = 0; i < 5; i++) {
      const a = wingSections[i], b = wingSections[i + 1];
      if (zAbs >= a.z && zAbs <= b.z) {
        const t = (zAbs - a.z) / Math.max(1e-4, b.z - a.z);
        const xLE = a.xLE + (b.xLE - a.xLE) * t;
        const chord = a.chord + (b.chord - a.chord) * t;
        const y = a.y + (b.y - a.y) * t;
        const thick = a.thick + (b.thick - a.thick) * t;
        return { xLE, xTE: xLE - chord, y, chord, thick };
      }
    }
    const last = wingSections[5];
    return { xLE: last.xLE, xTE: last.xLE - last.chord, y: last.y, chord: last.chord, thick: last.thick };
  }

  function buildTierRig(typeKey, spec, fuseY, wingData, mats, fuseMat, tailMat, engPaintMat, engChevronMat, coreChevronMat, bellyDoorMat, lodTier) {
    const tier = new THREE.Group();
    const { wingSections, halfSpan, rootZ, tipBaseZ } = wingData;
    const isHighRes = lodTier === 0;
    const isLow = lodTier === 2;

    const flaps = [];
    const spoilers = [];
    const engineRigs = [];
    let gearRig = null;

    // 1. Lofted Fuselage (cached geometry!)
    const radialSegs = isHighRes ? 48 : (isLow ? 16 : 28);
    const fuseGeo = getCachedGeo(`fuse_v55_${typeKey}_L${lodTier}`, () => buildLoftedFuselageGeo(spec, fuseY, radialSegs, lodTier));
    const fuseMesh = new THREE.Mesh(fuseGeo, fuseMat);
    fuseMesh.castShadow = !isLow;
    fuseMesh.receiveShadow = !isLow;
    tier.add(fuseMesh);

    if (!isLow) {
      // APU Exhaust: B77W/B77F horizontal chisel/blade vent vs standard round APU cone
      const apuR = Math.max(0.11, spec.widthM * 0.035);
      const isB777 = typeKey === 'B77W' || typeKey === 'B77F';
      const apuY = fuseY + spec.heightM * (spec.highWing ? 0.30 : (isB777 ? 0.43 : 0.39));
      if (isB777) {
        const bladePipe = new THREE.Mesh(getCachedGeo(`apub_v55_${typeKey}`, () => new THREE.BoxGeometry(apuR * 4.2, apuR * 0.85, apuR * 2.4)), mats.exhaust);
        bladePipe.rotation.z = -0.06;
        bladePipe.position.set(-spec.len * 0.5 - apuR * 0.6, apuY, 0);
        tier.add(bladePipe);
        const bladeSlot = new THREE.Mesh(getCachedGeo(`apubs_v55_${typeKey}`, () => new THREE.PlaneGeometry(apuR * 2.0, apuR * 0.56)), mats.wheelBay);
        bladeSlot.rotation.y = -Math.PI / 2;
        bladeSlot.position.set(-spec.len * 0.5 - apuR * 2.72, apuY + apuR * 0.08, 0);
        tier.add(bladeSlot);
      } else {
        const apuPipe = new THREE.Mesh(getCachedGeo(`apu_v55_${typeKey}`, () => new THREE.CylinderGeometry(apuR * 0.72, apuR * 1.12, apuR * 3.8, 14)), mats.exhaust);
        apuPipe.rotation.z = Math.PI / 2 - 0.12;
        apuPipe.position.set(-spec.len * 0.5 - apuR * 0.4, apuY, 0);
        tier.add(apuPipe);
        const apuHole = new THREE.Mesh(getCachedGeo(`apuh_v55_${typeKey}`, () => new THREE.CircleGeometry(apuR * 0.68, 10)), mats.wheelBay);
        apuHole.rotation.y = -Math.PI / 2;
        apuHole.position.set(-spec.len * 0.5 - apuR * 2.25, apuY + apuR * 0.22, 0);
        tier.add(apuHole);
      }

      // SATCOM & VHF antennas (lifted above B748 short hump!)
      if (isHighRes) {
        if (spec.satcom) {
          const sat = new THREE.Mesh(getCachedGeo(`sat_${typeKey}`, () => new THREE.SphereGeometry(spec.widthM * 0.10, 14, 10)), fuseMat);
          sat.scale.set(3.2, 0.44, 0.90);
          sat.position.set(spec.len * 0.10, fuseY + spec.heightM * 0.51 + (spec.doubleDeck ? spec.heightM * 0.11 : 0), 0);
          tier.add(sat);
        }
        const antScale = spec.len / 66.8;
        [[0.22, 1], [-0.18, 1], [0.16, -1]].forEach(([uOff, sgn]) => {
          const u = 0.5 + uOff;
          let humpLift = 0;
          if (spec.hump && sgn > 0 && u > 0.67 && u < 0.955) {
            let ht = 1.0;
            if (u < 0.76) ht = Math.sin(((u - 0.67) / 0.09) * Math.PI * 0.5);
            else if (u > 0.885) ht = Math.sin(((0.955 - u) / 0.07) * Math.PI * 0.5);
            humpLift = spec.heightM * 0.51 * 0.56 * ht;
          }
          const ant = new THREE.Mesh(getCachedGeo(`ant_${typeKey}`, () => new THREE.BoxGeometry(0.55 * antScale, 0.38 * antScale, 0.05)), mats.strutWhite);
          ant.position.set(spec.len * uOff, fuseY + sgn * (spec.heightM * 0.50 + 0.14 * antScale) + humpLift, 0);
          ant.rotation.z = sgn > 0 ? -0.32 : 0.32;
          tier.add(ant);
        });
      }
    }

    // 2. Airfoil Wings + Flaps/Spoilers (nested sweepGroup -> hingeGroup, hidden when stowed!)
    const profSegs = isHighRes ? 20 : (isLow ? 8 : 12);
    [-1, 1].forEach(side => {
      const wGeo = getCachedGeo(`wing_v55_${typeKey}_s${side}_L${lodTier}`, () => buildWingLoftGeo(wingSections, side, profSegs));
      const wMesh = new THREE.Mesh(wGeo, mats.wing);
      wMesh.castShadow = !isLow;
      wMesh.receiveShadow = !isLow;
      tier.add(wMesh);

      if (isHighRes) {
        // Metallic anti-ice leading edge starting cleanly outside fuselage
        for (let i = 0; i < 5; i++) {
          const a = wingSections[i], b = wingSections[i + 1];
          const tStart = i === 0 ? 0.18 : 0.0;
          const ax = a.xLE + (b.xLE - a.xLE) * tStart;
          const ay = a.y + (b.y - a.y) * tStart;
          const az = a.z + (b.z - a.z) * tStart;
          const segLen = Math.hypot(b.xLE - ax, b.y - ay, b.z - az);
          const rBase = Math.max(0.045, a.chord * a.thick * 0.095);
          const strip = new THREE.Mesh(getCachedGeo(`le_${typeKey}_${i}`, () => new THREE.CylinderGeometry(rBase * 0.85, rBase, segLen, 7)), mats.titanium);
          strip.position.set((ax + b.xLE) * 0.5, (ay + b.y) * 0.5, side * (az + b.z) * 0.5);
          strip.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(b.xLE - ax, b.y - ay, side * (b.z - az)).normalize());
          tier.add(strip);
        }

        // Streamlined teardrop flap track fairings (Sketchfab-verified counts; 0 on AT72!)
        const nTracks = FLAP_TRACK_COUNTS[typeKey] !== undefined ? FLAP_TRACK_COUNTS[typeKey] : (spec.flapTracks || 0);
        for (let k = 0; k < nTracks; k++) {
          const frac = 0.18 + (k / Math.max(1, nTracks - 1)) * 0.52;
          const z = rootZ + (tipBaseZ - rootZ) * frac;
          const w = sampleWing(wingSections, z);
          const r = Math.max(0.08, w.chord * 0.024);
          const fLen = Math.max(0.95, w.chord * 0.36);
          const canoe = new THREE.Group();
          const fNose = new THREE.Mesh(getCachedGeo(`ftn_v55_${typeKey}_${k}`, () => new THREE.SphereGeometry(r, 10, 7)), mats.fairing);
          fNose.scale.set(1.75, 0.92, 0.72);
          const fTail = new THREE.Mesh(getCachedGeo(`ftt_v55_${typeKey}_${k}`, () => { const g = new THREE.ConeGeometry(r * 0.86, fLen * 0.80, 9); g.rotateZ(Math.PI / 2); return g; }), mats.fairing);
          fTail.scale.set(0.90, 1.0, 0.72);
          fTail.position.x = -fLen * 0.40;
          canoe.add(fNose, fTail);
          canoe.position.set(w.xTE + fLen * 0.38, w.y - r * 0.62, side * z);
          tier.add(canoe);
        }

        // Fowler flaps (hidden when retracted!)
        [[0.10, 0.37], [0.40, 0.72]].forEach(([f0, f1], bIdx) => {
          const z0 = rootZ + (tipBaseZ - rootZ) * f0, z1 = rootZ + (tipBaseZ - rootZ) * f1;
          const p0 = sampleWing(wingSections, z0), p1 = sampleWing(wingSections, z1);
          const midZ = (z0 + z1) * 0.5, midX = (p0.xTE + p1.xTE) * 0.5, midY = (p0.y + p1.y) * 0.5;
          const span = Math.hypot(p1.xTE - p0.xTE, z1 - z0) - 0.16;
          const sweep = Math.atan2(p0.xTE - p1.xTE, z1 - z0);
          const dih = Math.atan2(p1.y - p0.y, z1 - z0);
          const fChord = ((p0.chord + p1.chord) * 0.5) * 0.21;
          const sweepGroup = new THREE.Group();
          sweepGroup.position.set(midX + fChord * 0.35, midY - 0.03, side * midZ);
          sweepGroup.rotation.order = 'YXZ';
          sweepGroup.rotation.y = side * sweep;
          sweepGroup.rotation.x = side * dih;
          const hingeGroup = new THREE.Group();
          const fMesh = new THREE.Mesh(getCachedGeo(`flp_${typeKey}_${bIdx}`, () => new THREE.BoxGeometry(fChord, Math.max(0.06, fChord * 0.075), span)), mats.fairing);
          fMesh.position.set(-fChord * 0.5, 0, 0);
          hingeGroup.add(fMesh); sweepGroup.add(hingeGroup);
          sweepGroup.visible = false;
          tier.add(sweepGroup);
          flaps.push({ sweepGroup, hingeGroup, fChord });
        });

        // Spoilers (hidden when stowed!)
        for (let sIdx = 0; sIdx < 4; sIdx++) {
          const f0 = 0.20 + sIdx * 0.125, f1 = f0 + 0.105;
          const z0 = rootZ + (tipBaseZ - rootZ) * f0, z1 = rootZ + (tipBaseZ - rootZ) * f1;
          const p0 = sampleWing(wingSections, z0), p1 = sampleWing(wingSections, z1);
          const xH0 = p0.xLE - p0.chord * 0.68, xH1 = p1.xLE - p1.chord * 0.68;
          const midZ = (z0 + z1) * 0.5, midX = (xH0 + xH1) * 0.5;
          const midY = (p0.y + p1.y) * 0.5 + ((p0.chord * p0.thick + p1.chord * p1.thick) * 0.24);
          const spSpan = Math.hypot(xH1 - xH0, z1 - z0) - 0.10;
          const spSweep = Math.atan2(xH0 - xH1, z1 - z0);
          const spDih = Math.atan2(p1.y - p0.y, z1 - z0);
          const spChord = ((p0.chord + p1.chord) * 0.5) * 0.13;
          const sweepGroup = new THREE.Group();
          sweepGroup.position.set(midX, midY, side * midZ);
          sweepGroup.rotation.order = 'YXZ';
          sweepGroup.rotation.y = side * spSweep;
          sweepGroup.rotation.x = side * spDih;
          const hingeGroup = new THREE.Group();
          const spMesh = new THREE.Mesh(getCachedGeo(`spl_${typeKey}_${sIdx}`, () => new THREE.BoxGeometry(spChord, 0.05, spSpan)), mats.spoiler);
          spMesh.position.set(-spChord * 0.5, 0.025, 0);
          hingeGroup.add(spMesh); sweepGroup.add(hingeGroup);
          sweepGroup.visible = false;
          tier.add(sweepGroup);
          spoilers.push({ sweepGroup, hingeGroup });
        }
      }
    });

    // 3. Vertical & Horizontal Stabilizers (including ATR-72 T-tail!)
    const finH = Math.max(4.5, spec.tailH - (fuseY + spec.heightM * 0.28));
    const finBaseChord = Math.max(4.2, spec.len * 0.175);
    const finTipChord = finBaseChord * 0.30;
    const finSweep = finH * (spec.tTail ? 0.42 : 0.68);
    const finX0 = -spec.len * 0.5 + finBaseChord * 1.18;
    const finY0 = fuseY + spec.heightM * 0.24;

    const vGeo = getCachedGeo(`vtail_v55_${typeKey}`, () => {
      const sh = new THREE.Shape();
      const dorsalExt = typeKey === 'B738' ? finBaseChord * 0.62 : (spec.tTail ? finBaseChord * 0.45 : finBaseChord * 0.12);
      sh.moveTo(dorsalExt, 0);
      sh.quadraticCurveTo(-finBaseChord * 0.05, finH * 0.06, -finBaseChord * 0.36, finH * 0.14);
      sh.lineTo(-finSweep - finBaseChord * 0.35, finH);
      sh.lineTo(-finSweep - finBaseChord * 0.35 - finTipChord, finH);
      sh.lineTo(-finBaseChord, 0);
      sh.closePath();
      const ft = Math.max(0.24, spec.widthM * 0.09);
      const g = new THREE.ExtrudeGeometry(sh, { depth: ft, bevelEnabled: true, bevelThickness: ft * 0.42, bevelSize: 0.10, bevelSegments: 2 });
      g.translate(0, 0, -ft * 0.5);
      const vp = g.attributes.position, vu = g.attributes.uv;
      let mnx = Infinity, mxx = -Infinity, mny = Infinity, mxy = -Infinity;
      for (let i = 0; i < vp.count; i++) {
        mnx = Math.min(mnx, vp.getX(i)); mxx = Math.max(mxx, vp.getX(i));
        mny = Math.min(mny, vp.getY(i)); mxy = Math.max(mxy, vp.getY(i));
      }
      for (let i = 0; i < vp.count; i++) {
        vu.setXY(i, (vp.getX(i) - mnx) / Math.max(0.1, mxx - mnx), (vp.getY(i) - mny) / Math.max(0.1, mxy - mny));
      }
      return g;
    });
    const vTail = new THREE.Mesh(vGeo, tailMat);
    vTail.position.set(finX0, finY0, 0);
    vTail.castShadow = !isLow;
    tier.add(vTail);

    const hHalfSpan = spec.span * (spec.tTail ? 0.15 : 0.155);
    const hY = spec.tTail ? (finY0 + finH - 0.15) : (fuseY + spec.heightM * 0.24);
    const hRootX = spec.tTail ? (finX0 - finSweep - finBaseChord * 0.32) : (-spec.len * 0.365);
    const hRootChord = spec.len * (spec.tTail ? 0.075 : 0.082);
    if (!isLow) {
      // Streamlined T-tail bullet cap (AT72) OR THS trim-box fairing collar
      const thsCap = new THREE.Mesh(getCachedGeo(`ths_v55_${typeKey}`, () => new THREE.SphereGeometry(spec.tTail ? 0.34 : 0.42, 12, 8)), spec.tTail ? tailMat : mats.fairing);
      thsCap.scale.set(spec.tTail ? 4.8 : 4.2, 0.78, 0.86);
      thsCap.position.set(hRootX - hRootChord * 0.42, hY, 0);
      tier.add(thsCap);
    }
    const hSections = [
      { xLE: hRootX, y: hY, z: spec.tTail ? 0.12 : spec.widthM * 0.15, chord: hRootChord, thick: 0.10, camber: 0.0, twistDeg: 0, cantDeg: 0 },
      { xLE: hRootX - hHalfSpan * (spec.tTail ? 0.18 : 0.54), y: hY + (spec.tTail ? 0.0 : hHalfSpan * 0.08), z: hHalfSpan, chord: hRootChord * 0.36, thick: 0.08, camber: 0.0, twistDeg: 0, cantDeg: 0 }
    ];
    [-1, 1].forEach(side => {
      const hm = new THREE.Mesh(getCachedGeo(`htail_v55_${typeKey}_s${side}`, () => buildWingLoftGeo(hSections, side, 10)), mats.wing);
      hm.castShadow = !isLow;
      tier.add(hm);
    });

    // 4. Hollow Multi-Layer Engines & Turboprops (ZERO see-through, tucked pylons!)
    const engSpans = getEngSpans(typeKey, spec);
    const R = spec.engR;
    const eL = spec.engL * 0.96;
    const hL = eL * 0.5;
    engSpans.forEach((spanFrac, engIdx) => {
      const zAbs = halfSpan * spanFrac;
      const w = sampleWing(wingSections, zAbs);
      [-1, 1].forEach(side => {
        const eng = new THREE.Group();
        let fanGroup = null, revGroup = null;

        if (spec.prop) {
          eng.position.set(w.xLE + 0.55, w.y - R * 0.45, side * zAbs);
          eng.add(new THREE.Mesh(getCachedGeo(`pnac_${typeKey}`, () => buildRevolvedGeo([[R * 0.45, -eL * 0.62], [R * 0.85, -eL * 0.20], [R, eL * 0.25], [R * 0.82, eL * 0.48], [R * 0.42, eL * 0.52]], 18, 0)), engPaintMat));
          const scoop = new THREE.Mesh(getCachedGeo(`pscp_${typeKey}`, () => new THREE.BoxGeometry(eL * 0.36, R * 0.55, R * 0.62)), mats.wheelBay);
          scoop.position.set(eL * 0.22, -R * 0.72, 0); eng.add(scoop);

          fanGroup = new THREE.Group();
          fanGroup.position.x = eL * 0.52;
          const cone = new THREE.Mesh(getCachedGeo(`pcone_${typeKey}`, () => { const g = new THREE.ConeGeometry(R * 0.45, 0.65, 14); g.rotateZ(-Math.PI / 2); return g; }), mats.chrome);
          cone.position.x = 0.28; fanGroup.add(cone);
          for (let b = 0; b < 6; b++) {
            const bh = new THREE.Group(); bh.rotation.x = (b / 6) * Math.PI * 2;
            const bl = new THREE.Mesh(getCachedGeo('pblade_at72', () => new THREE.BoxGeometry(0.04, 1.82, 0.16)), mats.propBlade);
            bl.position.y = 1.02; bl.rotation.y = 0.35;
            const tp = new THREE.Mesh(getCachedGeo('ptip_at72', () => new THREE.BoxGeometry(0.045, 0.18, 0.15)), mats.propTip);
            tp.position.y = 1.88; tp.rotation.y = 0.35;
            bh.add(bl, tp); fanGroup.add(bh);
          }
          eng.add(fanGroup);
        } else {
          const engY = Math.max(R + 0.42, w.y - R * 1.18 - w.chord * w.thick * 0.28);
          const engX = w.xLE + eL * (engIdx === 1 ? 0.36 : 0.28);
          eng.position.set(engX, engY, side * zAbs);

          const eSegs = isHighRes ? 28 : (isLow ? 12 : 18);
          eng.add(new THREE.Mesh(getCachedGeo(`nac_v54_${typeKey}_L${lodTier}`, () => buildRevolvedGeo([
            [R * 0.84, -hL * 0.96], [R * 0.96, -hL * 0.68], [R * 1.04, -hL * 0.25], [R * 1.07, hL * 0.20],
            [R * 1.05, hL * 0.68], [R * 0.98, hL * 0.94], [R * 0.90, hL * 1.02],
            [R * 0.85, hL * 0.98], [R * 0.83, hL * 0.86], [R * 0.84, hL * 0.30], [R * 0.76, -hL * 0.25], [R * 0.72, -hL * 0.96]
          ], eSegs, spec.chinFlat || 0)), engPaintMat));

          if (!isLow) {
            eng.add(new THREE.Mesh(getCachedGeo(`lip_v54_${typeKey}_L${lodTier}`, () => buildRevolvedGeo([
              [R * 0.98, hL * 0.94], [R * 0.93, hL * 1.02], [R * 0.88, hL * 1.03], [R * 0.84, hL * 0.97], [R * 0.83, hL * 0.88]
            ], eSegs, spec.chinFlat || 0)), mats.chrome));

            const liner = new THREE.Mesh(getCachedGeo(`lin_v54_${typeKey}`, () => { const g = new THREE.CylinderGeometry(R * 0.82, R * 0.82, hL * 0.78, 22, 1, true); g.rotateZ(Math.PI / 2); return g; }), mats.acoustic);
            liner.position.x = hL * 0.52; eng.add(liner);

            // Solid dark fan backing bulkhead (ZERO see-through!)
            const fanBack = new THREE.Mesh(getCachedGeo(`fbk_v54_${typeKey}`, () => { const g = new THREE.CircleGeometry(R * 0.83, 20); g.rotateY(Math.PI / 2); return g; }), mats.wheelBay);
            fanBack.position.x = hL * 0.34; eng.add(fanBack);

            const rearCap = new THREE.Mesh(getCachedGeo(`rcp_v54_${typeKey}`, () => { const g = new THREE.CircleGeometry(R * 0.72, 18); g.rotateY(-Math.PI / 2); return g; }), mats.wheelBay);
            rearCap.position.x = -hL * 0.92; eng.add(rearCap);

            revGroup = new THREE.Group();
            revGroup.add(new THREE.Mesh(getCachedGeo(`rev_v55_${typeKey}`, () => buildRevolvedGeo([[R * 0.78, -hL * 1.10], [R * 0.85, -hL * 0.90], [R * 0.84, -hL * 0.78]], 22, 0)), mats.titanium));
            if (spec.chevron && isHighRes) {
              // Seamless flush sawtooth chevron skirts (outer fan cowl + inner core nozzle — B788/B789/B78X/B748!)
              const buildChevronSkirtGeo = (nTeeth, rFront, rValley, rPeak, xFront, xValley, xPeak) => {
                const segs = nTeeth * 2;
                const pos = [], idx = [];
                for (let i = 0; i <= segs; i++) {
                  const a = (i / segs) * Math.PI * 2;
                  const ca = Math.cos(a), sa = Math.sin(a);
                  const isPeak = (i % 2 === 1);
                  pos.push(xFront, ca * rFront, sa * rFront);
                  pos.push(isPeak ? xPeak : xValley, ca * (isPeak ? rPeak : rValley), sa * (isPeak ? rPeak : rValley));
                }
                for (let i = 0; i < segs; i++) {
                  const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
                  idx.push(a, c, b, b, c, d);
                }
                const g = new THREE.BufferGeometry();
                g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
                g.setIndex(idx);
                g.computeVertexNormals();
                return g;
              };
              revGroup.add(new THREE.Mesh(
                getCachedGeo(`chvo_v56_${typeKey}`, () => buildChevronSkirtGeo(16, R * 0.86, R * 0.83, R * 0.79, -hL * 0.84, -hL * 0.98, -hL * 1.16)),
                engChevronMat
              ));
              revGroup.add(new THREE.Mesh(
                getCachedGeo(`chvi_v56_${typeKey}`, () => buildChevronSkirtGeo(12, R * 0.645, R * 0.575, R * 0.515, -hL * 1.08, -hL * 1.24, -hL * 1.40)),
                coreChevronMat
              ));
            }
            eng.add(revGroup);

            const isLongCore = typeKey === 'B763' || typeKey === 'B76F' || typeKey === 'A333' || typeKey === 'B77W' || typeKey === 'B77F';
            const coreEnd = isLongCore ? -hL * 1.46 : -hL * 1.32;
            const plugEnd = isLongCore ? -hL * 1.82 : -hL * 1.62;
            eng.add(new THREE.Mesh(getCachedGeo(`exh_v55_${typeKey}`, () => buildRevolvedGeo([[R * 0.52, coreEnd], [R * 0.65, -hL * 1.06], [R * 0.67, -hL * 0.88]], 18, 0)), mats.exhaust));
            eng.add(new THREE.Mesh(getCachedGeo(`hcr_v55_${typeKey}`, () => buildRevolvedGeo([[0.03, plugEnd], [R * 0.28, plugEnd + hL * 0.24], [R * 0.44, -hL * 1.12]], 14, 0)), mats.heatCore));

            fanGroup = new THREE.Group();
            fanGroup.position.x = hL * 0.48;
            const spin = new THREE.Mesh(getCachedGeo(`spn_v54_${typeKey}`, () => { const g = new THREE.ConeGeometry(R * 0.24, R * 0.60, 16); g.rotateZ(-Math.PI / 2); return g; }), mats.spinner);
            spin.position.x = R * 0.24; fanGroup.add(spin);
            const nBlades = isHighRes ? (spec.bladeCount || 20) : 12;
            const bladeGeo = getCachedGeo(`bld_v54_${typeKey}`, () => new THREE.BoxGeometry(0.05, R * 0.60, R * 0.20));
            for (let b = 0; b < nBlades; b++) {
              const ang = (b / nBlades) * Math.PI * 2;
              const bl = new THREE.Mesh(bladeGeo, mats.blade);
              bl.position.set(0, Math.cos(ang) * R * 0.50, Math.sin(ang) * R * 0.50);
              bl.rotation.x = ang; bl.rotation.y = 0.44;
              fanGroup.add(bl);
            }
            eng.add(fanGroup);
          }

          // Tapered extruded aerodynamic pylon strictly behind wing LE & below upper wing surface!
          const pylonTopY = w.y - w.chord * w.thick * 0.28;
          const pylonBotY = engY + R * 0.64;
          const pylonH = Math.max(0.16, pylonTopY - pylonBotY);
          const pylonFrontWorldX = w.xLE - 0.12;
          const pylonLen = Math.max(0.9, Math.min(eL * 0.52, w.chord * 0.44));
          const pylonCenterLocalX = (pylonFrontWorldX - pylonLen * 0.5) - engX;
          const pylon = new THREE.Mesh(getCachedGeo(`pyl_v55_${typeKey}_${engIdx}_L${lodTier}`, () => {
            const pShape = new THREE.Shape();
            pShape.moveTo(-pylonLen * 0.5, -pylonH * 0.5);
            pShape.lineTo(pylonLen * 0.44, -pylonH * 0.5);
            pShape.lineTo(pylonLen * 0.5, pylonH * 0.5);
            pShape.lineTo(-pylonLen * 0.42, pylonH * 0.5);
            pShape.closePath();
            const g = new THREE.ExtrudeGeometry(pShape, { depth: R * 0.20, bevelEnabled: isHighRes, bevelThickness: R * 0.04, bevelSize: 0.04, bevelSegments: 2 });
            g.translate(0, 0, -R * 0.10);
            return g;
          }), mats.fairing);
          pylon.position.set(pylonCenterLocalX, R * 0.64 + pylonH * 0.5, 0);
          pylon.castShadow = !isLow;
          eng.add(pylon);
        }

        tier.add(eng);
        engineRigs.push({ fanGroup, reverserCowl: revGroup });
      });
    });

    // 5. Articulated Landing Gear Flush at y = 0.000m (LOD 0 & LOD 1)
    if (!isLow) {
      const gearGroup = new THREE.Group();
      const makeTire = (radius, width) => {
        const g = new THREE.Group();
        const tire = new THREE.Mesh(getCachedGeo(`tr_${radius}_${width}`, () => { const geo = new THREE.CylinderGeometry(radius, radius, width, 18); geo.rotateX(Math.PI / 2); return geo; }), mats.rubber);
        tire.castShadow = isHighRes;
        const rim = new THREE.Mesh(getCachedGeo(`rm_${radius}_${width}`, () => { const geo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.02, 12); geo.rotateX(Math.PI / 2); return geo; }), mats.chrome);
        const hub = new THREE.Mesh(getCachedGeo(`hb_${radius}_${width}`, () => { const geo = new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width + 0.06, 10); geo.rotateX(Math.PI / 2); return geo; }), mats.titanium);
        g.add(tire, rim, hub);
        return g;
      };

      // Nose gear
      const ngTopY = fuseY - spec.heightM * 0.42;
      const ngWell = new THREE.Mesh(getCachedGeo(`ngw_${typeKey}`, () => new THREE.BoxGeometry(spec.noseTireR * 6.2, 0.16, spec.noseTireR * 2.8)), mats.wheelBay);
      ngWell.position.set(spec.noseGearX, ngTopY, 0);
      gearGroup.add(ngWell);

      const noseRetractPivot = new THREE.Group();
      noseRetractPivot.position.set(spec.noseGearX, ngTopY, 0);
      const ngAxleY = -ngTopY + spec.noseTireR;
      const strutR = Math.max(0.09, spec.noseTireR * 0.36);

      const noseSteerGroup = new THREE.Group();
      const ngOuter = new THREE.Mesh(getCachedGeo(`ngo_${typeKey}`, () => new THREE.CylinderGeometry(strutR, strutR * 1.1, Math.abs(ngAxleY) * 0.62, 10)), mats.strutWhite);
      ngOuter.position.y = ngAxleY * 0.31;
      const ngPiston = new THREE.Mesh(getCachedGeo(`ngp_${typeKey}`, () => new THREE.CylinderGeometry(strutR * 0.68, strutR * 0.68, Math.abs(ngAxleY) * 0.46, 10)), mats.chrome);
      ngPiston.position.y = ngAxleY * 0.77;
      const ngBrace = new THREE.Mesh(getCachedGeo(`ngb_${typeKey}`, () => new THREE.CylinderGeometry(strutR * 0.38, strutR * 0.38, Math.abs(ngAxleY) * 0.72, 6)), mats.strutWhite);
      ngBrace.position.set(-strutR * 3.0, ngAxleY * 0.32, 0); ngBrace.rotation.z = -0.52;
      const ngAxle = new THREE.Mesh(getCachedGeo(`nga_${typeKey}`, () => { const g = new THREE.CylinderGeometry(strutR * 0.48, strutR * 0.48, spec.noseTireR * 1.9, 8); g.rotateX(Math.PI / 2); return g; }), mats.titanium);
      ngAxle.position.y = ngAxleY;
      const ntL = makeTire(spec.noseTireR, spec.noseTireR * 0.62); ntL.position.set(0, ngAxleY, -spec.noseTireR * 0.70);
      const ntR = makeTire(spec.noseTireR, spec.noseTireR * 0.62); ntR.position.set(0, ngAxleY, spec.noseTireR * 0.70);
      const taxiBulb = new THREE.Mesh(getCachedGeo(`txb_${typeKey}`, () => new THREE.SphereGeometry(strutR * 0.45, 6, 6)), mats.taxiBulb);
      taxiBulb.position.set(strutR * 1.25, ngAxleY * 0.45, 0);
      noseSteerGroup.add(ngOuter, ngPiston, ngBrace, ngAxle, ntL, ntR, taxiBulb);
      if (isHighRes) {
        // Nose scissor torque link (Sketchfab mechanical detail)
        const scGeo = getCachedGeo(`nsc_${typeKey}`, () => new THREE.BoxGeometry(strutR * 2.2, strutR * 0.45, strutR * 0.42));
        const ngSc1 = new THREE.Mesh(scGeo, mats.strutWhite);
        ngSc1.position.set(-strutR * 1.15, ngAxleY * 0.62, 0); ngSc1.rotation.z = 0.55;
        const ngSc2 = new THREE.Mesh(scGeo, mats.strutWhite);
        ngSc2.position.set(-strutR * 1.15, ngAxleY * 0.78, 0); ngSc2.rotation.z = -0.55;
        noseSteerGroup.add(ngSc1, ngSc2);
      }
      noseRetractPivot.add(noseSteerGroup);
      gearGroup.add(noseRetractPivot);

      const noseDoors = [];
      [-1, 1].forEach(s => {
        const dp = new THREE.Group();
        dp.position.set(spec.noseGearX, ngTopY, s * spec.noseTireR * 1.35);
        const door = new THREE.Mesh(getCachedGeo(`ngd_${typeKey}`, () => new THREE.BoxGeometry(spec.noseTireR * 5.5, 0.06, spec.noseTireR * 1.3)), bellyDoorMat);
        door.position.y = -spec.noseTireR * 0.62;
        door.rotation.x = s * 1.48;
        dp.add(door); gearGroup.add(dp);
        noseDoors.push({ pivot: dp, side: s });
      });

      const mainRetracts = [], bogies = [];
      const addMainStrut = (mx, mz, side, bogieType) => {
        const isBodyGear = mz < rootZ;
        const topY = (spec.highWing || isBodyGear)
          ? (fuseY - spec.heightM * (spec.highWing ? 0.22 : 0.42))
          : (sampleWing(wingSections, mz).y - 0.10);

        if (spec.highWing) {
          const spn = new THREE.Mesh(getCachedGeo(`spn_at_${typeKey}`, () => new THREE.SphereGeometry(0.62, 12, 8)), fuseMat);
          spn.scale.set(4.2, 0.92, 1.05);
          spn.position.set(mx, fuseY - spec.heightM * 0.28, side * (spec.widthM * 0.46));
          gearGroup.add(spn);
        } else if (typeKey === 'B738') {
          // Signature B737-800 doorless circular belly wheel wells
          const cWell = new THREE.Mesh(getCachedGeo(`cw_b738`, () => new THREE.CylinderGeometry(spec.tireR * 1.38, spec.tireR * 1.38, 0.22, 18)), mats.wheelBay);
          cWell.position.set(mx, fuseY - spec.heightM * 0.44, side * (mz * 0.42));
          gearGroup.add(cWell);
        } else {
          const mw = new THREE.Mesh(getCachedGeo(`mgw_v56_${typeKey}`, () => new THREE.BoxGeometry(spec.tireR * 3.8, 0.10, spec.tireR * 2.4)), mats.wheelBay);
          mw.position.set(mx, topY + 0.06, side * mz);
          gearGroup.add(mw);
          if (isHighRes) {
            // Open inboard main gear bay door (solid belly paint — zero window/stripe artifacts)
            const mDoor = new THREE.Mesh(getCachedGeo(`mgd_v55_${typeKey}`, () => new THREE.BoxGeometry(spec.tireR * 3.8, spec.tireR * 1.55, 0.08)), bellyDoorMat);
            mDoor.position.set(mx, fuseY - spec.heightM * 0.46 - spec.tireR * 0.55, side * (spec.widthM * 0.26));
            mDoor.rotation.x = side * 0.12;
            gearGroup.add(mDoor);
          }
        }

        const mrp = new THREE.Group();
        mrp.position.set(mx, topY, side * mz);
        const axleY = -topY + spec.tireR;
        const mStrutR = Math.max(0.11, spec.tireR * 0.34);

        const strut = new THREE.Mesh(getCachedGeo(`ms_${typeKey}_${isBodyGear ? 'b' : 'w'}`, () => new THREE.CylinderGeometry(mStrutR, mStrutR * 1.1, Math.abs(axleY) * 0.65, 10)), mats.strutWhite);
        strut.position.y = axleY * 0.33; strut.castShadow = isHighRes;
        const piston = new THREE.Mesh(getCachedGeo(`mp_${typeKey}_${isBodyGear ? 'b' : 'w'}`, () => new THREE.CylinderGeometry(mStrutR * 0.72, mStrutR * 0.72, Math.abs(axleY) * 0.45, 10)), mats.chrome);
        piston.position.y = axleY * 0.78;
        const brace = new THREE.Mesh(getCachedGeo(`mb_${typeKey}_${isBodyGear ? 'b' : 'w'}`, () => new THREE.CylinderGeometry(mStrutR * 0.36, mStrutR * 0.36, Math.abs(axleY) * 0.85, 6)), mats.strutWhite);
        brace.position.set(0, axleY * 0.34, -side * Math.min(1.4, mz * 0.28));
        brace.rotation.x = side * 0.78;
        mrp.add(strut, piston, brace);
        if (isHighRes) {
          // Main scissor torque link
          const mscGeo = getCachedGeo(`msc_${typeKey}`, () => new THREE.BoxGeometry(mStrutR * 2.1, mStrutR * 0.45, mStrutR * 0.45));
          const mSc1 = new THREE.Mesh(mscGeo, mats.strutWhite);
          mSc1.position.set(-mStrutR * 1.25, axleY * 0.58, 0); mSc1.rotation.z = 0.52;
          const mSc2 = new THREE.Mesh(mscGeo, mats.strutWhite);
          mSc2.position.set(-mStrutR * 1.25, axleY * 0.74, 0); mSc2.rotation.z = -0.52;
          mrp.add(mSc1, mSc2);
        }

        const bogiePivot = new THREE.Group();
        bogiePivot.position.y = axleY;
        const tW = spec.tireR * 0.64;
        const axleXs = bogieType === 'hex' ? [-spec.tireR * 2.55, 0, spec.tireR * 2.55]
          : (bogieType === 'twin' ? [0] : [-spec.tireR * 1.38, spec.tireR * 1.38]);
        if (axleXs.length > 1) {
          const beamLen = (axleXs[axleXs.length - 1] - axleXs[0]) + spec.tireR * 0.7;
          bogiePivot.add(new THREE.Mesh(getCachedGeo(`bm_${typeKey}_${bogieType}`, () => new THREE.BoxGeometry(beamLen, spec.tireR * 0.30, spec.tireR * 0.46)), mats.strutWhite));
        }
        axleXs.forEach(ax => {
          const axle = new THREE.Mesh(getCachedGeo(`ax_${typeKey}`, () => { const g = new THREE.CylinderGeometry(mStrutR * 0.45, mStrutR * 0.45, spec.tireR * 2.35, 8); g.rotateX(Math.PI / 2); return g; }), mats.titanium);
          axle.position.x = ax;
          const w1 = makeTire(spec.tireR, tW); w1.position.set(ax, 0, -spec.tireR * 0.85);
          const w2 = makeTire(spec.tireR, tW); w2.position.set(ax, 0, spec.tireR * 0.85);
          bogiePivot.add(axle, w1, w2);
        });
        mrp.add(bogiePivot);
        gearGroup.add(mrp);
        mainRetracts.push({ pivot: mrp, side });
        bogies.push(bogiePivot);
      };

      [-1, 1].forEach(side => {
        if (typeKey === 'B748' || typeKey === 'A388') {
          addMainStrut(spec.mainGearX, spec.mainGearZ, side, 'quad');
          addMainStrut(spec.mainGearX - 4.4, spec.mainGearZ * 0.42, side, 'quad');
        } else {
          addMainStrut(spec.mainGearX, spec.mainGearZ, side, spec.bogie);
        }
      });

      tier.add(gearGroup);
      gearRig = { gearGroup, noseRetractPivot, noseSteerGroup, noseDoors, mainRetracts, bogies };
    }

    return { tier, flaps, spoilers, engineRigs, gearRig, vTail };
  }

  // =========================================================================
  // PUBLIC FACTORY: createAircraftModel(acType, callsign, renderer)
  // =========================================================================
  function createAircraftModel(acType, callsign, renderer) {
    const specsMap = (window.VVTS.AIRCRAFT_SPECS && window.VVTS.AIRCRAFT_SPECS.AIRCRAFT_SPECS) || {};
    const typeKey = specsMap[acType] ? acType : 'A321';
    const spec = Object.assign({}, specsMap[typeKey], { _typeKey: typeKey });
    const livApi = window.VVTS.AIRCRAFT_LIVERIES;
    const liv = livApi && livApi.getLivery ? livApi.getLivery(callsign) : { name: 'AIRLINE', body: '#F8FAFC', tail: '#1E293B', accent: '#0284C7', eng: '#334155', flag: 'VN', reg: 'VV-001', logo: 'stripe' };

    const mats = getSharedMats(renderer);
    const gearClearH = GEAR_CLEAR_H[typeKey] !== undefined ? GEAR_CLEAR_H[typeKey] : Math.max(1.5, spec.gearH * 0.78);
    const fuseY = gearClearH + spec.heightM * 0.49;

    const fuseTex = getFuselagePbrTextures(typeKey, spec, liv, renderer);
    const tailTex = getTailPbrTexture(liv, renderer);

    const fuseMat = getCachedMat(`fmat_v55_${typeKey}_${liv.name}_${liv.body}`, () => {
      const m = new THREE.MeshPhysicalMaterial({
        map: fuseTex.map, bumpMap: fuseTex.bumpMap, bumpScale: 0.035,
        roughnessMap: fuseTex.roughnessMap,
        emissiveMap: fuseTex.emissiveMap, emissive: new THREE.Color(0xffd27a),
        emissiveIntensity: currentTod === 'night' ? 1.05 : (currentTod === 'sunset' ? 0.45 : 0.0),
        roughness: 0.32, metalness: 0.08,
        clearcoat: 0.68, clearcoatRoughness: 0.16, reflectivity: 0.9
      });
      cabinEmissiveMats.add(m);
      return m;
    });

    const tailMat = getCachedMat(`tmat_v55_${liv.name}_${liv.tail}_${liv.logo}`, () => {
      const m = new THREE.MeshPhysicalMaterial({
        map: tailTex, emissiveMap: tailTex, emissive: new THREE.Color(0xffffff),
        emissiveIntensity: currentTod === 'night' ? 0.30 : (currentTod === 'sunset' ? 0.14 : 0.0),
        roughness: 0.28, metalness: 0.08, clearcoat: 0.65, clearcoatRoughness: 0.18
      });
      tailEmissiveMats.add(m);
      return m;
    });

    const engPaintMat = getCachedMat(`emat_v54_${liv.eng || liv.tail}`, () =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(liv.eng || liv.tail || '#334155'),
        roughness: 0.24, metalness: 0.10, clearcoat: 0.78, clearcoatRoughness: 0.14
      })
    );
    const engChevronMat = getCachedMat(`ecmat_v56_${liv.eng || liv.tail}`, () =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(liv.eng || liv.tail || '#334155'),
        roughness: 0.24, metalness: 0.10, clearcoat: 0.78, clearcoatRoughness: 0.14, side: THREE.DoubleSide
      })
    );
    const coreChevronMat = getCachedMat('ccmat_v56', () =>
      new THREE.MeshStandardMaterial({ color: 0x4b5362, metalness: 0.88, roughness: 0.32, side: THREE.DoubleSide })
    );
    const bellyDoorMat = getCachedMat(`bdmat_v56_${liv.belly || liv.body}`, () =>
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(liv.belly || liv.body || '#dce3ea'),
        roughness: 0.32, metalness: 0.08, clearcoat: 0.65, clearcoatRoughness: 0.18
      })
    );

    const wingData = buildWingSectionsForSpec(spec, fuseY);
    const wingTipEnd = wingData.wingSections[wingData.wingSections.length - 1];

    // Hierarchy: root -> pitchPivot (at mainGearX*M2W) -> airframeOffset -> LOD + lights
    const root = new THREE.Group();
    root.name = `aircraft_${callsign}_${typeKey}`;

    const pitchPivot = new THREE.Group();
    pitchPivot.position.x = spec.mainGearX * M2W;
    root.add(pitchPivot);

    const airframeOffset = new THREE.Group();
    airframeOffset.position.x = -spec.mainGearX * M2W;
    airframeOffset.scale.setScalar(M2W);
    pitchPivot.add(airframeOffset);

    const lod = new THREE.LOD();
    const lod0 = buildTierRig(typeKey, spec, fuseY, wingData, mats, fuseMat, tailMat, engPaintMat, engChevronMat, coreChevronMat, bellyDoorMat, 0);
    const lod1 = buildTierRig(typeKey, spec, fuseY, wingData, mats, fuseMat, tailMat, engPaintMat, engChevronMat, coreChevronMat, bellyDoorMat, 1);
    const lod2 = buildTierRig(typeKey, spec, fuseY, wingData, mats, fuseMat, tailMat, engPaintMat, engChevronMat, coreChevronMat, bellyDoorMat, 2);
    lod.addLevel(lod0.tier, 0);
    lod.addLevel(lod1.tier, 180);
    lod.addLevel(lod2.tier, 900);
    airframeOffset.add(lod);

    // Exterior Aviation Lights (Proportional sprites + crisp nav colors at TWR distance!)
    const lightsGroup = new THREE.Group();
    const glowTex = getGlowTex();
    const makeLight = (hex, size) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: hex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false
      }));
      sp.scale.set(size, size, 1);
      return sp;
    };
    const lScale = Math.max(0.45, spec.span / 58);
    const navX = wingTipEnd.xLE - wingTipEnd.chord * 0.3;
    const navY = wingTipEnd.y;
    const navZ = wingTipEnd.z;

    const navPort = makeLight(0xff2222, 3.0 * lScale); navPort.position.set(navX, navY, -navZ);
    const navStb  = makeLight(0x22ff66, 3.0 * lScale); navStb.position.set(navX, navY, navZ);
    const apuR = Math.max(0.11, spec.widthM * 0.035);
    const apuY = fuseY + spec.heightM * (spec.highWing ? 0.30 : 0.39);
    const navTail = makeLight(0xffffff, 2.3 * lScale); navTail.position.set(-spec.len * 0.5 - apuR * 2.2, apuY + apuR * 0.2, 0);
    const strobeL = makeLight(0xffffff, 4.4 * lScale); strobeL.position.copy(navPort.position);
    const strobeR = makeLight(0xffffff, 4.4 * lScale); strobeR.position.copy(navStb.position);
    const beaconTop = makeLight(0xff1a1a, 3.4 * lScale); beaconTop.position.set(spec.len * 0.06, fuseY + spec.heightM * 0.56 + (spec.hump ? spec.heightM * 0.22 : 0), 0);
    const beaconBot = makeLight(0xff1a1a, 3.4 * lScale); beaconBot.position.set(-spec.len * 0.03, fuseY - spec.heightM * 0.56, 0);
    lightsGroup.add(navPort, navStb, navTail, strobeL, strobeR, beaconTop, beaconBot);

    const coneMat = getCachedMat('vol_cone_mat', () => new THREE.MeshBasicMaterial({
      map: getConeTex(), color: 0xfef9c3, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    }));
    const taxiCone = new THREE.Mesh(getCachedGeo('taxi_cone_m', () => { const g = new THREE.ConeGeometry(4.4, 28, 10, 1, true); g.rotateZ(Math.PI / 2); return g; }), coneMat);
    taxiCone.position.set(spec.noseGearX + 14.5, gearClearH * 0.55, 0);
    lightsGroup.add(taxiCone);

    const landingCones = new THREE.Group();
    [-1, 1].forEach(side => {
      const lc = new THREE.Mesh(getCachedGeo('land_cone_m', () => { const g = new THREE.ConeGeometry(8.0, 46, 12, 1, true); g.rotateZ(Math.PI / 2); return g; }), coneMat);
      lc.position.set(spec.len * spec.wingPos + 25, wingData.wingY0 - 0.6, side * spec.widthM * 0.72);
      landingCones.add(lc);
    });
    lightsGroup.add(landingCones);
    airframeOffset.add(lightsGroup);

    const anim = {
      gearDeploy: 1.0, flapDeploy: 0.0, spoilerDeploy: 0.0,
      reverserDeploy: 0.0, noseSteer: 0.0, bogieTilt: 0.0, brakeHeat: 0.0
    };
    const rigs = [lod0, lod1];

    const entryRef = {
      group: root,
      pitchPivot,
      airframeOffset,
      lod,
      lodTiers: [lod0, lod1, lod2],
      spec,
      liv,
      anim,
      fuseCenterYW: fuseY * M2W,
      mainGearXW: spec.mainGearX * M2W,
      spanW: spec.span * M2W,
      lenW: spec.len * M2W,
      gear: lod0.gearRig ? lod0.gearRig.gearGroup : new THREE.Group(),
      beacon: beaconTop,
      beaconBot,
      strobeL,
      strobeR,
      cone: landingCones,
      taxiCone,
      rigs,
      fans: lod0.engineRigs.map(e => e.fanGroup).filter(Boolean),
      glbInstance: null,
      glbHolder: null,
      _prevSpeedKt: 0,
      phaseOffset: Math.floor(Math.random() * 1100),
      smoothPitch: 0,
      smoothRoll: 0,
      smoothYaw: 0,
      updateLod
    };

    function updateLod(camera, forceLod0) {
      if (entryRef.glbHolder) {
        if (forceLod0) {
          entryRef.glbHolder.visible = true;
          lod2.tier.visible = false;
          if (entryRef.glbInstance && entryRef.glbInstance.detailGroup) {
            entryRef.glbInstance.detailGroup.visible = true;
          }
          return 0;
        }
        if (camera && lod.update) lod.update(camera);
        if (entryRef.glbInstance && entryRef.glbInstance.detailGroup && camera) {
          root.getWorldPosition(_tmpWorldPos);
          entryRef.glbInstance.detailGroup.visible = camera.position.distanceTo(_tmpWorldPos) < 240;
        }
        return lod.getCurrentLevel ? lod.getCurrentLevel() : 0;
      }
      if (forceLod0) {
        lod0.tier.visible = true; lod1.tier.visible = false; lod2.tier.visible = false;
        return 0;
      }
      if (camera && lod.update) lod.update(camera);
      return lod.getCurrentLevel ? lod.getCurrentLevel() : 0;
    }

    // Upgrade synchronously-created placeholder to real Flightradar24 glTF 2.0 + 69-airline livery!
    if (window.VVTS.GLB_ENGINE && window.VVTS.GLB_ENGINE.instantiateFlightGlb && window.THREE && window.THREE.GLTFLoader) {
      window.VVTS.GLB_ENGINE.instantiateFlightGlb(typeKey, spec, liv, mats, renderer)
        .then(glbInstance => {
          const glbHolder = new THREE.Group();
          glbHolder.name = `glbHolder_${typeKey}`;
          glbHolder.add(glbInstance.extRoot);
          // Swap LOD 0..900m to real FR24 GLB, keep fast distant silhouette for > 900m
          lod.remove(lod0.tier);
          lod.remove(lod1.tier);
          lod.remove(lod2.tier);
          lod.levels.length = 0;
          lod.addLevel(glbHolder, 0);
          lod.addLevel(lod2.tier, 900);
          entryRef.glbInstance = glbInstance;
          entryRef.glbHolder = glbHolder;
          entryRef.gear = glbInstance.gearRig.group;
          entryRef.fans = glbInstance.fanPivots.map(fp => fp.pivot);
        })
        .catch(err => {
          if (window.console && console.warn) {
            console.warn(`[VVTS GLB fallback -> procedural] ${typeKey} ${callsign}:`, err && err.message);
          }
        });
    }

    return entryRef;
  }

  // =========================================================================
  // MECHANICAL ANIMATION DRIVER (called every frame by renderer-3d.js)
  // Full 7-situation real airport state machine: Flaps, Spoilers, Reversers,
  // Carbon Disc Brakes & Thermal Glow, Nose Steering, Bogie Tilt, Gear & Fans!
  // =========================================================================
  function updateAircraftAnimation(entry, flight, dt, nowMs, timeOfDay, yawRate) {
    if (!entry || !entry.anim || !entry.spec) return;
    const spec = entry.spec;
    const a = entry.anim;
    const step = Math.min(0.08, Math.max(0.001, dt || 0.016));
    const k = Math.min(1, Math.max(0.05, step * 4.5));
    const st = flight.state || 'PARKED';
    const altFt = flight.altFt || 0;
    const spd = flight.speedKt || 0;
    const prevSpd = entry._prevSpeedKt !== undefined ? entry._prevSpeedKt : spd;
    const decelKtPerSec = (prevSpd - spd) / step;
    entry._prevSpeedKt = spd;

    // 1. Gear retract/extend + airborne bogie tilt + taxi nose-wheel steering
    const targetGear = (st === 'AIRBORNE' || st === 'GOAROUND') && altFt > 90 ? 0.0 : 1.0;
    const maxTiltRad = ((spec.bogieTiltDeg || 0) * Math.PI) / 180;
    const targetBogieTilt = (altFt > 5 && a.gearDeploy > 0.2 && spec.bogie !== 'twin') ? maxTiltRad : 0.0;
    const isGroundMoving = (st === 'TAXI_OUT' || st === 'TAXI_IN' || st === 'LINEUP' || st === 'CROSSING' || st === 'PUSHBACK');
    const targetSteer = isGroundMoving ? Math.max(-0.62, Math.min(0.62, (yawRate || 0) * 1.35)) : 0.0;

    // 2. Real 7-situation Flaps / Ground Spoilers / Thrust Reversers / Carbon Brakes
    let targetFlap = 0.0;
    let targetSpoiler = 0.0;
    let targetReverser = 0.0;
    let revThrust = false;
    let targetBrakeHeat = 0.0;
    let heatRate = 0.08;

    if (st === 'LANDING_ROLL') {
      // Touchdown rollout: FULL landing flaps, Ground Spoilers POP UP, Rev OPEN, Autobrake glowing HOT!
      targetFlap = 1.0;
      targetSpoiler = spd > 32 ? 1.0 : 0.0;
      targetReverser = spd > 58 ? 1.0 : 0.0;
      revThrust = spd > 58;
      targetBrakeHeat = spd > 38 ? 0.96 : 0.65;
      heatRate = spd > 38 ? 0.55 : 0.06;
    } else if (st === 'APPROACH') {
      // Final approach: landing flaps FULL (37°); slight flight spoiler speedbrake if fast above 152 kt
      targetFlap = 1.0;
      targetSpoiler = spd > 152 ? 0.20 : 0.0;
      targetBrakeHeat = 0.0;
      heatRate = 0.25;
    } else if (st === 'TAXI_OUT' || st === 'LINEUP' || st === 'TAKEOFF' || st === 'HOLD_RWY') {
      // Departure config: takeoff flaps ~15° (0.42), spoilers stowed, mild taxi braking warmth
      targetFlap = 0.42;
      targetSpoiler = 0.0;
      targetBrakeHeat = (st === 'HOLD_RWY' || decelKtPerSec > 3.5) ? 0.14 : 0.04;
      heatRate = 0.12;
    } else if (st === 'TAXI_IN') {
      // Vacating runway: spoilers stowed, reversers closed, flaps retracting, carbon brakes cool slowly (~30s)
      targetFlap = 0.0;
      targetSpoiler = 0.0;
      targetBrakeHeat = decelKtPerSec > 3.5 ? Math.max(a.brakeHeat, 0.28) : 0.0;
      heatRate = 0.038;
    } else if (st === 'AIRBORNE' || st === 'GOAROUND') {
      // Climbout / missed approach: retract flaps cleanly above 350 ft; brakes cool fast in airflow
      targetFlap = altFt < 350 ? 0.42 : 0.0;
      targetSpoiler = 0.0;
      targetBrakeHeat = 0.0;
      heatRate = 0.30;
    } else {
      // PARKED / CLR_WAIT / ARRIVED / PUSHBACK / PUSHED / HOLD_CROSS
      targetFlap = 0.0;
      targetSpoiler = 0.0;
      targetBrakeHeat = 0.0;
      heatRate = 0.05;
    }

    a.gearDeploy += (targetGear - a.gearDeploy) * Math.min(1, step * 2.4);
    a.flapDeploy += (targetFlap - a.flapDeploy) * k * 0.65;
    a.spoilerDeploy += (targetSpoiler - a.spoilerDeploy) * k * 1.65;
    a.reverserDeploy += (targetReverser - a.reverserDeploy) * k * 1.55;
    a.noseSteer += (targetSteer - a.noseSteer) * k * 1.6;
    a.bogieTilt = (a.bogieTilt || 0) + (targetBogieTilt - (a.bogieTilt || 0)) * k * 1.2;
    a.brakeHeat = (a.brakeHeat || 0) + (targetBrakeHeat - (a.brakeHeat || 0)) * Math.min(1, step * heatRate);

    const onGround = altFt < 5 && a.gearDeploy > 0.7;
    const wheelSpin = onGround ? ((spd * 0.514 * 0.55) / Math.max(0.35, spec.tireR)) * step : 0.0;

    const fanOmega = (st === 'CLR_WAIT' || st === 'PARKED' || st === 'ARRIVED') ? 0.0
                   : (st === 'PUSHBACK' || st === 'PUSHED' ? 2.6
                   : (st === 'TAXI_OUT' || st === 'TAXI_IN' || st === 'HOLD_RWY' || st === 'HOLD_CROSS' ? 6.5
                   : (st === 'LANDING_ROLL' && revThrust ? (spec.prop ? 20 : 17)
                   : (st === 'TAKEOFF' || st === 'APPROACH' || st === 'GOAROUND' || st === 'AIRBORNE' ? (spec.prop ? 24 : 18) : 4.5))));

    // Drive real FR24 GLB instance (native internal fans + raycast gear/brakes/flaps/spoilers/reversers)
    if (entry.glbInstance && window.VVTS.GLB_ENGINE && window.VVTS.GLB_ENGINE.updateAeroAndGearState) {
      window.VVTS.GLB_ENGINE.updateAeroAndGearState(entry.glbInstance.gearRig, entry.glbInstance.aeroRig, {
        gearDeploy: a.gearDeploy,
        noseSteer: a.noseSteer,
        bogieTilt: a.bogieTilt,
        flapDeploy: a.flapDeploy,
        spoilerDeploy: a.spoilerDeploy,
        revDeploy: a.reverserDeploy,
        revThrust,
        brakeHeat: a.brakeHeat,
        wheelSpin,
        liftY: 0
      });
      if (fanOmega > 0 && entry.glbInstance.fanPivots.length) {
        entry.glbInstance.fanPivots.forEach(fp => {
          fp.pivot.rotation.x += fanOmega * step * (fp.side > 0 ? 1 : -1);
        });
      }
    } else {
      // Procedural placeholder rig fallback while GLB loads
      const doorOpen = Math.sin(a.gearDeploy * Math.PI);
      const gearAngle = (1.0 - a.gearDeploy) * 1.52;
      const revSlide = -a.reverserDeploy * spec.engL * 0.10;
      entry.rigs.forEach(rig => {
        if (rig.gearRig) {
          rig.gearRig.gearGroup.visible = a.gearDeploy > 0.04;
          rig.gearRig.noseRetractPivot.rotation.z = -gearAngle;
          rig.gearRig.noseSteerGroup.rotation.y = a.noseSteer;
          rig.gearRig.noseDoors.forEach(d => { d.pivot.rotation.x = d.side * (0.2 + doorOpen * 1.15); });
          rig.gearRig.mainRetracts.forEach(mr => { mr.pivot.rotation.x = mr.side * gearAngle; });
          if (rig.gearRig.bogies) {
            rig.gearRig.bogies.forEach(bg => { bg.rotation.z = a.bogieTilt; });
          }
        }
        rig.flaps.forEach(f => {
          f.sweepGroup.visible = a.flapDeploy > 0.02;
          f.hingeGroup.position.set(-a.flapDeploy * f.fChord * 0.42, -a.flapDeploy * f.fChord * 0.16, 0);
          f.hingeGroup.rotation.z = a.flapDeploy * 0.50;
        });
        rig.spoilers.forEach(s => {
          s.sweepGroup.visible = a.spoilerDeploy > 0.02;
          s.hingeGroup.rotation.z = -a.spoilerDeploy * 0.78;
        });
        rig.engineRigs.forEach((er, idx) => {
          if (er.fanGroup && fanOmega > 0) er.fanGroup.rotation.x += fanOmega * step * (idx % 2 === 0 ? 1 : -1);
          if (er.reverserCowl) er.reverserCowl.position.x = revSlide;
        });
      });
    }

    // Exterior lighting
    const phase = entry.phaseOffset || 0;
    const bOn = ((nowMs + phase) % 1100) < 150;
    entry.beacon.visible = bOn && st !== 'CLR_WAIT' && st !== 'ARRIVED';
    if (entry.beaconBot) entry.beaconBot.visible = bOn && st !== 'CLR_WAIT' && st !== 'ARRIVED';
    const sPhase = (nowMs + phase) % 1500;
    const sOn = (sPhase < 65) || (sPhase > 140 && sPhase < 205);
    const strobeActive = st === 'LINEUP' || st === 'TAKEOFF' || st === 'AIRBORNE' || st === 'APPROACH' || st === 'LANDING_ROLL' || st === 'GOAROUND';
    entry.strobeL.visible = sOn && strobeActive;
    entry.strobeR.visible = sOn && strobeActive;
    const isNightish = timeOfDay !== 'day';
    if (entry.taxiCone) {
      entry.taxiCone.visible = isGroundMoving && a.gearDeploy > 0.8 && (isNightish || st === 'CROSSING');
      entry.taxiCone.rotation.y = a.noseSteer * 0.65;
    }
    entry.cone.visible = (st === 'APPROACH' || st === 'TAKEOFF' || st === 'LINEUP' || st === 'LANDING_ROLL') && (isNightish || st === 'APPROACH');
  }

  function loadExternalGLB(url, options) {
    options = options || {};
    if (externalGlbCache.has(url)) return externalGlbCache.get(url);
    const p = new Promise((resolve, reject) => {
      if (!window.THREE || !window.THREE.GLTFLoader) {
        reject(new Error('THREE.GLTFLoader is not loaded.'));
        return;
      }
      const loader = new THREE.GLTFLoader();
      loader.load(url, (gltf) => {
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        root.position.y -= box.min.y;
        if (options.rotateY) root.rotation.y = options.rotateY;
        if (options.scale) root.scale.setScalar(options.scale);
        resolve(root);
      }, undefined, reject);
    });
    externalGlbCache.set(url, p);
    return p;
  }

  window.VVTS.AIRCRAFT3D = {
    createAircraftModel,
    updateAircraftAnimation,
    setTimeOfDay,
    loadExternalGLB,
    SPECS: window.VVTS.AIRCRAFT_SPECS.AIRCRAFT_SPECS,
    LIVERIES: window.VVTS.AIRCRAFT_LIVERIES.LIVERIES,
    _caches: { geoCache, matCache, texCache, externalGlbCache }
  };
})();
