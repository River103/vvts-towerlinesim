/* ============================================================================
   VVTS TowerLineSim — Parametric 3D Lofting & Mechanical Geometry Utilities
   Multi-station fuselage lofting • Cambered NACA airfoil wings/fins/winglets
   Double-walled hollow turbofan nacelles • Fan blades • Wheels & rims
   Local coordinate convention: +X = Nose, +Y = Up, +Z = Starboard (Right)
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  function clampMin(v, minV) {
    return v < minV ? minV : v;
  }

  function signedPow(val, exp) {
    if (val === 0) return 0;
    return (val < 0 ? -1 : 1) * Math.pow(Math.abs(val), exp);
  }

  /**
   * Ensure a closed lofted triangle buffer has outward-facing normals relative
   * to a given normal check or signed volume.
   */
  function copyUvToUv2(geo) {
    if (geo.attributes.uv && !geo.attributes.uv2) {
      geo.setAttribute('uv2', geo.attributes.uv);
    }
    return geo;
  }

  /**
   * Build a multi-station lofted fuselage BufferGeometry with two separate UV shells
   * (Starboard +Z top band v∈[0.5,1.0], Port -Z bottom band v∈[0.0,0.5]) so airline
   * titles, flags, and registrations read strictly left-to-right & upright on both sides.
   *
   * Each station: {
   *   x, yCenter, rx, ryTop, ryBot,
   *   sideExp, topExp, botExp,
   *   bubblePinch, cockpitFlat, humpH, humpW,
   *   fairingOut, fairingDrop, u
   * }
   */
  function buildLoftedMesh(stations, radialSegments, opts) {
    opts = opts || {};
    const numSt = stations.length;
    const halfSegs = Math.max(4, Math.floor((radialSegments || 24) / 2));
    const ringPts = halfSegs + 1;

    const minX = stations[0].x;
    const maxX = stations[numSt - 1].x;
    const lenX = Math.max(0.001, maxX - minX);

    const positions = [];
    const uvs = [];
    const indices = [];

    function evalPoint(st, theta) {
      const s = Math.sin(theta);
      const c = Math.cos(theta);
      const rx = clampMin(st.rx, 0.01);
      const ryTop = clampMin(st.ryTop !== undefined ? st.ryTop : st.rx, 0.01);
      const ryBot = clampMin(st.ryBot !== undefined ? st.ryBot : st.rx, 0.01);
      const ry = c >= 0 ? ryTop : ryBot;

      const sideExp = st.sideExp || 2.0;
      const vertExp = c >= 0 ? (st.topExp || 2.0) : (st.botExp || 2.0);

      let z = signedPow(s, 2.0 / sideExp) * rx;
      let y = signedPow(c, 2.0 / vertExp) * ry;

      // Airbus subtle double-bubble crease near cabin floor line
      if (st.bubblePinch) {
        const w = Math.exp(-Math.pow((c + 0.18) / 0.22, 2));
        z *= (1.0 - st.bubblePinch * w);
      }
      // Subtle cockpit brow flattening above windshield line
      if (st.cockpitFlat && c > 0.28) {
        const fw = Math.pow((c - 0.28) / 0.72, 1.45);
        y *= (1.0 - st.cockpitFlat * fw);
      }
      // Upper-deck hump for B748 / double-deck bulge
      if (st.humpH && c > 0.08) {
        const hw = Math.exp(-Math.pow(s / (st.humpW || 0.72), 4));
        const vw = Math.pow((c - 0.08) / 0.92, 0.72);
        y += st.humpH * vw * hw;
      }
      // Wing-body fairing bulge underneath wing root
      if (st.fairingOut && c < 0.08) {
        const fw = Math.exp(-Math.pow((c + 0.48) / 0.42, 2));
        z += (s < 0 ? -1 : 1) * st.fairingOut * fw * Math.abs(s);
      }
      if (st.fairingDrop && c < -0.10) {
        const dw = Math.exp(-Math.pow((c + 0.78) / 0.36, 2));
        y -= st.fairingDrop * dw;
      }

      return [st.x, (st.yCenter || 0) + y, z];
    }

    // Build Starboard shell (shell=0: theta 0..PI) & Port shell (shell=1: theta PI..2*PI)
    const shellOffsets = [0, numSt * ringPts];
    for (let shell = 0; shell < 2; shell++) {
      const startTheta = shell === 0 ? 0 : Math.PI;
      for (let i = 0; i < numSt; i++) {
        const st = stations[i];
        const uNorm = st.u !== undefined ? st.u : (st.x - minX) / lenX;
        for (let j = 0; j < ringPts; j++) {
          const frac = j / halfSegs;
          const theta = startTheta + frac * Math.PI;
          const pt = evalPoint(st, theta);
          positions.push(pt[0], pt[1], pt[2]);

          // Dual non-mirrored UV bands (CanvasTexture flipY = true):
          // Starboard (+Z, shell 0): looking from +Z, tail (-X) is LEFT, nose (+X) is RIGHT
          //   u: 0 (tail) -> 1 (nose), v: 1.0 (crown) -> 0.5 (keel)
          // Port (-Z, shell 1): looking from -Z, nose (+X) is LEFT, tail (-X) is RIGHT
          //   u: 0 (nose) -> 1 (tail), v: 0.0 (keel) -> 0.5 (crown)
          if (shell === 0) {
            uvs.push(uNorm, 1.0 - frac * 0.5);
          } else {
            uvs.push(1.0 - uNorm, frac * 0.5);
          }
        }
      }

      const base = shellOffsets[shell];
      for (let i = 0; i < numSt - 1; i++) {
        for (let j = 0; j < halfSegs; j++) {
          const a = base + i * ringPts + j;
          const b = base + (i + 1) * ringPts + j;
          const c = base + (i + 1) * ringPts + (j + 1);
          const d = base + i * ringPts + (j + 1);
          indices.push(a, d, b);
          indices.push(d, c, b);
        }
      }
    }

    // Close tail cap (i = 0) & nose cap (i = numSt - 1)
    if (opts.capEnds !== false) {
      const tailCenterIdx = positions.length / 3;
      const st0 = stations[0];
      positions.push(st0.x - 0.02, st0.yCenter || 0, 0);
      uvs.push(0.0, 0.75);
      for (let shell = 0; shell < 2; shell++) {
        const base = shellOffsets[shell];
        for (let j = 0; j < halfSegs; j++) {
          indices.push(tailCenterIdx, base + j, base + j + 1);
        }
      }

      const noseCenterIdx = positions.length / 3;
      const stN = stations[numSt - 1];
      positions.push(stN.x + 0.02, stN.yCenter || 0, 0);
      uvs.push(1.0, 0.75);
      for (let shell = 0; shell < 2; shell++) {
        const base = shellOffsets[shell] + (numSt - 1) * ringPts;
        for (let j = 0; j < halfSegs; j++) {
          indices.push(noseCenterIdx, base + j + 1, base + j);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    // Weld seam normals across crown (theta=0 / 2PI) & keel (theta=PI) so shading is seamless
    const normAttr = geo.attributes.normal;
    for (let i = 0; i < numSt; i++) {
      // Crown: shell0 j=0  <->  shell1 j=halfSegs
      const cA = shellOffsets[0] + i * ringPts;
      const cB = shellOffsets[1] + i * ringPts + halfSegs;
      let nx = normAttr.getX(cA) + normAttr.getX(cB);
      let ny = normAttr.getY(cA) + normAttr.getY(cB);
      let nz = normAttr.getZ(cA) + normAttr.getZ(cB);
      let nl = Math.hypot(nx, ny, nz) || 1;
      normAttr.setXYZ(cA, nx / nl, ny / nl, nz / nl);
      normAttr.setXYZ(cB, nx / nl, ny / nl, nz / nl);

      // Keel: shell0 j=halfSegs  <->  shell1 j=0
      const kA = shellOffsets[0] + i * ringPts + halfSegs;
      const kB = shellOffsets[1] + i * ringPts;
      nx = normAttr.getX(kA) + normAttr.getX(kB);
      ny = normAttr.getY(kA) + normAttr.getY(kB);
      nz = normAttr.getZ(kA) + normAttr.getZ(kB);
      nl = Math.hypot(nx, ny, nz) || 1;
      normAttr.setXYZ(kA, nx / nl, ny / nl, nz / nl);
      normAttr.setXYZ(kB, nx / nl, ny / nl, nz / nl);
    }
    normAttr.needsUpdate = true;

    return copyUvToUv2(geo);
  }

  /**
   * Build a cambered NACA 4-digit airfoil wing / stabilizer / vertical fin / curved wingtip.
   * Split seam at trailing edge (t = 1) produces crisp sharp TE normals while keeping LE smooth.
   *
   * Each section: { xLE, y, z, chord, thick, camber, twistDeg, cantDeg }
   *   - cantDeg = 0: flat horizontal wing (thickness along +Y)
   *   - cantDeg = +90: thickness along -Z (for Starboard upturned winglet or vertical fin)
   *   - cantDeg = -90: thickness along +Z (for Port upturned winglet)
   *
   * opts: { verticalFin: bool, flipWinding: bool }
   */
  function buildAirfoilWingMesh(sections, chordSegs, opts) {
    opts = opts || {};
    const S = sections.length;
    const C = Math.max(4, chordSegs || 12);
    const cols = C + 1;
    const isVertFin = !!opts.verticalFin;

    // Cosine-spaced chord parameter 0..1 (denser near rounded leading edge)
    const tVals = [];
    for (let k = 0; k < cols; k++) {
      tVals.push(0.5 * (1.0 - Math.cos(Math.PI * k / C)));
    }

    function nacaProfile(t, thick, camber) {
      const m = camber || 0;
      const p = 0.4;
      const yt = 5.0 * thick * (
        0.2969 * Math.sqrt(Math.max(0, t)) -
        0.1260 * t -
        0.3516 * t * t +
        0.2843 * t * t * t -
        0.1015 * t * t * t * t
      );
      let yc = 0;
      if (m > 0.0001) {
        if (t < p) {
          yc = (m / (p * p)) * (2 * p * t - t * t);
        } else {
          yc = (m / ((1 - p) * (1 - p))) * ((1 - 2 * p) + 2 * p * t - t * t);
        }
      }
      return { yUp: yc + yt, yLo: yc - yt };
    }

    function evalSectionPoint(sec, t, isUpper) {
      const chord = clampMin(sec.chord, 0.02);
      const thick = sec.thick !== undefined ? sec.thick : 0.11;
      const camber = sec.camber || 0;
      const pr = nacaProfile(t, thick, camber);
      const nOff = (isUpper ? pr.yUp : pr.yLo) * chord;

      const twRad = (sec.twistDeg || 0) * Math.PI / 180;
      const cantRad = (sec.cantDeg || 0) * Math.PI / 180;
      const cosT = Math.cos(twRad);
      const sinT = Math.sin(twRad);

      // Chord runs from xLE toward -X (trailing edge)
      const dx = -t * chord * cosT;
      // Positive twist lifts LE (+Y) and lowers TE (-Y)
      const dyChord = (0.25 - t) * chord * sinT;

      // Thickness normal vector rotated by cantDeg around X axis:
      // cantDeg=0 -> (0, +1, 0), cantDeg=+90 -> (0, 0, -1), cantDeg=-90 -> (0, 0, +1)
      const ny = Math.cos(cantRad);
      const nz = -Math.sin(cantRad);

      return [
        sec.xLE + dx,
        sec.y + (dyChord + nOff) * ny,
        sec.z + (dyChord + nOff) * nz
      ];
    }

    const positions = [];
    const uvs = [];
    const indices = [];

    // Compute cumulative arc length for clean UV spanwise parameter
    const arcLen = [0];
    for (let i = 1; i < S; i++) {
      const a = sections[i - 1], b = sections[i];
      arcLen.push(arcLen[i - 1] + Math.hypot(b.xLE - a.xLE, b.y - a.y, b.z - a.z));
    }
    const totalArc = Math.max(0.001, arcLen[S - 1]);

    // Build Upper Surface (surf=0) and Lower Surface (surf=1) with split TE seam
    const surfOffsets = [0, S * cols];
    for (let surf = 0; surf < 2; surf++) {
      const isUpper = surf === 0;
      for (let i = 0; i < S; i++) {
        const sFrac = arcLen[i] / totalArc;
        const sec = sections[i];
        for (let k = 0; k < cols; k++) {
          const t = tVals[k];
          const pt = evalSectionPoint(sec, t, isUpper);
          positions.push(pt[0], pt[1], pt[2]);

          if (isVertFin) {
            // verticalFin uses cantDeg=90 => upper (surf=0) is Port (-Z), lower (surf=1) is Starboard (+Z)
            // Looking from Starboard (+Z): TE (-X, t=1) is LEFT, LE (+X, t=0) is RIGHT -> u = 1 - t
            // Looking from Port (-Z): LE (+X, t=0) is LEFT, TE (-X, t=1) is RIGHT -> u = t
            if (isUpper) {
              // Port (-Z) -> bottom band v∈[0.0, 0.5]
              uvs.push(t, sFrac * 0.5);
            } else {
              // Starboard (+Z) -> top band v∈[0.5, 1.0]
              uvs.push(1.0 - t, 0.5 + sFrac * 0.5);
            }
          } else {
            // Main wing / hstab: u = span (0 root -> 1 tip), v = chord (1 LE -> 0 TE)
            uvs.push(sFrac, 1.0 - t);
          }
        }
      }
    }

    // Helper to orient quad winding strictly outward relative to expected surface normal
    function pushOrientedQuad(a, b, c, d, expectX, expectY, expectZ) {
      const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
      const bx = positions[b * 3] - ax, by = positions[b * 3 + 1] - ay, bz = positions[b * 3 + 2] - az;
      const dx = positions[d * 3] - ax, dy = positions[d * 3 + 1] - ay, dz = positions[d * 3 + 2] - az;
      // Normal of (a, b, d) = (b - a) × (d - a)
      const nx = by * dz - bz * dy;
      const ny = bz * dx - bx * dz;
      const nz = bx * dy - by * dx;
      const dot = nx * expectX + ny * expectY + nz * expectZ;
      if (dot >= 0) {
        indices.push(a, b, d);
        indices.push(b, c, d);
      } else {
        indices.push(a, d, b);
        indices.push(d, c, b);
      }
    }

    for (let surf = 0; surf < 2; surf++) {
      const isUpper = surf === 0;
      const base = surfOffsets[surf];
      for (let i = 0; i < S - 1; i++) {
        const cantAvg = ((sections[i].cantDeg || 0) + (sections[i + 1].cantDeg || 0)) * 0.5 * Math.PI / 180;
        const sign = isUpper ? 1 : -1;
        const ex = 0;
        const ey = Math.cos(cantAvg) * sign;
        const ez = -Math.sin(cantAvg) * sign;
        for (let k = 0; k < C; k++) {
          const a = base + i * cols + k;
          const b = base + (i + 1) * cols + k;
          const c = base + (i + 1) * cols + (k + 1);
          const d = base + i * cols + (k + 1);
          pushOrientedQuad(a, b, c, d, ex, ey, ez);
        }
      }
    }

    // Close root cap (i=0) & tip cap (i=S-1)
    [0, S - 1].forEach((secIdx, capWhich) => {
      const other = secIdx === 0 ? 1 : S - 2;
      const dx = sections[secIdx].xLE - sections[other].xLE;
      const dy = sections[secIdx].y - sections[other].y;
      const dz = sections[secIdx].z - sections[other].z;
      const uBase = surfOffsets[0] + secIdx * cols;
      const lBase = surfOffsets[1] + secIdx * cols;
      for (let k = 0; k < C; k++) {
        pushOrientedQuad(
          uBase + k,
          uBase + k + 1,
          lBase + k + 1,
          lBase + k,
          dx, dy, dz
        );
      }
      // Silence unused warning
      void capWhich;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    // Smooth leading-edge normal weld (k=0), keep trailing edge (k=C) sharp!
    const normAttr = geo.attributes.normal;
    for (let i = 0; i < S; i++) {
      const uIdx = surfOffsets[0] + i * cols;
      const lIdx = surfOffsets[1] + i * cols;
      const nx = normAttr.getX(uIdx) + normAttr.getX(lIdx);
      const ny = normAttr.getY(uIdx) + normAttr.getY(lIdx);
      const nz = normAttr.getZ(uIdx) + normAttr.getZ(lIdx);
      const nl = Math.hypot(nx, ny, nz) || 1;
      normAttr.setXYZ(uIdx, nx / nl, ny / nl, nz / nl);
      normAttr.setXYZ(lIdx, nx / nl, ny / nl, nz / nl);
    }
    normAttr.needsUpdate = true;

    return copyUvToUv2(geo);
  }

  /**
   * Build a closed double-walled hollow turbofan nacelle with recessed inner acoustic duct
   * stopping cleanly at the fan face (x = +0.20*len) and optional lower-chin flattening.
   * Nose intake faces +X.
   */
  function buildHollowNacelleGeo(r, len, radialSegs, opts) {
    opts = opts || {};
    const segs = radialSegs || 24;
    const chinFlat = opts.chinFlat || 0;
    const lipStart = 0.0; // index of chrome lip

    // Cross-section loop from rear inner fan-exit -> outer cowl -> rounded lip -> inner duct -> fan face
    const profile = [
      // Outer aft edge to nose lip
      [ -0.46 * len, 0.72 * r ],
      [ -0.34 * len, 0.88 * r ],
      [ -0.14 * len, 0.99 * r ],
      [  0.08 * len, 1.03 * r ],
      [  0.28 * len, 1.01 * r ],
      [  0.43 * len, 0.95 * r ],
      [  0.49 * len, 0.88 * r ], // intake lip leading crest
      // Inner rounded intake lip & acoustic duct back to fan face
      [  0.48 * len, 0.81 * r ],
      [  0.42 * len, 0.77 * r ],
      [  0.24 * len, 0.76 * r ],
      [  0.14 * len, 0.75 * r ]
    ];
    void lipStart;

    const P = profile.length;
    const positions = [];
    const uvs = [];
    const indices = [];

    for (let i = 0; i < P; i++) {
      const px = profile[i][0];
      const pr = profile[i][1];
      const u = i / (P - 1);
      for (let j = 0; j <= segs; j++) {
        const v = j / segs;
        const theta = v * Math.PI * 2;
        let y = Math.cos(theta) * pr;
        const z = Math.sin(theta) * pr;
        if (chinFlat > 0 && Math.cos(theta) < -0.25) {
          const fw = Math.pow((-Math.cos(theta) - 0.25) / 0.75, 1.4);
          y *= (1.0 - chinFlat * fw);
        }
        positions.push(px, y, z);
        uvs.push(u, v);
      }
    }

    const row = segs + 1;
    for (let i = 0; i < P - 1; i++) {
      for (let j = 0; j < segs; j++) {
        const a = i * row + j;
        const b = (i + 1) * row + j;
        const c = (i + 1) * row + (j + 1);
        const d = i * row + (j + 1);
        indices.push(a, d, b);
        indices.push(d, c, b);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return copyUvToUv2(geo);
  }

  /**
   * Outer aft thrust-reverser translating sleeve (slides backward along -X on landing rollout).
   */
  function buildTranslatingCowlGeo(r, len, radialSegs) {
    const segs = radialSegs || 22;
    const pts = [
      new THREE.Vector2(r * 0.78, -len * 0.48),
      new THREE.Vector2(r * 0.92, -len * 0.34),
      new THREE.Vector2(r * 1.005, -len * 0.14),
      new THREE.Vector2(r * 1.015, -len * 0.08),
      new THREE.Vector2(r * 0.96, -len * 0.08),
      new THREE.Vector2(r * 0.90, -len * 0.34),
      new THREE.Vector2(r * 0.76, -len * 0.48)
    ];
    const geo = new THREE.LatheGeometry(pts, segs);
    geo.rotateZ(-Math.PI / 2);
    return copyUvToUv2(geo);
  }

  /**
   * Dark slotted reverser cascade ring exposed when translating cowl slides aft.
   */
  function buildCascadeRingGeo(r, len, radialSegs) {
    const geo = new THREE.CylinderGeometry(r * 0.91, r * 0.88, len * 0.22, radialSegs || 20, 1, true);
    geo.rotateZ(Math.PI / 2);
    geo.translate(-len * 0.20, 0, 0);
    return copyUvToUv2(geo);
  }

  /**
   * Engine exhaust nozzle + core cone (optional serrated chevrons for B788/B789/B748).
   */
  function buildExhaustNozzleGeo(r, len, radialSegs, chevron) {
    const segs = radialSegs || 24;
    const positions = [];
    const uvs = [];
    const indices = [];

    const xFront = -len * 0.40;
    const xRear = -len * 0.62;
    const rFront = r * 0.66;
    const rRear = r * 0.49;
    const toothCount = chevron ? 12 : 0;

    for (let i = 0; i <= 1; i++) {
      for (let j = 0; j <= segs; j++) {
        const theta = (j / segs) * Math.PI * 2;
        let x = i === 0 ? xFront : xRear;
        if (i === 1 && chevron) {
          const wave = Math.abs(Math.sin(theta * toothCount * 0.5));
          x -= len * 0.055 * (1.0 - wave);
        }
        const rr = i === 0 ? rFront : rRear;
        positions.push(x, Math.cos(theta) * rr, Math.sin(theta) * rr);
        uvs.push(i, j / segs);
      }
    }
    const row = segs + 1;
    for (let j = 0; j < segs; j++) {
      const a = j, b = row + j, c = row + j + 1, d = j + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return copyUvToUv2(geo);
  }

  /**
   * Single merged BufferGeometry of N pitched/twisted wide-chord titanium fan blades.
   */
  function buildFanBladesGeo(r, bladeCount) {
    const count = bladeCount || 22;
    const innerR = r * 0.22;
    const outerR = r * 0.74;
    const positions = [];
    const normals = [];
    const uvs = [];
    const indices = [];

    let vOffset = 0;
    for (let b = 0; b < count; b++) {
      const ang = (b / count) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      // Tangential direction
      const ty = -sinA;
      const tz = cosA;

      const rootHalf = r * 0.085;
      const tipHalf = r * 0.135;
      const rootPitch = r * 0.09;
      const tipPitch = r * 0.04;

      // Quad blade with slight sweep & twist
      const pts = [
        [ -rootPitch, innerR * cosA - rootHalf * ty, innerR * sinA - rootHalf * tz ],
        [  rootPitch, innerR * cosA + rootHalf * ty, innerR * sinA + rootHalf * tz ],
        [  tipPitch - r * 0.04, outerR * cosA + tipHalf * ty, outerR * sinA + tipHalf * tz ],
        [ -tipPitch - r * 0.04, outerR * cosA - tipHalf * ty, outerR * sinA - tipHalf * tz ]
      ];
      pts.forEach((p, idx) => {
        positions.push(p[0], p[1], p[2]);
        normals.push(0.85, ty * 0.45, tz * 0.45);
        uvs.push(idx % 2, idx >= 2 ? 1 : 0);
      });
      indices.push(vOffset, vOffset + 1, vOffset + 2);
      indices.push(vOffset, vOffset + 2, vOffset + 3);
      // Backface so fan looks solid from every orbit angle
      indices.push(vOffset, vOffset + 2, vOffset + 1);
      indices.push(vOffset, vOffset + 3, vOffset + 2);
      vOffset += 4;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return copyUvToUv2(geo);
  }

  /**
   * Sculpted aerodynamic tapered engine pylon connecting nacelle cleanly into underside of wing.
   */
  function buildPylonGeo(len, h, w) {
    const s = new THREE.Shape();
    s.moveTo(len * 0.42, 0);
    s.lineTo(len * 0.25, h * 0.92);
    s.lineTo(-len * 0.48, h * 1.0);
    s.lineTo(-len * 0.56, h * 0.20);
    s.lineTo(-len * 0.36, 0);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: w,
      bevelEnabled: true,
      bevelThickness: w * 0.22,
      bevelSize: w * 0.14,
      bevelSegments: 2
    });
    geo.translate(0, 0, -w * 0.5);
    return copyUvToUv2(geo);
  }

  /**
   * Smooth dorsal fin fillet blending fuselage crown into vertical stabilizer leading edge.
   */
  function buildDorsalFilletGeo(len, h, thick) {
    const s = new THREE.Shape();
    s.moveTo(len, 0);
    s.quadraticCurveTo(len * 0.35, h * 0.16, 0, h);
    s.lineTo(-len * 0.08, 0);
    s.closePath();
    const geo = new THREE.ExtrudeGeometry(s, {
      depth: thick,
      bevelEnabled: true,
      bevelThickness: thick * 0.25,
      bevelSize: thick * 0.12,
      bevelSegments: 2
    });
    geo.translate(0, 0, -thick * 0.5);
    return copyUvToUv2(geo);
  }

  /**
   * Chamfered aviation rubber tire + recessed metallic wheel hub dish (axle along Z).
   */
  function buildWheelWithRimGeo(tireR, tireW, segs) {
    const r = tireR;
    const w = tireW * 0.5;
    const rimR = r * 0.50;
    const profile = [
      new THREE.Vector2(rimR * 0.95, -w * 0.72),
      new THREE.Vector2(r * 0.88, -w * 0.96),
      new THREE.Vector2(r * 0.98, -w * 0.72),
      new THREE.Vector2(r, 0),
      new THREE.Vector2(r * 0.98,  w * 0.72),
      new THREE.Vector2(r * 0.88,  w * 0.96),
      new THREE.Vector2(rimR * 0.95,  w * 0.72)
    ];
    const tireGeo = new THREE.LatheGeometry(profile, segs || 16);
    tireGeo.rotateX(Math.PI / 2); // axle along Z

    const rimProfile = [
      new THREE.Vector2(0.01, -w * 0.50),
      new THREE.Vector2(rimR * 0.62, -w * 0.45),
      new THREE.Vector2(rimR, -w * 0.74),
      new THREE.Vector2(rimR,  w * 0.74),
      new THREE.Vector2(rimR * 0.62,  w * 0.45),
      new THREE.Vector2(0.01,  w * 0.50)
    ];
    const rimGeo = new THREE.LatheGeometry(rimProfile, segs || 14);
    rimGeo.rotateX(Math.PI / 2);

    return { tireGeo: copyUvToUv2(tireGeo), rimGeo: copyUvToUv2(rimGeo) };
  }

  window.VVTS.LOFT = {
    buildLoftedMesh,
    buildAirfoilWingMesh,
    buildHollowNacelleGeo,
    buildTranslatingCowlGeo,
    buildCascadeRingGeo,
    buildExhaustNozzleGeo,
    buildFanBladesGeo,
    buildPylonGeo,
    buildDorsalFilletGeo,
    buildWheelWithRimGeo,
    copyUvToUv2
  };
})();
