/* ============================================================================
   VVTS TowerLineSim — Real Flightradar24 glTF 2.0 Aircraft Engine (v1)
   • Loads 11 unique FR24 glTF 2.0 base .glb files (~25.4 MB) once per session
   • Baked static aAcPos / aAcNorm vertex attributes -> ZERO livery sliding when
     aircraft taxi, turn, pitch, or roll + 1 shared WebGL shader for all 69 airlines
   • Native internal spinning 3D fan blades & ATR-72 composite propellers
   • Precomputed raycast blueprints (zero per-spawn raycast cost!) for:
     - Retractable nose/main landing gear, nose steering, bogie tilt & carbon brakes
     - Segmented Fowler flaps (0° / 15° takeoff / 37° landing)
     - Ground spoilers / speedbrakes (recessed dark bay + chrome hydraulic actuator)
     - Translating-cowl thrust reversers (titanium cascade vanes + reverse plume)
   • Instant global Day / Sunset / Night cabin window & tail logo glow!
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  'use strict';

  // Map all 16 fleet codes onto 11 unique FR24 glTF 2.0 base binaries
  const GLB_BASE_FILE = {
    A320: 'A320.glb', A321: 'A321.glb',
    A333: 'A333.glb', A339: 'A333.glb',
    A359: 'A359.glb', AT72: 'AT72.glb',
    B738: 'B738.glb',
    B748: 'B748.glb', A388: 'B748.glb',
    B763: 'B763.glb', B76F: 'B763.glb',
    B77F: 'B77F.glb', B77W: 'B77W.glb',
    B788: 'B788.glb', B789: 'B788.glb', B78X: 'B788.glb'
  };

  // Calibrated ground-to-belly clearance (meters) matching approved 3D preview
  const GEAR_CLEAR_H = {
    A359: 2.65, A333: 2.55, A339: 2.58, A321: 1.88, A320: 1.84,
    AT72: 1.25, B789: 2.55, B788: 2.52, B78X: 2.58, B77W: 2.85,
    B77F: 2.85, B763: 2.38, B76F: 2.38, B738: 1.66, B748: 2.88, A388: 3.05
  };

  const STUB_GEAR_NAME_RE = /^(LeftGear|RightGear|Gear|Gear_\d+|LBtrimTire.*|LFtrimTire.*|RBtrimTire.*|right_gear.*|FLG_.*|wheel.*|tire.*|tyre.*|strut.*|bogie.*)$/i;
  const FAN_NAME_RE = /^(blades|fanWheel|fan|fan2|Lfan|Rfan|fan_eng\d+|fan2_eng\d+|cone_eng\d+|eng[12]fanb?|LdiskFan|RdiskFan|LfConeTurbofan|RfConeTurbofan|Prop[12]|PropHold[12])(_\d+)?$/i;
  const NOT_FAN_RE = /(case|middle|support|suport|capa|cylinternal|piece|door|well|inlet|chrome|reverser)/i;
  const GLASS_RE = /(glass|transp|windshield|pane|window|wire|light|beacon|lamp|strobe)/i;

  // Two-level caches
  const rawGlbCache = new Map();        // baseFile -> Promise<THREE.Group>
  const templateCache = new Map();      // typeKey -> Promise<Template>
  const liveryPackCache = new Map();    // `${typeKey}|${livKey}` -> LiveryPack
  const fuseEmCache = new Map();        // typeKey -> CanvasTexture
  const globalNightUniform = { value: 0.0 };

  let sharedCascadeTex = null;
  let sharedCascadeMat = null;
  let sharedRevPlumeTex = null;
  let sharedBrakeGlowTex = null;

  function setTimeOfDay(tod) {
    globalNightUniform.value = tod === 'night' ? 1.0 : (tod === 'sunset' ? 0.45 : 0.0);
  }

  function deepenRedHex(hex) {
    if (!hex || typeof hex !== 'string') return hex;
    const c = new THREE.Color(hex);
    if (c.r > 0.62 && c.g < 0.34 && c.b < 0.34) return '#b8141c';
    return hex;
  }

  function getGlbSpec(typeKey, rawSpec) {
    const engSpanArr = Array.isArray(rawSpec.engSpan)
      ? rawSpec.engSpan
      : (typeKey === 'B748' ? [0.34, 0.65]
        : (typeKey === 'A388' ? [0.32, 0.60] : [rawSpec.engSpan || 0.315]));
    const bogie = (typeKey === 'B748' || typeKey === 'A388') ? 'quad_body' : rawSpec.bogie;
    return Object.assign({}, rawSpec, {
      code: typeKey,
      gearH: GEAR_CLEAR_H[typeKey] !== undefined ? GEAR_CLEAR_H[typeKey] : Math.max(1.4, rawSpec.gearH * 0.78),
      engSpan: engSpanArr,
      bogie
    });
  }

  function isHiddenStubGear(obj) {
    const nm = obj.name || '';
    if (STUB_GEAR_NAME_RE.test(nm) && !/door|well|bay/i.test(nm)) return true;
    // Hide FR24 B788.glb opaque white window-light decal belt covering fuselage paint!
    if (/^(windows-light|nwlightedfuse)$/i.test(nm)) return true;
    const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
    for (const m of mats) {
      if (!m) continue;
      const mn = (m.name || '') + ' ' + ((m.map && m.map.name) || '');
      if (/landing[-_]?gear/i.test(mn)) return true;
    }
    return false;
  }

  function isGlassOrLightMesh(obj) {
    const nm = obj.name || '';
    if (GLASS_RE.test(nm)) return true;
    const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
    for (const m of mats) {
      if (!m) continue;
      const mn = (m.name || '') + ' ' + ((m.map && m.map.name) || '');
      if (/glass|transp|windshield|pane|lights?_001|lamp|beacon|strobe|chrome/i.test(mn)) return true;
      if (m.transparent && m.opacity !== undefined && m.opacity < 0.85 && !/fuselage|plane_white|m_747/i.test(mn)) return true;
    }
    return false;
  }

  function computeStructuralBounds(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const v = new THREE.Vector3();
    let count = 0;
    root.traverse(obj => {
      if (!obj.isMesh || !obj.visible || obj.userData._isStubGear) return;
      const pos = obj.geometry && obj.geometry.attributes && obj.geometry.attributes.position;
      if (!pos || pos.count < 6) return;
      const step = Math.max(1, Math.floor(pos.count / 120));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        if (isFinite(v.x) && isFinite(v.y) && isFinite(v.z)) {
          box.expandByPoint(v);
          count++;
        }
      }
    });
    if (count === 0) box.setFromObject(root);
    return box;
  }

  function computeTailRotY(root, box) {
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size); box.getCenter(center);
    const yCut = box.min.y + size.y * 0.86;
    const v = new THREE.Vector3();
    let sx = 0, sz = 0, cnt = 0;
    root.traverse(obj => {
      if (!obj.isMesh || !obj.visible || obj.userData._isStubGear) return;
      const pos = obj.geometry && obj.geometry.attributes && obj.geometry.attributes.position;
      if (!pos) return;
      const step = Math.max(1, Math.floor(pos.count / 250));
      for (let i = 0; i < pos.count; i += step) {
        v.fromBufferAttribute(pos, i).applyMatrix4(obj.matrixWorld);
        if (v.y >= yCut) { sx += v.x - center.x; sz += v.z - center.z; cnt++; }
      }
    });
    if (cnt === 0) return 0;
    const rawAngle = Math.atan2(-(sz / cnt), -(sx / cnt));
    return Math.round(rawAngle / (Math.PI * 0.5)) * (Math.PI * 0.5);
  }

  function raycastUpY(meshes, x, z, yFrom) {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, yFrom === undefined ? -40 : yFrom, z), new THREE.Vector3(0, 1, 0), 0.01, 200);
    const hits = ray.intersectObjects(meshes, false);
    return hits.length ? hits[0].point.y : null;
  }

  function prepareAirframe(gltfScene, spec, maxAniso) {
    const extRoot = new THREE.Group();
    extRoot.name = `extRoot_${spec.code}`;
    const wrapper = new THREE.Group();
    wrapper.name = `extWrap_${spec.code}`;
    wrapper.add(gltfScene);
    extRoot.add(wrapper);

    gltfScene.traverse(obj => {
      if (obj.isMesh) {
        if (isHiddenStubGear(obj)) {
          obj.visible = false;
          obj.userData._isStubGear = true;
        } else {
          obj.castShadow = true;
          obj.receiveShadow = true;
          const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
          mats.forEach(m => {
            if (!m) return;
            if (!m.transparent) m.side = THREE.DoubleSide;
            ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap'].forEach(k => {
              if (m[k]) m[k].anisotropy = maxAniso;
            });
          });
        }
      }
    });

    const rawBox = computeStructuralBounds(extRoot);
    wrapper.rotation.y = computeTailRotY(extRoot, rawBox);
    extRoot.updateMatrixWorld(true);

    const box1 = computeStructuralBounds(extRoot);
    const sz1 = new THREE.Vector3(); box1.getSize(sz1);
    const sx = spec.len / Math.max(sz1.x, 0.01);
    const sz = spec.span / Math.max(sz1.z, 0.01);
    const uniform = Math.abs(sz / sx - 1) <= 0.12;
    wrapper.scale.set(sx, uniform ? sx : (sx * 0.55 + sz * 0.45), uniform ? sx : sz);
    extRoot.updateMatrixWorld(true);

    const box2 = computeStructuralBounds(extRoot);
    const c2 = new THREE.Vector3(); box2.getCenter(c2);
    wrapper.position.x -= c2.x;
    wrapper.position.z -= c2.z;
    extRoot.updateMatrixWorld(true);

    const hitMeshes = [];
    gltfScene.traverse(obj => {
      if (!obj.isMesh || !obj.visible || obj.userData._isStubGear) return;
      if (isGlassOrLightMesh(obj)) return;
      if (FAN_NAME_RE.test(obj.name || '') && !NOT_FAN_RE.test(obj.name || '')) return;
      hitMeshes.push(obj);
    });

    const bellyHits = [];
    [-3, -1, 0, 1, 3].forEach(px => {
      const hy = raycastUpY(hitMeshes, px, 0, -50);
      if (hy !== null) bellyHits.push(hy);
    });
    bellyHits.sort((a, b) => a - b);
    const box3 = computeStructuralBounds(extRoot);
    const rawBellyY = bellyHits.length ? bellyHits[Math.floor(bellyHits.length / 2)] : box3.min.y;
    wrapper.position.y += (spec.gearH - rawBellyY);
    extRoot.updateMatrixWorld(true);

    const box4 = computeStructuralBounds(extRoot);
    if (box4.min.y < 0.45) {
      wrapper.position.y += (0.45 - box4.min.y);
      extRoot.updateMatrixWorld(true);
    }

    const finalBox = computeStructuralBounds(extRoot);
    const crownHits = [];
    const downRay = new THREE.Raycaster();
    [-2, 0, 2, 5].forEach(px => {
      downRay.set(new THREE.Vector3(px, 60, 0), new THREE.Vector3(0, -1, 0));
      const hs = downRay.intersectObjects(hitMeshes, false);
      if (hs.length) crownHits.push(hs[0].point.y);
    });
    crownHits.sort((a, b) => a - b);
    const fuseTopY = crownHits.length ? crownHits[Math.floor(crownHits.length / 2)] : (finalBox.min.y + spec.heightM + spec.gearH * 0.5);

    const groundedBellyHits = [];
    [-2, 0, 2].forEach(px => {
      const hy = raycastUpY(hitMeshes, px, 0, -20);
      if (hy !== null) groundedBellyHits.push(hy);
    });
    groundedBellyHits.sort((a, b) => a - b);
    const trueBellyY = groundedBellyHits.length ? groundedBellyHits[0] : spec.gearH;

    return { extRoot, wrapper, gltfScene, hitMeshes, finalBox, trueBellyY, fuseTopY };
  }

  function extractInternalFans(prepared, spec) {
    const { extRoot, gltfScene } = prepared;
    extRoot.updateMatrixWorld(true);

    const candidates = [];
    gltfScene.traverse(obj => {
      if (!obj.isMesh || !obj.visible || obj.userData._isStubGear) return;
      const nm = obj.name || '';
      const mats = obj.material ? (Array.isArray(obj.material) ? obj.material : [obj.material]) : [];
      const matStr = mats.map(m => ((m && m.name) || '') + ' ' + ((m && m.map && m.map.name) || '')).join(' ');
      const nameMatch = FAN_NAME_RE.test(nm) && !NOT_FAN_RE.test(nm);
      let texFanMatch = false;
      if (!nameMatch) {
        const isA330Fan = (spec.code === 'A333' || spec.code === 'A339') && /(ge_fan|pw_fan)/i.test(matStr);
        const isB748Fan = (spec.code === 'B748') && /(turbofan_int_block|ac3dmat13)/i.test(matStr);
        if (isA330Fan || isB748Fan) {
          const b = new THREE.Box3().setFromObject(obj);
          const s = new THREE.Vector3(); b.getSize(s);
          const dims = [s.x, s.y, s.z].sort((a, b2) => a - b2);
          const maxD = dims[2], minD = dims[0];
          if (isB748Fan) {
            if ((maxD >= 2.1 && maxD <= 3.4 && minD <= 0.65) || (/turbofan_int_block/i.test(matStr) && maxD >= 0.8 && maxD <= 1.5)) texFanMatch = true;
          } else if (maxD >= 0.65 && maxD <= 4.5 && minD <= maxD * 0.65) {
            texFanMatch = true;
          }
        }
      }
      if (nameMatch || texFanMatch) candidates.push(obj);
    });

    const fanPivots = [];
    candidates.forEach(mesh => {
      extRoot.updateMatrixWorld(true);
      const wb = new THREE.Box3().setFromObject(mesh);
      const wc = new THREE.Vector3(), ws = new THREE.Vector3();
      wb.getCenter(wc); wb.getSize(ws);
      if ((ws.x < 0.01 && ws.y < 0.01 && ws.z < 0.01) || ws.z > 6.5) return;
      const localCenter = extRoot.worldToLocal(wc.clone());
      const pivot = new THREE.Group();
      pivot.name = `fanPivot_${localCenter.z >= 0 ? 'R' : 'L'}_${fanPivots.length}`;
      pivot.position.copy(localCenter);
      extRoot.add(pivot);
      extRoot.updateMatrixWorld(true);
      pivot.attach(mesh);
      mesh.userData._isFan = true;
      if (spec.prop && /^Prop[12]/i.test(mesh.name || '')) {
        mesh.material = new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.44, metalness: 0.30, side: THREE.DoubleSide });
      }
      fanPivots.push({ pivot, mesh, side: localCenter.z >= 0 ? 1 : -1 });
    });
    return fanPivots;
  }

  // Bake static aircraft-space vertex attributes (aAcPos, aAcNorm) ONCE per typeKey!
  // Zero matrix inversion per frame & zero livery sliding when aircraft move/turn/pitch!
  function bakeAircraftVertexAttributes(prepared) {
    const { extRoot, gltfScene } = prepared;
    extRoot.updateMatrixWorld(true);
    const invRoot = new THREE.Matrix4().copy(extRoot.matrixWorld).invert();
    const toAc = new THREE.Matrix4();
    const toAcNormal = new THREE.Matrix3();
    const v = new THREE.Vector3();
    const n = new THREE.Vector3();
    const origMatMap = new Map(); // origMat.uuid -> origMat
    const patchedTargets = [];    // { meshName, isArray, slot, origUuid }

    gltfScene.traverse(obj => {
      if (!obj.isMesh || !obj.visible || obj.userData._isStubGear || obj.userData._isFan) return;
      if (isGlassOrLightMesh(obj)) return;
      const geom = obj.geometry;
      if (!geom || !geom.attributes || !geom.attributes.position) return;

      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      let needsBake = false;
      list.forEach(m => {
        if (!m) return;
        const mn = (m.name || '') + ' ' + ((m.map && m.map.name) || '');
        const isForceOpaqueBody = /fuselage|plane_white|m_747/i.test(mn);
        if (isForceOpaqueBody || !m.transparent || m.opacity >= 0.85) needsBake = true;
      });
      if (!needsBake) return;

      // Clone geometry ONCE per typeKey template so raw base GLB remains immutable
      const g = geom.clone();
      const posAttr = g.attributes.position;
      const normAttr = g.attributes.normal;
      const acPosArr = new Float32Array(posAttr.count * 3);
      const acNormArr = new Float32Array(posAttr.count * 3);

      toAc.multiplyMatrices(invRoot, obj.matrixWorld);
      toAcNormal.getNormalMatrix(toAc);

      for (let i = 0; i < posAttr.count; i++) {
        v.fromBufferAttribute(posAttr, i).applyMatrix4(toAc);
        acPosArr[i * 3] = v.x;
        acPosArr[i * 3 + 1] = v.y;
        acPosArr[i * 3 + 2] = v.z;
        if (normAttr) {
          n.fromBufferAttribute(normAttr, i).applyMatrix3(toAcNormal).normalize();
        } else {
          n.set(0, 1, 0);
        }
        acNormArr[i * 3] = n.x;
        acNormArr[i * 3 + 1] = n.y;
        acNormArr[i * 3 + 2] = n.z;
      }
      g.setAttribute('aAcPos', new THREE.BufferAttribute(acPosArr, 3));
      g.setAttribute('aAcNorm', new THREE.BufferAttribute(acNormArr, 3));
      obj.geometry = g;
      obj.userData._vvtsBaked = true;

      list.forEach(m => {
        if (!m) return;
        const mn = (m.name || '') + ' ' + ((m.map && m.map.name) || '');
        const isForceOpaqueBody = /fuselage|plane_white|m_747/i.test(mn);
        if (!isForceOpaqueBody && m.transparent && m.opacity < 0.85) return;
        origMatMap.set(m.uuid, m);
        patchedTargets.push(m.uuid);
      });
    });

    return origMatMap;
  }

  function makeCascadeVaneTexture(maxAniso) {
    if (sharedCascadeTex) return sharedCascadeTex;
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#181c24'; ctx.fillRect(0, 0, 512, 256);
    const cols = 14, rows = 8;
    const cw = 512 / cols, rh = 256 / rows;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        ctx.fillStyle = '#0d1016';
        ctx.fillRect(i * cw + 3, j * rh + 3, cw - 6, rh - 6);
        const g = ctx.createLinearGradient(i * cw, j * rh, i * cw, j * rh + rh);
        g.addColorStop(0.0, '#c2cad6'); g.addColorStop(0.35, '#7c8798'); g.addColorStop(1.0, '#3a424e');
        ctx.fillStyle = g;
        ctx.fillRect(i * cw + 2, j * rh + rh * 0.42, cw - 4, rh * 0.34);
      }
      ctx.fillStyle = '#8b95a5';
      ctx.fillRect(i * cw - 1.5, 0, 3, 256);
    }
    ctx.fillStyle = '#a0aab8';
    ctx.fillRect(0, 0, 512, 14); ctx.fillRect(0, 242, 512, 14);
    sharedCascadeTex = new THREE.CanvasTexture(c);
    sharedCascadeTex.wrapS = THREE.RepeatWrapping; sharedCascadeTex.wrapT = THREE.ClampToEdgeWrapping;
    sharedCascadeTex.anisotropy = maxAniso || 4;
    sharedCascadeTex.encoding = THREE.sRGBEncoding;
    return sharedCascadeTex;
  }

  function getSharedRevPlumeTex() {
    if (sharedRevPlumeTex) return sharedRevPlumeTex;
    const c = document.createElement('canvas'); c.width = 64; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0.0, 'rgba(241,245,249,0.0)');
    g.addColorStop(0.20, 'rgba(241,245,249,0.52)');
    g.addColorStop(0.65, 'rgba(203,213,225,0.22)');
    g.addColorStop(1.0, 'rgba(203,213,225,0.0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 128);
    sharedRevPlumeTex = new THREE.CanvasTexture(c);
    return sharedRevPlumeTex;
  }

  function getSharedBrakeGlowTex() {
    if (sharedBrakeGlowTex) return sharedBrakeGlowTex;
    const c = document.createElement('canvas'); c.width = 64; c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0.0, 'rgba(255,190,110,1.0)');
    g.addColorStop(0.35, 'rgba(255,80,10,0.72)');
    g.addColorStop(1.0, 'rgba(255,30,0,0.0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    sharedBrakeGlowTex = new THREE.CanvasTexture(c);
    return sharedBrakeGlowTex;
  }

  function orientPanelFrame(frame, pRoot, pTip, side) {
    const spanVec = new THREE.Vector3();
    if (side === 1) spanVec.subVectors(pTip, pRoot);
    else spanVec.subVectors(pRoot, pTip);
    if (spanVec.lengthSq() < 1e-6) spanVec.set(0, 0, 1);
    spanVec.normalize();
    const fwdVec = new THREE.Vector3(0, 1, 0).cross(spanVec).normalize();
    const upVec = new THREE.Vector3().crossVectors(spanVec, fwdVec).normalize();
    frame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fwdVec, upVec, spanVec));
  }

  function scanWingAndNacelleAnchors(prepared, spec, fanPivots) {
    const { extRoot, hitMeshes, trueBellyY, fuseTopY, finalBox } = prepared;
    extRoot.updateMatrixWorld(true);
    const downRay = new THREE.Raycaster();
    const upRay = new THREE.Raycaster();
    const zStart = spec.widthM * 0.56;
    const zEnd = spec.span * 0.435;
    const nStations = 14;
    const xMinScan = -spec.len * 0.34;
    const xMaxScan = spec.len * 0.34;
    const xStep = Math.max(0.28, spec.len * 0.0085);
    const yLo = spec.highWing ? (fuseTopY - 0.9) : (trueBellyY + 0.12);
    const yHi = fuseTopY + 3.2;

    const wingStations = [];
    for (let si = 0; si < nStations; si++) {
      const z = zStart + (zEnd - zStart) * (si / (nStations - 1));
      const rawHits = [];
      for (let x = xMinScan; x <= xMaxScan; x += xStep) {
        downRay.set(new THREE.Vector3(x, 40, z), new THREE.Vector3(0, -1, 0));
        const hs = downRay.intersectObjects(hitMeshes, false);
        for (let k = 0; k < hs.length; k++) {
          const py = hs[k].point.y;
          if (py >= yLo && py <= yHi) { rawHits.push({ x, y: py }); break; }
        }
      }
      if (rawHits.length < 3) continue;
      const ys = rawHits.map(h => h.y).sort((a, b) => a - b);
      const midY = ys[Math.floor(ys.length * 0.5)];
      const filtered = rawHits.filter(h => Math.abs(h.y - midY) <= 1.2);
      if (filtered.length < 3) continue;

      let xLE = -Infinity, xTE = Infinity;
      filtered.forEach(h => { if (h.x > xLE) xLE = h.x; if (h.x < xTE) xTE = h.x; });
      const chord = xLE - xTE;
      if (chord < 0.7 || chord > spec.len * 0.45) continue;

      const spX = xTE + 0.28 * chord;
      let ySpoil = midY, bestDx = Infinity;
      filtered.forEach(h => { const d = Math.abs(h.x - spX); if (d < bestDx) { bestDx = d; ySpoil = h.y; } });

      const teX = xTE + 0.12 * chord;
      let yUpperTE = ySpoil, bestTeDx = Infinity;
      filtered.forEach(h => { const d = Math.abs(h.x - teX); if (d < bestTeDx) { bestTeDx = d; yUpperTE = h.y; } });
      upRay.set(new THREE.Vector3(teX, -15, z), new THREE.Vector3(0, 1, 0));
      const upHits = upRay.intersectObjects(hitMeshes, false);
      let yTE = yUpperTE - Math.max(0.08, chord * 0.028);
      for (let k = 0; k < upHits.length; k++) {
        const uy = upHits[k].point.y;
        if (uy >= yUpperTE - 1.2 && uy <= yUpperTE + 0.1) { yTE = uy; break; }
      }
      wingStations.push({ z, xLE, xTE, chord, yTE, ySpoil, yMid: midY });
    }

    if (wingStations.length < 3) {
      wingStations.length = 0;
      const sweepRad = ((spec.sweepDeg || 28) * Math.PI) / 180;
      const dihRad = ((spec.dihedralDeg || 5) * Math.PI) / 180;
      const wingY0 = spec.highWing ? (fuseTopY - 0.15) : (trueBellyY + spec.heightM * 0.20);
      for (let si = 0; si < 10; si++) {
        const z = zStart + (zEnd - zStart) * (si / 9);
        const zNorm = (z - zStart) / Math.max(0.1, spec.span * 0.5 - zStart);
        const chord = spec.rootChord * (1 - zNorm) + spec.tipChord * zNorm;
        const xLE = spec.len * (spec.wingPos || 0.02) + spec.rootChord * 0.45 - Math.tan(sweepRad) * (z - zStart);
        const xTE = xLE - chord;
        const yMid = wingY0 + Math.tan(dihRad) * (z - zStart);
        wingStations.push({ z, xLE, xTE, chord, yTE: yMid - chord * 0.015, ySpoil: yMid + chord * 0.032, yMid });
      }
    }

    function sampleWingAtZ(zAbs) {
      if (zAbs <= wingStations[0].z) return wingStations[0];
      if (zAbs >= wingStations[wingStations.length - 1].z) return wingStations[wingStations.length - 1];
      for (let i = 0; i < wingStations.length - 1; i++) {
        const a = wingStations[i], b = wingStations[i + 1];
        if (zAbs >= a.z && zAbs <= b.z) {
          const t = (zAbs - a.z) / Math.max(0.001, b.z - a.z);
          return {
            z: zAbs, xLE: a.xLE + (b.xLE - a.xLE) * t, xTE: a.xTE + (b.xTE - a.xTE) * t,
            chord: a.chord + (b.chord - a.chord) * t, yTE: a.yTE + (b.yTE - a.yTE) * t,
            ySpoil: a.ySpoil + (b.ySpoil - a.ySpoil) * t, yMid: a.yMid + (b.yMid - a.yMid) * t
          };
        }
      }
      return wingStations[wingStations.length - 1];
    }

    const nacelleAnchors = [];
    if (fanPivots && fanPivots.length) {
      const clusters = [];
      fanPivots.forEach(fp => {
        extRoot.updateMatrixWorld(true);
        const wb = new THREE.Box3().setFromObject(fp.mesh);
        const ws = new THREE.Vector3(); wb.getSize(ws);
        const discD = Math.max(ws.y, ws.z);
        const p = fp.pivot.position;
        let hit = null;
        for (let ci = 0; ci < clusters.length; ci++) {
          const cl = clusters[ci];
          if (Math.abs(cl.zAvg - p.z) < 1.25 && Math.abs(cl.yAvg - p.y) < 1.5 && Math.abs(cl.xMax - p.x) < 4.2) { hit = cl; break; }
        }
        if (!hit) { hit = { xs: [], ys: [], zs: [], ds: [], xMax: p.x, zAvg: p.z, yAvg: p.y }; clusters.push(hit); }
        hit.xs.push(p.x); hit.ys.push(p.y); hit.zs.push(p.z); hit.ds.push(discD);
        hit.xMax = Math.max(hit.xMax, p.x);
        hit.zAvg = hit.zs.reduce((s, v) => s + v, 0) / hit.zs.length;
        hit.yAvg = hit.ys.reduce((s, v) => s + v, 0) / hit.ys.length;
      });
      clusters.forEach(cl => {
        const maxD = Math.max(...cl.ds, 0);
        nacelleAnchors.push({
          x: cl.xMax, y: cl.yAvg, z: cl.zAvg,
          r: spec.prop ? spec.engR : Math.max(spec.engR * 0.90, Math.min(spec.engR * 1.18, maxD * 0.52)),
          side: cl.zAvg >= 0 ? 1 : -1
        });
      });
    }

    if (!spec.prop && nacelleAnchors.length < spec.engines) {
      nacelleAnchors.length = 0;
      spec.engSpan.forEach(frac => {
        const ezNominal = spec.span * 0.5 * frac;
        const wsRef = sampleWingAtZ(ezNominal);
        let bestHit = null;
        for (let zOff = -2.2; zOff <= 2.2; zOff += 0.45) {
          const zProbe = Math.max(spec.widthM * 0.72, ezNominal + zOff);
          const wsLoc = sampleWingAtZ(zProbe);
          for (let x = wsLoc.xLE - 1.2; x <= wsLoc.xLE + spec.engL * 0.92; x += 0.42) {
            upRay.set(new THREE.Vector3(x, -10, zProbe), new THREE.Vector3(0, 1, 0));
            const hs = upRay.intersectObjects(hitMeshes, false);
            if (!hs.length) continue;
            const hy = hs[0].point.y;
            if (hy < wsLoc.yMid - 0.55 && hy >= finalBox.min.y - 0.1) {
              if (!bestHit || hy < bestHit.y) bestHit = { x, y: hy, z: zProbe };
            }
          }
        }
        if (bestHit) {
          let xFront = bestHit.x;
          for (let x = bestHit.x; x <= wsRef.xLE + spec.engL * 1.15; x += 0.25) {
            upRay.set(new THREE.Vector3(x, -10, bestHit.z), new THREE.Vector3(0, 1, 0));
            const hs = upRay.intersectObjects(hitMeshes, false);
            if (hs.length && hs[0].point.y < wsRef.yMid - 0.45 && Math.abs(hs[0].point.y - bestHit.y) < spec.engR * 1.1) xFront = x;
            else break;
          }
          const ny = Math.min(wsRef.yMid - spec.engR * 0.65, bestHit.y + spec.engR * 0.96);
          [-1, 1].forEach(side => nacelleAnchors.push({ x: xFront, y: ny, z: side * bestHit.z, r: spec.engR, side }));
        } else {
          const ny = Math.max(spec.engR + 0.55, wsRef.yMid - spec.engR * 1.15);
          [-1, 1].forEach(side => nacelleAnchors.push({ x: wsRef.xLE + spec.engL * 0.42, y: ny, z: side * ezNominal, r: spec.engR, side }));
        }
      });
    }

    // Probe exact outermost wingtip edge for sculpted Airbus Sharklets on A320 / A321
    let wingTipAnchor = null;
    if (spec.code === 'A320' || spec.code === 'A321') {
      for (let z = spec.span * 0.495; z >= spec.span * 0.41; z -= 0.25) {
        const hits = [];
        for (let x = xMinScan; x <= xMaxScan; x += 0.22) {
          downRay.set(new THREE.Vector3(x, 40, z), new THREE.Vector3(0, -1, 0));
          const hs = downRay.intersectObjects(hitMeshes, false);
          for (let k = 0; k < hs.length; k++) {
            const py = hs[k].point.y;
            if (py >= yLo && py <= yHi) { hits.push({ x, y: py }); break; }
          }
        }
        if (hits.length >= 2) {
          let xLE = -Infinity, xTE = Infinity, sumY = 0;
          hits.forEach(h => { if (h.x > xLE) xLE = h.x; if (h.x < xTE) xTE = h.x; sumY += h.y; });
          const chord = Math.max(1.15, xLE - xTE);
          wingTipAnchor = { xLE, xTE, chord, y: sumY / hits.length, z };
          break;
        }
      }
      if (!wingTipAnchor) {
        const lastWs = wingStations[wingStations.length - 1];
        wingTipAnchor = { xLE: lastWs.xLE - 0.6, xTE: lastWs.xTE - 0.4, chord: Math.max(1.25, lastWs.chord * 0.72), y: lastWs.yMid + 0.18, z: spec.span * 0.485 };
      }
    }

    return { wingStations, nacelleAnchors, wingTipAnchor };
  }

  function scanGearBlueprint(prepared, spec) {
    const { hitMeshes, trueBellyY, finalBox } = prepared;
    let noseX = Math.min(finalBox.max.x - 1.2, spec.noseGearX);
    let noseHitY = null;
    for (let x = noseX; x >= finalBox.max.x * 0.35; x -= 0.45) {
      const hy = raycastUpY(hitMeshes, x, 0, -20);
      if (hy !== null && hy < trueBellyY + spec.heightM * 0.55) {
        noseX = x - 1.0;
        const hy2 = raycastUpY(hitMeshes, noseX, 0, -20);
        noseHitY = hy2 !== null ? hy2 : hy;
        break;
      }
    }
    if (noseHitY === null) noseHitY = trueBellyY;

    const mainStruts = [];
    function probeMain(mx, mzTarget, side, bogieType) {
      let mz = mzTarget, hitY = null;
      if (spec.highWing) {
        mz = Math.min(mzTarget, spec.widthM * 0.52);
        hitY = raycastUpY(hitMeshes, mx, side * (spec.widthM * 0.30), -20);
        if (hitY === null) hitY = trueBellyY;
      } else {
        for (let z = mzTarget; z >= spec.widthM * 0.25; z -= 0.35) {
          const hy = raycastUpY(hitMeshes, mx, side * z, -20);
          if (hy !== null && hy < trueBellyY + spec.heightM * 0.90) { mz = z; hitY = hy; break; }
        }
        if (hitY === null) hitY = trueBellyY;
      }
      mainStruts.push({ mx, mz, hitY, side, bogieType });
    }
    [-1, 1].forEach(side => {
      if (spec.bogie === 'quad_body') {
        probeMain(spec.mainGearX, spec.mainGearZ, side, 'quad');
        probeMain(spec.mainGearX - 4.4, spec.mainGearZ * 0.42, side, 'quad');
      } else {
        probeMain(spec.mainGearX, spec.mainGearZ, side, spec.bogie);
      }
    });
    return { noseX, noseHitY, mainStruts };
  }

  function buildAeroRigFromBlueprint(spec, aeroBlueprint, sharedMats, engHex, tipHex) {
    const { wingStations, nacelleAnchors, wingTipAnchor } = aeroBlueprint;
    const maxAniso = (sharedMats.wing && sharedMats.wing.map && sharedMats.wing.map.anisotropy) || 4;
    const aeroGroup = new THREE.Group();
    aeroGroup.name = `aeroRig_${spec.code}`;
    const detailGroup = new THREE.Group();
    detailGroup.name = `aeroDetail_${spec.code}`;
    aeroGroup.add(detailGroup);

    const flapMat = sharedMats.fairing || new THREE.MeshPhysicalMaterial({ color: 0xd8e0e8, roughness: 0.36, metalness: 0.14 });
    const trackMat = sharedMats.titanium;
    const spoilerTopMat = sharedMats.spoiler || new THREE.MeshPhysicalMaterial({ color: 0xcfd8e3, roughness: 0.38, metalness: 0.18 });
    const spoilerBotMat = sharedMats.exhaust;
    const bayMat = sharedMats.wheelBay;
    const chromeMat = sharedMats.chrome;

    if (!sharedCascadeMat) {
      sharedCascadeMat = new THREE.MeshStandardMaterial({
        map: makeCascadeVaneTexture(maxAniso), metalness: 0.72, roughness: 0.32, side: THREE.DoubleSide
      });
    }
    const revPlumeTex = getSharedRevPlumeTex();
    const safeEngHex = deepenRedHex(engHex || '#334155');
    const revSleeveMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(safeEngHex).convertSRGBToLinear(), roughness: 0.38, metalness: 0.12,
      clearcoat: 0.48, clearcoatRoughness: 0.24, side: THREE.DoubleSide
    });

    function interpStation(zAbs) {
      if (zAbs <= wingStations[0].z) return wingStations[0];
      if (zAbs >= wingStations[wingStations.length - 1].z) return wingStations[wingStations.length - 1];
      for (let i = 0; i < wingStations.length - 1; i++) {
        const a = wingStations[i], b = wingStations[i + 1];
        if (zAbs >= a.z && zAbs <= b.z) {
          const t = (zAbs - a.z) / Math.max(0.001, b.z - a.z);
          return {
            z: zAbs, xLE: a.xLE + (b.xLE - a.xLE) * t, xTE: a.xTE + (b.xTE - a.xTE) * t,
            chord: a.chord + (b.chord - a.chord) * t, yTE: a.yTE + (b.yTE - a.yTE) * t,
            ySpoil: a.ySpoil + (b.ySpoil - a.ySpoil) * t, yMid: a.yMid + (b.yMid - a.yMid) * t
          };
        }
      }
      return wingStations[wingStations.length - 1];
    }

    const flaps = [], spoilers = [], reversers = [], propWashRings = [];
    const halfSpan = spec.span * 0.5;
    const flapCount = spec.prop ? 2 : 3;
    const spoilerCount = spec.prop ? 2 : (spec.widthM > 4.5 ? 5 : 4);
    const flapZMin = Math.max(wingStations[0].z, halfSpan * 0.15);
    const flapZMax = Math.min(wingStations[wingStations.length - 1].z, halfSpan * 0.74);
    const spZMin = Math.max(wingStations[0].z + 0.3, halfSpan * 0.18);
    const spZMax = Math.min(wingStations[wingStations.length - 1].z - 0.3, halfSpan * 0.72);

    [-1, 1].forEach(side => {
      for (let fi = 0; fi < flapCount; fi++) {
        const z0 = flapZMin + (flapZMax - flapZMin) * (fi / flapCount) + 0.12;
        const z1 = flapZMin + (flapZMax - flapZMin) * ((fi + 1) / flapCount) - 0.12;
        if (z1 - z0 < 0.8) continue;
        const s0 = interpStation(z0), s1 = interpStation(z1);
        const pRoot = new THREE.Vector3(s0.xTE + s0.chord * 0.06, s0.yTE, side * z0);
        const pTip  = new THREE.Vector3(s1.xTE + s1.chord * 0.06, s1.yTE, side * z1);
        const mid = new THREE.Vector3().addVectors(pRoot, pTip).multiplyScalar(0.5);
        const segW = pRoot.distanceTo(pTip);
        const avgChord = (s0.chord + s1.chord) * 0.5;
        const fChord = avgChord * 0.26;
        const thick = Math.max(0.08, fChord * 0.10);

        const frame = new THREE.Group();
        frame.position.copy(mid);
        orientPanelFrame(frame, pRoot, pTip, side);
        frame.visible = false;

        const hinge = new THREE.Group();
        const fShape = new THREE.Shape();
        fShape.moveTo(0, thick * 0.45);
        fShape.quadraticCurveTo(-fChord * 0.35, thick * 0.72, -fChord, 0);
        fShape.lineTo(-fChord * 0.96, -thick * 0.16);
        fShape.quadraticCurveTo(-fChord * 0.35, -thick * 0.28, 0, -thick * 0.45);
        fShape.closePath();
        const fGeo = new THREE.ExtrudeGeometry(fShape, { depth: segW, bevelEnabled: false, curveSegments: 4 });
        fGeo.translate(0, 0, -segW * 0.5);
        const fMesh = new THREE.Mesh(fGeo, flapMat);
        fMesh.castShadow = true; fMesh.receiveShadow = true;
        hinge.add(fMesh);

        const nRails = segW > 3.8 ? 3 : 2;
        for (let ri = 0; ri < nRails; ri++) {
          const rz = -segW * 0.34 + (segW * 0.68) * (nRails === 1 ? 0.5 : ri / (nRails - 1));
          const rail = new THREE.Mesh(new THREE.BoxGeometry(fChord * 0.66, thick * 0.48, Math.max(0.08, fChord * 0.05)), trackMat);
          rail.position.set(-fChord * 0.28, -thick * 0.52, rz);
          hinge.add(rail);
        }
        frame.add(hinge);
        aeroGroup.add(frame);
        flaps.push({ frame, hinge, fChord });
      }

      for (let si = 0; si < spoilerCount; si++) {
        const z0 = spZMin + (spZMax - spZMin) * (si / spoilerCount) + 0.09;
        const z1 = spZMin + (spZMax - spZMin) * ((si + 1) / spoilerCount) - 0.09;
        if (z1 - z0 < 0.65) continue;
        const s0 = interpStation(z0), s1 = interpStation(z1);
        const pRoot = new THREE.Vector3(s0.xTE + s0.chord * 0.32, s0.ySpoil + 0.04, side * z0);
        const pTip  = new THREE.Vector3(s1.xTE + s1.chord * 0.32, s1.ySpoil + 0.04, side * z1);
        const mid = new THREE.Vector3().addVectors(pRoot, pTip).multiplyScalar(0.5);
        const segW = pRoot.distanceTo(pTip);
        const avgChord = (s0.chord + s1.chord) * 0.5;
        const sChord = avgChord * 0.175;
        const pThick = Math.max(0.05, sChord * 0.055);

        const frame = new THREE.Group();
        frame.position.copy(mid);
        orientPanelFrame(frame, pRoot, pTip, side);
        frame.visible = false;

        const bay = new THREE.Mesh(new THREE.BoxGeometry(sChord * 0.96, 0.025, segW * 0.96), bayMat);
        bay.position.set(-sChord * 0.48, -0.015, 0);
        frame.add(bay);

        const hinge = new THREE.Group();
        const topPanel = new THREE.Mesh(new THREE.BoxGeometry(sChord, pThick * 0.55, segW), spoilerTopMat);
        topPanel.position.set(-sChord * 0.5, pThick * 0.25, 0);
        const botPanel = new THREE.Mesh(new THREE.BoxGeometry(sChord * 0.96, pThick * 0.50, segW * 0.96), spoilerBotMat);
        botPanel.position.set(-sChord * 0.5, -pThick * 0.22, 0);
        hinge.add(topPanel, botPanel);
        frame.add(hinge);

        const actLen = sChord * 0.62;
        const actGeo = new THREE.CylinderGeometry(Math.max(0.025, pThick * 0.35), Math.max(0.025, pThick * 0.35), actLen, 6);
        actGeo.translate(0, actLen * 0.5, 0);
        const actuator = new THREE.Mesh(actGeo, chromeMat);
        actuator.position.set(-sChord * 0.24, -0.01, 0);
        actuator.rotation.z = 0.52;
        actuator.scale.y = 0.1;
        frame.add(actuator);

        aeroGroup.add(frame);
        spoilers.push({ frame, hinge, actuator, sChord });
      }
    });

    if (!spec.prop) {
      nacelleAnchors.forEach(nac => {
        const r = nac.r;
        const revGroup = new THREE.Group();
        revGroup.position.set(nac.x - spec.engL * 0.36, nac.y, nac.z);
        revGroup.visible = false;

        const cascLen = spec.engL * 0.32;
        const cascGeo = new THREE.CylinderGeometry(r * 1.008, r * 0.982, cascLen, 18, 1, true);
        cascGeo.rotateZ(Math.PI / 2);
        revGroup.add(new THREE.Mesh(cascGeo, sharedCascadeMat));

        const sleeveGroup = new THREE.Group();
        const slLen = spec.engL * 0.31;
        [0.14, Math.PI + 0.14].forEach(tStart => {
          const arcGeo = new THREE.CylinderGeometry(r * 1.056, r * 1.028, slLen, 12, 1, true, tStart, Math.PI - 0.28);
          arcGeo.rotateZ(Math.PI / 2);
          sleeveGroup.add(new THREE.Mesh(arcGeo, revSleeveMat));
        });
        const collarGeo = new THREE.TorusGeometry(r * 1.030, Math.max(0.03, r * 0.032), 6, 18);
        collarGeo.rotateY(Math.PI / 2);
        const collar = new THREE.Mesh(collarGeo, trackMat);
        collar.position.x = -slLen * 0.49;
        sleeveGroup.add(collar);
        revGroup.add(sleeveGroup);

        const plumeMat = new THREE.MeshBasicMaterial({
          map: revPlumeTex, color: 0xe2e8f0, transparent: true, opacity: 0.0,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
        });
        const plumes = [];
        [-1, 1].forEach(ps => {
          const pGeo = new THREE.ConeGeometry(r * 1.15, r * 3.1, 8, 1, true);
          pGeo.translate(0, r * 1.55, 0);
          const pm = new THREE.Mesh(pGeo, plumeMat);
          pm.position.set(cascLen * 0.15, 0, ps * r * 0.92);
          pm.rotation.z = -1.02; pm.rotation.y = ps * 0.42; pm.visible = false;
          revGroup.add(pm); plumes.push(pm);
        });
        aeroGroup.add(revGroup);
        reversers.push({ revGroup, sleeveGroup, plumes, plumeMat, slideMax: spec.engL * 0.36 });
      });
    } else {
      nacelleAnchors.forEach(nac => {
        const ringMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide });
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 1.85, 18), ringMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(nac.x + 0.15, nac.y, nac.z);
        ring.visible = false;
        aeroGroup.add(ring);
        propWashRings.push({ ring, ringMat });
      });
    }

    // Sculpted Airbus Sharklets for A320 / A321 (FR24 base GLBs have flat wingtips!)
    if ((spec.code === 'A320' || spec.code === 'A321') && wingTipAnchor) {
      const shMat = new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(deepenRedHex(tipHex || engHex || '#334155')).convertSRGBToLinear(),
        roughness: 0.34, metalness: 0.12, clearcoat: 0.56, clearcoatRoughness: 0.20, side: THREE.DoubleSide
      });
      const rC = Math.max(1.35, Math.min(2.05, wingTipAnchor.chord * 0.96));
      const hS = spec.code === 'A321' ? 2.42 : 2.34;
      const tC = rC * 0.30;
      const shShape = new THREE.Shape();
      // X = chord forward (+X LE, -X TE), Y = vertical height upward
      shShape.moveTo(0, 0);
      shShape.quadraticCurveTo(-rC * 0.18, hS * 0.48, -rC * 0.66, hS);
      shShape.lineTo(-rC * 0.66 - tC, hS * 0.985);
      shShape.quadraticCurveTo(-rC * 0.88, hS * 0.35, -rC, 0);
      shShape.closePath();
      const shGeo = new THREE.ExtrudeGeometry(shShape, {
        depth: 0.085, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, curveSegments: 10
      });
      shGeo.translate(0, 0, -0.0425);
      [-1, 1].forEach(side => {
        const shMesh = new THREE.Mesh(shGeo, shMat);
        shMesh.name = `sharklet_${side > 0 ? 'R' : 'L'}`;
        shMesh.position.set(wingTipAnchor.xLE, wingTipAnchor.y - 0.06, side * (wingTipAnchor.z - 0.08));
        shMesh.rotation.x = side * 0.19; // authentic slight outward cant (~11°)
        shMesh.castShadow = true; shMesh.receiveShadow = true;
        aeroGroup.add(shMesh);
      });
    }

    return { aeroGroup, detailGroup, flaps, spoilers, reversers, propWashRings, revSleeveMat };
  }

  function buildGearRigFromBlueprint(spec, gearBlueprint, sharedMats, bellyHex) {
    const group = new THREE.Group();
    group.name = `rayGear_${spec.code}`;
    const doors = [], mainRetracts = [], bogies = [], wheels = [], brakeGlowSprites = [];
    const doorMat = new THREE.MeshPhysicalMaterial({ color: bellyHex || '#dce3ea', roughness: 0.34, metalness: 0.08, clearcoat: 0.50 });
    const brakeDiscMat = new THREE.MeshStandardMaterial({
      color: 0x242932, emissive: new THREE.Color(0xff3800), emissiveIntensity: 0.0,
      roughness: 0.72, metalness: 0.48
    });
    const caliperMat = sharedMats.titanium;
    const glowTex = getSharedBrakeGlowTex();
    const detailGearGroup = new THREE.Group();

    function makeTire(radius, width, withBrakeSide) {
      const g = new THREE.Group();
      const spinGroup = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, width, 16), sharedMats.rubber);
      tire.rotation.x = Math.PI / 2; tire.castShadow = true;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width + 0.02, 12), sharedMats.chrome);
      rim.rotation.x = Math.PI / 2;
      spinGroup.add(tire, rim);
      if (withBrakeSide) {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width * 0.38, 12), brakeDiscMat);
        disc.rotation.x = Math.PI / 2; disc.position.z = withBrakeSide * width * 0.36;
        spinGroup.add(disc);
      }
      g.add(spinGroup);
      wheels.push(spinGroup);
      if (withBrakeSide) {
        const cal = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.38, radius * 0.28, width * 0.42), caliperMat);
        cal.position.set(-radius * 0.42, radius * 0.24, withBrakeSide * width * 0.44);
        g.add(cal);
      }
      return g;
    }

    const { noseX, noseHitY, mainStruts } = gearBlueprint;
    const ngTopY = noseHitY + 0.45;
    const noseRetractPivot = new THREE.Group();
    noseRetractPivot.position.set(noseX, ngTopY, 0);
    const noseSteerGroup = new THREE.Group();
    noseRetractPivot.add(noseSteerGroup);
    const ngAxleY = -ngTopY + spec.noseTireR;
    const strutR = Math.max(0.09, spec.noseTireR * 0.36);

    const ngOuter = new THREE.Mesh(new THREE.CylinderGeometry(strutR, strutR * 1.1, Math.abs(ngAxleY) * 0.65, 10), sharedMats.strutWhite);
    ngOuter.position.y = ngAxleY * 0.32;
    const ngPiston = new THREE.Mesh(new THREE.CylinderGeometry(strutR * 0.68, strutR * 0.68, Math.abs(ngAxleY) * 0.46, 10), sharedMats.chrome);
    ngPiston.position.y = ngAxleY * 0.77;
    const ngAxle = new THREE.Mesh(new THREE.CylinderGeometry(strutR * 0.48, strutR * 0.48, spec.noseTireR * 1.9, 8), sharedMats.titanium);
    ngAxle.rotation.x = Math.PI / 2; ngAxle.position.y = ngAxleY;
    const ntL = makeTire(spec.noseTireR, spec.noseTireR * 0.62, 0); ntL.position.set(0, ngAxleY, -spec.noseTireR * 0.70);
    const ntR = makeTire(spec.noseTireR, spec.noseTireR * 0.62, 0); ntR.position.set(0, ngAxleY, spec.noseTireR * 0.70);
    const taxiLight = new THREE.Mesh(new THREE.SphereGeometry(strutR * 0.45, 6, 6), sharedMats.taxiBulb);
    taxiLight.position.set(strutR * 1.25, ngAxleY * 0.48, 0);
    noseSteerGroup.add(ngOuter, ngPiston, ngAxle, ntL, ntR, taxiLight);
    // Scissor links & brace
    const ngSc1 = new THREE.Mesh(new THREE.BoxGeometry(strutR * 2.1, strutR * 0.44, strutR * 0.40), sharedMats.strutWhite);
    ngSc1.position.set(-strutR * 1.1, ngAxleY * 0.64, 0); ngSc1.rotation.z = 0.55;
    const ngSc2 = new THREE.Mesh(new THREE.BoxGeometry(strutR * 2.1, strutR * 0.44, strutR * 0.40), sharedMats.strutWhite);
    ngSc2.position.set(-strutR * 1.1, ngAxleY * 0.80, 0); ngSc2.rotation.z = -0.55;
    noseSteerGroup.add(ngSc1, ngSc2);
    group.add(noseRetractPivot);

    [-1, 1].forEach(s => {
      const dp = new THREE.Group();
      dp.position.set(noseX, noseHitY + 0.05, s * spec.noseTireR * 1.28);
      const door = new THREE.Mesh(new THREE.BoxGeometry(spec.noseTireR * 4.6, 0.06, spec.noseTireR * 1.1), doorMat);
      door.position.y = -spec.noseTireR * 0.52; door.rotation.x = s * 1.48;
      dp.add(door); group.add(dp);
      doors.push({ g: dp, pivot: dp, side: s });
    });

    mainStruts.forEach(ms => {
      const { mx, mz, hitY, side, bogieType } = ms;
      const topY = hitY + 0.48;
      const mg = new THREE.Group();
      mg.position.set(mx, topY, side * mz);
      const axleY = -topY + spec.tireR;
      const mStrutR = Math.max(0.11, spec.tireR * 0.34);

      const strut = new THREE.Mesh(new THREE.CylinderGeometry(mStrutR, mStrutR * 1.1, Math.abs(axleY) * 0.68, 10), sharedMats.strutWhite);
      strut.position.y = axleY * 0.34;
      const piston = new THREE.Mesh(new THREE.CylinderGeometry(mStrutR * 0.72, mStrutR * 0.72, Math.abs(axleY) * 0.44, 10), sharedMats.chrome);
      piston.position.y = axleY * 0.78;
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(mStrutR * 0.35, mStrutR * 0.35, Math.abs(axleY) * 0.78, 6), sharedMats.strutWhite);
      brace.position.set(0, axleY * 0.32, -side * Math.min(1.2, mz * 0.26)); brace.rotation.x = side * 0.72;
      mg.add(strut, piston, brace);

      const bogie = new THREE.Group();
      bogie.position.y = axleY;
      const tW = spec.tireR * 0.64;
      const axleXs = bogieType === 'hex' ? [-spec.tireR * 2.55, 0, spec.tireR * 2.55]
        : (bogieType === 'twin' ? [0] : [-spec.tireR * 1.38, spec.tireR * 1.38]);
      if (axleXs.length > 1) {
        bogie.add(new THREE.Mesh(new THREE.BoxGeometry((axleXs[axleXs.length - 1] - axleXs[0]) + spec.tireR * 0.7, spec.tireR * 0.30, spec.tireR * 0.46), sharedMats.strutWhite));
      }
      axleXs.forEach(ax => {
        const axle = new THREE.Mesh(new THREE.CylinderGeometry(mStrutR * 0.45, mStrutR * 0.45, spec.tireR * 2.35, 8), sharedMats.titanium);
        axle.rotation.x = Math.PI / 2; axle.position.x = ax;
        const w1 = makeTire(spec.tireR, tW, +1); w1.position.set(ax, 0, -spec.tireR * 0.85);
        const w2 = makeTire(spec.tireR, tW, -1); w2.position.set(ax, 0, spec.tireR * 0.85);
        bogie.add(axle, w1, w2);
      });

      const bGlow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: 0xff5a1f, transparent: true, opacity: 0.0,
        blending: THREE.AdditiveBlending, depthWrite: false
      }));
      const glowScale = Math.max(2.0, spec.tireR * (axleXs.length > 1 ? 5.6 : 3.4));
      bGlow.scale.set(glowScale, glowScale * 0.65, 1); bGlow.visible = false;
      bogie.add(bGlow); brakeGlowSprites.push(bGlow);

      mg.add(bogie); group.add(mg);
      mainRetracts.push({ pivot: mg, side });
      bogies.push(bogie);
    });

    return {
      group, detailGearGroup, doors, noseDoors: doors, doorMat,
      noseRetractPivot, noseSteerGroup, mainRetracts, bogies,
      wheels, brakeDiscMat, brakeGlowSprites
    };
  }

  function updateAeroAndGearState(gearRig, aeroRig, st) {
    const gDep = st.gearDeploy !== undefined ? st.gearDeploy : 1.0;
    const flapDep = st.flapDeploy || 0.0;
    const spDep = st.spoilerDeploy || 0.0;
    const revDep = st.revDeploy || 0.0;
    const revThrust = !!st.revThrust;
    const nSteer = st.noseSteer || 0.0;
    const bTilt = st.bogieTilt || 0.0;
    const bHeat = Math.max(0, Math.min(1, st.brakeHeat || 0.0));
    const wSpin = st.wheelSpin || 0.0;
    const liftY = st.liftY || 0.0;

    if (gearRig) {
      const doorOpen = liftY > 0.02 ? (1.0 - gDep) : Math.sin(gDep * Math.PI);
      const gearAngle = (1.0 - gDep) * Math.PI * 0.50;
      if (gearRig.group) gearRig.group.visible = gDep > 0.04;
      if (gearRig.noseRetractPivot) gearRig.noseRetractPivot.rotation.z = -gearAngle;
      if (gearRig.noseSteerGroup) gearRig.noseSteerGroup.rotation.y = nSteer;
      if (gearRig.doors) gearRig.doors.forEach(item => { item.g.rotation.x = item.side * (doorOpen * 1.48); });
      if (gearRig.mainRetracts) gearRig.mainRetracts.forEach(mr => { mr.pivot.rotation.x = mr.side * gearAngle; });
      if (gearRig.bogies) gearRig.bogies.forEach(bg => { bg.rotation.z = bTilt; });
      if (gearRig.wheels && wSpin !== 0) gearRig.wheels.forEach(w => { w.rotation.z -= wSpin; });
      if (gearRig.brakeDiscMat) {
        const hot = Math.pow(bHeat, 1.35);
        gearRig.brakeDiscMat.emissiveIntensity = hot * 2.85;
        gearRig.brakeDiscMat.emissive.setRGB(1.0, 0.16 + 0.34 * hot, 0.02 + 0.06 * hot);
      }
      if (gearRig.brakeGlowSprites) {
        const showGlow = gDep > 0.5 && bHeat > 0.22;
        gearRig.brakeGlowSprites.forEach(sp => {
          sp.visible = showGlow;
          if (showGlow) sp.material.opacity = Math.min(0.68, (bHeat - 0.22) * 0.85);
        });
      }
    }

    if (aeroRig) {
      const showFlap = flapDep > 0.015;
      aeroRig.flaps.forEach(f => {
        f.frame.visible = showFlap;
        if (showFlap) {
          f.hinge.position.set(-flapDep * f.fChord * 0.56, -flapDep * f.fChord * 0.24, 0);
          f.hinge.rotation.z = flapDep * 0.64;
        }
      });
      const showSp = spDep > 0.015;
      aeroRig.spoilers.forEach(s => {
        s.frame.visible = showSp;
        if (showSp) {
          s.hinge.rotation.z = -spDep * 1.02;
          s.actuator.scale.y = 0.18 + spDep * 1.02;
          s.actuator.rotation.z = 0.52 - spDep * 0.26;
        }
      });
      const showRev = revDep > 0.02;
      aeroRig.reversers.forEach(rv => {
        rv.revGroup.visible = showRev;
        if (showRev) {
          rv.sleeveGroup.position.x = -revDep * rv.slideMax;
          const pOn = revThrust && revDep > 0.45;
          rv.plumeMat.opacity = pOn ? Math.min(0.55, (revDep - 0.40) * 0.88) : 0.0;
          rv.plumes.forEach(pm => { pm.visible = pOn; });
        }
      });
      if (aeroRig.propWashRings && aeroRig.propWashRings.length) {
        const pOn = revThrust && revDep > 0.45;
        aeroRig.propWashRings.forEach(pr => {
          pr.ring.visible = pOn;
          if (pOn) pr.ringMat.opacity = Math.min(0.28, (revDep - 0.42) * 0.45);
        });
      }
    }
  }

  // ---- 69-Airline Livery Canvas Generators (synced with approved preview!) ----
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  function drawGoldenLotus(ctx, cx, cy, r, color) {
    ctx.save(); ctx.translate(cx, cy); ctx.fillStyle = color;
    ctx.beginPath(); ctx.moveTo(0, -r);
    ctx.bezierCurveTo(r * 0.38, -r * 0.4, r * 0.34, r * 0.25, 0, r * 0.55);
    ctx.bezierCurveTo(-r * 0.34, r * 0.25, -r * 0.38, -r * 0.4, 0, -r); ctx.fill();
    [-1, 1].forEach(s => {
      ctx.beginPath(); ctx.moveTo(s * r * 0.12, r * 0.42);
      ctx.bezierCurveTo(s * r * 0.55, -r * 0.05, s * r * 0.85, -r * 0.52, s * r * 0.92, -r * 0.62);
      ctx.bezierCurveTo(s * r * 0.72, r * 0.18, s * r * 0.42, r * 0.56, s * r * 0.06, r * 0.62); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s * r * 0.18, r * 0.56);
      ctx.bezierCurveTo(s * r * 0.68, r * 0.32, s * r * 1.1, r * 0.05, s * r * 1.2, -r * 0.08);
      ctx.bezierCurveTo(s * r * 0.96, r * 0.45, s * r * 0.58, r * 0.72, s * r * 0.1, r * 0.68); ctx.fill();
    });
    ctx.restore();
  }

  function drawSunPhuQuocEmblem(ctx, cx, cy, r) {
    ctx.save(); ctx.translate(cx, cy);
    for (let i = 0; i < 9; i++) {
      ctx.save(); ctx.rotate((i / 9) * Math.PI * 2);
      const g = ctx.createLinearGradient(0, -r * 0.2, 0, -r * 1.15);
      g.addColorStop(0, '#c8102e'); g.addColorStop(0.45, '#f97316'); g.addColorStop(1, '#fbbf24');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(0, -r * 0.28);
      ctx.bezierCurveTo(r * 0.26, -r * 0.45, r * 0.42, -r * 0.85, r * 0.12, -r * 1.10);
      ctx.bezierCurveTo(-r * 0.08, -r * 0.88, -r * 0.14, -r * 0.52, 0, -r * 0.28); ctx.fill();
      ctx.restore();
    }
    ctx.fillStyle = '#facc15'; ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawFlag(ctx, x, y, w, h, code) {
    ctx.save();
    if (code === 'VN') {
      ctx.fillStyle = '#da251d'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffcd00'; ctx.beginPath();
      const cx = x + w * 0.5, cy = y + h * 0.5, r = h * 0.34;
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
      ctx.fillStyle = '#b22234'; for (let i = 0; i < 7; i += 2) ctx.fillRect(x, y + (i / 7) * h, w, h / 7);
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
      ctx.fillStyle = '#ffffff'; for (let i = 1; i < 6; i += 2) ctx.fillRect(x, y + (i / 6) * h, w, h / 6);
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
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y + h * 0.2, w * 0.45, h * 0.12);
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
    ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1.0; ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function getFuseEmissiveTex(typeKey, spec) {
    if (fuseEmCache.has(typeKey)) return fuseEmCache.get(typeKey);
    const W = 1024, H = 256;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
    const doorUs = spec.cargo
      ? [0.83]
      : (spec.doors >= 5 ? [0.18, 0.36, 0.52, 0.68, 0.83]
        : (spec.doors === 4 ? [0.20, 0.42, 0.64, 0.83]
          : (spec.doors === 3 ? [0.22, 0.54, 0.82] : [0.23, 0.81])));
    if (!spec.cargo) {
      const stepU = 0.66 / spec.len;
      for (let u = 0.22; u <= 0.80; u += stepU) {
        if (doorUs.some(d => Math.abs(u - d) < 0.022)) continue;
        const shaded = Math.sin(u * 185) > 0.72;
        ctx.fillStyle = shaded ? '#3a2b1c' : '#ffd27a';
        roundRect(ctx, u * W - 2, H * 0.49, 4, 7, 1.8); ctx.fill();
      }
    }
    doorUs.forEach(u => {
      ctx.fillStyle = '#ffd27a';
      roundRect(ctx, u * W - 2, H * 0.44, 4, 5.5, 1.2); ctx.fill();
    });
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding; tex.flipY = true;
    fuseEmCache.set(typeKey, tex);
    return tex;
  }

  // 2-band stacked 2048×1024 fuselage texture (top=Starboard +Z, bottom=Port -Z)!
  // Continuous _fu (0=tail -> 1=nose) across z=0 -> ZERO centerline streak & Port reads L->R!
  function buildFuseSideTexture(spec, lv, maxAniso) {
    const W = 2048, HH = 512;
    const c = document.createElement('canvas'); c.width = W; c.height = HH * 2;
    const ctx = c.getContext('2d');

    function paintBand(yOff, isPort) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, yOff, W, HH); ctx.clip(); ctx.translate(0, yOff);
      const H = HH;
      const body = lv.body || '#ffffff', belly = lv.belly || '#e2e8f0', tail = lv.tail || '#1e293b', accent = lv.accent || '#d8a63c';
      ctx.fillStyle = body; ctx.fillRect(0, 0, W, H);

      const bellyBaseY = (lv.logo === 'starlux' || lv.logo === 'lotus' || lv.logo === 'ups') ? H * 0.66 : H * 0.74;
      ctx.fillStyle = belly;
      ctx.beginPath();
      ctx.moveTo(0, bellyBaseY); ctx.lineTo(W * 0.74, bellyBaseY);
      ctx.quadraticCurveTo(W * 0.80, H * 0.96, W * 0.85, H);
      ctx.lineTo(0, H); ctx.closePath(); ctx.fill();

      if (lv.logo === 'vietjet') {
        ctx.fillStyle = '#b8141c';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.40, 0); ctx.lineTo(W * 0.22, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.moveTo(W * 0.34, 0); ctx.lineTo(W * 0.43, 0); ctx.lineTo(W * 0.25, H); ctx.lineTo(W * 0.16, H); ctx.closePath(); ctx.fill();
      } else if (lv.logo === 'lotus') {
        ctx.fillStyle = '#004f68'; ctx.fillRect(0, 0, W, H * 0.65);
        ctx.fillStyle = '#efead8'; ctx.fillRect(0, H * 0.65, W, H * 0.35);
        ctx.fillStyle = '#d8a63c'; ctx.fillRect(0, H * 0.635, W, 11);
      } else if (lv.logo === 'korean2025') {
        const kg = ctx.createLinearGradient(0, 0, 0, H * 0.70);
        kg.addColorStop(0, '#6bb5e2'); kg.addColorStop(1, '#4c98c8');
        ctx.fillStyle = kg; ctx.fillRect(0, 0, W, H * 0.60);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, H * 0.60, W, H * 0.40);
        ctx.fillStyle = '#002554'; ctx.fillRect(0, H * 0.59, W, 6);
      } else if (lv.logo === 'sia') {
        ctx.fillStyle = '#072146'; ctx.fillRect(0, H * 0.58, W * 0.88, 18);
        ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, H * 0.555, W * 0.88, 11);
      } else if (lv.logo === 'bamboo') {
        ctx.fillStyle = '#007a36';
        ctx.beginPath(); ctx.moveTo(0, H * 0.18); ctx.quadraticCurveTo(W * 0.25, H * 0.55, W * 0.42, H * 0.66); ctx.lineTo(0, H * 0.66); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#008fd0';
        ctx.beginPath(); ctx.moveTo(0, H * 0.45); ctx.quadraticCurveTo(W * 0.28, H * 0.62, W * 0.48, H * 0.66); ctx.lineTo(0, H * 0.66); ctx.closePath(); ctx.fill();
      } else if (lv.logo === 'starlux') {
        ctx.fillStyle = '#c5a265'; ctx.fillRect(0, H * 0.645, W * 0.86, 10);
      } else if (lv.logo === 'etihad') {
        ctx.fillStyle = '#4a3520';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.28, 0); ctx.lineTo(W * 0.12, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#b89758';
        ctx.beginPath(); ctx.moveTo(W * 0.24, 0); ctx.lineTo(W * 0.34, 0); ctx.lineTo(W * 0.18, H); ctx.lineTo(W * 0.08, H); ctx.closePath(); ctx.fill();
      } else if (lv.logo === 'airindia') {
        ctx.fillStyle = '#4b1139';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.26, 0); ctx.lineTo(W * 0.14, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#b81028';
        ctx.beginPath(); ctx.moveTo(W * 0.22, 0); ctx.lineTo(W * 0.30, 0); ctx.lineTo(W * 0.18, H); ctx.lineTo(W * 0.10, H); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#d4af37'; ctx.fillRect(0, H * 0.64, W * 0.85, 7);
      } else if (lv.logo === 'dhl') {
        ctx.fillStyle = '#cc0912';
        ctx.fillRect(0, H * 0.50, W * 0.26, 10); ctx.fillRect(0, H * 0.54, W * 0.24, 10); ctx.fillRect(0, H * 0.58, W * 0.22, 10);
      } else if (lv.logo === 'ups') {
        ctx.fillStyle = '#ffb500'; ctx.fillRect(0, H * 0.645, W * 0.84, 11);
      } else if (lv.logo === 'sunphuquoc') {
        ctx.fillStyle = '#b81024'; ctx.fillRect(0, H * 0.66, W * 0.85, 6);
        ctx.fillStyle = '#f59e0b'; ctx.fillRect(0, H * 0.675, W * 0.85, 5);
      } else {
        ctx.fillStyle = accent; ctx.fillRect(0, H * 0.65, W * 0.85, 9);
        ctx.fillStyle = deepenRedHex(tail); ctx.fillRect(0, H * 0.67, W * 0.85, 5);
      }
      if (lv.logo === 'vietjet') { ctx.fillStyle = body; ctx.fillRect(W * 0.86, 0, W * 0.14, H); }

      const shade = ctx.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0.0, 'rgba(255,255,255,0.16)'); shade.addColorStop(0.42, 'rgba(255,255,255,0.0)');
      shade.addColorStop(0.75, 'rgba(0,0,0,0.05)'); shade.addColorStop(1.0, 'rgba(0,0,0,0.22)');
      ctx.fillStyle = shade; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(15,23,42,0.06)'; ctx.lineWidth = 1.2;
      for (let x = 80; x < W - 80; x += 72) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }

      const doorUs = spec.cargo
        ? [0.83]
        : (spec.doors >= 5 ? [0.18, 0.36, 0.52, 0.68, 0.83]
          : (spec.doors === 4 ? [0.20, 0.42, 0.64, 0.83]
            : (spec.doors === 3 ? [0.22, 0.54, 0.82] : [0.23, 0.81])));

      if (!spec.cargo) {
        const stepU = 0.66 / spec.len;
        for (let u = 0.22; u <= 0.80; u += stepU) {
          if (doorUs.some(d => Math.abs(u - d) < 0.022)) continue;
          const shaded = Math.sin(u * 185) > 0.72;
          ctx.fillStyle = shaded ? '#475569' : '#0f172a';
          roundRect(ctx, u * W - 4, H * 0.49, 8, 14, 3.5); ctx.fill();
          ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 0.8; ctx.stroke();
        }
      } else {
        ctx.strokeStyle = 'rgba(15,23,42,0.48)'; ctx.lineWidth = 3.0;
        ctx.strokeRect(W * 0.62, H * 0.34, W * 0.075, H * 0.28);
      }

      const darkBody = /^#(00|07|0b|0c|11|1c|2b)/i.test(body) || lv.logo === 'lotus' || lv.logo === 'korean2025';
      doorUs.forEach(u => {
        ctx.strokeStyle = darkBody ? 'rgba(255,255,255,0.52)' : 'rgba(15,23,42,0.48)';
        ctx.lineWidth = 2.0; roundRect(ctx, u * W - 14, H * 0.37, 28, H * 0.27, 5); ctx.stroke();
        ctx.fillStyle = '#0f172a'; roundRect(ctx, u * W - 4, H * 0.44, 8, 11, 2.5); ctx.fill();
      });

      function drawAtAnchor(cx, cy, drawFn) {
        ctx.save(); ctx.translate(cx, cy);
        if (isPort) ctx.scale(-1, 1);
        drawFn(); ctx.restore();
      }

      ctx.textBaseline = 'bottom';
      const titleY = spec.cargo ? H * 0.46 : H * 0.34;
      const isSerif = lv.logo === 'lotus' || lv.logo === 'emirates' || lv.logo === 'sia';
      if (lv.logo === 'fedex') {
        drawAtAnchor(W * 0.64, titleY + 14, () => {
          ctx.textAlign = 'right'; ctx.fillStyle = '#4d148c'; ctx.font = '900 72px "Segoe UI", Arial, sans-serif'; ctx.fillText('Fed', 0, 0);
          ctx.textAlign = 'left'; ctx.fillStyle = '#ff6600'; ctx.fillText('Ex', 0, 0);
        });
      } else if (lv.logo === 'dhl') {
        drawAtAnchor(W * 0.55, titleY + 16, () => {
          ctx.textAlign = 'center'; ctx.fillStyle = '#cc0912'; ctx.font = 'italic 900 78px Arial, sans-serif'; ctx.fillText('DHL', 0, 0);
        });
      } else if (lv.logo === 'korean2025') {
        drawAtAnchor(W * 0.66, titleY + 8, () => {
          ctx.textAlign = 'center'; ctx.fillStyle = '#002554'; ctx.font = '800 58px "Segoe UI", Arial, sans-serif'; ctx.fillText('KOREAN', 0, 0);
        });
      } else {
        drawAtAnchor(W * 0.67, titleY, () => {
          ctx.textAlign = 'center'; ctx.fillStyle = deepenRedHex(lv.textColor || '#0f172a');
          const fontSize = spec.cargo ? 58 : (lv.name.length > 14 ? 40 : 48);
          ctx.font = `800 ${fontSize}px ${isSerif ? '"Georgia", serif' : '"Segoe UI", Arial, sans-serif'}`;
          ctx.fillText(lv.name || '', 0, 0);
        });
      }
      if (lv.logo === 'lotus') drawAtAnchor(W * 0.535, H * 0.27, () => drawGoldenLotus(ctx, 0, 0, 22, '#f2c14e'));
      if (lv.logo === 'sunphuquoc') drawAtAnchor(W * 0.515, H * 0.275, () => drawSunPhuQuocEmblem(ctx, 0, 0, 21));

      drawAtAnchor(W * 0.28, H * 0.34, () => {
        ctx.textAlign = 'center'; ctx.fillStyle = darkBody ? '#ffffff' : '#1e293b';
        ctx.font = '700 22px ui-monospace, monospace'; ctx.fillText(lv.reg || '', 0, 0);
      });
      drawAtAnchor(W * 0.335 + 18, H * 0.295 + 11.5, () => drawFlag(ctx, -18, -11.5, 36, 23, lv.flag || 'VN'));
      ctx.restore();
    }

    paintBand(0, false);
    paintBand(HH, true);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = maxAniso; tex.encoding = THREE.sRGBEncoding; tex.flipY = true;
    return tex;
  }

  function buildTailEmblemTexture(lv, maxAniso) {
    const S = 512;
    const c = document.createElement('canvas'); c.width = S; c.height = S * 2;
    const ctx = c.getContext('2d');

    function paintTail(yOff, isPort) {
      ctx.save(); ctx.beginPath(); ctx.rect(0, yOff, S, S); ctx.clip(); ctx.translate(0, yOff);
      ctx.fillStyle = deepenRedHex(lv.tail || '#1e293b'); ctx.fillRect(0, 0, S, S);
      const g = ctx.createLinearGradient(0, 0, S, S);
      g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0.18)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
      function drawCentered(cx, cy, fn) { ctx.save(); ctx.translate(cx, cy); if (isPort) ctx.scale(-1, 1); fn(); ctx.restore(); }

      const lg = lv.logo;
      if (lg === 'lotus') drawCentered(215, 298, () => drawGoldenLotus(ctx, 0, 0, 108, '#f2c14e'));
      else if (lg === 'sunphuquoc') { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, S, S); drawCentered(210, 290, () => drawSunPhuQuocEmblem(ctx, 0, 0, 122)); }
      else if (lg === 'vietjet') {
        ctx.fillStyle = '#b8141c'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#ffcd00';
        ctx.beginPath(); ctx.moveTo(0, 390); ctx.lineTo(512, 110); ctx.lineTo(512, 215); ctx.lineTo(0, 495); ctx.closePath(); ctx.fill();
      } else if (lg === 'bamboo') {
        ctx.fillStyle = '#00843d'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#0099d8';
        ctx.beginPath(); ctx.moveTo(140, 450); ctx.quadraticCurveTo(255, 260, 395, 70); ctx.lineTo(445, 130); ctx.quadraticCurveTo(300, 320, 215, 470); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#84cc16'; ctx.beginPath(); ctx.moveTo(85, 410); ctx.quadraticCurveTo(205, 240, 330, 60); ctx.lineTo(368, 105); ctx.quadraticCurveTo(240, 275, 145, 435); ctx.closePath(); ctx.fill();
      } else if (lg === 'vietravel') {
        ctx.fillStyle = '#0b2545'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#facc15';
        ctx.beginPath(); ctx.moveTo(90, 360); ctx.lineTo(410, 120); ctx.lineTo(340, 310); ctx.lineTo(250, 250); ctx.closePath(); ctx.fill();
      } else if (lg === 'pacific') {
        ctx.fillStyle = '#0c1f42'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#f97316';
        ctx.beginPath(); ctx.moveTo(0, 430); ctx.lineTo(512, 140); ctx.lineTo(512, 240); ctx.lineTo(0, 512); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.moveTo(0, 360); ctx.lineTo(512, 80); ctx.lineTo(512, 140); ctx.lineTo(0, 430); ctx.closePath(); ctx.fill();
      } else if (lg === 'korean2025') {
        ctx.fillStyle = '#5baee0'; ctx.fillRect(0, 0, S, S);
        drawCentered(185, 338, () => {
          ctx.strokeStyle = '#002554'; ctx.lineWidth = 26; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(0, 0, 50, -Math.PI * 0.85, Math.PI * 0.15); ctx.stroke();
          ctx.strokeStyle = '#e8f4fc'; ctx.lineWidth = 14;
          ctx.beginPath(); ctx.arc(0, 0, 50, Math.PI * 0.15, Math.PI * 1.15); ctx.stroke();
        });
      } else if (lg === 'airindia') {
        ctx.fillStyle = '#4b1139'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#b81028';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(290, 0); ctx.lineTo(180, 512); ctx.lineTo(0, 512); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#d4af37'; ctx.lineWidth = 26;
        ctx.beginPath(); ctx.moveTo(190, 430); ctx.lineTo(260, 120); ctx.quadraticCurveTo(320, 65, 380, 120); ctx.lineTo(435, 430); ctx.stroke();
      } else if (lg === 'etihad') {
        ctx.fillStyle = '#4a3520'; ctx.fillRect(0, 0, S, S);
        const colors = ['#b89758', '#d4bc84', '#6d5030', '#8f7245'];
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = colors[i % colors.length];
          ctx.beginPath(); ctx.moveTo(i * 90, 0); ctx.lineTo(i * 90 + 130, 260); ctx.lineTo(i * 90 + 30, 512); ctx.lineTo(i * 90 - 50, 250); ctx.closePath(); ctx.fill();
        }
      } else if (lg === 'starlux') {
        ctx.fillStyle = '#1c1b1a'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#c5a265';
        drawCentered(205, 290, () => { ctx.beginPath(); ctx.moveTo(-110, 120); ctx.lineTo(0, -145); ctx.lineTo(110, 120); ctx.lineTo(0, 45); ctx.closePath(); ctx.fill(); });
      } else if (lg === 'sia') {
        ctx.fillStyle = '#072146'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#f99f1c';
        ctx.beginPath(); ctx.moveTo(110, 375); ctx.bezierCurveTo(190, 260, 280, 170, 415, 100);
        ctx.bezierCurveTo(340, 210, 315, 270, 395, 355); ctx.bezierCurveTo(280, 315, 230, 330, 110, 375); ctx.fill();
      } else if (lg === 'emirates') {
        ctx.fillStyle = '#f7f8fa'; ctx.fillRect(0, 0, S, S);
        ctx.fillStyle = '#00732f'; ctx.fillRect(100, 100, 340, 72); ctx.fillStyle = '#ffffff'; ctx.fillRect(100, 172, 340, 72);
        ctx.fillStyle = '#111827'; ctx.fillRect(100, 244, 340, 72); ctx.fillStyle = '#b8141c'; ctx.fillRect(100, 100, 95, 216);
      } else if (lg === 'jal') {
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, S, S);
        drawCentered(205, 285, () => {
          ctx.fillStyle = '#b8141c'; ctx.beginPath(); ctx.arc(0, 0, 116, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = '#ffffff'; ctx.font = '800 54px Georgia, serif'; ctx.textAlign = 'center'; ctx.fillText('JAL', 0, 18);
        });
      } else if (lg === 'ana') {
        ctx.fillStyle = '#004b93'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#00a1de';
        ctx.beginPath(); ctx.moveTo(0, 370); ctx.lineTo(512, 80); ctx.lineTo(512, 185); ctx.lineTo(0, 475); ctx.closePath(); ctx.fill();
      } else if (lg === 'fedex') {
        ctx.fillStyle = '#4d148c'; ctx.fillRect(0, 0, S, S);
        drawCentered(205, 300, () => {
          ctx.fillStyle = '#ffffff'; ctx.font = '900 96px Arial, sans-serif'; ctx.textAlign = 'right'; ctx.fillText('Fed', 12, 0);
          ctx.fillStyle = '#ff6600'; ctx.textAlign = 'left'; ctx.fillText('Ex', 12, 0);
        });
      } else if (lg === 'ups') {
        ctx.fillStyle = '#3b200f'; ctx.fillRect(0, 0, S, S);
        drawCentered(205, 280, () => {
          ctx.fillStyle = '#ffb500';
          ctx.beginPath(); ctx.moveTo(-95, -135); ctx.lineTo(95, -135); ctx.lineTo(95, 25); ctx.quadraticCurveTo(0, 135, -95, 25); ctx.closePath(); ctx.fill();
          ctx.fillStyle = '#3b200f'; ctx.font = '900 72px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('UPS', 0, 18);
        });
      } else if (lg === 'cargolux') {
        ctx.fillStyle = '#b8141c'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#003b71'; ctx.fillRect(0, 355, S, 157);
        drawCentered(200, 285, () => { ctx.fillStyle = '#ffffff'; ctx.font = '900 84px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('CLX', 0, 0); });
      } else if (lg === 'dhl') {
        ctx.fillStyle = '#ffcc00'; ctx.fillRect(0, 0, S, S);
        drawCentered(205, 300, () => { ctx.fillStyle = '#b8141c'; ctx.font = 'italic 900 108px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('DHL', 0, 0); });
      } else if (lg === 'afr') {
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#002157'; ctx.fillRect(85, 80, 56, 350);
        ctx.fillStyle = '#b8141c'; ctx.beginPath(); ctx.moveTo(220, 430); ctx.lineTo(410, 80); ctx.lineTo(465, 80); ctx.lineTo(295, 430); ctx.closePath(); ctx.fill();
      } else if (lg === 'qantas' || lg === 'thy') {
        ctx.fillStyle = deepenRedHex(lv.tail || '#b8141c'); ctx.fillRect(0, 0, S, S);
        drawCentered(205, 290, () => {
          ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, 88, 0, Math.PI * 2); ctx.fill();
          if (lg === 'thy') { ctx.fillStyle = '#b8141c'; ctx.beginPath(); ctx.arc(28, 0, 68, 0, Math.PI * 2); ctx.fill(); }
        });
      } else if (lg === 'cathay') {
        ctx.fillStyle = '#006564'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#f8fafc';
        ctx.beginPath(); ctx.moveTo(140, 390); ctx.quadraticCurveTo(280, 250, 400, 95); ctx.quadraticCurveTo(260, 200, 140, 320); ctx.closePath(); ctx.fill();
      } else if (lg === 'malaysia') {
        ctx.fillStyle = '#f7f9fc'; ctx.fillRect(0, 0, S, S); ctx.fillStyle = '#002f6c';
        ctx.beginPath(); ctx.moveTo(90, 350); ctx.bezierCurveTo(220, 250, 320, 170, 440, 110); ctx.lineTo(440, 195); ctx.bezierCurveTo(320, 255, 220, 310, 120, 385); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#b8141c'; ctx.beginPath(); ctx.moveTo(130, 385); ctx.bezierCurveTo(250, 315, 340, 240, 440, 200); ctx.lineTo(440, 260); ctx.bezierCurveTo(340, 305, 240, 365, 165, 415); ctx.closePath(); ctx.fill();
      } else if (lg === 'scoot') {
        ctx.fillStyle = '#ffd100'; ctx.fillRect(0, 0, S, S);
        drawCentered(205, 295, () => { ctx.fillStyle = '#111827'; ctx.font = 'italic 900 88px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('scoot', 0, 0); });
      } else if (lg === 'jetstar') {
        ctx.fillStyle = '#ff5000'; ctx.fillRect(0, 0, S, S);
        drawCentered(205, 290, () => { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, 92, 0, Math.PI * 2); ctx.fill(); });
      } else {
        ctx.fillStyle = deepenRedHex(lv.tail || '#1e293b'); ctx.fillRect(0, 0, S, S); ctx.fillStyle = lv.accent || '#38bdf8';
        ctx.beginPath(); ctx.moveTo(0, 390); ctx.lineTo(512, 105); ctx.lineTo(512, 225); ctx.lineTo(0, 505); ctx.closePath(); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(15,23,42,0.28)'; ctx.lineWidth = 3.0;
      ctx.beginPath(); ctx.moveTo(S * 0.25, 0); ctx.lineTo(S * 0.25, S); ctx.stroke();
      ctx.restore();
    }

    paintTail(0, false);
    paintTail(S, true);

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = maxAniso; tex.encoding = THREE.sRGBEncoding; tex.flipY = true;
    return tex;
  }

  function getLiveryPack(template, livery, maxAniso) {
    const typeKey = template.spec.code;
    const livKey = `${livery.name || ''}|${livery.body || ''}|${livery.tail || ''}|${livery.eng || ''}|${livery.logo || ''}`;
    const cacheKey = `${typeKey}|${livKey}`;
    if (liveryPackCache.has(cacheKey)) return liveryPackCache.get(cacheKey);

    const spec = template.spec;
    const fuseTex = buildFuseSideTexture(spec, livery, maxAniso);
    const fuseEmTex = getFuseEmissiveTex(typeKey, spec);
    const tailTex = buildTailEmblemTexture(livery, maxAniso);
    const engHex = deepenRedHex(livery.eng || livery.tail || '#334155');
    const tipHex = deepenRedHex(livery.wingtip || livery.tail || '#334155');

    const uniforms = {
      uFuseMap: { value: fuseTex },
      uFuseEmMap: { value: fuseEmTex },
      uTailMap: { value: tailTex },
      uNightAmt: globalNightUniform,
      uEngColor: { value: new THREE.Color(engHex).convertSRGBToLinear() },
      uTipColor: { value: new THREE.Color(tipHex).convertSRGBToLinear() },
      uWingColor: { value: new THREE.Color(0xdce3ea).convertSRGBToLinear() },
      uLen: { value: spec.len },
      uHalfSpan: { value: spec.span * 0.5 },
      uFuseHalfW: { value: spec.widthM * 0.5 },
      uFuseBotY: { value: template.trueBellyY },
      uFuseTopY: { value: template.fuseTopY },
      uTailH: { value: Math.max(template.finalBox.max.y, template.fuseTopY + 5.0) },
      uHighWing: { value: spec.highWing ? 1.0 : 0.0 }
    };

    const mats = new Map();
    template.origMatMap.forEach((origMat, uuid) => {
      const mn = (origMat.name || '') + ' ' + ((origMat.map && origMat.map.name) || '');
      const isForceOpaqueBody = /fuselage|plane_white|m_747/i.test(mn);
      const mat = origMat.clone();
      if (isForceOpaqueBody) { mat.transparent = false; mat.opacity = 1.0; mat.depthWrite = true; }
      mat.color.setHex(0xffffff);
      mat.roughness = Math.max(0.34, Math.min(0.48, (livery.rough || 0.28) + 0.08));
      mat.metalness = Math.max(0.04, Math.min(0.16, (livery.metal || 0.12) * 0.72));
      mat.customProgramCacheKey = () => 'vvts_live_glb_livery_v2';
      mat.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader =
          `attribute vec3 aAcPos;\nattribute vec3 aAcNorm;\nvarying vec3 vAcPos;\nvarying vec3 vAcNorm;\n` +
          shader.vertexShader;
        shader.vertexShader = shader.vertexShader.replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>\nvAcPos = aAcPos;\nvAcNorm = normalize(aAcNorm);`
        );
        shader.fragmentShader =
          `uniform sampler2D uFuseMap;
           uniform sampler2D uFuseEmMap;
           uniform sampler2D uTailMap;
           uniform float uNightAmt;
           uniform vec3 uEngColor;
           uniform vec3 uTipColor;
           uniform vec3 uWingColor;
           uniform float uLen;
           uniform float uHalfSpan;
           uniform float uFuseHalfW;
           uniform float uFuseBotY;
           uniform float uFuseTopY;
           uniform float uTailH;
           uniform float uHighWing;
           varying vec3 vAcPos;
           varying vec3 vAcNorm;\n` +
          shader.fragmentShader;
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <map_fragment>',
          `#include <map_fragment>
           float _fMidY = 0.5 * (uFuseBotY + uFuseTopY);
           float _fH = max(0.5, uFuseTopY - uFuseBotY);
           float _absZ = abs(vAcPos.z);
           bool _isCockpitArea = (vAcPos.x > uLen * 0.31) && (vAcPos.y > _fMidY + _fH * 0.04) && (_absZ < uFuseHalfW * 0.92);
           float _luma = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
           bool _preserveDarkGlass = _isCockpitArea && (_luma < 0.22);
           if (!_preserveDarkGlass) {
             if (vAcPos.x < -uLen * 0.18 && vAcPos.y > uFuseTopY - 0.35 && _absZ < uFuseHalfW * 0.65) {
               float _tu = clamp((vAcPos.x + uLen * 0.50) / (uLen * 0.28), 0.0, 1.0);
               float _tvRaw = clamp((vAcPos.y - uFuseTopY) / max(1.0, uTailH - uFuseTopY), 0.01, 0.99);
               float _tv = (vAcPos.z >= 0.0) ? (0.50 + _tvRaw * 0.49) : (0.01 + _tvRaw * 0.48);
               diffuseColor.rgb = texture2D(uTailMap, vec2(_tu, _tv)).rgb;
             } else if (_absZ > uHalfSpan * 0.90 && vAcPos.y > uFuseBotY + 0.6) {
               diffuseColor.rgb = uTipColor;
             } else if (_absZ >= uFuseHalfW * 0.92 && abs(vAcNorm.y) > 0.68 && vAcPos.y > uFuseBotY + 0.55) {
               diffuseColor.rgb = uWingColor;
             } else if (_absZ < uFuseHalfW * 1.12 && vAcPos.y <= uFuseTopY + 0.18 && vAcPos.y >= uFuseBotY - 0.55) {
               float _fu = clamp((vAcPos.x / uLen) + 0.5, 0.0, 1.0);
               float _fvRaw = clamp((vAcPos.y - uFuseBotY) / _fH, 0.01, 0.99);
               float _fv = (vAcPos.z >= 0.0) ? (0.50 + _fvRaw * 0.49) : (0.01 + _fvRaw * 0.48);
               diffuseColor.rgb = texture2D(uFuseMap, vec2(_fu, _fv)).rgb;
             } else if (_absZ >= uFuseHalfW * 1.18 && vAcPos.x > -uLen * 0.12 && vAcPos.x < uLen * 0.28 &&
                        ((uHighWing < 0.5 && vAcPos.y < _fMidY - _fH * 0.08) || (uHighWing > 0.5 && vAcPos.y > _fMidY))) {
               diffuseColor.rgb = uEngColor;
             } else {
               diffuseColor.rgb = uWingColor;
             }
           }`
        );
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
           if (uNightAmt > 0.01) {
             float _efH = max(0.5, uFuseTopY - uFuseBotY);
             float _eAbsZ = abs(vAcPos.z);
             if (vAcPos.x < -uLen * 0.18 && vAcPos.y > uFuseTopY - 0.35 && _eAbsZ < uFuseHalfW * 0.65) {
               float _etu = clamp((vAcPos.x + uLen * 0.50) / (uLen * 0.28), 0.0, 1.0);
               float _etvRaw = clamp((vAcPos.y - uFuseTopY) / max(1.0, uTailH - uFuseTopY), 0.01, 0.99);
               float _etv = (vAcPos.z >= 0.0) ? (0.50 + _etvRaw * 0.49) : (0.01 + _etvRaw * 0.48);
               totalEmissiveRadiance += texture2D(uTailMap, vec2(_etu, _etv)).rgb * (uNightAmt * 0.34);
             } else if (_eAbsZ < uFuseHalfW * 1.12 && vAcPos.y <= uFuseTopY + 0.18 && vAcPos.y >= uFuseBotY - 0.55) {
               float _efu = clamp((vAcPos.x / uLen) + 0.5, 0.0, 1.0);
               float _efv = clamp((vAcPos.y - uFuseBotY) / _efH, 0.0, 1.0);
               totalEmissiveRadiance += texture2D(uFuseEmMap, vec2(_efu, _efv)).rgb * (uNightAmt * 1.15);
             }
           }`
        );
      };
      mat.needsUpdate = true;
      mats.set(uuid, mat);
    });

    const pack = { fuseTex, fuseEmTex, tailTex, mats, engHex, tipHex };
    liveryPackCache.set(cacheKey, pack);
    return pack;
  }

  function loadRawGlb(baseFile) {
    if (rawGlbCache.has(baseFile)) return rawGlbCache.get(baseFile);
    const url = `models/aircraft/${baseFile}`;
    const p = new Promise((resolve, reject) => {
      if (!window.THREE || !window.THREE.GLTFLoader) { reject(new Error('GLTFLoader missing')); return; }
      const loader = new THREE.GLTFLoader();
      loader.load(url, gltf => resolve(gltf.scene), undefined, reject);
    });
    rawGlbCache.set(baseFile, p);
    return p;
  }

  function getTemplate(typeKey, rawSpec, maxAniso) {
    if (templateCache.has(typeKey)) return templateCache.get(typeKey);
    const baseFile = GLB_BASE_FILE[typeKey] || 'A320.glb';
    const spec = getGlbSpec(typeKey, rawSpec);
    const p = loadRawGlb(baseFile).then(rawScene => {
      const clonedScene = rawScene.clone(true);
      const prepared = prepareAirframe(clonedScene, spec, maxAniso);
      const fanPivots = extractInternalFans(prepared, spec);
      const aeroBlueprint = scanWingAndNacelleAnchors(prepared, spec, fanPivots);
      const gearBlueprint = scanGearBlueprint(prepared, spec);
      const origMatMap = bakeAircraftVertexAttributes(prepared);
      // Remove hitMeshes ref after baking to free raycast references
      return {
        spec,
        extRoot: prepared.extRoot,
        finalBox: prepared.finalBox,
        trueBellyY: prepared.trueBellyY,
        fuseTopY: prepared.fuseTopY,
        aeroBlueprint,
        gearBlueprint,
        origMatMap,
        fanCount: fanPivots.length
      };
    });
    templateCache.set(typeKey, p);
    return p;
  }

  function instantiateFlightGlb(typeKey, rawSpec, livery, sharedMats, renderer) {
    const maxAniso = renderer && renderer.capabilities ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    return getTemplate(typeKey, rawSpec, maxAniso).then(template => {
      const extRoot = template.extRoot.clone(true);
      const pack = getLiveryPack(template, livery, maxAniso);
      const fanPivots = [];

      // Bind cached livery materials & collect this flight's own fan pivots
      extRoot.traverse(obj => {
        if (obj.isGroup && obj.name && obj.name.startsWith('fanPivot_')) {
          fanPivots.push({ pivot: obj, side: obj.name.includes('_R_') ? 1 : -1 });
        }
        if (obj.isMesh && obj.userData && obj.userData._vvtsBaked) {
          const origList = Array.isArray(obj.material) ? obj.material : [obj.material];
          const next = origList.map(m => (m && pack.mats.has(m.uuid)) ? pack.mats.get(m.uuid) : m);
          obj.material = Array.isArray(obj.material) ? next : next[0];
        }
      });

      const aeroRig = buildAeroRigFromBlueprint(template.spec, template.aeroBlueprint, sharedMats, pack.engHex, pack.tipHex);
      const gearRig = buildGearRigFromBlueprint(template.spec, template.gearBlueprint, sharedMats, livery.belly || livery.body);
      extRoot.add(aeroRig.aeroGroup);
      extRoot.add(gearRig.group);

      return {
        extRoot,
        spec: template.spec,
        fanPivots,
        aeroRig,
        gearRig,
        detailGroup: aeroRig.detailGroup
      };
    });
  }

  window.VVTS.GLB_ENGINE = {
    GLB_BASE_FILE,
    GEAR_CLEAR_H,
    setTimeOfDay,
    getTemplate,
    instantiateFlightGlb,
    updateAeroAndGearState,
    _caches: { rawGlbCache, templateCache, liveryPackCache }
  };
})();
