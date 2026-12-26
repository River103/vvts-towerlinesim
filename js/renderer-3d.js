/* ============================================================================
   VVTS TowerLineSim — Photorealistic WebGL / Three.js 3D Tower View
   Procedural PBR CanvasTextures • InstancedMesh Lights/City/Trees
   ACESFilmicToneMapping • PCFSoftShadowMap • UnrealBloomPass (Night)
   Glassmorphism ATC Labels with Leader Lines • Realistic Cab Frame Overlay
   ============================================================================ */
window.VVTS = window.VVTS || {};

(function () {
  // Core Three.js state
  let canvas = null;
  let renderer = null;
  let scene = null;
  let camera = null;
  let composer = null;
  let bloomPass = null;
  let overlaySvg = null;
  let labelsLayer = null;
  let active = false;
  let initialized = false;
  let timeOfDay = 'day'; // 'day' | 'sunset' | 'night'
  let weatherCond = 'clear'; // 'clear' | 'partly' | 'cloudy' | 'rain' | 'storm'
  let rainPoints = null;
  let cabVisible = true;
  let cabGroup = null;
  let isTopdown = false;
  let highQuality = true;
  let followSelected = false;
  let inspectMode = false;
  let inspectFlightId = null;
  let lastRenderMs = 0;
  let pmremGen = null;
  let envRT = null;
  let onSelectFlight = null;

  const orbit = {
    theta: 0.68, phi: 0.22, radius: 42,
    targetTheta: 0.68, targetPhi: 0.22, targetRadius: 42
  };

  // Camera state (Fixed clear TWR/ABN view clear of T1 roof & OLD TWR: x=1120, z=540, y=78)
  const TOWER_POS = { x: 1120, y: 78, z: 540 };
  let cam = {
    x: TOWER_POS.x, y: TOWER_POS.y, z: TOWER_POS.z,
    targetX: TOWER_POS.x, targetY: TOWER_POS.y, targetZ: TOWER_POS.z,
    yaw: -0.22,        // 0 = looking North (-Z), slight West across midfield & both runways
    pitch: -0.145,     // clean panoramic view across aprons, both runways & skyline
    fov: 56,
    targetYaw: -0.22,
    targetPitch: -0.145,
    targetFov: 56
  };

  const PRESETS = {
    west:    { yaw: -1.04, pitch: -0.115, fov: 48, x: TOWER_POS.x, y: TOWER_POS.y, z: TOWER_POS.z },
    center:  { yaw: -0.22, pitch: -0.145, fov: 56, x: TOWER_POS.x, y: TOWER_POS.y, z: TOWER_POS.z },
    east:    { yaw: 0.62,  pitch: -0.120, fov: 49, x: TOWER_POS.x, y: TOWER_POS.y, z: TOWER_POS.z },
    t2:      { yaw: 1.38,  pitch: -0.195, fov: 55, x: TOWER_POS.x, y: TOWER_POS.y, z: TOWER_POS.z },
    topdown: { yaw: 0.0,   pitch: -1.52,  fov: 50, x: 960,         y: 1280,        z: 480 }
  };

  // Drag & click state
  let dragging = false;
  let lastPt = { x: 0, y: 0 };
  let downPt = { x: 0, y: 0 };
  let lastScreenPoints = []; // [{ id, sx, sy, dist }]

  // Dynamic Scene References
  let sunLight = null;
  let hemiLight = null;
  let ambientLight = null;
  let skyDome = null;
  let skyMat = null;
  let starsPoints = null;
  let cloudsGroup = null;
  let cloudTex = null;
  let cloudMats = [];
  let aipRadarCanvas = null;
  let aipRadarTex = null;
  let lastAipRadarMs = 0;
  let windsockMesh = null;
  let rabbitMeshes = [];
  let nightLightGroups = [];
  let apronGlowMeshes = [];
  let cityWindowMat = null;
  let aircraftMap = new Map(); // flightId -> { group, gear, beacon, strobeL, strobeR, cone, smoothDeg, smoothPitch, smoothRoll }
  let labelDomMap = new Map(); // flightId -> { el, line }

  // Shared Materials & Textures
  let spriteGlowTex = null;
  let landingConeTex = null;

  const LIVERIES = {
    HVN: { body: 0xe6f2f7, tail: 0x006784, accent: 0xf5b800, eng: 0x006784, metal: 0.18, rough: 0.28 },
    VJC: { body: 0xf8fafc, tail: 0xdc2626, accent: 0xfacc15, eng: 0xdc2626, metal: 0.14, rough: 0.30 },
    BAV: { body: 0xf8fafc, tail: 0x16a34a, accent: 0x0284c7, eng: 0x0284c7, metal: 0.15, rough: 0.28 },
    VAG: { body: 0xf8fafc, tail: 0x0b2545, accent: 0xf59e0b, eng: 0xf59e0b, metal: 0.16, rough: 0.30 },
    PIC: { body: 0xf8fafc, tail: 0xea580c, accent: 0x1e3a8a, eng: 0xea580c, metal: 0.14, rough: 0.30 },
    VSV: { body: 0xe6f2f7, tail: 0x006784, accent: 0xfacc15, eng: 0x006784, metal: 0.14, rough: 0.32 },
    SIA: { body: 0xf8fafc, tail: 0x002663, accent: 0xf2a900, eng: 0x002663, metal: 0.20, rough: 0.26 },
    KAL: { body: 0xf1f5f9, tail: 0x0ea5e9, accent: 0xdc2626, eng: 0x0ea5e9, metal: 0.20, rough: 0.28 },
    AAR: { body: 0xf8fafc, tail: 0x1e293b, accent: 0xdc2626, eng: 0x334155, metal: 0.18, rough: 0.28 },
    EVA: { body: 0xf8fafc, tail: 0x047857, accent: 0xf97316, eng: 0x047857, metal: 0.18, rough: 0.28 },
    CAL: { body: 0xf8fafc, tail: 0x1e40af, accent: 0xf43f5e, eng: 0x1e40af, metal: 0.16, rough: 0.28 },
    CPA: { body: 0xf8fafc, tail: 0x006564, accent: 0xcbd5e1, eng: 0x006564, metal: 0.20, rough: 0.25 },
    ANA: { body: 0xf8fafc, tail: 0x003f98, accent: 0x38bdf8, eng: 0x003f98, metal: 0.20, rough: 0.26 },
    JAL: { body: 0xf8fafc, tail: 0xdc2626, accent: 0x94a3b8, eng: 0x475569, metal: 0.20, rough: 0.25 },
    UAE: { body: 0xf8fafc, tail: 0xdc2626, accent: 0x16a34a, eng: 0xd4af37, metal: 0.24, rough: 0.22 },
    QTR: { body: 0xe2e8f0, tail: 0x5c0632, accent: 0x94a3b8, eng: 0x5c0632, metal: 0.22, rough: 0.24 },
    FDX: { body: 0xf8fafc, tail: 0x4d148c, accent: 0xff6200, eng: 0x4d148c, metal: 0.14, rough: 0.34, cargo: true },
    UPS: { body: 0xfef3c7, tail: 0x3f2305, accent: 0xd97706, eng: 0x3f2305, metal: 0.14, rough: 0.36, cargo: true },
    CLX: { body: 0xf8fafc, tail: 0xdc2626, accent: 0x1d4ed8, eng: 0xdc2626, metal: 0.14, rough: 0.32, cargo: true },
    BOX: { body: 0xfacc15, tail: 0xdc2626, accent: 0x111827, eng: 0xdc2626, metal: 0.12, rough: 0.36, cargo: true }
  };

  function getLivery(cs, ac) {
    const pfx = (cs || '').slice(0, 3).toUpperCase();
    const base = LIVERIES[pfx] || { body: 0xf1f5f9, tail: 0x334155, accent: 0x38bdf8, eng: 0x475569, metal: 0.16, rough: 0.30 };
    return { ...base, cargo: !!base.cargo || (ac || '').includes('F') };
  }

  // ==================== PROCEDURAL PBR CANVASTEXTURES ====================
  function makeAnisoTex(c, repeatX = 1, repeatY = 1) {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  function createGrassTextures() {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#335232';
    ctx.fillRect(0, 0, size, size);

    // Multi-layer organic tropical grass noise (dry patches + lush patches + drainage streaks)
    for (let i = 0; i < 4200; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const r = 4 + Math.random() * 20;
      const pick = Math.random();
      ctx.fillStyle = pick < 0.35 ? 'rgba(68,94,48,0.18)'
                    : pick < 0.70 ? 'rgba(36,68,36,0.20)'
                    : 'rgba(116,112,68,0.12)';
      ctx.beginPath(); ctx.ellipse(x, y, r * 1.4, r * 0.7, Math.random() * Math.PI, 0, Math.PI * 2); ctx.fill();
    }
    // Subtle mowing stripes
    for (let y = 0; y < size; y += 32) {
      ctx.fillStyle = (y / 32) % 2 === 0 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.03)';
      ctx.fillRect(0, y, size, 32);
    }

    const rough = document.createElement('canvas');
    rough.width = rough.height = 256;
    const rctx = rough.getContext('2d');
    rctx.fillStyle = '#d8d8d8';
    rctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 900; i++) {
      rctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.15)' : 'rgba(140,140,140,0.18)';
      rctx.fillRect(Math.random() * 256, Math.random() * 256, 12, 6);
    }
    return {
      map: makeAnisoTex(c, 34, 34),
      roughnessMap: new THREE.CanvasTexture(rough)
    };
  }

  function createConcreteTextures() {
    const size = 512;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#8b939e';
    ctx.fillRect(0, 0, size, size);

    // Subtle concrete aggregate noise
    for (let i = 0; i < 5000; i++) {
      const v = 120 + Math.floor(Math.random() * 45);
      ctx.fillStyle = `rgba(${v},${v},${v + 4},0.18)`;
      ctx.fillRect(Math.random() * size, Math.random() * size, 3, 3);
    }
    // Expansion joints grid (8x8 slabs)
    ctx.strokeStyle = 'rgba(40,46,56,0.42)';
    ctx.lineWidth = 2;
    const step = 64;
    for (let i = 0; i <= size; i += step) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    }
    // Subtle oil stains around stands
    for (let i = 0; i < 14; i++) {
      const x = Math.random() * size;
      const y = Math.random() * size;
      const g = ctx.createRadialGradient(x, y, 2, x, y, 26);
      g.addColorStop(0, 'rgba(30,32,36,0.22)');
      g.addColorStop(1, 'rgba(30,32,36,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fill();
    }
    return makeAnisoTex(c, 5, 2);
  }

  function createRunwayTexture(rwy) {
    const W = 2048;
    const H = 256;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');

    // Asphalt base
    ctx.fillStyle = '#252a32';
    ctx.fillRect(0, 0, W, H);
    // Fine asphalt grain & subtle longitudinal wear
    for (let i = 0; i < 14000; i++) {
      const v = 28 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 5},0.35)`;
      ctx.fillRect(Math.random() * W, Math.random() * H, 2, 2);
    }

    const len = rwy.xEnd - rwy.xStart;
    const toPx = (wx) => ((wx - rwy.xStart) / len) * W;
    const dthrPx = toPx(rwy.dthrWestX);
    const eastPx = toPx(rwy.thrEastX);

    // Thick rubber skid marks in both touchdown zones (realistic VVTS heavy wear!)
    const drawSkids = (xCenter, spread) => {
      for (let i = 0; i < 65; i++) {
        const sx = xCenter + (Math.random() - 0.5) * spread;
        const sy = H * 0.5 + (Math.random() - 0.5) * 86;
        ctx.fillStyle = `rgba(10,12,16,${0.12 + Math.random() * 0.16})`;
        ctx.fillRect(sx, sy, 35 + Math.random() * 70, 3 + Math.random() * 5);
      }
    };
    drawSkids(dthrPx + 240, 320);
    drawSkids(eastPx - 240, 320);

    // Edge stripes (solid white)
    ctx.fillStyle = '#e5e7eb';
    ctx.fillRect(0, 14, W, 6);
    ctx.fillRect(0, H - 20, W, 6);

    // Displaced threshold arrows (DTHR 07R 700m)
    if (dthrPx > 20) {
      ctx.fillStyle = '#f8fafc';
      for (let ax = 30; ax < dthrPx - 36; ax += 66) {
        ctx.fillRect(ax, H / 2 - 4, 34, 8);
        ctx.beginPath();
        ctx.moveTo(ax + 32, H / 2 - 14);
        ctx.lineTo(ax + 50, H / 2);
        ctx.lineTo(ax + 32, H / 2 + 14);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Threshold piano keys (ICAO standard white bars)
    ctx.fillStyle = '#f8fafc';
    const keyOffsets = [-92, -72, -52, -32, 32, 52, 72, 92];
    keyOffsets.forEach(dy => {
      ctx.fillRect(dthrPx + 10, H / 2 + dy - 5, 52, 10);
      ctx.fillRect(eastPx - 62, H / 2 + dy - 5, 52, 10);
    });

    // Aiming point blocks (300m-400m from each threshold)
    ctx.fillRect(dthrPx + 195, H / 2 - 68, 72, 22);
    ctx.fillRect(dthrPx + 195, H / 2 + 46, 72, 22);
    ctx.fillRect(eastPx - 267, H / 2 - 68, 72, 22);
    ctx.fillRect(eastPx - 267, H / 2 + 46, 72, 22);

    // Touchdown Zone (TDZ) markers
    [295, 360, 425].forEach(off => {
      ctx.fillRect(dthrPx + off, H / 2 - 58, 38, 10);
      ctx.fillRect(dthrPx + off, H / 2 + 48, 38, 10);
      ctx.fillRect(eastPx - off - 38, H / 2 - 58, 38, 10);
      ctx.fillRect(eastPx - off - 38, H / 2 + 48, 38, 10);
    });

    // Crisp Runway Designators (number + L/R letter stacked per ICAO, aspect-corrected along runway axis)
    const [rawLeft, rawRight] = rwy.id.split('/');
    const leftNum = rawLeft.replace(/[LR]/gi, '');
    const leftSide = (rawLeft.match(/[LR]/i) || [''])[0].toUpperCase();
    const rightNum = rawRight.replace(/[LR]/gi, '');
    const rightSide = (rawRight.match(/[LR]/i) || [''])[0].toUpperCase();
    // Compensate canvas (2048x256) -> world (len x 38) stretch so digits & letters look crisp & natural
    const aspectComp = 304 / len;
    const sy = aspectComp * 1.38;
    const desigOff = 62 + 14 + Math.round(102 * sy);
    const clStart = Math.round(desigOff + 102 * sy + 20);

    // Centerline dashes (clear of stacked runway designator markings)
    for (let cx = dthrPx + clStart; cx < eastPx - clStart - 34; cx += 66) {
      ctx.fillRect(cx, H / 2 - 4, 34, 8);
    }

    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const drawEndDesignator = (xPos, rotRad, numStr, sideStr) => {
      ctx.save();
      ctx.translate(xPos, H / 2);
      ctx.rotate(rotRad);
      ctx.scale(0.86, sy);
      ctx.font = '900 108px "Arial Narrow", Arial, sans-serif';
      ctx.fillText(numStr, 0, sideStr ? -62 : 0);
      if (sideStr) {
        ctx.font = '900 104px "Arial Narrow", Arial, sans-serif';
        ctx.fillText(sideStr, 0, 62);
      }
      ctx.restore();
    };

    // Left end (07L / 07R): rotate(+PI/2) puts -Y inland (+X) and +Y toward threshold (-X)
    drawEndDesignator(dthrPx + desigOff, Math.PI / 2, leftNum, leftSide);
    // Right end (25R / 25L): rotate(-PI/2) puts -Y inland (-X) and +Y toward threshold (+X)
    drawEndDesignator(eastPx - desigOff, -Math.PI / 2, rightNum, rightSide);
    ctx.restore();

    return makeAnisoTex(c, 1, 1);
  }

  function createCityWindowTexture() {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#222b38';
    ctx.fillRect(0, 0, 128, 256);
    for (let y = 10; y < 248; y += 14) {
      for (let x = 8; x < 120; x += 14) {
        const lit = Math.random();
        if (lit > 0.58) {
          ctx.fillStyle = lit > 0.85 ? '#fef08a' : '#bae6fd';
          ctx.fillRect(x, y, 8, 8);
        } else {
          ctx.fillStyle = '#111827';
          ctx.fillRect(x, y, 8, 8);
        }
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createGlowSpriteTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.75)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  function createCloudSpriteTexture() {
    const W = 512, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, W, H);

    // Build a soft organic multi-puff cumulus cloud with subtle sunlit top & cool shadowed base
    const puffs = [
      { x: 145, y: 150, rx: 92, ry: 52, a: 0.72 },
      { x: 215, y: 118, rx: 105, ry: 66, a: 0.88 },
      { x: 295, y: 128, rx: 98, ry: 62, a: 0.84 },
      { x: 365, y: 156, rx: 86, ry: 48, a: 0.68 },
      { x: 252, y: 158, rx: 145, ry: 52, a: 0.78 },
      { x: 185, y: 162, rx: 95, ry: 42, a: 0.62 },
      { x: 325, y: 162, rx: 95, ry: 42, a: 0.62 }
    ];
    puffs.forEach(p => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.scale(1, p.ry / p.rx);
      const g = ctx.createRadialGradient(0, -p.rx * 0.22, p.rx * 0.08, 0, 0, p.rx);
      g.addColorStop(0.0, `rgba(255,255,255,${p.a})`);
      g.addColorStop(0.45, `rgba(242,246,252,${p.a * 0.72})`);
      g.addColorStop(0.75, `rgba(206,216,230,${p.a * 0.30})`);
      g.addColorStop(1.0, 'rgba(200,212,226,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, p.rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });

    // Soft flat base shading so cumulus reads with realistic volume from below
    const baseShade = ctx.createLinearGradient(0, 125, 0, 220);
    baseShade.addColorStop(0, 'rgba(130,148,175,0)');
    baseShade.addColorStop(0.65, 'rgba(115,134,162,0.22)');
    baseShade.addColorStop(1, 'rgba(115,134,162,0)');
    ctx.globalCompositeOperation = 'source-atop';
    ctx.fillStyle = baseShade;
    ctx.fillRect(0, 120, W, 100);
    ctx.globalCompositeOperation = 'source-over';

    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    tex.needsUpdate = true;
    return tex;
  }

  function createLandingConeTexture() {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, 'rgba(255,250,210,0.45)');
    g.addColorStop(1, 'rgba(255,250,210,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 128);
    return new THREE.CanvasTexture(c);
  }

  // ==================== INITIALIZE THREE.JS SCENE ====================
  function init(canvasId, callbacks = {}) {
    canvas = document.getElementById(canvasId);
    if (!canvas) return;
    onSelectFlight = callbacks.onSelectFlight || null;

    if (!window.THREE) {
      console.error('Three.js not loaded!');
      return;
    }

    // Create HTML overlay containers for Cab Frame & Glassmorphism ATC Labels
    setupOverlays();

    // Renderer
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputEncoding = THREE.sRGBEncoding;

    // Scene & Fog (subtle distance haze so airfield stays crisp and high-contrast)
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0xc7dff2);
    scene.fog = new THREE.FogExp2(0xc7dff2, 0.00020);

    // Camera inside TWR/ABN — far plane 24000 prevents sky dome clipping at ANY position!
    camera = new THREE.PerspectiveCamera(cam.fov, 16 / 9, 2, 24000);
    camera.position.set(TOWER_POS.x, TOWER_POS.y, TOWER_POS.z);
    renderer.setClearColor(0xc7dff2, 1);

    // Shared Sprite textures
    spriteGlowTex = createGlowSpriteTexture();
    landingConeTex = createLandingConeTexture();

    // Procedural PMREM environment map for glossy clearcoat paint, chrome & cockpit glass
    if (THREE.PMREMGenerator) {
      pmremGen = new THREE.PMREMGenerator(renderer);
      pmremGen.compileEquirectangularShader();
    }

    // Post-processing UnrealBloomPass for realistic Night/Sunset lighting
    if (THREE.EffectComposer && THREE.RenderPass && THREE.UnrealBloomPass) {
      composer = new THREE.EffectComposer(renderer);
      const rp = new THREE.RenderPass(scene, camera);
      composer.addPass(rp);
      bloomPass = new THREE.UnrealBloomPass(new THREE.Vector2(800, 600), 0.15, 0.55, 0.85);
      composer.addPass(bloomPass);
    }

    // Build World
    buildSkyAndLights();
    buildGroundAndAprons();
    buildRunwaysAndTaxiways();
    buildTerminalsAndProps();
    buildCitySkyline();
    buildRunwayAndTaxiwayLights();
    buildTowerCab3D();

    // Input events
    bindControls();
    applyTimeOfDay(timeOfDay);
    initialized = true;
    resize(true);
  }

  function setupOverlays() {
    const parent = canvas.parentElement;
    if (!parent) return;

    let wrap = document.getElementById('twr3d-fx-wrap');
    if (wrap) wrap.remove();

    wrap = document.createElement('div');
    wrap.id = 'twr3d-fx-wrap';
    wrap.className = 'hidden';
    wrap.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:12;';

    // Dynamic SVG cab frame moved to static HTML (#twr3d-cab-svg) so it's ALWAYS visible!
    wrap.innerHTML = `
      <svg id="twr3d-leaders-svg" style="position:absolute;inset:0;width:100%;height:100%;"></svg>
      <div id="twr3d-labels-layer" style="position:absolute;inset:0;"></div>
    `;
    parent.appendChild(wrap);
    overlaySvg = document.getElementById('twr3d-leaders-svg');
    labelsLayer = document.getElementById('twr3d-labels-layer');
  }

  function buildSkyAndLights() {
    // Atmospheric Scattering Sky Dome (always centered on camera.position so NEVER clipped!)
    const skyGeo = new THREE.SphereGeometry(9500, 48, 28);
    skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        topColor:    { value: new THREE.Color(0x0c4a6e) },
        midColor:    { value: new THREE.Color(0x5fa8d8) },
        bottomColor: { value: new THREE.Color(0xdbeafe) },
        sunDir:      { value: new THREE.Vector3(0.45, 0.42, -0.78).normalize() },
        sunColor:    { value: new THREE.Color(0xfff7ed) },
        sunGlow:     { value: 0.48 },
        cirrusAmt:   { value: 0.22 },
        uTime:       { value: 0.0 }
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 midColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        uniform float sunGlow;
        uniform float cirrusAmt;
        uniform float uTime;
        varying vec3 vDir;

        float hash2(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x),
            mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }

        void main() {
          vec3 dir = normalize(vDir);
          float h = clamp(dir.y, 0.0, 1.0);

          // 3-stop tropical atmospheric gradient with soft horizon scattering band
          vec3 col = mix(bottomColor, midColor, smoothstep(0.0, 0.24, h));
          col = mix(col, topColor, smoothstep(0.18, 0.85, h));
          float hazeBand = exp(-abs(dir.y) * 14.0) * 0.22;
          col = mix(col, bottomColor * 1.05, hazeBand);

          // Subtle high-altitude wispy cirrus streaks
          if (dir.y > 0.03 && cirrusAmt > 0.01) {
            vec2 uv = dir.xz / (dir.y + 0.16) * 2.2 + vec2(uTime * 0.004, 0.0);
            float n = noise2(uv) * 0.6 + noise2(uv * 2.7 + 3.1) * 0.4;
            float wisp = smoothstep(0.56, 0.88, n) * smoothstep(0.03, 0.22, dir.y) * smoothstep(0.95, 0.35, dir.y);
            vec3 cCol = mix(vec3(1.0), sunColor, sunGlow * 0.55);
            col = mix(col, cCol, wisp * cirrusAmt);
          }

          // Mie solar halo + crisp sun disc
          float sunDot = max(dot(dir, sunDir), 0.0);
          col += sunColor * (
            pow(sunDot, 7.0)   * sunGlow * 0.26 +
            pow(sunDot, 48.0)  * sunGlow * 0.42 +
            smoothstep(0.9985, 0.9996, sunDot) * sunGlow * 1.65
          );

          // Below-horizon soft blend matches fog so no sharp seam ever appears
          if (dir.y < 0.0) {
            col = mix(bottomColor, bottomColor * 0.72, clamp(-dir.y * 4.0, 0.0, 1.0));
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.frustumCulled = false;
    skyDome.renderOrder = -100;
    scene.add(skyDome);

    // Subtle Starfield (visible only at night)
    const starCount = 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(0.12 + Math.random() * 0.88);
      const r = 8200;
      starPos[i * 3]     = r * Math.sin(ph) * Math.cos(th);
      starPos[i * 3 + 1] = r * Math.cos(ph);
      starPos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const sMat = new THREE.PointsMaterial({ map: spriteGlowTex, color: 0xe2e8f0, size: 3.4, sizeAttenuation: false, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, fog: false, depthWrite: false });
    starsPoints = new THREE.Points(sGeo, sMat);
    starsPoints.frustumCulled = false;
    starsPoints.visible = false;
    scene.add(starsPoints);

    // Soft volumetric Sprite cumulus clouds (no hard polygon edges!)
    cloudTex = createCloudSpriteTexture();
    cloudsGroup = new THREE.Group();
    cloudMats = [];
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.SpriteMaterial({
        map: cloudTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0.52 + Math.random() * 0.24,
        depthWrite: false,
        fog: true
      });
      cloudMats.push(mat);
      const sp = new THREE.Sprite(mat);
      const w = 480 + Math.random() * 540;
      sp.scale.set(w, w * (0.38 + Math.random() * 0.14), 1);
      const ang = (i / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const dist = 1600 + Math.random() * 3400;
      sp.position.set(
        TOWER_POS.x + Math.cos(ang) * dist,
        290 + Math.random() * 380,
        TOWER_POS.z + Math.sin(ang) * dist
      );
      cloudsGroup.add(sp);
    }
    scene.add(cloudsGroup);

    // Animated 3D Rain Streaks (shown automatically when live weather = rain/storm)
    const rCount = 900;
    const rPos = new Float32Array(rCount * 3);
    for (let i = 0; i < rCount; i++) {
      rPos[i * 3]     = TOWER_POS.x + (Math.random() - 0.5) * 420;
      rPos[i * 3 + 1] = Math.random() * 160;
      rPos[i * 3 + 2] = TOWER_POS.z + (Math.random() - 0.5) * 420;
    }
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
    const rMat = new THREE.PointsMaterial({ color: 0xcbd5e1, size: 1.6, transparent: true, opacity: 0.65, depthWrite: false });
    rainPoints = new THREE.Points(rGeo, rMat);
    rainPoints.visible = false;
    scene.add(rainPoints);

    // Physical lights
    ambientLight = new THREE.AmbientLight(0xdbeafe, 0.35);
    scene.add(ambientLight);
    hemiLight = new THREE.HemisphereLight(0xbfe3ff, 0x3b4d38, 0.65);
    scene.add(hemiLight);
    sunLight = new THREE.DirectionalLight(0xfffbeb, 1.45);
    sunLight.position.set(950, 720, -680);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 100;
    sunLight.shadow.camera.far = 3200;
    const d = 1250;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.target.position.set(960, 0, 320);
    scene.add(sunLight);
    scene.add(sunLight.target);
  }

  function buildGroundAndAprons() {
    const grassTex = createGrassTextures();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(16000, 16000),
      new THREE.MeshStandardMaterial({
        map: grassTex.map,
        roughnessMap: grassTex.roughnessMap,
        roughness: 0.94,
        metalness: 0.0
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(960, 0, 380);
    ground.receiveShadow = true;
    scene.add(ground);

    // Richer green Golf Course patch north of 07L/25R
    const golf = new THREE.Mesh(
      new THREE.PlaneGeometry(1055, 110),
      new THREE.MeshStandardMaterial({ color: 0x2a6035, roughness: 0.92 })
    );
    golf.rotation.x = -Math.PI / 2;
    golf.position.set(650, 0.06, 48);
    golf.receiveShadow = true;
    scene.add(golf);

    // Concrete Aprons (matching 2026-10-29-AIRAC 1920 x 940 coordinates!)
    const concTex = createConcreteTextures();
    const apronMat = new THREE.MeshStandardMaterial({
      map: concTex,
      roughness: 0.78,
      metalness: 0.05
    });

    const addFlatRect = (x, z, w, h, yElev = 0.14) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), apronMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x + w / 2, yElev, z + h / 2);
      m.receiveShadow = true;
      scene.add(m);
    };
    addFlatRect(56, 424, 856, 170);   // Wide T3 + West Remote Apron (71–86, 77A–81A, 91–104B)

    // Unified T2 International + Relocated VAECO East Apron polygon (synced with 2D chart)
    const eastShape = new THREE.Shape();
    eastShape.moveTo(1126, 424);
    eastShape.lineTo(1470, 424);
    eastShape.lineTo(1648, 376);
    eastShape.lineTo(1656, 576);
    eastShape.lineTo(1126, 592);
    eastShape.closePath();
    const eastMesh = new THREE.Mesh(new THREE.ShapeGeometry(eastShape), apronMat);
    eastMesh.rotation.x = Math.PI / 2;
    eastMesh.position.y = 0.14;
    eastMesh.material.side = THREE.DoubleSide;
    eastMesh.receiveShadow = true;
    scene.add(eastMesh);

    // Wide Angled T1 & Cargo Apron polygon
    const t1Shape = new THREE.Shape();
    t1Shape.moveTo(912, 424);
    t1Shape.lineTo(1110, 424);
    t1Shape.lineTo(1020, 868);
    t1Shape.lineTo(665, 868);
    t1Shape.closePath();
    const t1Mesh = new THREE.Mesh(new THREE.ShapeGeometry(t1Shape), apronMat);
    t1Mesh.rotation.x = Math.PI / 2;
    t1Mesh.position.y = 0.14;
    t1Mesh.material.side = THREE.DoubleSide;
    t1Mesh.receiveShadow = true;
    scene.add(t1Mesh);

    // Perimeter service road bordering aprons (trimmed to x=1470 where East apron angles NE)
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.88 });
    const svcRoad = new THREE.Mesh(new THREE.PlaneGeometry(1404, 8), roadMat);
    svcRoad.rotation.x = -Math.PI / 2;
    svcRoad.position.set(768, 0.16, 424);
    svcRoad.receiveShadow = true;
    scene.add(svcRoad);
  }

  function createPatternAHoldTexture() {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    // Pattern A: 2 solid yellow bars on holding side (+Y), 2 dashed yellow bars on runway side (-Y)
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 38, 256, 8);
    ctx.fillRect(0, 52, 256, 8);
    for (let x = 8; x < 252; x += 48) {
      ctx.fillRect(x, 8, 30, 8);
      ctx.fillRect(x, 22, 30, 8);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 2;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function buildRunwaysAndTaxiways() {
    const D = window.VVTS.DATA;

    // 1. Both Runways (07L/25R & 07R/25L) + SWY extensions with high-res PBR asphalt textures
    const swyMat = new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.90 });
    Object.values(D.RUNWAYS).forEach(rwy => {
      const len = rwy.xEnd - rwy.xStart;
      if (rwy.swyW) {
        const sw = new THREE.Mesh(new THREE.PlaneGeometry(rwy.swyW, 38), swyMat);
        sw.rotation.x = -Math.PI / 2;
        sw.position.set(rwy.xStart - rwy.swyW / 2, 0.19, rwy.y);
        sw.receiveShadow = true;
        scene.add(sw);
      }
      if (rwy.swyE) {
        const se = new THREE.Mesh(new THREE.PlaneGeometry(rwy.swyE, 38), swyMat);
        se.rotation.x = -Math.PI / 2;
        se.position.set(rwy.xEnd + rwy.swyE / 2, 0.19, rwy.y);
        se.receiveShadow = true;
        scene.add(se);
      }

      const shoulder = new THREE.Mesh(
        new THREE.PlaneGeometry(len + 18, 50),
        new THREE.MeshStandardMaterial({ color: 0x333b46, roughness: 0.92 })
      );
      shoulder.rotation.x = -Math.PI / 2;
      shoulder.position.set((rwy.xStart + rwy.xEnd) / 2, 0.18, rwy.y);
      shoulder.receiveShadow = true;
      scene.add(shoulder);

      const tex = createRunwayTexture(rwy);
      const rwyMesh = new THREE.Mesh(
        new THREE.PlaneGeometry(len, 38),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72, metalness: 0.08 })
      );
      rwyMesh.rotation.x = -Math.PI / 2;
      rwyMesh.position.set((rwy.xStart + rwy.xEnd) / 2, 0.24, rwy.y);
      rwyMesh.receiveShadow = true;
      scene.add(rwyMesh);
    });

    // 2. Single Source of Truth Taxiway Network from D.TAXIWAY_RIBBONS (smooth round joins!)
    const twyMat = new THREE.MeshStandardMaterial({ color: 0x2c3440, roughness: 0.85, metalness: 0.05 });
    const lineMatY = new THREE.MeshBasicMaterial({ color: 0xfacc15 });
    const lineMatBlk = new THREE.MeshBasicMaterial({ color: 0x111827 });

    function drawSegQuad(p0, p1, width, yElev, mat, receiveSh = false) {
      const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.5) return;
      const ang = Math.atan2(dz, dx);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(len, width), mat);
      m.rotation.x = -Math.PI / 2;
      m.rotation.z = -ang;
      m.position.set((p0[0] + p1[0]) / 2, yElev, (p0[1] + p1[1]) / 2);
      if (receiveSh) m.receiveShadow = true;
      scene.add(m);
    }

    function drawDiskJoin(pt, radius, yElev, mat) {
      const d = new THREE.Mesh(new THREE.CircleGeometry(radius, 10), mat);
      d.rotation.x = -Math.PI / 2;
      d.position.set(pt[0], yElev, pt[1]);
      scene.add(d);
    }

    const ribbons = D.TAXIWAY_RIBBONS || [];
    ribbons.forEach(r => {
      const pts = r.pts;
      if (!pts || pts.length < 2) return;
      const pw = r.widthPx;
      // Round joint disks prevent notched corners on Bezier bends
      for (let i = 0; i < pts.length; i++) {
        if (i === 0 || i === pts.length - 1 || i % 2 === 0) {
          drawDiskJoin(pts[i], pw * 0.5, 0.162, twyMat);
        }
      }
      for (let i = 0; i < pts.length - 1; i++) {
        drawSegQuad(pts[i], pts[i + 1], pw, 0.165, twyMat, true);
        drawSegQuad(pts[i], pts[i + 1], 1.75, 0.25, lineMatBlk, false);
        drawSegQuad(pts[i], pts[i + 1], 0.92, 0.27, lineMatY, false);
      }
    });

    // Holding Point Markings — Authentic Perpendicular Pattern A (2 solid + 2 dashed yellow bars)
    const holdTex = createPatternAHoldTexture();
    const holdMat = new THREE.MeshBasicMaterial({ map: holdTex, transparent: true, depthWrite: false });
    Object.values(D.NODES).filter(n => n.hold).forEach(n => {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(20, 5.2), holdMat);
      bar.rotation.x = -Math.PI / 2;
      const baseDeg = n.angleDeg !== undefined ? n.angleDeg : 90;
      bar.rotation.z = -(baseDeg - 90) * Math.PI / 180 + (n.cross ? Math.PI : 0);
      bar.position.set(n.x, 0.295, n.y);
      scene.add(bar);
    });

    // 3D Official 94+ Stand Markings (Color-coded by 2026-10-29-AIRAC PCR / Max Code / VDGS!)
    const officialStands3d = (window.VVTS.WGS84 && window.VVTS.WGS84.OFFICIAL_STAND_LAYOUT) || [];
    const padDummy = new THREE.Object3D();
    const padGeo = new THREE.PlaneGeometry(11.5, 11.5);
    padGeo.rotateX(-Math.PI / 2);
    const padMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    const padInst = new THREE.InstancedMesh(padGeo, padMat, Math.max(1, officialStands3d.length));
    const padCol = new THREE.Color();

    officialStands3d.forEach((st, idx) => {
      const isVaecoUpdated = ['1H', '2H', '3H', '6H'].includes(st.id);
      const hex = st.apron === 'EMERG' ? 0xef4444
                : (isVaecoUpdated ? 0x14b8a6
                : (st.vdgs ? 0x22c55e : (st.maxCode === 'F' ? 0xa855f7 : (st.maxCode === 'E' ? 0x38bdf8 : (st.maxCode === 'B' ? 0x94a3b8 : 0xf59e0b)))));
      padDummy.position.set(st.x, 0.17, st.y);
      const sc = (st.maxCode === 'F' ? 1.55 : (st.maxCode === 'E' ? 1.35 : 0.95));
      padDummy.scale.set(sc, 1, sc);
      padDummy.updateMatrix();
      padInst.setMatrixAt(idx, padDummy.matrix);
      padCol.setHex(hex);
      padInst.setColorAt(idx, padCol);

      // Painted stand number + max code / PCR badge
      if (isVaecoUpdated || st.maxCode === 'F' || st.maxCode === 'E' || st.apron === 'EMERG' || idx % 2 === 0) {
        const cssHex = '#' + hex.toString(16).padStart(6, '0');
        const cnv = document.createElement('canvas');
        cnv.width = 160; cnv.height = 60;
        const cctx = cnv.getContext('2d');
        cctx.fillStyle = '#0f172a';
        cctx.fillRect(4, 4, 152, 52);
        cctx.strokeStyle = cssHex; cctx.lineWidth = 4; cctx.strokeRect(4, 4, 152, 52);
        cctx.fillStyle = cssHex; cctx.font = '900 23px monospace'; cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
        cctx.fillText(st.id, 80, 22);
        cctx.fillStyle = '#cbd5e1'; cctx.font = '700 11px monospace';
        cctx.fillText(isVaecoUpdated && st.pcr ? st.pcr : `C:${st.maxCode} ${st.maxSpanM}m`, 80, 42);
        const tex = new THREE.CanvasTexture(cnv);
        tex.anisotropy = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 2;
        const lbl = new THREE.Mesh(new THREE.PlaneGeometry(isVaecoUpdated ? 14 : 11, 4.8), new THREE.MeshBasicMaterial({ map: tex }));
        lbl.rotation.x = -Math.PI / 2;
        lbl.position.set(st.x, 0.28, st.y + 9);
        scene.add(lbl);
      }
    });
    padInst.instanceMatrix.needsUpdate = true;
    if (padInst.instanceColor) padInst.instanceColor.needsUpdate = true;
    scene.add(padInst);

    // Closed Taxiway Stubs & Red-X Markings from D.CLOSED_TWYS (P2-north & N1 U/S!)
    const xMat = new THREE.MeshBasicMaterial({ color: 0xef4444 });
    (D.CLOSED_TWYS || []).forEach(ct => {
      drawSegQuad(ct.from, ct.to, 12, 0.165, twyMat, true);
      const [xx, xz] = ct.xPos;
      const x1 = new THREE.Mesh(new THREE.PlaneGeometry(18, 3.0), xMat);
      x1.rotation.x = -Math.PI / 2; x1.rotation.z = Math.PI / 4; x1.position.set(xx, 0.30, xz);
      const x2 = new THREE.Mesh(new THREE.PlaneGeometry(18, 3.0), xMat);
      x2.rotation.x = -Math.PI / 2; x2.rotation.z = -Math.PI / 4; x2.position.set(xx, 0.30, xz);
      scene.add(x1, x2);
    });

    // 4 Official Windsocks (WDI) matching 2026-10-29-AIRAC
    const poleMatW = new THREE.MeshStandardMaterial({ color: 0xe2e8f0 });
    const sockMatW = new THREE.MeshStandardMaterial({ color: 0xf97316, side: THREE.DoubleSide });
    [[275, 180], [1248, 182], [295, 240], [1465, 240]].forEach(([wx, wz], idx) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.55, 16, 6), poleMatW);
      pole.position.set(wx, 8, wz);
      scene.add(pole);
      const sock = new THREE.Mesh(new THREE.ConeGeometry(1.8, 9, 8, 1, true), sockMatW);
      sock.rotation.z = Math.PI / 2;
      sock.position.set(wx + 4.5, 15, wz);
      scene.add(sock);
      if (idx === 2) windsockMesh = sock;
    });
  }

  function buildTerminalsAndProps() {
    const D = window.VVTS.DATA;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.25 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.15, metalness: 0.72, transparent: true, opacity: 0.85 });

    // T3 Domestic Terminal (trimmed East edge clear of Stand 81 & CARGO Stand 1!)
    const t3Body = new THREE.Mesh(new THREE.BoxGeometry(385, 16, 34), wallMat);
    t3Body.position.set(612.5, 8, 597);
    t3Body.castShadow = true; t3Body.receiveShadow = true;
    scene.add(t3Body);
    const t3Glass = new THREE.Mesh(new THREE.PlaneGeometry(375, 11), glassMat);
    t3Glass.position.set(612.5, 9, 579.8);
    t3Glass.rotation.y = Math.PI;
    scene.add(t3Glass);
    const t3Roof = new THREE.Mesh(new THREE.BoxGeometry(393, 3, 40), new THREE.MeshStandardMaterial({ color: 0x0d9488, roughness: 0.35, metalness: 0.45 }));
    t3Roof.position.set(612.5, 17.5, 597);
    t3Roof.castShadow = true;
    scene.add(t3Roof);

    // T3 Jetbridges (aligned to stands 71..79)
    [470, 545, 620, 695, 770].forEach(jx => {
      const jb = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 20), new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45, metalness: 0.25 }));
      jb.position.set(jx - 6, 5.4, 570);
      jb.castShadow = true;
      scene.add(jb);
    });

    // T2 International Terminal (aligned to compact VDGS stands 12..20, clear of VAECO)
    const t2Body = new THREE.Mesh(new THREE.BoxGeometry(304, 19, 42), wallMat);
    t2Body.position.set(1304, 9.5, 592);
    t2Body.castShadow = true; t2Body.receiveShadow = true;
    scene.add(t2Body);
    const t2Glass = new THREE.Mesh(new THREE.PlaneGeometry(294, 13), glassMat);
    t2Glass.position.set(1304, 10, 570.8);
    t2Glass.rotation.y = Math.PI;
    scene.add(t2Glass);
    const t2Roof = new THREE.Mesh(new THREE.BoxGeometry(314, 3.2, 48), new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.32, metalness: 0.48 }));
    t2Roof.position.set(1304, 20.5, 592);
    scene.add(t2Roof);

    // T1 Angled Concourse & Cargo Hangar
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(50, 14, 210), new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5, metalness: 0.3 }));
    t1.position.set(1046, 7, 616);
    t1.rotation.y = -0.39;
    t1.castShadow = true;
    scene.add(t1);

    const cargo = new THREE.Mesh(new THREE.BoxGeometry(64, 15, 185), new THREE.MeshStandardMaterial({ color: 0x0c4a6e, roughness: 0.55, metalness: 0.25 }));
    cargo.position.set(689, 7.5, 678);
    cargo.rotation.y = -0.40;
    cargo.castShadow = true;
    scene.add(cargo);

    // Relocated VAECO Maintenance Hangars (behind 1H, 2H, 3H, 6H, flush east of T2)
    const vaeco = new THREE.Mesh(new THREE.BoxGeometry(168, 16, 28), new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.45, metalness: 0.35 }));
    vaeco.position.set(1562, 8, 558);
    vaeco.castShadow = true;
    scene.add(vaeco);

    // OLD TWR Landmark Cylinder (tucked cleanly on T1 courtyard, clear of all taxiways & TWR camera)
    if (D.META && D.META.oldTowerCoords) {
      const ot = D.META.oldTowerCoords;
      const oldTwr = new THREE.Mesh(
        new THREE.CylinderGeometry(4.2, 5.4, 24, 16),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.5, metalness: 0.3 })
      );
      oldTwr.position.set(ot.x, 12, ot.y);
      oldTwr.castShadow = true;
      scene.add(oldTwr);
      const oldCap = new THREE.Mesh(
        new THREE.CylinderGeometry(5.6, 4.8, 5, 16),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.25, metalness: 0.6 })
      );
      oldCap.position.set(ot.x, 26, ot.y);
      scene.add(oldCap);
    }

    // High-Mast Apron Floodlights (casting warm pools at night!)
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.6 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xfef3c7, transparent: true, opacity: 0.14, depthWrite: false });
    [
      [490, 540], [670, 540], [835, 540],
      [1210, 548], [1380, 548], [858, 632], [1562, 520]
    ].forEach(([mx, mz]) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.85, 28, 6), poleMat);
      m.position.set(mx, 14, mz);
      scene.add(m);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(46, 18), glowMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(mx, 0.32, mz - 12);
      pool.visible = false;
      scene.add(pool);
      apronGlowMeshes.push(pool);
    });

    // Ground Support Vehicles (subtle fuel/tug silhouettes on aprons)
    const gseMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.4 });
    [[605, 536], [680, 536], [1225, 538], [1395, 538], [856, 610], [1558, 514]].forEach(([gx, gz]) => {
      const v = new THREE.Mesh(new THREE.BoxGeometry(4.5, 2.2, 2.6), gseMat);
      v.position.set(gx, 1.1, gz);
      scene.add(v);
    });
  }

  function buildCitySkyline() {
    // InstancedMesh for 220 surrounding HCMC buildings (well outside 1920 x 940 airport bounds!)
    cityWindowMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.65,
      metalness: 0.2,
      emissive: new THREE.Color(0x000000),
      emissiveMap: createCityWindowTexture(),
      emissiveIntensity: 0.0
    });

    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const count = 220;
    const mesh = new THREE.InstancedMesh(bGeo, cityWindowMat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      let bx, bz, maxH;
      if (i < 130) {
        // Low-rise urban blocks well NORTH of airport (beyond golf course)
        bx = -950 + Math.random() * 4100;
        bz = -480 - Math.random() * 900;
        maxH = bz < -950 ? 48 : 20;
      } else if (i < 175) {
        // Far EAST side, keeping 25R/25L final approach corridor (z: -60..540) completely clear!
        bx = 2160 + Math.random() * 1150;
        bz = (i % 2 === 0) ? (-680 - Math.random() * 700) : (600 + Math.random() * 700);
        maxH = bx > 2820 ? 42 : 18;
      } else {
        // Far WEST side, keeping 07L/07R departure/approach corridor completely clear!
        bx = -1400 + Math.random() * 900;
        bz = (i % 2 === 0) ? (-680 - Math.random() * 700) : (600 + Math.random() * 700);
        maxH = 22;
      }
      const bw = 24 + Math.random() * 44;
      const bd = 24 + Math.random() * 44;
      const bh = 8 + Math.random() * maxH;
      dummy.position.set(bx, bh / 2, bz);
      dummy.scale.set(bw, bh, bd);
      dummy.rotation.y = (Math.random() - 0.5) * 0.15;
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);

    // Distant iconic Landmark 81 silhouette far on East-Northeast skyline
    const lm = new THREE.Mesh(
      new THREE.CylinderGeometry(7, 20, 230, 6),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.25, metalness: 0.72, emissive: 0x0ea5e9, emissiveIntensity: 0.12 })
    );
    lm.position.set(3550, 115, -1400);
    scene.add(lm);

    // InstancedMesh for perimeter tropical trees across full 1920m width
    const treeCount = 180;
    const tGeo = new THREE.ConeGeometry(7, 18, 6);
    const tMat = new THREE.MeshStandardMaterial({ color: 0x1e4d2b, roughness: 0.92 });
    const trees = new THREE.InstancedMesh(tGeo, tMat, treeCount);
    for (let i = 0; i < treeCount; i++) {
      const tx = 20 + Math.random() * 1880;
      const tz = i < 120 ? (84 + Math.random() * 14) : (32 + Math.random() * 48);
      const sc = 0.75 + Math.random() * 0.85;
      dummy.position.set(tx, 9 * sc, tz);
      dummy.scale.set(sc, sc, sc);
      dummy.rotation.y = Math.random() * Math.PI;
      dummy.updateMatrix();
      trees.setMatrixAt(i, dummy.matrix);
    }
    trees.instanceMatrix.needsUpdate = true;
    scene.add(trees);
  }

  function buildRunwayAndTaxiwayLights() {
    const D = window.VVTS.DATA;
    const lGroup = new THREE.Group();
    const dummy = new THREE.Object3D();
    const colObj = new THREE.Color();

    // Instanced Runway Edge, Threshold, End, PAPI (all 4 ends), SALS (07L/07R), PALS (25R/25L)
    const rwyEdgePositions = [];
    Object.values(D.RUNWAYS).forEach(rwy => {
      for (let lx = rwy.xStart + 10; lx <= rwy.xEnd - 10; lx += 55) {
        rwyEdgePositions.push({ x: lx, z: rwy.y - 19, col: lx > rwy.xEnd - 220 ? 0xfbbf24 : 0xffffff });
        rwyEdgePositions.push({ x: lx, z: rwy.y + 19, col: lx > rwy.xEnd - 220 ? 0xfbbf24 : 0xffffff });
      }
      // Threshold green & End red
      for (let dz = -14; dz <= 14; dz += 7) {
        rwyEdgePositions.push({ x: rwy.dthrWestX, z: rwy.y + dz, col: 0x22c55e });
        rwyEdgePositions.push({ x: rwy.thrEastX, z: rwy.y + dz, col: 0xef4444 });
      }
      // PAPI 4-light boxes at BOTH ends (West 07L/07R & East 25R/25L)
      [-8, -4, 4, 8].forEach((off, idx) => {
        rwyEdgePositions.push({ x: rwy.dthrWestX + 140, z: rwy.y + 27 + off * 0.45, col: idx < 2 ? 0xffffff : 0xef4444 });
        rwyEdgePositions.push({ x: rwy.thrEastX - 180,  z: rwy.y + 27 + off * 0.45, col: idx < 2 ? 0xffffff : 0xef4444 });
      });
      // SALS approach lights West of 07L / 07R
      for (let i = 1; i <= 6; i++) {
        const ax = rwy.xStart - i * 36;
        rwyEdgePositions.push({ x: ax, z: rwy.y, col: 0xfef3c7 });
        if (i === 4) {
          [-10, -5, 5, 10].forEach(dz => rwyEdgePositions.push({ x: ax, z: rwy.y + dz, col: 0xfef3c7 }));
        }
      }
      // PALS / PALS CAT I crossbar approach lights East of 25R / 25L
      for (let i = 1; i <= 10; i++) {
        const ax = rwy.thrEastX + i * 38;
        rwyEdgePositions.push({ x: ax, z: rwy.y, col: i <= 3 ? 0xef4444 : 0xffffff });
        if (i === 5) {
          [-14, -7, 7, 14].forEach(dz => rwyEdgePositions.push({ x: ax, z: rwy.y + dz, col: 0xffffff }));
        }
      }
    });

    const bulbGeo = new THREE.SphereGeometry(1.15, 6, 6);
    const rwyInst = new THREE.InstancedMesh(bulbGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), rwyEdgePositions.length);
    rwyEdgePositions.forEach((p, i) => {
      dummy.position.set(p.x, 1.0, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      rwyInst.setMatrixAt(i, dummy.matrix);
      colObj.setHex(p.col);
      rwyInst.setColorAt(i, colObj);
    });
    rwyInst.instanceMatrix.needsUpdate = true;
    if (rwyInst.instanceColor) rwyInst.instanceColor.needsUpdate = true;
    lGroup.add(rwyInst);

    // Instanced Taxiway Lights sampled along D.TAXIWAY_RIBBONS (green / alternating green-yellow ILS + blue edge!)
    const twyLightPts = [];
    (D.TAXIWAY_RIBBONS || []).forEach(r => {
      if (r.conditional || !r.pts || r.pts.length < 2) return;
      const stepDist = r.ilsExit ? 26 : 38;
      let acc = stepDist * 0.5;
      let toggle = 0;
      for (let i = 0; i < r.pts.length - 1; i++) {
        const p0 = r.pts[i], p1 = r.pts[i + 1];
        const dx = p1[0] - p0[0], dz = p1[1] - p0[1];
        const segLen = Math.hypot(dx, dz);
        if (segLen < 1) continue;
        const nx = -dz / segLen, nz = dx / segLen;
        const edgeOff = r.widthPx * 0.5 + 1.2;
        let dPos = acc;
        while (dPos < segLen) {
          const t = dPos / segLen;
          const px = p0[0] + dx * t;
          const pz = p0[1] + dz * t;
          const centerCol = (r.ilsExit && (toggle % 2 === 1)) ? 0xfbbf24 : 0x10b981;
          twyLightPts.push({ x: px, z: pz, col: centerCol });
          twyLightPts.push({ x: px + nx * edgeOff, z: pz + nz * edgeOff, col: 0x38bdf8 });
          twyLightPts.push({ x: px - nx * edgeOff, z: pz - nz * edgeOff, col: 0x38bdf8 });
          toggle++;
          dPos += stepDist;
        }
        acc = dPos - segLen;
      }
    });

    // Red Stop-Bar bulbs (5 bulbs across every holding position!)
    Object.values(D.NODES).filter(n => n.hold).forEach(n => {
      const ang = ((n.angleDeg !== undefined ? n.angleDeg : 90) - 90) * Math.PI / 180;
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      [-8, -4, 0, 4, 8].forEach(off => {
        twyLightPts.push({ x: n.x + off * cosA, z: n.y + off * sinA, col: 0xef4444 });
      });
    });

    const twyInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.82, 5, 5), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.max(1, twyLightPts.length));
    twyLightPts.forEach((p, i) => {
      dummy.position.set(p.x, p.col === 0xef4444 ? 1.05 : 0.72, p.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      twyInst.setMatrixAt(i, dummy.matrix);
      colObj.setHex(p.col);
      twyInst.setColorAt(i, colObj);
    });
    twyInst.instanceMatrix.needsUpdate = true;
    if (twyInst.instanceColor) twyInst.instanceColor.needsUpdate = true;
    lGroup.add(twyInst);

    // Sequenced Flashing Approach Lights (Rabbit Strobes) East of 25R & 25L
    rabbitMeshes = [];
    const rMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    [D.RUNWAYS['07L/25R'], D.RUNWAYS['07R/25L']].forEach(rwy => {
      const base = rwy.thrEastX + 38;
      for (let i = 0; i < 10; i++) {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(1.7, 6, 6), rMat.clone());
        sp.position.set(base + i * 38, 1.5, rwy.y);
        lGroup.add(sp);
        rabbitMeshes.push({ mesh: sp, idx: i });
      }
    });

    scene.add(lGroup);
    nightLightGroups.push(lGroup);
  }

  // ==================== REALISTIC 3D MULTI-PART AIRCRAFT ====================
  function createAircraftMesh(f) {
    const liv = getLivery(f.cs, f.ac);
    const isHeavy = f.wtc === 'H' || f.wtc === 'J';
    const isQuad = (f.ac || '').includes('74') || (f.ac || '').includes('38');
    const S = isHeavy ? 1.32 : ((f.ac || '') === 'AT72' ? 0.78 : 0.98);

    const g = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: liv.body, metalness: liv.metal, roughness: liv.rough });
    const wingMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.25, roughness: 0.34 });
    const tailMat = new THREE.MeshStandardMaterial({ color: liv.tail, metalness: 0.18, roughness: 0.28 });
    const engMat  = new THREE.MeshStandardMaterial({ color: liv.eng, metalness: 0.35, roughness: 0.32 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.75, roughness: 0.15 });
    const accentMat = new THREE.MeshStandardMaterial({ color: liv.accent, metalness: 0.2, roughness: 0.3 });

    // 1. Fuselage Cylinder + Tapered Nose & Tail Cone (Nose pointing +X!)
    const fuse = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 23, 12), bodyMat);
    fuse.rotation.z = Math.PI / 2;
    fuse.position.y = 3.2;
    fuse.castShadow = true;
    g.add(fuse);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.7, 6.2, 12), bodyMat);
    nose.rotation.z = -Math.PI / 2;
    nose.position.set(14.6, 3.0, 0);
    nose.castShadow = true;
    g.add(nose);

    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(1.7, 7.5, 10), bodyMat);
    tailCone.rotation.z = Math.PI / 2;
    tailCone.position.set(-15.2, 3.5, 0);
    g.add(tailCone);

    // B747/A380 Upper Deck Hump
    if (isQuad) {
      const hump = new THREE.Mesh(new THREE.BoxGeometry(10, 1.5, 2.8), bodyMat);
      hump.position.set(6.5, 4.7, 0);
      g.add(hump);
    }

    // Dark Cockpit Windshield
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.9, 2.2), darkMat);
    cockpit.position.set(12.2, 3.9, 0);
    cockpit.rotation.z = -0.25;
    g.add(cockpit);

    // Accent livery stripe along fuselage
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(22, 0.45, 3.5), accentMat);
    stripe.position.set(0, 3.1, 0);
    g.add(stripe);

    // 2. Swept Main Wings (Left & Right) + Curved Winglets
    const wingShape = new THREE.Shape();
    wingShape.moveTo(4.2, 0);
    wingShape.lineTo(-4.8, 16.5);
    wingShape.lineTo(-7.2, 16.5);
    wingShape.lineTo(-3.8, 0);
    wingShape.closePath();
    const wGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.45, bevelEnabled: false });

    const rightWing = new THREE.Mesh(wGeo, wingMat);
    rightWing.rotation.x = Math.PI / 2;
    rightWing.position.set(0, 2.6, 0);
    rightWing.castShadow = true;
    g.add(rightWing);

    const leftWing = new THREE.Mesh(wGeo, wingMat);
    leftWing.rotation.x = -Math.PI / 2;
    leftWing.position.set(0, 2.6, 0);
    leftWing.castShadow = true;
    g.add(leftWing);

    // Winglets
    [-1, 1].forEach(side => {
      const wl = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.2, 0.35), tailMat);
      wl.position.set(-5.8, 3.9, side * 16.5);
      wl.rotation.x = side * -0.18;
      g.add(wl);
    });

    // 3. Under-wing Turbofan Engines (2 for Twinjets, 4 for B748/A380)
    const engZ = isQuad ? [-6.5, -11.5, 6.5, 11.5] : [-5.8, 5.8];
    engZ.forEach(ez => {
      const ex = Math.abs(ez) > 9 ? -1.2 : 1.3;
      const nac = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.0, 4.4, 10), engMat);
      nac.rotation.z = Math.PI / 2;
      nac.position.set(ex, 1.6, ez);
      nac.castShadow = true;
      g.add(nac);
    });

    // 4. Vertical Tail Fin & Horizontal Stabilizers
    const finShape = new THREE.Shape();
    finShape.moveTo(0, 0);
    finShape.lineTo(-5.8, 0);
    finShape.lineTo(-8.2, 7.6);
    finShape.lineTo(-4.8, 7.6);
    finShape.closePath();
    const fin = new THREE.Mesh(new THREE.ExtrudeGeometry(finShape, { depth: 0.48, bevelEnabled: false }), tailMat);
    fin.position.set(-9.5, 3.8, -0.24);
    fin.castShadow = true;
    g.add(fin);

    const hStab = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.35, 12.6), wingMat);
    hStab.position.set(-14.2, 3.7, 0);
    hStab.castShadow = true;
    g.add(hStab);

    // 5. Retractable Landing Gear
    const gear = new THREE.Group();
    const wheelMat = new THREE.MeshBasicMaterial({ color: 0x111827 });
    [[10.5, 0], [-0.5, -2.5], [-0.5, 2.5]].forEach(([gx, gz]) => {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.8, 5), darkMat);
      strut.position.set(gx, 1.1, gz);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, 0.45, 8), wheelMat);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(gx, 0.4, gz);
      gear.add(strut); gear.add(wheel);
    });
    g.add(gear);

    // 6. Subtle Proportional Sprite Lights (Red left, Green right, Red Beacon, White Strobes)
    const makeNav = (color, x, y, z, scale = 3.2) => {
      const sm = new THREE.SpriteMaterial({ map: spriteGlowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const sp = new THREE.Sprite(sm);
      sp.position.set(x, y, z);
      sp.scale.set(scale, scale, 1);
      return sp;
    };
    g.add(makeNav(0xef4444, -5.8, 2.8, -16.8, 2.8)); // Port Red
    g.add(makeNav(0x22c55e, -5.8, 2.8,  16.8, 2.8)); // Starboard Green
    const beacon = makeNav(0xef4444, 0, 5.4, 0, 3.6);
    const strobeL = makeNav(0xffffff, -5.8, 2.9, -16.8, 4.4);
    const strobeR = makeNav(0xffffff, -5.8, 2.9,  16.8, 4.4);
    g.add(beacon); g.add(strobeL); g.add(strobeR);

    // Volumetric Landing Light Cone
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(8.5, 42, 12, 1, true),
      new THREE.MeshBasicMaterial({ map: landingConeTex, color: 0xfef9c3, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })
    );
    cone.rotation.z = Math.PI / 2;
    cone.position.set(35, 2.0, 0);
    g.add(cone);

    g.scale.setScalar(S);
    scene.add(g);
    return { group: g, gear, beacon, strobeL, strobeR, cone, smoothYaw: 0, smoothPitch: 0 };
  }

  // ==================== TIME OF DAY & QUALITY ====================
  function applyTimeOfDay(tod) {
    timeOfDay = tod;
    if (!scene || !skyMat) return;
    if (tod === 'night') {
      skyMat.uniforms.topColor.value.setHex(0x020817);
      skyMat.uniforms.midColor.value.setHex(0x0c1730);
      skyMat.uniforms.bottomColor.value.setHex(0x23263d); // HCMC subtle warm urban skyglow
      skyMat.uniforms.sunGlow.value = 0.0;
      skyMat.uniforms.cirrusAmt.value = 0.06;
      if (starsPoints) starsPoints.visible = true;
      scene.background.setHex(0x0b1020);
      renderer.setClearColor(0x0b1020, 1);
      scene.fog.color.setHex(0x0e1528);
      scene.fog.density = 0.00028;
      sunLight.color.setHex(0x93c5fd); sunLight.intensity = 0.30;
      hemiLight.color.setHex(0x1e293b); hemiLight.groundColor.setHex(0x0f172a); hemiLight.intensity = 0.40;
      ambientLight.intensity = 0.28;
      if (cityWindowMat) cityWindowMat.emissiveIntensity = 1.35;
      nightLightGroups.forEach(g => g.visible = true);
      apronGlowMeshes.forEach(m => m.visible = true);
      if (bloomPass) bloomPass.strength = 0.45;
      renderer.toneMappingExposure = 1.16;
    } else if (tod === 'sunset') {
      skyMat.uniforms.topColor.value.setHex(0x1d3557);
      skyMat.uniforms.midColor.value.setHex(0x8e5d7a);
      skyMat.uniforms.bottomColor.value.setHex(0xf4a261);
      skyMat.uniforms.sunDir.value.set(-0.78, 0.13, -0.60).normalize();
      skyMat.uniforms.sunColor.value.setHex(0xffe19c);
      skyMat.uniforms.sunGlow.value = 0.88;
      skyMat.uniforms.cirrusAmt.value = 0.30;
      if (starsPoints) starsPoints.visible = false;
      scene.background.setHex(0xd49c79);
      renderer.setClearColor(0xd49c79, 1);
      scene.fog.color.setHex(0xc89578);
      scene.fog.density = 0.00024;
      sunLight.color.setHex(0xfdba74); sunLight.intensity = 1.75;
      sunLight.position.set(-1000, 185, -680);
      hemiLight.color.setHex(0xffd7ba); hemiLight.groundColor.setHex(0x3a3230); hemiLight.intensity = 0.58;
      ambientLight.intensity = 0.26;
      if (cityWindowMat) cityWindowMat.emissiveIntensity = 0.55;
      nightLightGroups.forEach(g => g.visible = true);
      apronGlowMeshes.forEach(m => m.visible = true);
      if (bloomPass) bloomPass.strength = 0.20;
      renderer.toneMappingExposure = 1.06;
    } else {
      skyMat.uniforms.topColor.value.setHex(0x0369a1);
      skyMat.uniforms.midColor.value.setHex(0x4ea3d8);
      skyMat.uniforms.bottomColor.value.setHex(0xd6ebfa);
      skyMat.uniforms.sunDir.value.set(0.45, 0.44, -0.77).normalize();
      skyMat.uniforms.sunColor.value.setHex(0xfffbeb);
      skyMat.uniforms.sunGlow.value = 0.48;
      skyMat.uniforms.cirrusAmt.value = 0.22;
      if (starsPoints) starsPoints.visible = false;
      scene.background.setHex(0xc7dff2);
      renderer.setClearColor(0xc7dff2, 1);
      scene.fog.color.setHex(0xc7dff2);
      scene.fog.density = 0.00020;
      sunLight.color.setHex(0xfffbeb); sunLight.intensity = 1.58;
      sunLight.position.set(950, 720, -680);
      hemiLight.color.setHex(0xbfe3ff); hemiLight.groundColor.setHex(0x3b4d38); hemiLight.intensity = 0.66;
      ambientLight.intensity = 0.30;
      if (cityWindowMat) cityWindowMat.emissiveIntensity = 0.0;
      nightLightGroups.forEach(g => g.visible = false);
      apronGlowMeshes.forEach(m => m.visible = false);
      if (bloomPass) bloomPass.strength = 0.06;
      renderer.toneMappingExposure = 1.08;
    }
    updateSceneEnvironment(tod);
    if (window.VVTS.AIRCRAFT3D && window.VVTS.AIRCRAFT3D.setTimeOfDay) {
      window.VVTS.AIRCRAFT3D.setTimeOfDay(tod);
    }
  }

  function updateSceneEnvironment(tod) {
    if (!pmremGen || !scene) return;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createLinearGradient(0, 0, 0, 128);
    if (tod === 'night') {
      g.addColorStop(0.00, '#020617');
      g.addColorStop(0.45, '#111b33');
      g.addColorStop(0.52, '#3b2e26');
      g.addColorStop(0.65, '#0b1020');
      g.addColorStop(1.00, '#05080f');
    } else if (tod === 'sunset') {
      g.addColorStop(0.00, '#1e3a5f');
      g.addColorStop(0.38, '#a16278');
      g.addColorStop(0.50, '#fdba74');
      g.addColorStop(0.60, '#785a4a');
      g.addColorStop(1.00, '#272424');
    } else {
      g.addColorStop(0.00, '#0369a1');
      g.addColorStop(0.35, '#7dd3fc');
      g.addColorStop(0.50, '#f0f9ff');
      g.addColorStop(0.58, '#8fa399');
      g.addColorStop(1.00, '#334d36');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 128);
    // Subtle sun disc reflection highlight
    if (tod !== 'night') {
      const sx = tod === 'sunset' ? 56 : 185;
      const sy = tod === 'sunset' ? 54 : 32;
      const sg = ctx.createRadialGradient(sx, sy, 2, sx, sy, 28);
      sg.addColorStop(0, tod === 'sunset' ? 'rgba(255,235,180,0.95)' : 'rgba(255,255,245,0.95)');
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sg;
      ctx.fillRect(0, 0, 256, 128);
    }
    const eqTex = new THREE.CanvasTexture(c);
    eqTex.mapping = THREE.EquirectangularReflectionMapping;
    eqTex.encoding = THREE.sRGBEncoding;
    const nextRT = pmremGen.fromEquirectangular(eqTex);
    eqTex.dispose();
    if (envRT) envRT.dispose();
    envRT = nextRT;
    scene.environment = envRT.texture;
  }

  function getPavementY(x, z) {
    // Match exact 3D mesh elevations so tires touch pavement with zero sink/float
    if ((z >= 124 && z <= 172) || (z >= 248 && z <= 296)) return 0.242; // Runways 07L/25R & 07R/25L
    if (z >= 172 && z <= 424) return 0.168; // Taxiway ribbons
    if (z > 424) return 0.142; // Concrete aprons (T1, T2, T3, Cargo, VAECO)
    return 0.168;
  }

  function applyWeatherVisuals() {
    if (!scene || !cloudsGroup) return;
    const isWet = weatherCond === 'rain' || weatherCond === 'storm';
    const isCloudy = weatherCond === 'cloudy' || isWet;
    if (rainPoints) rainPoints.visible = isWet;

    const baseTint = weatherCond === 'storm' ? 0x334155
                   : (isWet ? 0x64748b
                   : (isCloudy ? 0x94a3b8
                   : (timeOfDay === 'night' ? 0x1e293b
                   : (timeOfDay === 'sunset' ? 0xf6b692 : 0xffffff))));
    const baseOpacity = isWet ? 0.80 : (isCloudy ? 0.72 : (timeOfDay === 'night' ? 0.24 : 0.62));
    cloudMats.forEach(mat => {
      mat.color.setHex(baseTint);
      mat.opacity = baseOpacity;
    });
    if (skyMat) {
      skyMat.uniforms.cirrusAmt.value = isWet ? 0.08 : (timeOfDay === 'night' ? 0.06 : (timeOfDay === 'sunset' ? 0.30 : 0.22));
    }
    if (isWet) {
      scene.fog.density = weatherCond === 'storm' ? 0.00068 : 0.00048;
      if (sunLight && timeOfDay === 'day') sunLight.intensity = 0.82;
    }
  }

  function setWeather(wx) {
    weatherCond = (wx && wx.cond) || 'clear';
    applyTimeOfDay(timeOfDay);
    applyWeatherVisuals();
  }

  function setTimeOfDay(tod) {
    applyTimeOfDay(tod);
    applyWeatherVisuals();
  }
  function createSmrMonitorTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#06111c'; ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = '#0f344d'; ctx.lineWidth = 1;
    for (let y = 24; y < 160; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
    for (let x = 32; x < 256; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 160); ctx.stroke(); }
    // Runways
    ctx.fillStyle = '#1e293b'; ctx.fillRect(24, 54, 198, 9); ctx.fillRect(14, 78, 224, 10);
    ctx.strokeStyle = '#38bdf8'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(26, 98); ctx.lineTo(234, 98); ctx.stroke();
    // Apron & blips
    ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 1.2;
    ctx.strokeRect(48, 106, 86, 30); ctx.strokeRect(148, 106, 62, 30);
    [[82, 58, '#38bdf8'], [146, 82, '#fbbf24'], [188, 98, '#fbbf24'], [92, 118, '#2dd4bf']].forEach(([bx, by, col]) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(bx, by, 3, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(bx + 5, by - 2, 18, 2.5);
    });
    ctx.fillStyle = '#38bdf8'; ctx.font = 'bold 11px monospace'; ctx.fillText('A-SMGCS / VVTS SMR', 10, 16);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createMetMonitorTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 160;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#09131d'; ctx.fillRect(0, 0, 256, 160);
    ctx.fillStyle = '#0ea5e9'; ctx.font = 'bold 11px monospace'; ctx.fillText('ATIS / MET VVTS', 12, 20);
    ctx.strokeStyle = '#1e3a5f'; ctx.strokeRect(10, 30, 106, 90);
    ctx.beginPath(); ctx.arc(63, 75, 32, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(63, 75); ctx.lineTo(84, 58); ctx.stroke();
    ctx.fillStyle = '#f8fafc'; ctx.font = 'bold 20px monospace'; ctx.fillText('250/08', 130, 56);
    ctx.fillStyle = '#fbbf24'; ctx.font = 'bold 18px monospace'; ctx.fillText('Q1010', 130, 86);
    ctx.fillStyle = '#94a3b8'; ctx.font = '12px monospace'; ctx.fillText('VIS 10KM  FEW020', 128, 114);
    ctx.fillStyle = '#22c55e'; ctx.font = 'bold 11px monospace'; ctx.fillText('TWR 118.7  G1 121.9  G2 121.6', 12, 144);
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createTouchPanelTexture() {
    const c = document.createElement('canvas');
    c.width = 192; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#080e18'; ctx.fillRect(0, 0, 192, 128);
    const colors = ['#22c55e', '#22c55e', '#38bdf8', '#f59e0b', '#334155', '#ef4444'];
    for (let r = 0; r < 3; r++) {
      for (let col = 0; col < 5; col++) {
        ctx.fillStyle = colors[(r * 2 + col) % colors.length];
        ctx.globalAlpha = 0.78;
        ctx.fillRect(14 + col * 34, 16 + r * 34, 26, 22);
      }
    }
    ctx.globalAlpha = 1.0;
    const tex = new THREE.CanvasTexture(c);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function createCabFloorTexture() {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#181e28';
    ctx.fillRect(0, 0, 256, 256);
    // Subtle raised-floor anti-static carpet tile grid
    for (let i = 0; i < 1600; i++) {
      const v = 22 + Math.floor(Math.random() * 14);
      ctx.fillStyle = `rgba(${v},${v + 4},${v + 10},0.35)`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 3, 3);
    }
    ctx.strokeStyle = 'rgba(51,65,85,0.45)';
    ctx.lineWidth = 2;
    for (let p = 0; p <= 256; p += 64) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(256, p); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 6);
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  function updateLiveAipRadarCanvas(flights, selectedId, nowMs) {
    if (!aipRadarCanvas || !aipRadarTex) return;
    if (nowMs - lastAipRadarMs < 180) return;
    lastAipRadarMs = nowMs;

    const W = aipRadarCanvas.width;
    const H = aipRadarCanvas.height;
    const ctx = aipRadarCanvas.getContext('2d');
    const D = window.VVTS && window.VVTS.DATA;

    // Crisp dark A-SMGCS / AIP Radar background
    ctx.fillStyle = '#06101b';
    ctx.fillRect(0, 0, W, H);

    // Subtle radar grid
    ctx.strokeStyle = 'rgba(30,58,95,0.42)';
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 22; y < H; y += 36) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // Map VVTS world (1920 x 940) neatly into screen rect
    const padX = 12, padTop = 28, padBot = 12;
    const sx = (wx) => padX + (wx / 1920) * (W - padX * 2);
    const sy = (wy) => padTop + (wy / 940) * (H - padTop - padBot);

    if (D) {
      // Taxiway ribbons
      (D.TAXIWAY_RIBBONS || []).forEach(r => {
        const pts = r.pts;
        if (!pts || pts.length < 2) return;
        ctx.strokeStyle = r.conditional ? 'rgba(100,116,139,0.45)' : 'rgba(71,85,105,0.85)';
        ctx.lineWidth = r.widthPx > 14 ? 3.5 : 2.2;
        ctx.beginPath();
        ctx.moveTo(sx(pts[0][0]), sy(pts[0][1]));
        for (let i = 1; i < pts.length; i++) ctx.lineTo(sx(pts[i][0]), sy(pts[i][1]));
        ctx.stroke();

        if (!r.conditional) {
          ctx.strokeStyle = 'rgba(250,204,21,0.52)';
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
      });

      // Runways
      Object.values(D.RUNWAYS || {}).forEach(rwy => {
        const x1 = sx(rwy.xStart), x2 = sx(rwy.xEnd), y = sy(rwy.y);
        ctx.strokeStyle = '#cbd5e1';
        ctx.lineWidth = 7;
        ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(x1, y); ctx.lineTo(x2, y); ctx.stroke();
        ctx.strokeStyle = 'rgba(248,250,252,0.75)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath(); ctx.moveTo(x1 + 8, y); ctx.lineTo(x2 - 8, y); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 8px monospace';
        const parts = (rwy.id || '').split('/');
        ctx.fillText(parts[0] || '', x1 + 3, y - 5);
        ctx.fillText(parts[1] || '', x2 - 18, y - 5);
      });

      // Hotspots HS1–HS6
      (D.HOTSPOTS || []).forEach(hs => {
        ctx.strokeStyle = 'rgba(239,68,68,0.68)';
        ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(sx(hs.x), sy(hs.y), 6, 0, Math.PI * 2); ctx.stroke();
      });

      // Closed TWY red X markers
      (D.CLOSED_TWYS || []).forEach(ct => {
        const xx = sx(ct.xPos[0]), yy = sy(ct.xPos[1]);
        ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(xx - 3, yy - 3); ctx.lineTo(xx + 3, yy + 3);
        ctx.moveTo(xx + 3, yy - 3); ctx.lineTo(xx - 3, yy + 3); ctx.stroke();
      });
    }

    // Live stand dots
    const stList = (window.VVTS.WGS84 && window.VVTS.WGS84.OFFICIAL_STAND_LAYOUT) || [];
    ctx.fillStyle = 'rgba(148,163,184,0.45)';
    for (let i = 0; i < stList.length; i++) {
      ctx.fillRect(sx(stList[i].x) - 1, sy(stList[i].y) - 1, 2, 2);
    }

    // Live aircraft blips + heading tick + callsign tags
    (flights || []).forEach(f => {
      const fx = sx(f.x), fy = sy(f.y);
      if (fx < 2 || fx > W - 2 || fy < 22 || fy > H - 2) return;
      const isSel = f.id === selectedId;
      const col = (f.state === 'TAKEOFF' || f.state === 'AIRBORNE') ? '#2dd4bf'
                : (f.kind === 'ARR' ? '#38bdf8' : '#fbbf24');
      if (isSel) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(fx, fy, 7, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(fx, fy, isSel ? 3.5 : 2.6, 0, Math.PI * 2); ctx.fill();
      const rad = (f.deg || 0) * Math.PI / 180;
      ctx.strokeStyle = col; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + Math.cos(rad) * 8, fy + Math.sin(rad) * 8); ctx.stroke();
      ctx.fillStyle = isSel ? '#ffffff' : col;
      ctx.font = isSel ? 'bold 9px monospace' : 'bold 7px monospace';
      ctx.fillText(f.cs, fx + 5, fy - 4);
    });

    // Header bar
    ctx.fillStyle = '#0b1829';
    ctx.fillRect(0, 0, W, 22);
    ctx.strokeStyle = '#0ea5e9';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(0, 22); ctx.lineTo(W, 22); ctx.stroke();
    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('VVTS 2D AIP RADAR  •  A-SMGCS', 10, 15);
    ctx.fillStyle = '#22c55e';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(`LIVE  ${(flights || []).length} ACFT  •  TWR 118.7`, W - 168, 15);

    // Subtle border frame
    ctx.strokeStyle = 'rgba(56,189,248,0.45)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, W - 2, H - 2);

    aipRadarTex.needsUpdate = true;
  }

  function buildTowerCab3D() {
    // True 3D stationary TWR cab centered at TOWER_POS so you freely turn your head inside!
    cabGroup = new THREE.Group();
    cabGroup.position.set(TOWER_POS.x, TOWER_POS.y, TOWER_POS.z);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.42, metalness: 0.65 });
    const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.52, metalness: 0.48 });
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x141b26, roughness: 0.68, metalness: 0.25 });
    const lipMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.5 });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x1a2230, roughness: 0.88, metalness: 0.12, side: THREE.DoubleSide });
    const floorMat = new THREE.MeshStandardMaterial({ map: createCabFloorTexture(), roughness: 0.92, metalness: 0.05, side: THREE.DoubleSide });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: 0x121822, roughness: 0.85, metalness: 0.15, side: THREE.DoubleSide });
    const shadeMat = new THREE.MeshBasicMaterial({ color: 0x0b101b, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false });
    const glassMat = new THREE.MeshBasicMaterial({ color: 0xcbeafe, transparent: true, opacity: 0.025, side: THREE.DoubleSide, depthWrite: false });

    const botR = 10.6;
    const topR = 12.6;
    const botY = -2.9;
    const topY = 4.35;
    const deskY = -2.85;
    const floorY = -4.65;

    // 1. Outward-tilted panoramic steel mullions (wide 54° center bay clear of pillars!)
    const pillarDegs = [-122, -82, -42, 12, 52, 92, 132];
    const mulGeo = new THREE.CylinderGeometry(0.14, 0.19, 1.0, 6);
    pillarDegs.forEach(deg => {
      const a = deg * Math.PI / 180;
      const p0 = new THREE.Vector3(Math.sin(a) * botR, botY, -Math.cos(a) * botR);
      const p1 = new THREE.Vector3(Math.sin(a) * topR, topY, -Math.cos(a) * topR);
      const dir = new THREE.Vector3().subVectors(p1, p0);
      const len = dir.length();
      const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
      const mul = new THREE.Mesh(mulGeo, frameMat);
      mul.scale.set(1, len, 1);
      mul.position.copy(mid);
      mul.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      cabGroup.add(mul);
    });

    // 2. Subtle outward-slanted wrap-around window glass & translucent top glare shade
    const arcStart = -126 * Math.PI / 180;
    const arcLen = 262 * Math.PI / 180;
    const glassGeo = new THREE.CylinderGeometry(topR, botR, topY - botY, 28, 1, true, -arcStart - arcLen, arcLen);
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.rotation.y = Math.PI;
    glassMesh.position.y = (topY + botY) * 0.5;
    cabGroup.add(glassMesh);

    const shadeH = 1.05;
    const shadeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(topR - 0.15, topR - 0.35, shadeH, 28, 1, true, -arcStart - arcLen, arcLen),
      shadeMat
    );
    shadeMesh.rotation.y = Math.PI;
    shadeMesh.position.y = topY - shadeH * 0.5;
    cabGroup.add(shadeMesh);

    // Top ceiling ring, lower window sill bar & solid 360° ceiling
    const topRing = new THREE.Mesh(new THREE.TorusGeometry(topR, 0.22, 6, 36), darkMetalMat);
    topRing.rotation.x = Math.PI / 2;
    topRing.position.y = topY;
    cabGroup.add(topRing);

    const botRing = new THREE.Mesh(new THREE.TorusGeometry(botR, 0.16, 6, 36), lipMat);
    botRing.rotation.x = Math.PI / 2;
    botRing.position.y = botY;
    cabGroup.add(botRing);

    const ceiling = new THREE.Mesh(new THREE.CircleGeometry(topR + 0.5, 36), ceilingMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.y = topY + 0.18;
    cabGroup.add(ceiling);

    // 3. ENCLOSED SOLID FLOOR & KNEE WALL (completely eliminates the open hole under the feet!)
    const floorDisc = new THREE.Mesh(new THREE.CircleGeometry(botR + 0.4, 40), floorMat);
    floorDisc.rotation.x = -Math.PI / 2;
    floorDisc.position.y = floorY;
    cabGroup.add(floorDisc);

    const kneeWall = new THREE.Mesh(
      new THREE.CylinderGeometry(botR + 0.05, botR + 0.05, botY - floorY + 0.2, 36, 1, true),
      wallMat
    );
    kneeWall.position.y = (botY + floorY) * 0.5;
    cabGroup.add(kneeWall);

    // 4. Curved wrap-around ATC Console Desk (solid top + underside + inner cabinet skirt!)
    const deskTop = new THREE.Mesh(
      new THREE.RingGeometry(5.6, botR + 0.2, 36, 1, Math.PI * 0.5 - 130 * Math.PI / 180, 260 * Math.PI / 180),
      deskMat
    );
    deskTop.rotation.x = -Math.PI / 2;
    deskTop.position.y = deskY;
    cabGroup.add(deskTop);

    const deskLip = new THREE.Mesh(
      new THREE.TorusGeometry(5.6, 0.11, 6, 36, 260 * Math.PI / 180),
      lipMat
    );
    deskLip.rotation.x = Math.PI / 2;
    deskLip.rotation.z = -130 * Math.PI / 180 + Math.PI * 0.5;
    deskLip.position.y = deskY + 0.02;
    cabGroup.add(deskLip);

    // Full-height front cabinet face closing desk down to the raised floor
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(5.6, 5.6, deskY - floorY + 0.08, 36, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x0f1622, roughness: 0.8, metalness: 0.15, side: THREE.DoubleSide })
    );
    skirt.position.y = (deskY + floorY) * 0.5;
    cabGroup.add(skirt);

    // Baseboard kickplate ring along the floor edge
    const kickPlate = new THREE.Mesh(
      new THREE.TorusGeometry(5.62, 0.08, 6, 36),
      darkMetalMat
    );
    kickPlate.rotation.x = Math.PI / 2;
    kickPlate.position.y = floorY + 0.06;
    cabGroup.add(kickPlate);

    // Helper to place objects on the stationary desk facing the controller at (0, 0, 0)
    const placeOnDesk = (obj, yawDeg, radius, yOffset = 0) => {
      const a = yawDeg * Math.PI / 180;
      obj.position.set(Math.sin(a) * radius, deskY + yOffset, -Math.cos(a) * radius);
      obj.lookAt(0, deskY + yOffset + 0.3, 0);
      cabGroup.add(obj);
    };

    const makeMonitor = (tex, w, h, tiltBack = 0.06) => {
      const mg = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(w + 0.18, h + 0.18, 0.12), darkMetalMat);
      const scr = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshBasicMaterial({ map: tex })
      );
      scr.position.z = 0.066;
      const bezel = new THREE.Group();
      bezel.add(body, scr);
      bezel.rotation.x = -tiltBack;
      const stand = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.45, w * 0.22), 0.34, 0.20), frameMat);
      stand.position.set(0, -h * 0.5 - 0.14, -0.02);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(Math.min(0.95, w * 0.42), 0.06, 0.48), darkMetalMat);
      foot.position.set(0, -h * 0.5 - 0.30, 0.02);
      mg.add(bezel, stand, foot);
      return mg;
    };

    // === LARGE LIVE 2D AIP RADAR MONITOR (front-center-left!) ===
    aipRadarCanvas = document.createElement('canvas');
    aipRadarCanvas.width = 512;
    aipRadarCanvas.height = 288;
    aipRadarTex = new THREE.CanvasTexture(aipRadarCanvas);
    aipRadarTex.encoding = THREE.sRGBEncoding;
    updateLiveAipRadarCanvas([], null, 0);
    const aipMon = makeMonitor(aipRadarTex, 3.25, 1.82, 0.16);
    placeOnDesk(aipMon, -16, 6.75, 1.12);

    // Secondary SMR Ground Radar Monitor (far-left)
    const smrMon = makeMonitor(createSmrMonitorTexture(), 1.85, 1.10, 0.10);
    placeOnDesk(smrMon, -44, 6.85, 0.78);

    // ATIS / MET Weather Monitor (front-right)
    const metMon = makeMonitor(createMetMonitorTexture(), 1.75, 1.05, 0.10);
    placeOnDesk(metMon, 16, 6.9, 0.76);

    // Approach / Backup Sector Monitor (far-right)
    const appMon = makeMonitor(createTouchPanelTexture(), 1.55, 0.96, 0.10);
    placeOnDesk(appMon, 38, 6.95, 0.72);

    // Touchscreen Lights / Frequency Panel (angled flat closer on right desk)
    const tp = new THREE.Mesh(
      new THREE.BoxGeometry(1.25, 0.08, 0.78),
      new THREE.MeshBasicMaterial({ map: createTouchPanelTexture() })
    );
    tp.rotation.x = 0.35;
    const tpGrp = new THREE.Group();
    tpGrp.add(tp);
    placeOnDesk(tpGrp, 24, 6.05, 0.18);

    // Classic ATC Keyboards in front of main monitors
    const makeKeyboard = () => {
      const kb = new THREE.Group();
      kb.add(new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.05, 0.42), new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7 })));
      const keys = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.02, 0.32), new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.8 }));
      keys.position.y = 0.03;
      kb.add(keys);
      return kb;
    };
    placeOnDesk(makeKeyboard(), -16, 5.95, 0.04);
    placeOnDesk(makeKeyboard(), 16, 6.0, 0.04);

    // Dual ATC Hotline Desk Phones (beige + charcoal, authentic VVTS style!)
    const makePhone = (colHex) => {
      const ph = new THREE.Group();
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.42), new THREE.MeshStandardMaterial({ color: colHex, roughness: 0.55 }));
      const handset = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.48), new THREE.MeshStandardMaterial({ color: colHex, roughness: 0.45 }));
      handset.position.set(-0.14, 0.11, 0);
      ph.add(base, handset);
      return ph;
    };
    placeOnDesk(makePhone(0xd6d3c4), -32, 6.0, 0.08);
    placeOnDesk(makePhone(0x1f2937), -38, 6.0, 0.08);

    // Handheld VHF Radio sitting near left corner
    const radio = new THREE.Group();
    const rBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.12), darkMetalMat);
    const rAnt = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.48, 5), frameMat);
    rAnt.position.set(0.04, 0.42, 0);
    radio.add(rBody, rAnt);
    placeOnDesk(radio, -52, 6.2, 0.21);

    // Two Paper Flight Strip Trays (center-front of desk)
    const makeStripTray = (accentHex) => {
      const tray = new THREE.Group();
      const trayBase = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.05, 0.62), lipMat);
      tray.add(trayBase);
      for (let i = 0; i < 4; i++) {
        const strip = new THREE.Mesh(
          new THREE.BoxGeometry(0.30, 0.02, 0.50),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? accentHex : 0xf1f5f9 })
        );
        strip.position.set(-0.52 + i * 0.35, 0.036, 0);
        tray.add(strip);
      }
      return tray;
    };
    placeOnDesk(makeStripTray(0xe0f2fe), -2, 6.02, 0.04);
    placeOnDesk(makeStripTray(0xfef3c7), -30, 6.45, 0.04);

    // Fixed Gooseneck Desk Microphone (resting stationary on desk, slightly right of center)
    const micGrp = new THREE.Group();
    const micBase = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, 0.38), darkMetalMat);
    const micCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.04, 0),
      new THREE.Vector3(0, 0.55, 0.06),
      new THREE.Vector3(-0.04, 1.02, 0.24),
      new THREE.Vector3(-0.08, 1.24, 0.36)
    ]);
    const micStem = new THREE.Mesh(new THREE.TubeGeometry(micCurve, 12, 0.024, 6, false), frameMat);
    const micHead = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), darkMetalMat);
    micHead.scale.set(0.85, 1.25, 0.85);
    micHead.position.set(-0.08, 1.26, 0.38);
    micGrp.add(micBase, micStem, micHead);
    placeOnDesk(micGrp, 6, 6.3, 0.04);

    scene.add(cabGroup);
  }

  function syncCabVisibility() {
    if (cabGroup) cabGroup.visible = active && cabVisible && !inspectMode && !isTopdown;
    // Hide the old flat 2D SVG frame so only the real stationary 3D cab is shown!
    const cabSvg = document.getElementById('twr3d-cab-svg');
    if (cabSvg) {
      cabSvg.classList.add('hidden');
      cabSvg.style.display = 'none';
    }
  }

  function setActive(flag) {
    active = !!flag;
    syncCabVisibility();
    const wrap = document.getElementById('twr3d-fx-wrap');
    if (wrap) {
      wrap.classList.toggle('hidden', !active);
      wrap.style.display = active ? 'block' : 'none';
      wrap.style.zIndex = '15';
    }
    if (active) resize(true);
  }
  function setCabVisible(flag) {
    cabVisible = !!flag;
    syncCabVisibility();
  }
  function setQuality(hq) {
    highQuality = !!hq;
    if (!renderer) return;
    renderer.setPixelRatio(highQuality ? Math.min(2, window.devicePixelRatio || 1) : 1);
    renderer.shadowMap.enabled = highQuality;
    resize(true);
  }
  function setFollow(flag) {
    followSelected = !!flag;
    if (followSelected && inspectMode) setInspect(false);
  }
  function setInspect(flag) {
    inspectMode = !!flag;
    if (inspectMode) {
      followSelected = false;
      inspectFlightId = null;
    } else {
      inspectFlightId = null;
      cam.targetX = TOWER_POS.x;
      cam.targetY = TOWER_POS.y;
      cam.targetZ = TOWER_POS.z;
    }
    syncCabVisibility();
  }
  function isInspecting() { return inspectMode; }
  function setPreset(name) {
    const p = PRESETS[name] || PRESETS.center;
    isTopdown = (name === 'topdown');
    followSelected = false;
    inspectMode = false;
    inspectFlightId = null;
    cam.targetYaw = p.yaw;
    cam.targetPitch = p.pitch;
    cam.targetFov = p.fov;
    cam.targetX = p.x !== undefined ? p.x : TOWER_POS.x;
    cam.targetY = p.y !== undefined ? p.y : TOWER_POS.y;
    cam.targetZ = p.z !== undefined ? p.z : TOWER_POS.z;
    syncCabVisibility();
  }
  function resetView() { setPreset('center'); }
  function zoomBy(factor) {
    if (inspectMode) {
      orbit.targetRadius = Math.max(10, Math.min(150, orbit.targetRadius / factor));
      return;
    }
    // Factor > 1 zooms IN (smaller FOV)
    cam.targetFov = Math.max(16, Math.min(68, cam.targetFov / factor));
  }
  function panBy(dyaw, dpitch = 0) {
    if (inspectMode) {
      orbit.targetTheta += dyaw * 2.2;
      orbit.targetPhi = Math.max(0.03, Math.min(1.44, orbit.targetPhi - dpitch * 2.0));
      return;
    }
    followSelected = false;
    cam.targetYaw += dyaw;
    cam.targetPitch = Math.max(-0.48, Math.min(0.18, cam.targetPitch + dpitch));
  }

  function bindControls() {
    canvas.addEventListener('pointerdown', (e) => {
      dragging = true;
      lastPt = { x: e.clientX, y: e.clientY };
      downPt = { x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const moveFromDown = Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y);
      const dx = e.clientX - lastPt.x;
      const dy = e.clientY - lastPt.y;
      lastPt = { x: e.clientX, y: e.clientY };
      if (inspectMode) {
        if (moveFromDown > 2) {
          orbit.targetTheta -= dx * 0.008;
          orbit.targetPhi = Math.max(0.03, Math.min(1.44, orbit.targetPhi + dy * 0.006));
        }
        return;
      }
      // Smooth head-turn inside the stationary 3D TWR cab (pillars, desk, monitors & mic stay put!)
      if (moveFromDown > 4) followSelected = false;
      if (moveFromDown > 2) {
        cam.targetYaw += dx * 0.0038;
        cam.targetPitch = Math.max(-0.44, Math.min(0.24, cam.targetPitch - dy * 0.0028));
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      dragging = false;
      const moved = Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y);
      if (moved < 6 && onSelectFlight && lastScreenPoints.length) {
        const rect = canvas.getBoundingClientRect();
        const cx = e.clientX - rect.left;
        const cy = e.clientY - rect.top;
        let bestId = null;
        let bestD = 36;
        for (const p of lastScreenPoints) {
          const d = Math.hypot(cx - p.sx, cy - p.sy);
          if (d < bestD) { bestD = d; bestId = p.id; }
        }
        if (bestId) onSelectFlight(bestId);
      }
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      zoomBy(e.deltaY > 0 ? 0.89 : 1.12);
    }, { passive: false });
  }

  let lastSize = { w: 0, h: 0 };

  function resize(force = false) {
    if (!canvas || !renderer || !camera) return;
    const parent = canvas.parentElement;
    if (!parent) return;
    const w = Math.max(240, canvas.clientWidth || parent.clientWidth);
    const h = Math.max(240, canvas.clientHeight || parent.clientHeight);
    if (!force && w === lastSize.w && h === lastSize.h) return;
    lastSize = { w, h };
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (composer) composer.setSize(w, h);
    if (overlaySvg) overlaySvg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  }

  // ==================== FRAME RENDER LOOP ====================
  function render(flights, selectedId, nowMs) {
    if (!active || !initialized || !renderer) return;
    resize();

    const dt = lastRenderMs ? Math.min(0.08, Math.max(0.001, (nowMs - lastRenderMs) / 1000)) : 0.016;
    lastRenderMs = nowMs;

    // 360° Close-Up Inspect Orbit Mode ("Soi tàu") OR standard Tower View
    const inspectFlight = (inspectMode && selectedId) ? flights.find(fl => fl.id === selectedId) : null;
    if (inspectFlight) {
      const sfEntry = aircraftMap.get(inspectFlight.id);
      if (inspectFlightId !== inspectFlight.id) {
        inspectFlightId = inspectFlight.id;
        orbit.targetTheta = 0.68;
        orbit.targetPhi = 0.22;
        orbit.targetRadius = Math.max(24, ((sfEntry && sfEntry.spanW) || 26) * 1.45);
      }
      orbit.theta += (orbit.targetTheta - orbit.theta) * 0.16;
      orbit.phi += (orbit.targetPhi - orbit.phi) * 0.16;
      orbit.radius += (orbit.targetRadius - orbit.radius) * 0.16;
      const altM = Math.max(0, (inspectFlight.altFt || 0) * 0.105);
      const gY = altM < 0.1 ? getPavementY(inspectFlight.x, inspectFlight.y) : 0;
      const tx = inspectFlight.x;
      const ty = altM + gY + ((sfEntry && sfEntry.fuseCenterYW) || 3.2);
      const tz = inspectFlight.y;
      const rHoriz = orbit.radius * Math.cos(orbit.phi);
      camera.position.set(
        tx + rHoriz * Math.sin(orbit.theta),
        Math.max(0.85, ty + orbit.radius * Math.sin(orbit.phi)),
        tz + rHoriz * Math.cos(orbit.theta)
      );
      cam.fov += (42 - cam.fov) * 0.18;
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
      camera.lookAt(tx, ty, tz);
    } else {
      // Smooth camera follow & damping
      if (followSelected && selectedId) {
        const sf = flights.find(fl => fl.id === selectedId);
        if (sf) {
          const dx = sf.x - TOWER_POS.x;
          const dz = sf.y - TOWER_POS.z;
          const horiz = Math.hypot(dx, dz);
          const wantYaw = Math.atan2(dx, -dz);
          let diff = wantYaw - cam.targetYaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          cam.targetYaw += diff * 0.14;
          const altM = (sf.altFt || 0) * 0.105;
          cam.targetPitch = Math.max(-0.44, Math.min(0.38, Math.atan2(altM - TOWER_POS.y, Math.max(50, horiz))));
        }
      }

      cam.x += (cam.targetX - cam.x) * 0.14;
      cam.y += (cam.targetY - cam.y) * 0.14;
      cam.z += (cam.targetZ - cam.z) * 0.14;
      camera.position.set(cam.x, cam.y, cam.z);
      cam.yaw += (cam.targetYaw - cam.yaw) * 0.16;
      cam.pitch += (cam.targetPitch - cam.pitch) * 0.16;
      cam.fov += (cam.targetFov - cam.fov) * 0.18;
      camera.fov = cam.fov;
      camera.updateProjectionMatrix();
      camera.rotation.order = 'YXZ';
      camera.rotation.y = -cam.yaw;
      camera.rotation.x = cam.pitch;
      camera.rotation.z = 0;
    }

    // Keep sky dome & starfield centered on camera so far-plane clipping NEVER happens
    if (skyDome) skyDome.position.copy(camera.position);
    if (starsPoints) starsPoints.position.copy(camera.position);
    if (skyMat && skyMat.uniforms.uTime) skyMat.uniforms.uTime.value = nowMs * 0.001;

    // Update live 2D AIP Radar monitor inside the 3D TWR cab (~5 FPS)
    if (cabGroup && cabGroup.visible) {
      updateLiveAipRadarCanvas(flights, selectedId, nowMs);
    }

    // Subtle environmental animations (clouds drift, windsock flutters, rain falls, rabbit strobes!)
    if (cloudsGroup) cloudsGroup.position.x = Math.sin(nowMs * 0.000014) * 240;
    if (windsockMesh) windsockMesh.rotation.y = Math.sin(nowMs * 0.004) * 0.08;
    if (rainPoints && rainPoints.visible) {
      const rp = rainPoints.geometry.attributes.position;
      for (let i = 0; i < rp.count; i++) {
        let ry = rp.getY(i) - 4.2;
        if (ry < 0) ry = 155;
        rp.setY(i, ry);
      }
      rp.needsUpdate = true;
    }
    if (timeOfDay !== 'day') {
      const rabbitStep = Math.floor(nowMs / 100) % 10;
      rabbitMeshes.forEach(r => {
        const lit = (9 - r.idx) === rabbitStep;
        r.mesh.material.color.setHex(lit ? 0xffffff : 0x334155);
      });
    }

    // Reconcile & animate 3D aircraft meshes
    const activeIds = new Set(flights.map(f => f.id));
    for (const [id, entry] of aircraftMap.entries()) {
      if (!activeIds.has(id)) {
        scene.remove(entry.group);
        aircraftMap.delete(id);
      }
    }

    if (!window._vvtsPuffs) window._vvtsPuffs = [];
    if (!window._vvtsPuffMat) {
      window._vvtsPuffMat = new THREE.SpriteMaterial({ map: spriteGlowTex, color: 0xe2e8f0, transparent: true, opacity: 0.55, depthWrite: false });
    }
    const puffMatProto = window._vvtsPuffMat;

    flights.forEach(f => {
      let entry = aircraftMap.get(f.id);
      if (!entry) {
        if (window.VVTS.AIRCRAFT3D && window.VVTS.AIRCRAFT3D.createAircraftModel) {
          entry = window.VVTS.AIRCRAFT3D.createAircraftModel(f.ac, f.cs, renderer);
          scene.add(entry.group);
        } else {
          entry = createAircraftMesh(f);
        }
        entry.lastState = f.state;
        aircraftMap.set(f.id, entry);
      }

      // Realistic visual altitude scale (50 ft TCH = ~5.25 world units -> clearly airborne over stopway & piano keys!)
      const altM = Math.max(0, (f.altFt || 0) * 0.105);
      // Pavement-accurate ground elevation so tires sit flush at local y = 0.000m on runway/twy/apron
      const groundY = altM < 0.1 ? getPavementY(f.x, f.y) : 0;
      entry.group.position.set(f.x, altM + groundY, f.y);

      // Smooth 3D yaw interpolation (shortest angle) + yawRate for articulated nose-gear steering
      const targetYaw = -(f.deg * Math.PI / 180);
      let yawRate = 0;
      if (entry.smoothYaw === undefined || !entry._yawInit) {
        entry.smoothYaw = targetYaw;
        entry._yawInit = true;
      } else {
        let dyaw = targetYaw - entry.smoothYaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        const stepYaw = dyaw * 0.22;
        entry.smoothYaw += stepYaw;
        yawRate = Math.max(-1.2, Math.min(1.2, stepYaw / Math.max(0.008, dt)));
      }
      entry.group.rotation.y = entry.smoothYaw;

      // Touchdown tire smoke puff directly beneath main landing gear bogies!
      if (entry.lastState === 'APPROACH' && f.state === 'LANDING_ROLL') {
        const mgOff = entry.mainGearXW || 0;
        const puff = new THREE.Sprite(puffMatProto.clone());
        puff.position.set(
          f.x + Math.cos(entry.smoothYaw) * mgOff,
          0.95,
          f.y - Math.sin(entry.smoothYaw) * mgOff
        );
        puff.scale.set(6.5, 3.2, 1);
        scene.add(puff);
        window._vvtsPuffs.push({ mesh: puff, born: nowMs });
      }
      entry.lastState = f.state;

      // Realistic nose-up pitch (rotation / flare) pivoting strictly around the MAIN GEAR!
      const targetPitch = f.state === 'AIRBORNE' || f.state === 'GOAROUND' ? 0.16
                        : (f.state === 'APPROACH' ? 0.055 : (f.state === 'TAKEOFF' && f.speedKt > 130 ? 0.085 : 0));
      entry.smoothPitch += (targetPitch - entry.smoothPitch) * 0.1;
      const targetRoll = (f.state === 'APPROACH' || f.state === 'AIRBORNE') ? Math.max(-0.18, Math.min(0.18, -yawRate * 0.3)) : 0;
      entry.smoothRoll = (entry.smoothRoll || 0) + (targetRoll - (entry.smoothRoll || 0)) * 0.1;

      if (entry.pitchPivot) {
        entry.pitchPivot.rotation.z = entry.smoothPitch;
        entry.pitchPivot.rotation.x = entry.smoothRoll;
      } else {
        entry.group.rotation.z = entry.smoothPitch;
      }

      // Drive mechanical animations (gear/doors, nose steer, flaps/slats/spoilers, reversers, fans, lights)
      if (window.VVTS.AIRCRAFT3D && window.VVTS.AIRCRAFT3D.updateAircraftAnimation) {
        window.VVTS.AIRCRAFT3D.updateAircraftAnimation(entry, f, dt, nowMs, timeOfDay, yawRate);
      } else {
        entry.gear.visible = (f.altFt || 0) < 150;
        const phase = entry.phaseOffset || 0;
        const bOn = ((nowMs + phase) % 1100) < 150;
        entry.beacon.visible = bOn && f.state !== 'CLR_WAIT';
        if (entry.beaconBot) entry.beaconBot.visible = bOn && f.state !== 'CLR_WAIT';
        const sPhase = (nowMs + phase) % 1500;
        const sOn = (sPhase < 65) || (sPhase > 140 && sPhase < 205);
        const strobeActive = f.state === 'LINEUP' || f.state === 'TAKEOFF' || f.state === 'AIRBORNE' || f.state === 'APPROACH' || f.state === 'LANDING_ROLL' || f.state === 'GOAROUND';
        entry.strobeL.visible = sOn && strobeActive;
        entry.strobeR.visible = sOn && strobeActive;
        entry.cone.visible = (f.state === 'APPROACH' || f.state === 'TAKEOFF' || f.state === 'LINEUP') && (timeOfDay !== 'day' || f.state === 'APPROACH');
        if (entry.fans && entry.fans.length && f.state !== 'CLR_WAIT' && f.state !== 'PARKED') {
          entry.fans.forEach(fan => { fan.rotation.x += 0.28; });
        }
      }

      // Update 3-level LOD (force crisp LOD 0 when following or closely inspecting!)
      if (entry.updateLod) {
        const forceLod0 = (f.id === selectedId && (followSelected || inspectMode));
        entry.updateLod(camera, forceLod0);
      }
    });

    // Fade out touchdown smoke puffs
    if (window._vvtsPuffs.length) {
      for (let i = window._vvtsPuffs.length - 1; i >= 0; i--) {
        const pf = window._vvtsPuffs[i];
        const age = (nowMs - pf.born) / 1400;
        if (age >= 1) {
          scene.remove(pf.mesh);
          pf.mesh.material.dispose();
          window._vvtsPuffs.splice(i, 1);
        } else {
          pf.mesh.position.y += 0.04;
          const sc = 6 + age * 14;
          pf.mesh.scale.set(sc, sc * 0.52, 1);
          pf.mesh.material.opacity = 0.52 * (1 - age);
        }
      }
    }

    // Bulletproof WebGL-Native 3D Quick-Status Badge Sprites (NEVER hidden behind canvas/CSS!)
    if (!window._vvtsTagSprites) window._vvtsTagSprites = new Map();
    const activeIdsSet = new Set(flights.map(fl => fl.id));
    for (const [sid, spEntry] of window._vvtsTagSprites.entries()) {
      if (!activeIdsSet.has(sid)) {
        scene.remove(spEntry.sprite);
        spEntry.tex.dispose();
        spEntry.mat.dispose();
        window._vvtsTagSprites.delete(sid);
      }
    }

    flights.forEach(f => {
      // Realistic visual altitude scale (50 ft TCH = ~5.25 world units -> clearly airborne over stopway & piano keys!)
      const altM = Math.max(0, (f.altFt || 0) * 0.105);
      const isSel = f.id === selectedId;
      const accent = f.state === 'TAKEOFF' || f.state === 'AIRBORNE' ? '#2dd4bf'
                   : (f.kind === 'ARR' ? '#38bdf8' : '#fbbf24');
      const phaseStr = f.state === 'LANDING_ROLL' ? 'LANDING'
                     : (f.state === 'APPROACH' ? `FINAL ${f.rwy}`
                     : (f.state === 'TAKEOFF' ? 'TAKEOFF'
                     : (f.state === 'AIRBORNE' ? `DEP ${f.rwy}`
                     : (f.state === 'PUSHBACK' ? 'PUSHBACK'
                     : (f.state === 'CLR_WAIT' ? 'CLR WAIT'
                     : (f.state || 'GND').slice(0, 8))))));
      const l1 = `${f.cs} ${f.ac}/${f.wtc || 'M'}`;
      const l2 = `${phaseStr} ${Math.round(f.speedKt || 0)}kt`;
      const cacheKey = `${l1}|${l2}|${isSel ? 1 : 0}|${accent}`;

      let spEntry = window._vvtsTagSprites.get(f.id);
      if (!spEntry) {
        const cnv = document.createElement('canvas');
        cnv.width = 280; cnv.height = 96;
        const tex = new THREE.CanvasTexture(cnv);
        tex.encoding = THREE.sRGBEncoding;
        const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false });
        const sprite = new THREE.Sprite(mat);
        sprite.renderOrder = 999;
        scene.add(sprite);
        spEntry = { cnv, tex, mat, sprite, lastKey: '' };
        window._vvtsTagSprites.set(f.id, spEntry);
      }

      if (spEntry.lastKey !== cacheKey) {
        spEntry.lastKey = cacheKey;
        const ctx = spEntry.cnv.getContext('2d');
        ctx.clearRect(0, 0, 280, 96);
        // Dark crisp radar card matching 2D quick-status box
        ctx.fillStyle = 'rgba(9, 14, 24, 0.90)';
        ctx.strokeStyle = isSel ? '#ffffff' : accent;
        ctx.lineWidth = isSel ? 5 : 3;
        ctx.beginPath();
        ctx.roundRect(8, 8, 264, 80, 12);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isSel ? '#38bdf8' : accent;
        ctx.font = 'bold 30px monospace';
        ctx.fillText(l1, 22, 34);
        ctx.fillStyle = '#e2e8f0';
        ctx.font = '600 24px monospace';
        ctx.fillText(l2, 22, 68);
        spEntry.tex.needsUpdate = true;
      }

      spEntry.sprite.visible = !(inspectMode && isSel && orbit.radius < 60);
      spEntry.sprite.position.set(f.x, altM + 20, f.y);
      const d = Math.max(80, camera.position.distanceTo(spEntry.sprite.position));
      const scaleW = Math.min(82, Math.max(28, d * 0.095));
      spEntry.sprite.scale.set(scaleW, scaleW * (96 / 280), 1);
    });

    // Render WebGL (Composer with Bloom in night/sunset when HQ enabled)
    if (composer && highQuality && timeOfDay !== 'day') {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }

    // Also update HTML screen-space hit-test points for clicking 3D aircraft directly
    const W = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 800;
    const H = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 500;
    const vTmp = new THREE.Vector3();
    const sPts = [];
    flights.forEach(f => {
      // Realistic visual altitude scale (50 ft TCH = ~5.25 world units -> clearly airborne over stopway & piano keys!)
      const altM = Math.max(0, (f.altFt || 0) * 0.105);
      vTmp.set(f.x, altM + 6, f.y);
      const dist = camera.position.distanceTo(vTmp);
      vTmp.project(camera);
      if (vTmp.z <= 1 && vTmp.x >= -1.1 && vTmp.x <= 1.1 && vTmp.y >= -1.1 && vTmp.y <= 1.1) {
        sPts.push({ id: f.id, sx: (vTmp.x * 0.5 + 0.5) * W, sy: (-vTmp.y * 0.5 + 0.5) * H, dist });
      }
    });
    lastScreenPoints = sPts;
  }

  function updateLabels(flights, selectedId) {
    if (!labelsLayer) labelsLayer = document.getElementById('twr3d-labels-layer');
    if (!overlaySvg) overlaySvg = document.getElementById('twr3d-leaders-svg');
    if (!labelsLayer || !overlaySvg) return;
    const W = canvas.clientWidth || (canvas.parentElement && canvas.parentElement.clientWidth) || 800;
    const H = canvas.clientHeight || (canvas.parentElement && canvas.parentElement.clientHeight) || 500;
    const activeIds = new Set(flights.map(f => f.id));

    for (const [id, item] of labelDomMap.entries()) {
      if (!activeIds.has(id)) {
        item.el.remove();
        item.line.remove();
        labelDomMap.delete(id);
      }
    }

    const v = new THREE.Vector3();
    const screenPts = [];
    flights.forEach(f => {
      let item = labelDomMap.get(f.id);
      if (!item) {
        const el = document.createElement('div');
        el.className = 'atc3d-tag';
        el.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
        });
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          if (onSelectFlight) onSelectFlight(f.id);
        });
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('stroke-width', '1');
        line.setAttribute('stroke-opacity', '0.65');
        labelsLayer.appendChild(el);
        overlaySvg.appendChild(line);
        item = { el, line, lastHtml: '' };
        labelDomMap.set(f.id, item);
      }

      // Realistic visual altitude scale (50 ft TCH = ~5.25 world units -> clearly airborne over stopway & piano keys!)
      const altM = Math.max(0, (f.altFt || 0) * 0.105);
      v.set(f.x, altM + 6, f.y);
      const dist = camera.position.distanceTo(v);
      v.project(camera);

      // Hide if behind camera or out of viewport bounds
      if (v.z > 1 || v.x < -1.08 || v.x > 1.08 || v.y < -1.08 || v.y > 1.08 || dist > 4800) {
        item.el.style.display = 'none';
        item.line.style.display = 'none';
        return;
      }

      const sx = (v.x * 0.5 + 0.5) * W;
      const sy = (-v.y * 0.5 + 0.5) * H;
      screenPts.push({ id: f.id, sx, sy, dist });
      const tagX = Math.max(48, Math.min(W - 48, sx));
      const tagY = Math.max(52, Math.min(H - 58, sy - 34));
      const isSel = f.id === selectedId;
      const accent = f.state === 'TAKEOFF' || f.state === 'AIRBORNE' ? '#2dd4bf'
                   : (f.kind === 'ARR' ? '#38bdf8' : '#fbbf24');

      item.el.style.display = 'block';
      item.el.style.left = `${tagX.toFixed(1)}px`;
      item.el.style.top = `${tagY.toFixed(1)}px`;
      item.el.style.borderColor = isSel ? '#ffffff' : accent;
      item.el.style.boxShadow = isSel ? `0 0 12px ${accent}` : '0 2px 8px rgba(0,0,0,0.45)';

      // Match the crisp 2D radar quick-status tag style:
      // Line 1: CES280 A320/M
      // Line 2: LANDING 126kt  /  FINAL 25R 142kt  /  TAKEOFF 155kt  /  TAXI_O 18kt
      const phaseStr = f.state === 'LANDING_ROLL' ? 'LANDING'
                     : (f.state === 'APPROACH' ? `FINAL ${f.rwy}`
                     : (f.state === 'TAKEOFF' ? 'TAKEOFF'
                     : (f.state === 'AIRBORNE' ? `DEP ${f.rwy}`
                     : (f.state === 'PUSHBACK' ? 'PUSHBACK'
                     : (f.state === 'CLR_WAIT' ? 'CLR WAIT'
                     : (f.state || 'GND').slice(0, 8))))));
      const spdStr = `${Math.round(f.speedKt || 0)}kt`;
      const detail = `${phaseStr} ${spdStr}`;
      const html = `<div class="t-l1" style="color:${isSel ? '#38bdf8' : accent}">${f.cs} ${f.ac}/${f.wtc || 'M'}</div><div class="t-l2">${detail}</div>`;
      if (item.lastHtml !== html) {
        item.el.innerHTML = html;
        item.lastHtml = html;
      }

      item.line.style.display = 'block';
      item.line.setAttribute('x1', sx.toFixed(1));
      item.line.setAttribute('y1', sy.toFixed(1));
      item.line.setAttribute('x2', tagX.toFixed(1));
      item.line.setAttribute('y2', (tagY + 12).toFixed(1));
      item.line.setAttribute('stroke', isSel ? '#ffffff' : accent);
    });
    lastScreenPoints = screenPts;
  }

  window.VVTS.RENDER3D = {
    init,
    setTimeOfDay,
    setWeather,
    setActive,
    setPreset,
    setFollow,
    setInspect,
    isInspecting,
    setCabVisible,
    setQuality,
    zoomBy,
    panBy,
    resetView,
    render
  };
})();
