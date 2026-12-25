/* ============================================================================
   VVTS TowerLineSim — High-Detail 3-Level LOD Mechanical 3D Aircraft Builder
   Named mechanical hierarchy • Real meters (1u = 1m) scaled by M2W = 0.56
   Main-gear pitch pivot • Exact y = 0.000m tire contact • Shared GPU caches
   Dynamic animation: gear/doors, nose steer, flaps/slats/spoilers, reversers
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  const geoCache = new Map();
  const matCache = new Map();
  const externalGlbCache = new Map();
  const cabinEmissiveMats = new Set();
  const tailEmissiveMats = new Set();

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
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.78)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    sharedGlowTex = new THREE.CanvasTexture(c);
    return sharedGlowTex;
  }

  function getConeTex() {
    if (sharedConeTex) return sharedConeTex;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,248,205,0.44)');
    g.addColorStop(1, 'rgba(255,248,205,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    sharedConeTex = new THREE.CanvasTexture(c);
    return sharedConeTex;
  }

  function setTimeOfDay(tod) {
    currentTod = tod || 'day';
    const cabInt = currentTod === 'night' ? 0.95 : (currentTod === 'sunset' ? 0.42 : 0.0);
    const tailInt = currentTod === 'night' ? 0.30 : (currentTod === 'sunset' ? 0.14 : 0.0);
    cabinEmissiveMats.forEach(m => { m.emissiveIntensity = cabInt; });
    tailEmissiveMats.forEach(m => { m.emissiveIntensity = tailInt; });
  }

  function buildWingSections(spec, side) {
    const halfSpan = spec.span * 0.5;
    const rootZ = side * Math.max(0.4, spec.widthM * 0.41);
    const wingLen = halfSpan - Math.abs(rootZ);
    const sweepTan = Math.tan(spec.sweepDeg * Math.PI / 180);
    const dihSin = Math.sin(spec.dihedralDeg * Math.PI / 180);
    const xRootLE = spec.len * spec.wingPos + spec.rootChord * 0.45;

    const sections = [];
    // Main lifting wing (4 stations: root, Yehudi break, mid, tip-root)
    const fracs = [0.0, 0.28, 0.65, 1.0];
    fracs.forEach(f => {
      // Reserve small horizontal width when curved winglet/sharklet/raked tip extends outboard
      const mainFrac = (spec.tip === 'scimitar' || spec.tip === 'sharklet' || spec.tip === 'blended' || spec.tip === 'winglet' || spec.tip === 'raked')
        ? f * 0.945 : f;
      const zAbs = Math.abs(rootZ) + wingLen * mainFrac;
      const yOff = wingLen * mainFrac * dihSin;
      // Yehudi crank gives realistic airliner wider trailing-edge root
      const chordFrac = f < 0.28 ? f * 0.92 : (0.258 + (f - 0.28) / 0.72 * 0.742);
      const chord = spec.rootChord * (1 - chordFrac) + spec.tipChord * chordFrac;
      const xLE = xRootLE - (wingLen * mainFrac) * sweepTan;
      const thick = 0.135 * (1 - f) + 0.088 * f;
      const camber = spec.highWing ? 0.025 : (0.028 * (1 - f * 0.45));
      const twist = 2.0 * (1 - f) - 1.5 * f; // aerodynamic washout
      sections.push({ xLE, y: yOff, z: side * zAbs, chord, thick, camber, twistDeg: twist, cantDeg: 0 });
    });

    const last = sections[sections.length - 1];
    // Seamless curved lofted wingtip devices (real-world shapes!)
    if (spec.tip === 'scimitar') {
      // A350 iconic graceful sweeping crescent winglet
      const h = spec.heightM * 0.68;
      const wSpan = wingLen * 0.055;
      [
        [0.35, 0.14, 28, 0.78],
        [0.72, 0.46, 58, 0.56],
        [0.95, 0.80, 76, 0.36],
        [1.00, 1.00, 82, 0.20]
      ].forEach(([zf, yf, cant, cf]) => {
        sections.push({
          xLE: last.xLE - last.chord * (0.28 + yf * 0.78),
          y: last.y + h * yf,
          z: side * (Math.abs(last.z) + wSpan * zf),
          chord: last.chord * cf,
          thick: 0.075,
          camber: 0.005,
          twistDeg: 0,
          cantDeg: side * cant
        });
      });
    } else if (spec.tip === 'sharklet' || spec.tip === 'blended' || spec.tip === 'winglet') {
      const h = spec.heightM * (spec.tip === 'sharklet' ? 0.58 : (spec.tip === 'blended' ? 0.62 : 0.46));
      const wSpan = wingLen * 0.055;
      [
        [0.45, 0.15, 32, 0.80],
        [0.85, 0.55, 70, 0.58],
        [1.00, 1.00, 82, 0.30]
      ].forEach(([zf, yf, cant, cf]) => {
        sections.push({
          xLE: last.xLE - last.chord * (0.20 + yf * 0.65),
          y: last.y + h * yf,
          z: side * (Math.abs(last.z) + wSpan * zf),
          chord: last.chord * cf,
          thick: 0.072,
          camber: 0.0,
          twistDeg: 0,
          cantDeg: side * cant
        });
      });
    } else if (spec.tip === 'raked') {
      const rSpan = Math.max(0.5, halfSpan - Math.abs(last.z));
      sections.push({
        xLE: last.xLE - rSpan * 1.15,
        y: last.y + rSpan * 0.14,
        z: side * halfSpan,
        chord: last.chord * 0.45,
        thick: 0.075,
        camber: 0.01,
        twistDeg: -1.5,
        cantDeg: 0
      });
    }

    return sections;
  }

  function buildTurbofanEngine(spec, typeKey, liv, detailLevel, mats, renderer) {
    const LOFT = window.VVTS.LOFT;
    const LIV = window.VVTS.AIRCRAFT_LIVERIES;
    const r = spec.engR;
    const l = spec.engL;
    const segs = detailLevel === 0 ? 24 : (detailLevel === 1 ? 14 : 10);

    const g = new THREE.Group();
    g.name = 'turbofan';

    if (spec.prop) {
      // ATR-72 turboprop nacelle + 6-blade propeller hub
      const nac = new THREE.Mesh(
        getCachedGeo(`pnac_${typeKey}_${segs}`, () => {
          const geo = new THREE.CylinderGeometry(r * 0.92, r * 0.62, l, segs);
          geo.rotateZ(Math.PI / 2);
          return geo;
        }),
        mats.eng
      );
      g.add(nac);
      const fanGroup = new THREE.Group();
      fanGroup.position.x = l * 0.54;
      const hub = new THREE.Mesh(
        getCachedGeo(`phub_${typeKey}`, () => {
          const geo = new THREE.ConeGeometry(r * 0.42, r * 1.15, 10);
          geo.rotateZ(-Math.PI / 2);
          return geo;
        }),
        mats.darkMetal
      );
      fanGroup.add(hub);
      for (let i = 0; i < 6; i++) {
        const blade = new THREE.Mesh(
          getCachedGeo(`pbl_${typeKey}`, () => new THREE.BoxGeometry(0.06, r * 3.85, r * 0.34)),
          mats.fanBlade
        );
        blade.rotation.x = (i / 6) * Math.PI * 2;
        blade.rotation.y = 0.28;
        fanGroup.add(blade);
      }
      g.add(fanGroup);
      return { group: g, fanGroup, reverserCowl: null, cascadeRing: null };
    }

    if (detailLevel === 2) {
      // Lightweight LOD2 engine pod
      const pod = new THREE.Mesh(
        getCachedGeo(`eng_lod2_${typeKey}`, () => {
          const geo = new THREE.CylinderGeometry(r * 0.92, r * 0.80, l * 0.96, 8);
          geo.rotateZ(Math.PI / 2);
          return geo;
        }),
        mats.eng
      );
      g.add(pod);
      return { group: g, fanGroup: null, reverserCowl: null, cascadeRing: null };
    }

    // Double-walled hollow aero cowl
    const nacelle = new THREE.Mesh(
      getCachedGeo(`nac_${typeKey}_${segs}`, () => LOFT.buildHollowNacelleGeo(r, l, segs, { chinFlat: spec.chinFlat || 0 })),
      mats.eng
    );
    nacelle.name = 'nacelleCowl';
    nacelle.castShadow = detailLevel === 0;
    g.add(nacelle);

    // Chrome intake lip ring
    const lip = new THREE.Mesh(
      getCachedGeo(`lip_${typeKey}_${segs}`, () => {
        const geo = new THREE.TorusGeometry(r * 0.845, r * 0.062, detailLevel === 0 ? 10 : 6, segs);
        geo.rotateY(Math.PI / 2);
        return geo;
      }),
      mats.chrome
    );
    lip.position.x = l * 0.485;
    g.add(lip);

    // Dark recessed acoustic fan duct backing
    const ductBack = new THREE.Mesh(
      getCachedGeo(`duct_${typeKey}`, () => {
        const geo = new THREE.CircleGeometry(r * 0.78, segs);
        geo.rotateY(Math.PI / 2);
        return geo;
      }),
      mats.wheelWell
    );
    ductBack.position.x = l * 0.14;
    g.add(ductBack);

    // Rotating Fan Group: spinner cone with white spiral + 20–28 titanium blades!
    const fanGroup = new THREE.Group();
    fanGroup.name = 'fanRotor';
    fanGroup.position.x = l * 0.24;

    const spinnerMat = getCachedMat('spinner_mat', () =>
      new THREE.MeshStandardMaterial({ map: LIV.getSpinnerTexture(renderer), roughness: 0.55, metalness: 0.25 })
    );
    const spinner = new THREE.Mesh(
      getCachedGeo(`spin_${typeKey}_${segs}`, () => {
        const geo = new THREE.ConeGeometry(r * 0.23, l * 0.17, Math.min(16, segs));
        geo.rotateZ(-Math.PI / 2);
        geo.translate(l * 0.08, 0, 0);
        return geo;
      }),
      spinnerMat
    );
    fanGroup.add(spinner);

    if (detailLevel === 0) {
      const blades = new THREE.Mesh(
        getCachedGeo(`blades_${typeKey}_${spec.bladeCount}`, () => LOFT.buildFanBladesGeo(r, spec.bladeCount || 22)),
        mats.fanBlade
      );
      fanGroup.add(blades);
    } else {
      const disc = new THREE.Mesh(
        getCachedGeo(`fandisc_${typeKey}`, () => {
          const geo = new THREE.CylinderGeometry(r * 0.74, r * 0.74, 0.08, 12);
          geo.rotateZ(Math.PI / 2);
          return geo;
        }),
        mats.fanBlade
      );
      fanGroup.add(disc);
    }
    g.add(fanGroup);

    // Sliding Thrust Reverser Translating Cowl + Cascade Ring (LOD 0 & 1)
    const cascadeRing = new THREE.Mesh(
      getCachedGeo(`casc_${typeKey}_${segs}`, () => LOFT.buildCascadeRingGeo(r, l, segs)),
      mats.wheelWell
    );
    cascadeRing.visible = false;
    g.add(cascadeRing);

    const reverserCowl = new THREE.Mesh(
      getCachedGeo(`rev_${typeKey}_${segs}`, () => LOFT.buildTranslatingCowlGeo(r, l, segs)),
      mats.eng
    );
    reverserCowl.name = 'thrustReverserCowl';
    g.add(reverserCowl);

    // Heat-tinted exhaust nozzle (+ chevrons on B788/B789/B748) & inner core cone
    const nozzle = new THREE.Mesh(
      getCachedGeo(`noz_${typeKey}_${segs}`, () => LOFT.buildExhaustNozzleGeo(r, l, segs, spec.chevron)),
      mats.exhaust
    );
    g.add(nozzle);

    const coreCone = new THREE.Mesh(
      getCachedGeo(`core_${typeKey}_${segs}`, () => {
        const geo = new THREE.ConeGeometry(r * 0.34, l * 0.42, Math.min(16, segs));
        geo.rotateZ(Math.PI / 2);
        return geo;
      }),
      mats.exhaust
    );
    coreCone.position.x = -l * 0.62;
    g.add(coreCone);

    // Sculpted tapered pylon anchored firmly into wing underside
    const pylon = new THREE.Mesh(
      getCachedGeo(`pyl_${typeKey}`, () => LOFT.buildPylonGeo(l * 0.85, r * 1.18, r * 0.30)),
      mats.wingBase
    );
    pylon.position.set(-l * 0.08, r * 0.72, 0);
    g.add(pylon);

    return { group: g, fanGroup, reverserCowl, cascadeRing };
  }

  function buildLandingGearRig(spec, typeKey, detailLevel, mats) {
    const LOFT = window.VVTS.LOFT;
    const gearGroup = new THREE.Group();
    gearGroup.name = 'gearGroup';

    const fuseCenterY = spec.gearH + spec.heightM * 0.48;
    const noseWellY = fuseCenterY - spec.heightM * 0.42;
    const mainWellY = fuseCenterY - spec.heightM * 0.40;
    const segs = detailLevel === 0 ? 18 : 10;

    // Shared tire/rim geometries
    const nTR = spec.noseTireR;
    const nTW = nTR * 0.56;
    const mTR = spec.tireR;
    const mTW = mTR * 0.58;
    const noseWh = getCachedGeo(`wh_n_${typeKey}_${segs}`, () => LOFT.buildWheelWithRimGeo(nTR, nTW, segs));
    const mainWh = getCachedGeo(`wh_m_${typeKey}_${segs}`, () => LOFT.buildWheelWithRimGeo(mTR, mTW, segs));

    function makeWheel(whObj) {
      const wg = new THREE.Group();
      const tire = new THREE.Mesh(whObj.tireGeo, mats.tire);
      tire.castShadow = detailLevel === 0;
      wg.add(tire);
      const rim = new THREE.Mesh(whObj.rimGeo, mats.chrome);
      wg.add(rim);
      return wg;
    }

    // --- 1. NOSE GEAR (Dark wheel well + doors + retract pivot + steerable oleo strut) ---
    const noseWell = new THREE.Mesh(
      getCachedGeo(`nw_${typeKey}`, () => new THREE.BoxGeometry(nTR * 5.0, 0.25, nTR * 2.6)),
      mats.wheelWell
    );
    noseWell.position.set(spec.noseGearX, noseWellY + 0.05, 0);
    gearGroup.add(noseWell);

    const noseDoors = [];
    [-1, 1].forEach(side => {
      const dp = new THREE.Group();
      dp.position.set(spec.noseGearX, noseWellY - 0.02, side * nTR * 1.28);
      const dm = new THREE.Mesh(
        getCachedGeo(`nd_${typeKey}`, () => new THREE.BoxGeometry(nTR * 4.4, 0.07, nTR * 1.18)),
        mats.wingBase
      );
      dm.position.z = -side * nTR * 0.58;
      dp.add(dm);
      gearGroup.add(dp);
      noseDoors.push({ pivot: dp, side });
    });

    const noseRetractPivot = new THREE.Group();
    noseRetractPivot.name = 'noseGearRetract';
    noseRetractPivot.position.set(spec.noseGearX, noseWellY, 0);
    const noseSteerGroup = new THREE.Group();
    noseSteerGroup.name = 'noseGearSteer';
    noseRetractPivot.add(noseSteerGroup);

    const nStrutLen = noseWellY - nTR;
    const nUpper = new THREE.Mesh(
      getCachedGeo(`nsu_${typeKey}`, () => new THREE.CylinderGeometry(nTR * 0.26, nTR * 0.24, nStrutLen * 0.58, 8)),
      mats.strutPaint
    );
    nUpper.position.y = -nStrutLen * 0.29;
    noseSteerGroup.add(nUpper);

    const nOleo = new THREE.Mesh(
      getCachedGeo(`nso_${typeKey}`, () => new THREE.CylinderGeometry(nTR * 0.19, nTR * 0.19, nStrutLen * 0.46, 8)),
      mats.chrome
    );
    nOleo.position.y = -nStrutLen * 0.77;
    noseSteerGroup.add(nOleo);

    if (detailLevel === 0) {
      // Torque scissor link on nose gear + twin taxi lamp housing
      const sc1 = new THREE.Mesh(getCachedGeo('sc_sm', () => new THREE.BoxGeometry(0.16, 0.08, 0.52)), mats.strutPaint);
      sc1.position.set(-nTR * 0.34, -nStrutLen * 0.55, 0);
      sc1.rotation.z = 0.55;
      noseSteerGroup.add(sc1);
      const sc2 = sc1.clone();
      sc2.position.y = -nStrutLen * 0.72;
      sc2.rotation.z = -0.55;
      noseSteerGroup.add(sc2);

      const lampBar = new THREE.Mesh(getCachedGeo('lampbar', () => new THREE.BoxGeometry(0.24, 0.20, 0.56)), mats.strutPaint);
      lampBar.position.set(nTR * 0.32, -nStrutLen * 0.34, 0);
      noseSteerGroup.add(lampBar);
    }

    // Twin nose wheels centered strictly at world y = nTR (bottom flush at y = 0.000 m!)
    [-1, 1].forEach(side => {
      const w = makeWheel(noseWh);
      w.position.set(0, -nStrutLen, side * (nTW * 0.68));
      noseSteerGroup.add(w);
    });
    gearGroup.add(noseRetractPivot);

    // --- 2. MAIN GEAR (Left & Right retract pivots + tilted bogies + side brace) ---
    const mainRetracts = [];
    const mainDoors = [];
    const bogies = [];
    const mStrutLen = mainWellY - mTR;

    [-1, 1].forEach(side => {
      const mgZ = side * spec.mainGearZ;

      // Recessed dark wheel well
      const mw = new THREE.Mesh(
        getCachedGeo(`mw_${typeKey}`, () => new THREE.BoxGeometry(mTR * 5.2, 0.26, mTR * 3.0)),
        mats.wheelWell
      );
      mw.position.set(spec.mainGearX, mainWellY + 0.05, mgZ * 0.65);
      gearGroup.add(mw);

      // Hinged gear door
      const mdp = new THREE.Group();
      mdp.position.set(spec.mainGearX, mainWellY - 0.03, mgZ);
      const mdm = new THREE.Mesh(
        getCachedGeo(`md_${typeKey}`, () => new THREE.BoxGeometry(mTR * 4.2, 0.07, mTR * 2.2)),
        mats.wingBase
      );
      mdm.position.z = -side * mTR * 0.9;
      mdp.add(mdm);
      gearGroup.add(mdp);
      mainDoors.push({ pivot: mdp, side });

      // Retract pivot
      const mrp = new THREE.Group();
      mrp.name = side > 0 ? 'mainGearR' : 'mainGearL';
      mrp.position.set(spec.mainGearX, mainWellY, mgZ);

      const mUpper = new THREE.Mesh(
        getCachedGeo(`msu_${typeKey}`, () => new THREE.CylinderGeometry(mTR * 0.30, mTR * 0.26, mStrutLen * 0.60, 10)),
        mats.strutPaint
      );
      mUpper.position.y = -mStrutLen * 0.30;
      mrp.add(mUpper);

      const mOleo = new THREE.Mesh(
        getCachedGeo(`mso_${typeKey}`, () => new THREE.CylinderGeometry(mTR * 0.22, mTR * 0.22, mStrutLen * 0.44, 10)),
        mats.chrome
      );
      mOleo.position.y = -mStrutLen * 0.78;
      mrp.add(mOleo);

      // Side-brace diagonal drag strut
      if (detailLevel === 0) {
        const braceLen = Math.hypot(mStrutLen * 0.62, spec.mainGearZ * 0.42);
        const brace = new THREE.Mesh(
          getCachedGeo(`br_${typeKey}`, () => new THREE.CylinderGeometry(mTR * 0.11, mTR * 0.11, braceLen, 6)),
          mats.strutPaint
        );
        brace.position.set(0, -mStrutLen * 0.32, -side * spec.mainGearZ * 0.21);
        brace.rotation.x = side * Math.atan2(spec.mainGearZ * 0.42, mStrutLen * 0.62);
        mrp.add(brace);

        // Main gear torque scissor link
        const msc1 = new THREE.Mesh(getCachedGeo('sc_lg', () => new THREE.BoxGeometry(0.24, 0.11, 0.34)), mats.strutPaint);
        msc1.position.set(-mTR * 0.42, -mStrutLen * 0.52, 0);
        msc1.rotation.z = 0.55;
        mrp.add(msc1);
        const msc2 = msc1.clone();
        msc2.position.y = -mStrutLen * 0.72;
        msc2.rotation.z = -0.55;
        mrp.add(msc2);
      }

      // Bogie truck pivot strictly at y = mTR (world y = 0.000 m at tire bottoms!)
      const bogiePivot = new THREE.Group();
      bogiePivot.name = side > 0 ? 'bogieR' : 'bogieL';
      bogiePivot.position.set(0, -mStrutLen, 0);

      if (spec.bogie === 'hex') {
        const beam = new THREE.Mesh(getCachedGeo(`bm6_${typeKey}`, () => new THREE.BoxGeometry(mTR * 4.9, mTR * 0.30, mTR * 0.46)), mats.strutPaint);
        bogiePivot.add(beam);
        [-mTR * 2.25, 0, mTR * 2.25].forEach(ox => {
          [-1, 1].forEach(ws => {
            const w = makeWheel(mainWh);
            w.position.set(ox, 0, ws * mTW * 0.86);
            bogiePivot.add(w);
          });
        });
      } else if (spec.bogie === 'quad') {
        const beam = new THREE.Mesh(getCachedGeo(`bm4_${typeKey}`, () => new THREE.BoxGeometry(mTR * 2.8, mTR * 0.28, mTR * 0.42)), mats.strutPaint);
        bogiePivot.add(beam);
        [-mTR * 1.25, mTR * 1.25].forEach(ox => {
          [-1, 1].forEach(ws => {
            const w = makeWheel(mainWh);
            w.position.set(ox, 0, ws * mTW * 0.86);
            bogiePivot.add(w);
          });
        });
      } else {
        // Twin wheel axle (A321 / A320 / B738 / AT72)
        [-1, 1].forEach(ws => {
          const w = makeWheel(mainWh);
          w.position.set(0, 0, ws * mTW * 0.84);
          bogiePivot.add(w);
        });
      }

      mrp.add(bogiePivot);
      gearGroup.add(mrp);
      mainRetracts.push({ pivot: mrp, side });
      bogies.push(bogiePivot);
    });

    return {
      gearGroup,
      noseRetractPivot,
      noseSteerGroup,
      noseDoors,
      mainRetracts,
      mainDoors,
      bogies
    };
  }

  function buildDetailTier(spec, typeKey, liv, detailLevel, mats, renderer) {
    const LOFT = window.VVTS.LOFT;
    const SPECS = window.VVTS.AIRCRAFT_SPECS;
    const tier = new THREE.Group();
    tier.name = `LOD${detailLevel}`;

    const fuseCenterY = spec.gearH + spec.heightM * 0.48;
    const fuseSegs = detailLevel === 0 ? 28 : (detailLevel === 1 ? 16 : 10);
    const wingChordSegs = detailLevel === 0 ? 16 : (detailLevel === 1 ? 10 : 6);

    // 1. Multi-station parametric lofted fuselage
    const fuselageGroup = new THREE.Group();
    fuselageGroup.name = 'fuselageGroup';
    const fuseGeo = getCachedGeo(`fuse_${typeKey}_${fuseSegs}`, () => {
      const sts = SPECS.buildFuselageStations(spec, fuseCenterY);
      return LOFT.buildLoftedMesh(sts, fuseSegs, { capEnds: true });
    });
    const fuseMesh = new THREE.Mesh(fuseGeo, detailLevel === 0 ? mats.fuseHi : mats.fuseLo);
    fuseMesh.castShadow = detailLevel <= 1;
    fuseMesh.receiveShadow = detailLevel <= 1;
    fuselageGroup.add(fuseMesh);
    tier.add(fuselageGroup);

    // 2. Cockpit Glass & Exterior Fittings (LOD 0 & 1)
    if (detailLevel <= 1) {
      const cockpitGroup = new THREE.Group();
      cockpitGroup.name = 'cockpitGroup';
      const cockX = spec.len * 0.398;
      const cockY = fuseCenterY + spec.heightM * (spec.hump ? 0.56 : 0.255);
      const paneW = spec.widthM * (spec.mask ? 0.19 : 0.17);
      const paneH = spec.heightM * 0.13;
      const numPanes = 6;
      for (let i = 0; i < numPanes; i++) {
        const ang = ((i - (numPanes - 1) / 2) / numPanes) * 1.15;
        const pane = new THREE.Mesh(
          getCachedGeo(`cp_${typeKey}`, () => new THREE.PlaneGeometry(paneW, paneH)),
          mats.cockpitGlass
        );
        const radZ = spec.widthM * 0.34;
        pane.position.set(cockX - Math.abs(ang) * spec.widthM * 0.24, cockY - Math.abs(ang) * 0.08, Math.sin(ang) * radZ);
        pane.rotation.order = 'YXZ';
        pane.rotation.y = Math.PI * 0.5 - ang * 0.92;
        pane.rotation.x = -0.34;
        cockpitGroup.add(pane);
      }
      tier.add(cockpitGroup);

      // Exterior antennas, SATCOM dome, pitot probes, APU exhaust
      const exteriorGroup = new THREE.Group();
      exteriorGroup.name = 'exteriorGroup';
      // APU metallic exhaust cone at tail tip
      const apu = new THREE.Mesh(
        getCachedGeo(`apu_${typeKey}`, () => {
          const geo = new THREE.CylinderGeometry(spec.widthM * 0.045, spec.widthM * 0.075, 0.85, 10);
          geo.rotateZ(Math.PI / 2);
          return geo;
        }),
        mats.exhaust
      );
      apu.position.set(-spec.len * 0.495, fuseCenterY + spec.heightM * 0.24, 0);
      exteriorGroup.add(apu);

      // Dorsal & ventral blade VHF antennas
      [spec.len * 0.14, -spec.len * 0.18].forEach((ax, idx) => {
        const ant = new THREE.Mesh(getCachedGeo('ant_blade', () => new THREE.BoxGeometry(0.55, 0.42, 0.06)), mats.wingBase);
        ant.position.set(ax, fuseCenterY + spec.heightM * 0.53 + 0.18, 0);
        ant.rotation.z = -0.35;
        exteriorGroup.add(ant);
        if (idx === 1) {
          const vAnt = ant.clone();
          vAnt.position.y = fuseCenterY - spec.heightM * 0.48 - 0.16;
          vAnt.rotation.z = 0.35;
          exteriorGroup.add(vAnt);
        }
      });

      // Dorsal SATCOM / Wi-Fi radome hump on passenger airliners
      if (spec.satcom) {
        const dome = new THREE.Mesh(
          getCachedGeo(`sat_${typeKey}`, () => new THREE.SphereGeometry(spec.widthM * 0.20, 12, 8)),
          mats.wingBase
        );
        dome.scale.set(2.35, 0.38, 1.0);
        dome.position.set(-spec.len * 0.06, fuseCenterY + spec.heightM * 0.51, 0);
        exteriorGroup.add(dome);
      }

      // Chrome pitot probes near nose (LOD 0 only)
      if (detailLevel === 0) {
        [-1, 1].forEach(side => {
          const pit = new THREE.Mesh(getCachedGeo('pitot', () => new THREE.CylinderGeometry(0.025, 0.025, 0.32, 6)), mats.chrome);
          pit.rotation.z = Math.PI / 2;
          pit.position.set(spec.len * 0.425, fuseCenterY - spec.heightM * 0.10, side * spec.widthM * 0.34);
          exteriorGroup.add(pit);
        });
      }
      tier.add(exteriorGroup);
    }

    // 3. Cambered Airfoil Main Wings + Control Surfaces + Flap Track Fairings
    const wingsGroup = new THREE.Group();
    wingsGroup.name = 'wingsGroup';
    const wingY = spec.highWing ? (fuseCenterY + spec.heightM * 0.40) : (fuseCenterY - spec.heightM * 0.18);
    const halfSpan = spec.span * 0.5;
    const rootZ = Math.max(0.4, spec.widthM * 0.41);
    const wingLen = halfSpan - rootZ;
    const sweepTan = Math.tan(spec.sweepDeg * Math.PI / 180);
    const dihSin = Math.sin(spec.dihedralDeg * Math.PI / 180);
    const xRootLE = spec.len * spec.wingPos + spec.rootChord * 0.45;

    const flaps = [];
    const slats = [];
    const spoilers = [];
    const ailerons = [];

    [-1, 1].forEach(side => {
      const wg = new THREE.Group();
      wg.position.set(0, wingY, 0);
      const wingGeo = getCachedGeo(`wing_${typeKey}_${side}_${wingChordSegs}`, () => {
        const secs = buildWingSections(spec, side);
        return LOFT.buildAirfoilWingMesh(secs, wingChordSegs, { verticalFin: false });
      });
      const wm = new THREE.Mesh(wingGeo, detailLevel <= 1 ? mats.wingPbr : mats.wingBase);
      wm.castShadow = detailLevel <= 1;
      wm.receiveShadow = detailLevel <= 1;
      wg.add(wm);

      if (detailLevel <= 1) {
        // Aerodynamic flap track fairings ("canoes") under wing trailing edge
        const trackCount = spec.flapTracks || 4;
        for (let k = 0; k < trackCount; k++) {
          const frac = 0.22 + (k / Math.max(1, trackCount - 1)) * 0.50;
          const zAbs = rootZ + wingLen * frac;
          const xLE = xRootLE - (wingLen * frac) * sweepTan;
          const chord = spec.rootChord * (1 - frac * 0.85) + spec.tipChord * (frac * 0.85);
          const canoe = new THREE.Mesh(
            getCachedGeo(`ftf_${typeKey}`, () => {
              const g = new THREE.ConeGeometry(spec.heightM * 0.048, spec.rootChord * 0.34, 8);
              g.rotateZ(Math.PI / 2);
              return g;
            }),
            mats.wingBase
          );
          canoe.position.set(xLE - chord * 0.86, wingLen * frac * dihSin - chord * 0.06, side * zAbs);
          wg.add(canoe);
        }

        // Movable Flaps (inboard + outboard panels)
        [[0.18, 0.38], [0.46, 0.68]].forEach(([f0, f1]) => {
          const fm = (f0 + f1) * 0.5;
          const zAbs = rootZ + wingLen * fm;
          const spanP = wingLen * (f1 - f0);
          const chord = spec.rootChord * (1 - fm * 0.85) + spec.tipChord * (fm * 0.85);
          const xTE = xRootLE - (wingLen * fm) * sweepTan - chord * 0.90;
          const piv = new THREE.Group();
          piv.position.set(xTE, wingLen * fm * dihSin - 0.04, side * zAbs);
          piv.rotation.y = side * -spec.sweepDeg * Math.PI / 180 * 0.65;
          const mesh = new THREE.Mesh(
            getCachedGeo(`flp_${typeKey}_${f0}`, () => new THREE.BoxGeometry(chord * 0.24, 0.14, spanP * 0.95)),
            mats.wingBase
          );
          mesh.position.x = -chord * 0.10;
          piv.add(mesh);
          wg.add(piv);
          flaps.push(piv);
        });

        // Leading-Edge Slats (LOD 0)
        if (detailLevel === 0) {
          const sm = 0.52;
          const zAbs = rootZ + wingLen * sm;
          const chord = spec.rootChord * (1 - sm * 0.85) + spec.tipChord * (sm * 0.85);
          const xLE = xRootLE - (wingLen * sm) * sweepTan;
          const spiv = new THREE.Group();
          spiv.position.set(xLE - 0.15, wingLen * sm * dihSin - 0.02, side * zAbs);
          spiv.rotation.y = side * -spec.sweepDeg * Math.PI / 180 * 0.92;
          const smesh = new THREE.Mesh(
            getCachedGeo(`slat_${typeKey}`, () => new THREE.BoxGeometry(chord * 0.12, 0.12, wingLen * 0.54)),
            mats.chrome
          );
          spiv.add(smesh);
          wg.add(spiv);
          slats.push(spiv);
        }

        // Upper-Surface Spoilers / Airbrakes (hinged at front edge -> tilt UP on landing rollout!)
        const spCount = detailLevel === 0 ? 4 : 2;
        for (let s = 0; s < spCount; s++) {
          const fm = 0.22 + (s / Math.max(1, spCount - 1)) * 0.42;
          const zAbs = rootZ + wingLen * fm;
          const chord = spec.rootChord * (1 - fm * 0.85) + spec.tipChord * (fm * 0.85);
          const xSp = xRootLE - (wingLen * fm) * sweepTan - chord * 0.62;
          const piv = new THREE.Group();
          piv.position.set(xSp, wingLen * fm * dihSin + chord * 0.045, side * zAbs);
          piv.rotation.y = side * -spec.sweepDeg * Math.PI / 180 * 0.72;
          const mesh = new THREE.Mesh(
            getCachedGeo(`spl_${typeKey}`, () => new THREE.BoxGeometry(chord * 0.18, 0.06, wingLen * 0.095)),
            mats.wingDark
          );
          mesh.position.x = -chord * 0.09;
          piv.add(mesh);
          wg.add(piv);
          spoilers.push(piv);
        }

        // Outboard Aileron
        {
          const fm = 0.82;
          const zAbs = rootZ + wingLen * fm;
          const chord = spec.rootChord * (1 - fm * 0.85) + spec.tipChord * (fm * 0.85);
          const xTE = xRootLE - (wingLen * fm) * sweepTan - chord * 0.90;
          const piv = new THREE.Group();
          piv.position.set(xTE, wingLen * fm * dihSin, side * zAbs);
          piv.rotation.y = side * -spec.sweepDeg * Math.PI / 180 * 0.82;
          const mesh = new THREE.Mesh(
            getCachedGeo(`ail_${typeKey}`, () => new THREE.BoxGeometry(chord * 0.22, 0.09, wingLen * 0.18)),
            mats.wingBase
          );
          mesh.position.x = -chord * 0.10;
          piv.add(mesh);
          wg.add(piv);
          ailerons.push({ pivot: piv, side });
        }

        // Static wicks along trailing edge (LOD 0)
        if (detailLevel === 0) {
          [0.74, 0.84, 0.92].forEach(fm => {
            const zAbs = rootZ + wingLen * fm;
            const chord = spec.rootChord * (1 - fm * 0.85) + spec.tipChord * (fm * 0.85);
            const wick = new THREE.Mesh(getCachedGeo('wick', () => new THREE.CylinderGeometry(0.015, 0.015, 0.45, 4)), mats.darkMetal);
            wick.rotation.z = Math.PI / 2;
            wick.position.set(xRootLE - (wingLen * fm) * sweepTan - chord - 0.18, wingLen * fm * dihSin, side * zAbs);
            wg.add(wick);
          });
        }
      }
      wingsGroup.add(wg);
    });
    tier.add(wingsGroup);

    // 4. Airfoil Vertical Tail Fin (non-mirrored UVs!) + Dorsal Fillet + Horizontal Stabilizers
    const tailGroup = new THREE.Group();
    tailGroup.name = 'tailGroup';
    const finRootY = fuseCenterY + spec.heightM * 0.34;
    const finH = Math.max(3.5, spec.tailH - finRootY);
    const finRootChord = spec.len * 0.175;
    const finTipChord = finRootChord * 0.38;
    const finXLE = -spec.len * 0.30;

    const finGeo = getCachedGeo(`fin_${typeKey}_${wingChordSegs}`, () => {
      const secs = [
        { xLE: finXLE, y: finRootY - 0.4, z: 0, chord: finRootChord, thick: 0.12, camber: 0, twistDeg: 0, cantDeg: 90 },
        { xLE: finXLE - finH * 0.72, y: spec.tailH, z: 0, chord: finTipChord, thick: 0.09, camber: 0, twistDeg: 0, cantDeg: 90 }
      ];
      return LOFT.buildAirfoilWingMesh(secs, Math.max(6, Math.floor(wingChordSegs * 0.75)), { verticalFin: true });
    });
    const finMesh = new THREE.Mesh(finGeo, mats.tail);
    finMesh.castShadow = detailLevel <= 1;
    tailGroup.add(finMesh);

    // Smooth curved dorsal fin fillet
    if (detailLevel <= 1) {
      const fillet = new THREE.Mesh(
        getCachedGeo(`dfil_${typeKey}`, () => LOFT.buildDorsalFilletGeo(finRootChord * 0.65, finH * 0.24, spec.widthM * 0.09)),
        mats.tailSolid
      );
      fillet.position.set(finXLE, finRootY - 0.25, 0);
      tailGroup.add(fillet);
    }

    // Movable Rudder
    const rudderPivot = new THREE.Group();
    rudderPivot.name = 'rudder';
    if (detailLevel <= 1) {
      rudderPivot.position.set(finXLE - finRootChord * 0.85, finRootY + finH * 0.46, 0);
      const rudMesh = new THREE.Mesh(
        getCachedGeo(`rud_${typeKey}`, () => new THREE.BoxGeometry(finRootChord * 0.22, finH * 0.78, spec.widthM * 0.04)),
        mats.tailSolid
      );
      rudMesh.position.x = -finRootChord * 0.12;
      rudderPivot.add(rudMesh);
    }
    tailGroup.add(rudderPivot);

    // Horizontal Stabilizers + THS fairing + Elevators
    const hSpan = spec.span * 0.34;
    const hY = spec.tTail ? (spec.tailH - 0.3) : (fuseCenterY + spec.heightM * 0.18);
    const hXLE = spec.tTail ? (finXLE - finH * 0.72) : (-spec.len * 0.36);
    const hRootChord = spec.rootChord * 0.46;
    const hTipChord = hRootChord * 0.36;
    const elevators = [];

    [-1, 1].forEach(side => {
      const hGeo = getCachedGeo(`hstab_${typeKey}_${side}_${wingChordSegs}`, () => {
        const secs = [
          { xLE: hXLE, y: hY, z: side * 0.35, chord: hRootChord, thick: 0.10, camber: 0, twistDeg: 0, cantDeg: 0 },
          { xLE: hXLE - hSpan * 0.30, y: hY + hSpan * 0.035, z: side * hSpan * 0.5, chord: hTipChord, thick: 0.08, camber: 0, twistDeg: 0, cantDeg: 0 }
        ];
        return LOFT.buildAirfoilWingMesh(secs, Math.max(6, Math.floor(wingChordSegs * 0.65)), { verticalFin: false });
      });
      const hm = new THREE.Mesh(hGeo, mats.wingBase);
      hm.castShadow = detailLevel === 0;
      tailGroup.add(hm);

      if (detailLevel <= 1) {
        const epiv = new THREE.Group();
        epiv.position.set(hXLE - hRootChord * 0.78 - hSpan * 0.14, hY + hSpan * 0.015, side * hSpan * 0.28);
        const emesh = new THREE.Mesh(
          getCachedGeo(`elv_${typeKey}`, () => new THREE.BoxGeometry(hRootChord * 0.22, 0.10, hSpan * 0.38)),
          mats.wingBase
        );
        emesh.position.x = -hRootChord * 0.10;
        epiv.add(emesh);
        tailGroup.add(epiv);
        elevators.push(epiv);
      }
    });
    tier.add(tailGroup);

    // 5. Engines (Hollow Turbofans or Turboprops)
    const enginesGroup = new THREE.Group();
    enginesGroup.name = 'enginesGroup';
    const engineRigs = [];
    const engFracs = spec.engines === 4 ? [0.29, 0.56] : [spec.engSpan];
    engFracs.forEach(frac => {
      [-1, 1].forEach(side => {
        const zAbs = rootZ + wingLen * frac;
        const xLE = xRootLE - (wingLen * frac) * sweepTan;
        const wYHere = wingY + wingLen * frac * dihSin;
        const ey = spec.highWing ? (wYHere - spec.engR * 0.5) : (wYHere - spec.engR * 1.12);
        const er = buildTurbofanEngine(spec, typeKey, liv, detailLevel, mats, renderer);
        er.group.position.set(xLE + spec.engL * 0.12, ey, side * zAbs);
        enginesGroup.add(er.group);
        engineRigs.push(er);
      });
    });
    tier.add(enginesGroup);

    // 6. Landing Gear (LOD 0 full articulated, LOD 1 simplified, LOD 2 basic toggle)
    let gearRig = null;
    if (detailLevel <= 1) {
      gearRig = buildLandingGearRig(spec, typeKey, detailLevel, mats);
      tier.add(gearRig.gearGroup);
    }

    return {
      tier,
      gearRig,
      flaps,
      slats,
      spoilers,
      ailerons,
      elevators,
      rudderPivot,
      engineRigs
    };
  }

  // ==================== MAIN PUBLIC FACTORY ====================
  function createAircraftModel(aircraftType, airlineCode, renderer) {
    const SPECS = window.VVTS.AIRCRAFT_SPECS;
    const LIV = window.VVTS.AIRCRAFT_LIVERIES;
    const M2W = SPECS.M2W;

    const typeKey = SPECS.AIRCRAFT_SPECS[aircraftType] ? aircraftType : 'A321';
    const spec = SPECS.AIRCRAFT_SPECS[typeKey];
    const liv = LIV.getLivery(airlineCode);
    const fuseCenterY = spec.gearH + spec.heightM * 0.48;

    // Fetch/cache PBR textures (shared across every identical aircraft/livery!)
    const fTex = LIV.getFuselageTextures(liv, spec, renderer);
    const tTex = LIV.getTailTexture(liv, renderer);
    const wTex = LIV.getWingTextures(renderer);

    const cabInt = currentTod === 'night' ? 0.95 : (currentTod === 'sunset' ? 0.42 : 0.0);
    const tailInt = currentTod === 'night' ? 0.30 : (currentTod === 'sunset' ? 0.14 : 0.0);

    const mats = {
      fuseHi: getCachedMat(`fuseHi_${typeKey}_${liv.name}_${liv.tail}`, () => {
        const m = new THREE.MeshPhysicalMaterial({
          map: fTex.map,
          roughnessMap: fTex.roughnessMap,
          bumpMap: fTex.bumpMap,
          bumpScale: 0.035,
          metalness: liv.metal || 0.10,
          roughness: 0.85, // multiplied by roughnessMap (paint~0.26, radome~0.60)
          clearcoat: liv.clearcoat || 0.55,
          clearcoatRoughness: 0.16,
          emissive: fTex.emissiveMap ? new THREE.Color(0xffd282) : new THREE.Color(0x000000),
          emissiveMap: fTex.emissiveMap || null,
          emissiveIntensity: fTex.emissiveMap ? cabInt : 0.0
        });
        if (fTex.emissiveMap) cabinEmissiveMats.add(m);
        return m;
      }),
      fuseLo: getCachedMat(`fuseLo_${typeKey}_${liv.name}_${liv.tail}`, () => {
        const m = new THREE.MeshStandardMaterial({
          map: fTex.map,
          metalness: liv.metal || 0.10,
          roughness: liv.rough || 0.28,
          emissive: fTex.emissiveMap ? new THREE.Color(0xffd282) : new THREE.Color(0x000000),
          emissiveMap: fTex.emissiveMap || null,
          emissiveIntensity: fTex.emissiveMap ? cabInt : 0.0
        });
        if (fTex.emissiveMap) cabinEmissiveMats.add(m);
        return m;
      }),
      tail: getCachedMat(`tail_${liv.name}_${liv.tail}_${liv.logo}`, () => {
        const m = new THREE.MeshStandardMaterial({
          map: tTex,
          metalness: 0.12,
          roughness: 0.28,
          emissive: new THREE.Color(0xffffff),
          emissiveMap: tTex,
          emissiveIntensity: tailInt
        });
        tailEmissiveMats.add(m);
        return m;
      }),
      tailSolid: getCachedMat(`tailsol_${liv.tail}`, () =>
        new THREE.MeshStandardMaterial({ color: liv.tail, metalness: 0.14, roughness: 0.30 })
      ),
      wingPbr: getCachedMat('wing_pbr_mat', () =>
        new THREE.MeshStandardMaterial({
          map: wTex.map,
          roughnessMap: wTex.roughnessMap,
          bumpMap: wTex.bumpMap,
          bumpScale: 0.028,
          metalness: 0.16,
          roughness: 0.85
        })
      ),
      wingBase: getCachedMat('wing_base_mat', () =>
        new THREE.MeshStandardMaterial({ color: 0xdce2ea, metalness: 0.18, roughness: 0.36 })
      ),
      wingDark: getCachedMat('wing_dark_mat', () =>
        new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.22, roughness: 0.52 })
      ),
      eng: getCachedMat(`eng_${liv.eng}`, () =>
        new THREE.MeshPhysicalMaterial({ color: liv.eng, metalness: 0.16, roughness: 0.28, clearcoat: 0.45, clearcoatRoughness: 0.20 })
      ),
      chrome: getCachedMat('chrome_bright', () =>
        new THREE.MeshStandardMaterial({ color: 0xe5e7eb, metalness: 0.94, roughness: 0.14, envMapIntensity: 1.5 })
      ),
      exhaust: getCachedMat('exhaust_heat', () =>
        new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.82, roughness: 0.32, envMapIntensity: 1.2 })
      ),
      fanBlade: getCachedMat('fan_titanium', () =>
        new THREE.MeshStandardMaterial({ color: 0x262c36, metalness: 0.78, roughness: 0.34 })
      ),
      cockpitGlass: getCachedMat('cockpit_glass', () =>
        new THREE.MeshPhysicalMaterial({ color: 0x0a1426, metalness: 0.25, roughness: 0.06, clearcoat: 1.0, clearcoatRoughness: 0.04, envMapIntensity: 1.8 })
      ),
      tire: getCachedMat('tire_rubber_matte', () =>
        new THREE.MeshStandardMaterial({ color: 0x16191f, metalness: 0.02, roughness: 0.94 })
      ),
      strutPaint: getCachedMat('strut_gray', () =>
        new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.35, roughness: 0.42 })
      ),
      wheelWell: getCachedMat('wheel_well_dark', () =>
        new THREE.MeshStandardMaterial({ color: 0x10141c, metalness: 0.10, roughness: 0.90 })
      ),
      darkMetal: getCachedMat('dark_metal', () =>
        new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.70, roughness: 0.42 })
      )
    };

    // Build Rotation Pivot Hierarchy:
    //   root (world [f.x, altM + groundY, f.y], rotY = smoothYaw)
    //     └─ pitchPivot (pos [mainGearX * M2W, 0, 0], rotZ = pitch, rotX = roll)
    //          └─ airframeOffset (pos [-mainGearX * M2W, 0, 0], scale = M2W)
    //               ├─ lod (THREE.LOD: LOD0 < 220w, LOD1 < 920w, LOD2 >= 920w)
    //               └─ lightsGroup (always visible across all LODs)
    const root = new THREE.Group();
    root.name = `aircraft_${typeKey}_${liv.name}`;

    const pitchPivot = new THREE.Group();
    pitchPivot.name = 'pitchPivot';
    pitchPivot.rotation.order = 'ZYX';
    pitchPivot.position.set(spec.mainGearX * M2W, 0, 0);
    root.add(pitchPivot);

    const airframeOffset = new THREE.Group();
    airframeOffset.name = 'airframeOffset';
    airframeOffset.position.set(-spec.mainGearX * M2W, 0, 0);
    airframeOffset.scale.setScalar(M2W);
    pitchPivot.add(airframeOffset);

    const lod = new THREE.LOD();
    lod.name = 'aircraftLOD';
    lod.autoUpdate = false;

    const lod0 = buildDetailTier(spec, typeKey, liv, 0, mats, renderer);
    const lod1 = buildDetailTier(spec, typeKey, liv, 1, mats, renderer);
    const lod2 = buildDetailTier(spec, typeKey, liv, 2, mats, renderer);

    lod.addLevel(lod0.tier, 0);
    lod.addLevel(lod1.tier, 220);
    lod.addLevel(lod2.tier, 920);
    airframeOffset.add(lod);

    // --- Lights Group (outside LOD so vivid nav/strobe/beacon/cones work at all ranges!) ---
    const lightsGroup = new THREE.Group();
    lightsGroup.name = 'lightsGroup';
    const glowTex = getGlowTex();

    function makeLight(color, x, y, z, spriteScale, bulbR) {
      const grp = new THREE.Group();
      grp.position.set(x, y, z);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color, transparent: true, opacity: 0.94,
        blending: bulbR ? THREE.NormalBlending : THREE.AdditiveBlending,
        depthWrite: false
      }));
      sp.scale.set(spriteScale, spriteScale, 1);
      grp.add(sp);
      if (bulbR) {
        const bulb = new THREE.Mesh(
          getCachedGeo(`bulb_${bulbR.toFixed(2)}`, () => new THREE.SphereGeometry(bulbR, 6, 6)),
          getCachedMat(`bulbmat_${color}`, () => new THREE.MeshBasicMaterial({ color }))
        );
        grp.add(bulb);
      }
      return grp;
    }

    const halfSpan = spec.span * 0.5;
    const rootZ = Math.max(0.4, spec.widthM * 0.41);
    const wingLen = halfSpan - rootZ;
    const sweepTan = Math.tan(spec.sweepDeg * Math.PI / 180);
    const dihSin = Math.sin(spec.dihedralDeg * Math.PI / 180);
    const wingY = spec.highWing ? (fuseCenterY + spec.heightM * 0.40) : (fuseCenterY - spec.heightM * 0.18);
    const tipX = spec.len * spec.wingPos + spec.rootChord * 0.45 - wingLen * 0.945 * sweepTan - spec.tipChord * 0.45;
    const tipY = wingY + wingLen * 0.945 * dihSin;
    const navSz = Math.max(3.6, spec.widthM * 0.92);
    const bulbR = Math.max(0.42, spec.widthM * 0.085);

    lightsGroup.add(makeLight(0xff1a1a, tipX, tipY, -halfSpan * 0.98, navSz, bulbR));          // Port RED
    lightsGroup.add(makeLight(0x00ff55, tipX, tipY,  halfSpan * 0.98, navSz, bulbR));          // Starboard GREEN
    lightsGroup.add(makeLight(0xffffff, -spec.len * 0.50, fuseCenterY + spec.heightM * 0.24, 0, navSz * 0.92, bulbR * 0.85)); // Tail WHITE

    const beaconTop = makeLight(0xff1a1a, 0, fuseCenterY + spec.heightM * 0.54, 0, navSz * 1.38, bulbR * 0.92);
    const beaconBot = makeLight(0xff1a1a, -spec.len * 0.04, fuseCenterY - spec.heightM * 0.50, 0, navSz * 1.25, bulbR * 0.82);
    const strobeL = makeLight(0xffffff, tipX, tipY, -halfSpan * 0.98, navSz * 2.4, 0);
    const strobeR = makeLight(0xffffff, tipX, tipY,  halfSpan * 0.98, navSz * 2.4, 0);
    lightsGroup.add(beaconTop, beaconBot, strobeL, strobeR);

    // Tail logo light lamps on horizontal stabilizer
    const logoLights = new THREE.Group();
    [-1, 1].forEach(side => {
      const lp = makeLight(0xfff3d0, -spec.len * 0.42, fuseCenterY + spec.heightM * 0.20, side * spec.span * 0.08, 2.2, 0);
      logoLights.add(lp);
    });
    lightsGroup.add(logoLights);

    // Volumetric translucent light cones (Taxi cone on nose gear + Landing cones at wing roots)
    const coneMat = getCachedMat('vol_cone_mat', () => new THREE.MeshBasicMaterial({
      map: getConeTex(), color: 0xfef9c3, transparent: true, opacity: 0.28,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    }));
    const taxiCone = new THREE.Mesh(
      getCachedGeo('taxi_cone_m', () => {
        const g = new THREE.ConeGeometry(4.8, 28, 10, 1, true);
        g.rotateZ(Math.PI / 2);
        return g;
      }),
      coneMat
    );
    taxiCone.position.set(spec.noseGearX + 14.5, spec.gearH * 0.45, 0);
    lightsGroup.add(taxiCone);

    const landingCones = new THREE.Group();
    [-1, 1].forEach(side => {
      const lc = new THREE.Mesh(
        getCachedGeo('land_cone_m', () => {
          const g = new THREE.ConeGeometry(8.5, 48, 12, 1, true);
          g.rotateZ(Math.PI / 2);
          return g;
        }),
        coneMat
      );
      lc.position.set(spec.len * spec.wingPos + 26, wingY - 1.0, side * spec.widthM * 0.72);
      landingCones.add(lc);
    });
    lightsGroup.add(landingCones);

    airframeOffset.add(lightsGroup);

    // Dynamic animation state
    const anim = {
      gearDeploy: 1.0,
      flapDeploy: 0.0,
      slatDeploy: 0.0,
      spoilerDeploy: 0.0,
      reverserDeploy: 0.0,
      noseSteer: 0.0,
      bogieTilt: 0.0
    };

    const rigs = [lod0, lod1];

    function updateLod(camera, forceLod0) {
      if (forceLod0) {
        lod0.tier.visible = true;
        lod1.tier.visible = false;
        lod2.tier.visible = false;
        return 0;
      }
      if (camera && lod.update) {
        lod.update(camera);
      }
      return lod.getCurrentLevel ? lod.getCurrentLevel() : 0;
    }

    return {
      group: root,
      pitchPivot,
      airframeOffset,
      lod,
      lodTiers: [lod0, lod1, lod2],
      spec,
      liv,
      anim,
      // Local & world metrics for renderer-3d.js
      fuseCenterYW: fuseCenterY * M2W,
      mainGearXW: spec.mainGearX * M2W,
      spanW: spec.span * M2W,
      lenW: spec.len * M2W,
      // Legacy + new light handles
      gear: lod0.gearRig ? lod0.gearRig.gearGroup : new THREE.Group(),
      beacon: beaconTop,
      beaconBot,
      strobeL,
      strobeR,
      cone: landingCones,
      taxiCone,
      logoLights,
      rigs,
      fans: lod0.engineRigs.map(e => e.fanGroup).filter(Boolean),
      phaseOffset: Math.floor(Math.random() * 1100),
      smoothPitch: 0,
      smoothRoll: 0,
      smoothYaw: 0,
      updateLod
    };
  }

  /**
   * Animate mechanical sub-assemblies smoothly every frame based on flight phase.
   */
  function updateAircraftAnimation(entry, flight, dt, nowMs, timeOfDay, yawRate) {
    if (!entry || !entry.anim || !entry.spec) return;
    const spec = entry.spec;
    const a = entry.anim;
    const k = Math.min(1, Math.max(0.05, (dt || 0.016) * 4.5));
    const st = flight.state || 'PARKED';
    const altFt = flight.altFt || 0;
    const spd = flight.speedKt || 0;

    // 1. Target mechanical states by flight phase
    const targetGear = (st === 'AIRBORNE' || st === 'GOAROUND') && altFt > 100 ? 0.0 : 1.0;
    const targetFlap = (st === 'APPROACH' || st === 'LANDING_ROLL') ? 1.0
                     : (st === 'TAXI_OUT' || st === 'HOLD_RWY' || st === 'LINEUP' || st === 'TAKEOFF' ? 0.38 : 0.0);
    const targetSlat = targetFlap > 0.1 ? Math.min(1.0, targetFlap * 1.15) : 0.0;
    const targetSpoiler = (st === 'LANDING_ROLL') ? 1.0 : 0.0;
    const targetReverser = (st === 'LANDING_ROLL' && spd > 55) ? 1.0 : 0.0;
    const targetBogieTilt = (altFt > 5 && targetGear > 0.5) ? (spec.bogieTiltDeg || 0) * Math.PI / 180 : 0.0;
    const isGroundMoving = (st === 'TAXI_OUT' || st === 'TAXI_IN' || st === 'LINEUP' || st === 'CROSSING' || st === 'PUSHBACK');
    const targetSteer = isGroundMoving
      ? Math.max(-0.66, Math.min(0.66, (yawRate || 0) * 1.35))
      : 0.0;

    a.gearDeploy += (targetGear - a.gearDeploy) * Math.min(1, (dt || 0.016) * 2.4);
    a.flapDeploy += (targetFlap - a.flapDeploy) * k * 0.55;
    a.slatDeploy += (targetSlat - a.slatDeploy) * k * 0.55;
    a.spoilerDeploy += (targetSpoiler - a.spoilerDeploy) * k * 1.4;
    a.reverserDeploy += (targetReverser - a.reverserDeploy) * k * 1.6;
    a.bogieTilt += (targetBogieTilt - a.bogieTilt) * k * 0.8;
    a.noseSteer += (targetSteer - a.noseSteer) * k * 1.6;

    // 2. Engine fan angular speed (rad/s)
    const fanOmega = (st === 'CLR_WAIT' || st === 'PARKED' || st === 'ARRIVED') ? 0.0
                   : (st === 'PUSHBACK' || st === 'PUSHED' ? 2.2
                   : (st === 'TAXI_OUT' || st === 'TAXI_IN' || st === 'HOLD_RWY' || st === 'HOLD_CROSS' ? 6.5
                   : (st === 'TAKEOFF' || st === 'APPROACH' || st === 'GOAROUND' || st === 'AIRBORNE' ? 18.0 : 4.5)));

    // 3. Apply transforms across LOD 0 and LOD 1 rigs
    const doorOpen = Math.sin(a.gearDeploy * Math.PI); // doors swing open mid-transit!
    const gearAngle = (1.0 - a.gearDeploy) * 1.52;
    const flapAngle = a.flapDeploy * 0.52;
    const spoilerAngle = -a.spoilerDeploy * 0.72; // tilt UP around front hinge
    const revSlide = -a.reverserDeploy * spec.engL * 0.14;

    entry.rigs.forEach(rig => {
      if (rig.gearRig) {
        rig.gearRig.gearGroup.visible = a.gearDeploy > 0.04;
        rig.gearRig.noseRetractPivot.rotation.z = -gearAngle;
        rig.gearRig.noseSteerGroup.rotation.y = a.noseSteer;
        rig.gearRig.noseDoors.forEach(d => { d.pivot.rotation.x = d.side * (0.2 + doorOpen * 1.15); });
        rig.gearRig.mainRetracts.forEach(mr => { mr.pivot.rotation.x = mr.side * gearAngle; });
        rig.gearRig.mainDoors.forEach(d => { d.pivot.rotation.x = d.side * (0.25 + doorOpen * 1.15); });
        rig.gearRig.bogies.forEach(bp => { bp.rotation.z = -a.bogieTilt; });
      }
      rig.flaps.forEach(fp => { fp.rotation.z = flapAngle; });
      rig.slats.forEach(sp => { sp.rotation.z = -a.slatDeploy * 0.34; });
      rig.spoilers.forEach(sp => { sp.rotation.z = spoilerAngle; });
      rig.ailerons.forEach(al => { al.pivot.rotation.z = (yawRate || 0) * al.side * 0.22; });
      rig.elevators.forEach(el => { el.rotation.z = -entry.smoothPitch * 0.85; });
      if (rig.rudderPivot) rig.rudderPivot.rotation.y = a.noseSteer * 0.45;
      rig.engineRigs.forEach(er => {
        if (er.fanGroup && fanOmega > 0) er.fanGroup.rotation.x += fanOmega * (dt || 0.016);
        if (er.reverserCowl) er.reverserCowl.position.x = revSlide;
        if (er.cascadeRing) er.cascadeRing.visible = a.reverserDeploy > 0.12;
      });
    });

    // 4. Exterior Lights by phase & time of day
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
    if (entry.logoLights) entry.logoLights.visible = isNightish;
    if (entry.taxiCone) {
      entry.taxiCone.visible = isGroundMoving && a.gearDeploy > 0.8 && (isNightish || st === 'CROSSING');
      entry.taxiCone.rotation.y = a.noseSteer * 0.65;
    }
    entry.cone.visible = (st === 'APPROACH' || st === 'TAKEOFF' || st === 'LINEUP' || st === 'LANDING_ROLL') && (isNightish || st === 'APPROACH');
  }

  /**
   * Optional extension hook to swap in an external .glb aircraft asset if GLTFLoader is added.
   */
  function loadExternalGLB(url, options) {
    options = options || {};
    if (externalGlbCache.has(url)) return externalGlbCache.get(url);
    const p = new Promise((resolve, reject) => {
      if (!window.THREE || !window.THREE.GLTFLoader) {
        reject(new Error('THREE.GLTFLoader is not loaded. Add vendor/three/GLTFLoader.js to enable external GLB loading.'));
        return;
      }
      const loader = new THREE.GLTFLoader();
      loader.load(url, (gltf) => {
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        // Normalize bottom of wheels flush to y = 0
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
    _caches: { geoCache, matCache, externalGlbCache }
  };
})();
