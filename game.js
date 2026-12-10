'use strict';
/* ============================================================
   ZONE ROYALE - 3D Battle Royale prototype
   Core: loot, inventory, weapons, shrinking safe zone, bots,
   match-end rules, mobile touch controls. All assets original.
   ============================================================ */

var IS_TOUCH = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
var MAP_SIZE = 480;
var HALF = MAP_SIZE / 2;
var BOT_COUNT = 29;

/* ---------- helpers ---------- */
function rand(a, b) { return a + Math.random() * (b - a); }
function randi(a, b) { return Math.floor(rand(a, b + 1)); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function dist2d(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }

/* ---------- renderer / scene ---------- */
var canvas = document.getElementById('game');
var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.outputEncoding = THREE.sRGBEncoding;

var scene = new THREE.Scene();
scene.background = new THREE.Color(0xbcd4e4);
scene.fog = new THREE.Fog(0xc2d4e2, 150, 700);

try {
  var envCanvas = document.createElement('canvas');
  envCanvas.width = 64; envCanvas.height = 256;
  var ectx = envCanvas.getContext('2d');
  var eg = ectx.createLinearGradient(0, 0, 0, 256);
  eg.addColorStop(0, '#3f7fc4');
  eg.addColorStop(0.44, '#a9c8e0');
  eg.addColorStop(0.5, '#e8e2d2');
  eg.addColorStop(0.53, '#8a8552');
  eg.addColorStop(1, '#554d33');
  ectx.fillStyle = eg;
  ectx.fillRect(0, 0, 64, 256);
  var envTex = new THREE.CanvasTexture(envCanvas);
  envTex.mapping = THREE.EquirectangularReflectionMapping;
  var pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(envTex).texture;
  pmrem.dispose();
} catch (eEnv) {}

var camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 900);

var hemi = new THREE.HemisphereLight(0xbfd6ee, 0x3e4a34, 0.72);
scene.add(hemi);
var fillLight = new THREE.DirectionalLight(0x9db8d8, 0.25);
fillLight.position.set(-120, 90, -140);
scene.add(fillLight);
var sun = new THREE.DirectionalLight(0xffeccb, 1.42);
sun.position.set(120, 200, 80);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.camera.left = -170; sun.shadow.camera.right = 170;
sun.shadow.camera.top = 170; sun.shadow.camera.bottom = -170;
sun.shadow.camera.far = 600;
sun.shadow.bias = -0.00025;
sun.shadow.normalBias = 0.03;
scene.add(sun);
scene.add(sun.target);

/* ---------- settings & profile (saved locally) ---------- */
var masterGain = null;
var settings = { sens: 1, vol: 0.8, quality: 'high' };
function loadSettings() {
  try {
    var s = JSON.parse(localStorage.getItem('zr_settings'));
    if (s) for (var k in settings) if (s[k] !== undefined) settings[k] = s[k];
  } catch (e) {}
}
function saveSettings() {
  try { localStorage.setItem('zr_settings', JSON.stringify(settings)); } catch (e) {}
  applySettings();
}
function applySettings() {
  if (masterGain) masterGain.gain.value = settings.vol;
  var pr = settings.quality === 'low' ? 0.66 : settings.quality === 'medium' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(pr);
  var sh = settings.quality !== 'low';
  renderer.shadowMap.enabled = sh;
  sun.castShadow = sh;
  renderer.shadowMap.needsUpdate = true;
  renderer.setSize(innerWidth, innerHeight);
  if (settings.quality !== 'high' || IS_TOUCH) composer = null;
  else initPost();
  if (composer) composer.setSize(innerWidth, innerHeight);
}
loadSettings();

var profile = { xp: 0, matches: 0, wins: 0, kills: 0 };
function loadProfile() {
  try {
    var p = JSON.parse(localStorage.getItem('zr_profile'));
    if (p) for (var k in profile) if (p[k] !== undefined) profile[k] = p[k];
  } catch (e) {}
}
function saveProfile() {
  try { localStorage.setItem('zr_profile', JSON.stringify(profile)); } catch (e) {}
}
function levelOf(xp) { return Math.floor(Math.sqrt(Math.max(0, xp) / 300)) + 1; }
function xpForLevel(l) { return 300 * (l - 1) * (l - 1); }
var RANKS = [
  { n: 'ব্রোঞ্জ', c: '#c08a4e', max: 3 },
  { n: 'সিলভার', c: '#b8bcc4', max: 6 },
  { n: 'গোল্ড', c: '#e8b83c', max: 10 },
  { n: 'প্লাটিনাম', c: '#7ec8e8', max: 15 },
  { n: 'ডায়মন্ড', c: '#8a7ef0', max: 21 },
  { n: 'ক্রাউন', c: '#f068a8', max: 999 }
];
function rankOf(level) {
  for (var i = 0; i < RANKS.length; i++) if (level <= RANKS[i].max) return RANKS[i];
  return RANKS[RANKS.length - 1];
}
loadProfile();

/* ---------- procedural textures (all generated in code) ---------- */
function makeCanvasTex(size, draw, repX, repY) {
  var c = document.createElement('canvas');
  c.width = size; c.height = size;
  draw(c.getContext('2d'), size);
  var t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repX || 1, repY || 1);
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 4);
  t.sourceCanvas = c;
  return t;
}

var grassTex = makeCanvasTex(1024, function (ctx, s) {
  ctx.fillStyle = '#87814f';
  ctx.fillRect(0, 0, s, s);
  for (var v = 0; v < 90; v++) {
    var vx = Math.random() * s, vy = Math.random() * s, vr = 80 + Math.random() * 220;
    var vg = ctx.createRadialGradient(vx, vy, vr * 0.2, vx, vy, vr);
    vg.addColorStop(0, Math.random() < 0.5 ? 'rgba(96,90,52,0.4)' : 'rgba(142,136,86,0.35)');
    vg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = vg;
    ctx.fillRect(vx - vr, vy - vr, vr * 2, vr * 2);
  }
  for (var d = 0; d < 70; d++) {
    ctx.fillStyle = 'rgba(150,124,84,' + (0.25 + Math.random() * 0.35) + ')';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 12 + Math.random() * 55, 0, Math.PI * 2);
    ctx.fill();
  }
  for (var i = 0; i < 26000; i++) {
    var dry = Math.random();
    var gx = Math.random() * s, gy = Math.random() * s;
    if (dry < 0.5) {
      var g = 96 + Math.random() * 58;
      ctx.strokeStyle = 'rgb(' + Math.floor(g) + ',' + Math.floor(g * 0.97) + ',' + Math.floor(g * 0.52) + ')';
    } else {
      var g2 = 100 + Math.random() * 60;
      ctx.strokeStyle = 'rgb(' + Math.floor(g2 * 0.58) + ',' + Math.floor(g2 * 0.86) + ',' + Math.floor(g2 * 0.4) + ')';
    }
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(gx, gy);
    ctx.lineTo(gx + rand(-2, 2), gy - (2 + Math.random() * 5));
    ctx.stroke();
  }
  for (var pb = 0; pb < 220; pb++) {
    var pv = 120 + Math.random() * 60;
    ctx.fillStyle = 'rgba(' + Math.floor(pv) + ',' + Math.floor(pv) + ',' + Math.floor(pv * 0.9) + ',0.7)';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 1 + Math.random() * 2.2, 0, Math.PI * 2);
    ctx.fill();
  }
}, MAP_SIZE / 16, MAP_SIZE / 16);
var grassNormal = makeNormalMap(grassTex, 3.0);

var wallTex = makeCanvasTex(512, function (ctx, s) {
  ctx.fillStyle = '#cfc8bc';
  ctx.fillRect(0, 0, s, s);
  for (var i = 0; i < 9000; i++) {
    ctx.fillStyle = 'rgba(120,110,100,' + (Math.random() * 0.14) + ')';
    ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
  }
  for (var mm = 0; mm < 34; mm++) {
    var mx = Math.random() * s, my = Math.random() * s, mr = 20 + Math.random() * 70;
    var mg = ctx.createRadialGradient(mx, my, mr * 0.2, mx, my, mr);
    mg.addColorStop(0, Math.random() < 0.5 ? 'rgba(150,140,124,0.3)' : 'rgba(104,96,84,0.28)');
    mg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mg;
    ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
  }
  for (var stk = 0; stk < 26; stk++) {
    ctx.fillStyle = 'rgba(96,88,76,' + (0.05 + Math.random() * 0.12) + ')';
    ctx.fillRect(Math.random() * s, Math.random() * s * 0.4, 2 + Math.random() * 4, s * (0.3 + Math.random() * 0.5));
  }
  ctx.strokeStyle = 'rgba(70,62,52,0.4)';
  for (var ck = 0; ck < 7; ck++) {
    var cx2 = Math.random() * s, cy2 = Math.random() * s;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx2, cy2);
    for (var seg = 0; seg < 6; seg++) { cx2 += rand(-16, 16); cy2 += rand(4, 22); ctx.lineTo(cx2, cy2); }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(70,62,52,0.15)';
  ctx.fillRect(0, s * 0.8, s, s * 0.06);
  ctx.fillStyle = 'rgba(70,62,52,0.3)';
  ctx.fillRect(0, s * 0.86, s, s * 0.14);
}, 2, 2);
var wallNormal = makeNormalMap(wallTex, 2.6);

var brickTex = makeCanvasTex(512, function (ctx, s) {
  ctx.fillStyle = '#7d5644';
  ctx.fillRect(0, 0, s, s);
  var bh = 32, bw = 68;
  for (var row = 0; row * bh < s; row++) {
    for (var col = 0; col * bw < s + bw; col++) {
      var off = (row % 2) * (bw / 2);
      var bx = col * bw - off, by = row * bh;
      var tint = 0.72 + Math.random() * 0.42;
      ctx.fillStyle = 'rgb(' + Math.floor(148 * tint) + ',' + Math.floor(94 * tint) + ',' + Math.floor(70 * tint) + ')';
      ctx.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
      ctx.fillStyle = 'rgba(255,235,215,0.18)';
      ctx.fillRect(bx + 2, by + 2, bw - 4, 3);
      ctx.fillStyle = 'rgba(30,18,12,0.3)';
      ctx.fillRect(bx + 2, by + bh - 5, bw - 4, 3);
      ctx.fillStyle = 'rgba(255,225,200,' + (0.04 + Math.random() * 0.08) + ')';
      ctx.fillRect(bx + 4, by + 5, bw - 8, bh - 10);
    }
  }
  for (var gm = 0; gm < 26; gm++) {
    ctx.fillStyle = 'rgba(58,48,40,' + (0.08 + Math.random() * 0.18) + ')';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 8 + Math.random() * 30, 0, Math.PI * 2);
    ctx.fill();
  }
  for (var wm = 0; wm < 10; wm++) {
    ctx.fillStyle = 'rgba(200,190,170,0.12)';
    ctx.fillRect(Math.random() * s, 0, 3 + Math.random() * 6, s);
  }
}, 2, 2);
var brickNormal = makeNormalMap(brickTex, 4.2);

var roofTex = makeCanvasTex(512, function (ctx, s) {
  ctx.fillStyle = '#767c84';
  ctx.fillRect(0, 0, s, s);
  for (var x = 0; x < s; x += 32) {
    var rg = ctx.createLinearGradient(x, 0, x + 32, 0);
    rg.addColorStop(0, 'rgba(255,255,255,0.16)');
    rg.addColorStop(0.4, 'rgba(255,255,255,0.05)');
    rg.addColorStop(0.7, 'rgba(0,0,0,0.18)');
    rg.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = rg;
    ctx.fillRect(x, 0, 32, s);
  }
  for (var rr = 0; rr < 70; rr++) {
    ctx.fillStyle = 'rgba(140,74,36,' + (0.1 + Math.random() * 0.3) + ')';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 2 + Math.random() * 10, 0, Math.PI * 2);
    ctx.fill();
  }
  for (var rsk = 0; rsk < 12; rsk++) {
    ctx.fillStyle = 'rgba(90,60,30,' + (0.08 + Math.random() * 0.15) + ')';
    ctx.fillRect(Math.random() * s, 0, 2 + Math.random() * 5, s);
  }
  for (var gr = 0; gr < 2600; gr++) {
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
  }
}, 2, 2);
var roofNormal = makeNormalMap(roofTex, 3.4);

var roadTex = makeCanvasTex(512, function (ctx, s) {
  ctx.fillStyle = '#9e9c92';
  ctx.fillRect(0, 0, s, s);
  for (var i = 0; i < 16000; i++) {
    var v = 118 + Math.random() * 72;
    ctx.fillStyle = 'rgba(' + Math.floor(v) + ',' + Math.floor(v) + ',' + Math.floor(v * 0.95) + ',0.55)';
    ctx.fillRect(Math.random() * s, Math.random() * s, 2, 2);
  }
  for (var p = 0; p < 22; p++) {
    ctx.fillStyle = 'rgba(138,110,70,' + (0.1 + Math.random() * 0.2) + ')';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 14 + Math.random() * 50, 0, Math.PI * 2);
    ctx.fill();
  }
  for (var tp = 0; tp < 8; tp++) {
    ctx.fillStyle = 'rgba(52,50,46,' + (0.2 + Math.random() * 0.2) + ')';
    ctx.beginPath();
    ctx.ellipse(Math.random() * s, Math.random() * s, 10 + Math.random() * 30, 6 + Math.random() * 16, Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(60,56,48,0.5)';
  for (var ck2 = 0; ck2 < 10; ck2++) {
    var cx3 = Math.random() * s, cy3 = Math.random() * s;
    ctx.lineWidth = 1 + Math.random();
    ctx.beginPath();
    ctx.moveTo(cx3, cy3);
    for (var seg2 = 0; seg2 < 7; seg2++) { cx3 += rand(-24, 24); cy3 += rand(-24, 24); ctx.lineTo(cx3, cy3); }
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(70,68,60,0.2)';
  ctx.fillRect(s * 0.22, 0, 18, s);
  ctx.fillRect(s * 0.66, 0, 18, s);
  ctx.fillStyle = 'rgba(216,208,168,0.6)';
  for (var dash = 0; dash < 8; dash++) ctx.fillRect(s / 2 - 5, dash * 64 + 14, 10, 38);
}, 1, 6);
var roadNormal = makeNormalMap(roadTex, 2.8);

/* ---------- real photoscanned textures (Poly Haven CC0) ----------
   Replaces the canvas-drawn texture images in place so every material
   that already references the procedural texture automatically shows
   the real scan. Falls back silently to the procedural texture if the
   JPGs cannot be loaded (offline / old cache). */
var texLoader = new THREE.TextureLoader();
function swapRealTex(canvasTex, file, isNormal, strengthScale) {
  texLoader.load('assets/tex/' + file, function (t) {
    canvasTex.image = t.image;
    if (isNormal) {
      canvasTex.encoding = THREE.LinearEncoding;
    } else {
      canvasTex.encoding = THREE.sRGBEncoding;
    }
    canvasTex.needsUpdate = true;
  }, undefined, function () {});
}
swapRealTex(grassTex, 'grass_ground_r_diff.jpg', false);
swapRealTex(grassNormal, 'grass_ground_r_nor.jpg', true);
var grassRough = makeCanvasTex(64, function (ctx, s) { ctx.fillStyle = '#b0b0b0'; ctx.fillRect(0, 0, s, s); });
swapRealTex(grassRough, 'grass_ground_r_rough.jpg', true);
swapRealTex(wallTex, 'plaster_white_diff.jpg', false);
swapRealTex(wallNormal, 'plaster_white_nor.jpg', true);
swapRealTex(brickTex, 'brick_wall_bengal_diff.jpg', false);
swapRealTex(brickNormal, 'brick_wall_bengal_nor.jpg', true);
swapRealTex(roofTex, 'roof_clay_diff.jpg', false);
swapRealTex(roofNormal, 'roof_clay_nor.jpg', true);
swapRealTex(roadTex, 'asphalt_road_diff.jpg', false);
swapRealTex(roadNormal, 'asphalt_road_nor.jpg', true);

/* ---------- sky, sun glow, clouds ---------- */
var skyCanvas = document.createElement('canvas');
skyCanvas.width = 128; skyCanvas.height = 512;
var skyCtx = skyCanvas.getContext('2d');
var skyGrad = skyCtx.createLinearGradient(0, 0, 0, 512);
skyGrad.addColorStop(0, '#2a66ad');
skyGrad.addColorStop(0.35, '#5f9fd8');
skyGrad.addColorStop(0.62, '#a9cbe4');
skyGrad.addColorStop(0.82, '#d9e2e8');
skyGrad.addColorStop(0.93, '#e4e2d4');
skyGrad.addColorStop(1, '#c9c9b4');
skyCtx.fillStyle = skyGrad;
skyCtx.fillRect(0, 0, 128, 512);
var sky = new THREE.Mesh(new THREE.SphereGeometry(650, 24, 16),
  new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(skyCanvas), side: THREE.BackSide, fog: false }));
scene.add(sky);


var glowCanvas = document.createElement('canvas');
glowCanvas.width = glowCanvas.height = 128;
var glowCtx = glowCanvas.getContext('2d');
var glowGrad = glowCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
glowGrad.addColorStop(0, 'rgba(255,250,220,1)');
glowGrad.addColorStop(0.25, 'rgba(255,235,170,0.75)');
glowGrad.addColorStop(1, 'rgba(255,220,140,0)');
glowCtx.fillStyle = glowGrad;
glowCtx.fillRect(0, 0, 128, 128);
var sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glowCanvas), transparent: true, opacity: 0.5, fog: false }));
sunGlow.scale.set(150, 150, 1);
sunGlow.position.set(280, 380, 180);
scene.add(sunGlow);

var cloudCanvas = document.createElement('canvas');
cloudCanvas.width = 128; cloudCanvas.height = 64;
var cloudCtx = cloudCanvas.getContext('2d');
for (var cb = 0; cb < 7; cb++) {
  var cg = cloudCtx.createRadialGradient(20 + cb * 14, 34 + Math.random() * 8, 2, 20 + cb * 14, 34, 16);
  cg.addColorStop(0, 'rgba(255,255,255,0.95)');
  cg.addColorStop(1, 'rgba(255,255,255,0)');
  cloudCtx.fillStyle = cg;
  cloudCtx.fillRect(0, 0, 128, 64);
}
var cloudTex = new THREE.CanvasTexture(cloudCanvas);
var clouds = [];
for (var cl = 0; cl < 14; cl++) {
  var cloud = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, fog: false }));
  var csz = rand(30, 70);
  cloud.scale.set(csz, csz * 0.5, 1);
  cloud.position.set(rand(-500, 500), rand(70, 130), rand(-500, 500));
  scene.add(cloud);
  clouds.push(cloud);
}

/* ---------- real HDRI sky + image-based lighting (Poly Haven CC0) ---------- */
try {
  if (THREE.RGBELoader) {
    new THREE.RGBELoader().load('assets/sky.hdr', function (hdrTex) {
      try {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        scene.background = hdrTex;
        scene.environment = hdrTex;
        sky.visible = false;
        for (var hc = 0; hc < clouds.length; hc++) clouds[hc].visible = false;
        sunGlow.visible = false;
        hemi.intensity = 0.48;
        fillLight.intensity = 0.1;
        sun.intensity = 1.6;
        scene.fog.color.set(0xc4d2dd);
        renderer.toneMappingExposure = 1.05;
      } catch (eHdri) {}
    }, undefined, function () {});
  }
} catch (eRgb) {}

/* ---------- SSAO post-processing (desktop, high quality only) ---------- */
var composer = null;
function initPost() {
  if (composer) return;
  if (settings.quality !== 'high' || IS_TOUCH) return;
  if (!THREE.EffectComposer || !THREE.SSAOPass || !THREE.SimplexNoise || !THREE.RenderPass) return;
  try {
    composer = new THREE.EffectComposer(renderer);
    composer.addPass(new THREE.RenderPass(scene, camera));
    var ssao = new THREE.SSAOPass(scene, camera, innerWidth, innerHeight);
    ssao.kernelRadius = 0.7;
    ssao.minDistance = 0.001;
    ssao.maxDistance = 0.12;
    composer.addPass(ssao);
  } catch (ePost) { composer = null; }
}
function renderScene() {
  if (composer) composer.render();
  else renderer.render(scene, camera);
}

/* ---------- distant hills (horizon depth) ---------- */
var hillMat = new THREE.MeshLambertMaterial({ color: 0x64765a });
for (var hl = 0; hl < 16; hl++) {
  var ha = (hl / 16) * Math.PI * 2 + rand(-0.08, 0.08);
  var hgt = rand(45, 120);
  var hill = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 7), hillMat);
  hill.scale.set(rand(130, 240), hgt, rand(130, 240));
  hill.position.set(Math.cos(ha) * 560, -hgt * 0.55, Math.sin(ha) * 560);
  scene.add(hill);
}

/* ---------- world ---------- */
var colliders = [];
var enterables = [];

var groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: grassTex, normalMap: grassNormal, roughnessMap: grassRough, normalScale: new THREE.Vector2(1.35, 1.35), roughness: 1, metalness: 0, vertexColors: true });
groundMat.envMapIntensity = 0.35;
var groundGeo = new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE, 96, 96);
var gPos = groundGeo.attributes.position;
var gCol = new Float32Array(gPos.count * 3);
for (var gv = 0; gv < gPos.count; gv++) {
  var gvx = gPos.getX(gv), gvy = gPos.getY(gv);
  var n1 = Math.sin(gvx * 0.013 + 1.7) * Math.cos(gvy * 0.017 + 0.6);
  var n2 = Math.sin(gvx * 0.037 - 0.8) * Math.sin(gvy * 0.029 + 2.1);
  var n3 = Math.sin((gvx + gvy) * 0.061 + 3.3);
  var m2 = 0.80 + 0.13 * n1 + 0.08 * n2 + 0.04 * n3;
  var dry = Math.max(0, Math.sin(gvx * 0.009 - 2.0) * Math.cos(gvy * 0.011 + 1.2));
  gCol[gv * 3] = Math.min(1.1, m2 * (1 + 0.24 * dry));
  gCol[gv * 3 + 1] = Math.min(1.08, m2 * (1 + 0.03 * dry));
  gCol[gv * 3 + 2] = Math.min(1.08, m2 * (1 - 0.12 * dry));
}
groundGeo.setAttribute('color', new THREE.BufferAttribute(gCol, 3));
var ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

var waterRippleTex = makeCanvasTex(128, function (ctx, s) {
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, s, s);
  for (var wv = 0; wv < 60; wv++) {
    ctx.strokeStyle = 'rgba(' + Math.floor(120 + Math.random() * 60) + ',128,140,0.5)';
    ctx.lineWidth = 1 + Math.random() * 2;
    var wy2 = Math.random() * s;
    ctx.beginPath();
    ctx.moveTo(0, wy2);
    ctx.bezierCurveTo(s * 0.3, wy2 + rand(-8, 8), s * 0.6, wy2 + rand(-8, 8), s, wy2 + rand(-6, 6));
    ctx.stroke();
  }
}, 6, 6);
var waterNormal = makeNormalMap(waterRippleTex, 1.6);
var water = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE * 3, MAP_SIZE * 3),
  new THREE.MeshStandardMaterial({ color: 0x2e5f8e, roughness: 0.22, metalness: 0.05, normalMap: waterNormal, normalScale: new THREE.Vector2(0.55, 0.55) }));
water.rotation.x = -Math.PI / 2;
water.position.y = -0.4;
scene.add(water);

function addBox(x, z, w, d, h, color, collide) {
  var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({ color: color }));
  m.position.set(x, h / 2, z);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  if (collide) colliders.push({ x: x, z: z, hx: w / 2 + 0.3, hz: d / 2 + 0.3 });
  return m;
}

var wallColors = [0xd89a68, 0xc98a5a, 0xe0dbcd, 0xd89a68, 0xb87a4e, 0xe8e2d4, 0xc07a50, 0xd8b090];
function addBuilding(cx, cz) {
  var floors = Math.random() < 0.55 ? 1 : (Math.random() < 0.65 ? 2 : 3);
  var w = rand(8, 15), d = rand(8, 15);
  var h = floors * 3.1 + rand(0.4, 0.9);
  var isBrick = Math.random() < 0.45;
  var c = wallColors[randi(0, wallColors.length - 1)];
  var wallMat = isBrick
    ? new THREE.MeshStandardMaterial({ color: Math.random() < 0.6 ? 0xffffff : 0xd89a68, map: brickTex, normalMap: brickNormal, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.92 })
    : new THREE.MeshStandardMaterial({ color: c, map: wallTex, normalMap: wallNormal, normalScale: new THREE.Vector2(1.0, 1.0), roughness: 0.9 });
  wallMat.color.multiplyScalar(rand(0.80, 1.0));
  wallMat.roughness = Math.min(1, wallMat.roughness + rand(0, 0.08));
  var T2 = 0.4, GAP2 = 1.9;
  function wallSeg(sx, sz, sw, sd) {
    var wm = new THREE.Mesh(new THREE.BoxGeometry(sw, h, sd), wallMat);
    wm.position.set(sx, h / 2, sz);
    wm.castShadow = wm.receiveShadow = true;
    scene.add(wm);
    colliders.push({ x: sx, z: sz, hx: sw / 2 + 0.12, hz: sd / 2 + 0.12 });
  }
  wallSeg(cx, cz - d / 2 + T2 / 2, w, T2);
  wallSeg(cx - w / 2 + T2 / 2, cz, T2, d);
  wallSeg(cx + w / 2 - T2 / 2, cz, T2, d);
  var segW = w / 2 - GAP2 / 2;
  wallSeg(cx - (GAP2 / 2 + segW / 2), cz + d / 2 - T2 / 2, segW, T2);
  wallSeg(cx + (GAP2 / 2 + segW / 2), cz + d / 2 - T2 / 2, segW, T2);
  var frameMat2 = new THREE.MeshLambertMaterial({ color: 0x4a3b28 });
  var postL2 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.5), frameMat2);
  postL2.position.set(cx - GAP2 / 2 - 0.08, 1.25, cz + d / 2);
  postL2.castShadow = true;
  scene.add(postL2);
  var postR2 = postL2.clone(); postR2.position.x = cx + GAP2 / 2 + 0.08; scene.add(postR2);
  if (h > 2.9) {
    var above2 = new THREE.Mesh(new THREE.BoxGeometry(GAP2, h - 2.7, T2), wallMat);
    above2.position.set(cx, 2.7 + (h - 2.7) / 2, cz + d / 2 - T2 / 2);
    above2.castShadow = above2.receiveShadow = true;
    scene.add(above2);
  }
  var lintel2 = new THREE.Mesh(new THREE.BoxGeometry(GAP2 + 0.32, 0.22, 0.5), frameMat2);
  lintel2.position.set(cx, 2.6, cz + d / 2);
  lintel2.castShadow = true;
  scene.add(lintel2);
  var floorM2 = new THREE.Mesh(new THREE.PlaneGeometry(w - T2 * 2, d - T2 * 2),
    new THREE.MeshStandardMaterial({ color: 0x93876f, roughness: 0.96 }));
  floorM2.rotation.x = -Math.PI / 2;
  floorM2.position.set(cx, 0.03, cz);
  floorM2.receiveShadow = true;
  scene.add(floorM2);
  for (var cr2 = 0; cr2 < 3; cr2++) {
    if (Math.random() < 0.3) continue;
    var cwx2 = cx + rand(-w / 2 + 1.5, w / 2 - 1.5), cwz2 = cz + rand(-d / 2 + 1.5, d / 2 - 1.5);
    var crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.8, 0.8), crateRealMats[randi(0, crateRealMats.length - 1)]);
    crate2.position.set(cwx2, 0.4, cwz2);
    crate2.rotation.y = rand(0, Math.PI);
    crate2.castShadow = crate2.receiveShadow = true;
    scene.add(crate2);
  }
  enterables.push({ x: cx, z: cz, w: w, d: d });
  var roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.4, d + 0.4),
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: roofTex, normalMap: roofNormal, normalScale: new THREE.Vector2(1.1, 1.1), roughness: 0.7, metalness: 0.35 }));
  roof.material.color.multiplyScalar(rand(0.78, 1.0));
  roof.position.set(cx, h + 0.2, cz);
  roof.castShadow = roof.receiveShadow = true;
  scene.add(roof);
  var trimMat = new THREE.MeshLambertMaterial({ color: 0xece8dc });
  var trimF = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, 0.3, d + 0.7), trimMat);
  trimF.position.set(cx, h - 0.15, cz);
  trimF.castShadow = true;
  scene.add(trimF);
  for (var q = 0; q < 4; q++) {
    var pil = new THREE.Mesh(new THREE.BoxGeometry(0.35, h, 0.35), trimMat);
    pil.position.set(cx + (q < 2 ? -w / 2 + 0.1 : w / 2 - 0.1), h / 2, cz + (q % 2 ? -d / 2 + 0.1 : d / 2 - 0.1));
    pil.castShadow = true;
    scene.add(pil);
  }
  var parMat = new THREE.MeshLambertMaterial({ color: isBrick ? 0x8a5a3e : 0xb5ad9c });
  var parF = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.55, 0.25), parMat);
  parF.position.set(cx, h + 0.65, cz + d / 2 + 0.1); parF.castShadow = true; scene.add(parF);
  var parB = parF.clone(); parB.position.z = cz - d / 2 - 0.1; scene.add(parB);
  var parL = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.55, d + 0.6), parMat);
  parL.position.set(cx - w / 2 - 0.1, h + 0.65, cz); parL.castShadow = true; scene.add(parL);
  var parR = parL.clone(); parR.position.x = cx + w / 2 + 0.1; scene.add(parR);

  var frameMat = new THREE.MeshLambertMaterial({ color: 0xece8dc });
  var plankMat = new THREE.MeshLambertMaterial({ color: 0x6e5a3e });
  var glassMat = new THREE.MeshStandardMaterial({ color: 0x41607a, roughness: 0.14, metalness: 0.85, envMapIntensity: 1.4 });
  var winPerFloor = w > 11 ? 3 : 2;
  for (var fl = 0; fl < floors; fl++) {
    var wy = 1.9 + fl * 3.1;
    for (var wi = 0; wi < winPerFloor; wi++) {
      var wx = cx + (wi - (winPerFloor - 1) / 2) * (w / (winPerFloor + 0.5));
      if (fl === 0 && Math.abs(wx - cx) < GAP2 / 2 + 1.0) continue;
      var frame = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.5, 0.08), frameMat);
      frame.position.set(wx, wy, cz + d / 2 + 0.04);
      scene.add(frame);
      var boarded = Math.random() < 0.25;
      if (boarded) {
        for (var bp2 = 0; bp2 < 2; bp2++) {
          var plank = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, 0.06), plankMat);
          plank.position.set(wx, wy - 0.3 + bp2 * 0.55, cz + d / 2 + 0.1);
          plank.rotation.z = rand(-0.12, 0.12);
          scene.add(plank);
        }
      } else {
        var win = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.3), glassMat);
        win.position.set(wx, wy, cz + d / 2 + 0.1);
        scene.add(win);
      }
      var sill = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.1, 0.22), frameMat);
      sill.position.set(wx, wy - 0.8, cz + d / 2 + 0.12);
      sill.castShadow = true;
      scene.add(sill);
    }
  }
  if (Math.random() < 0.5) {
    var ac = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.4),
      new THREE.MeshStandardMaterial({ color: 0xdcdcda, roughness: 0.5, metalness: 0.3 }));
    ac.position.set(cx + rand(-w * 0.3, w * 0.3), rand(1.6, h - 1.2), cz + d / 2 + 0.25);
    ac.castShadow = true;
    scene.add(ac);
  }
  if (floors > 1 && Math.random() < 0.55) {
    var stMat = new THREE.MeshLambertMaterial({ color: isBrick ? 0x8a5a3e : 0xa89f8c });
    var stX = cx - w / 2 - 0.55;
    for (var ss = 0; ss < 10; ss++) {
      var step = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.14, 0.42), stMat);
      step.position.set(stX, 0.3 + ss * (h / 10.5), cz + d / 2 - 0.3 - ss * 0.4);
      step.castShadow = true;
      scene.add(step);
    }
    var railSt = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.9, d * 0.75), stMat);
    railSt.position.set(stX - 0.5, h * 0.45, cz);
    scene.add(railSt);
  }
  if (h > 5.5 && Math.random() < 0.6) {
    var bY = h * 0.52;
    var slab = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.18, 1.5),
      new THREE.MeshLambertMaterial({ color: 0xc9c2b2 }));
    slab.position.set(cx, bY, cz + d / 2 + 0.75);
    slab.castShadow = slab.receiveShadow = true;
    scene.add(slab);
    var railMat = new THREE.MeshLambertMaterial({ color: 0x6b6f74 });
    for (var rb = 0; rb < 6; rb++) {
      var bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.9, 0.06), railMat);
      bar.position.set(cx - w * 0.275 + rb * (w * 0.55 / 5), bY + 0.55, cz + d / 2 + 1.45);
      scene.add(bar);
    }
    var topRail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 0.08, 0.1), railMat);
    topRail.position.set(cx, bY + 1.0, cz + d / 2 + 1.45);
    scene.add(topRail);
    var sideL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.0, 1.5), railMat);
    sideL.position.set(cx - w * 0.275, bY + 0.55, cz + d / 2 + 0.75);
    scene.add(sideL);
    var sideR = sideL.clone();
    sideR.position.x = cx + w * 0.275;
    scene.add(sideR);
    for (var bp3 = 0; bp3 < 2; bp3++) {
      var post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, bY, 6),
        new THREE.MeshLambertMaterial({ color: 0xbdb6a6 }));
      post.position.set(cx + (bp3 === 0 ? -w * 0.24 : w * 0.24), bY / 2, cz + d / 2 + 1.4);
      post.castShadow = true;
      scene.add(post);
    }
  }
}
function addShed(cx, cz) {
  var w = rand(4, 6), d = rand(4, 6), h = rand(2.2, 2.8);
  var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), shedRealMat);
  m.position.set(cx, h / 2, cz);
  m.castShadow = m.receiveShadow = true;
  scene.add(m);
  colliders.push({ x: cx, z: cz, hx: w / 2 + 0.3, hz: d / 2 + 0.3 });
  var roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.12, d + 0.9),
    new THREE.MeshStandardMaterial({ color: 0xffffff, map: roofTex, normalMap: roofNormal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.6, metalness: 0.3 }));
  roof.position.set(cx, h + 0.18, cz);
  roof.rotation.x = rand(-0.08, 0.08);
  roof.rotation.z = rand(-0.08, 0.08);
  roof.castShadow = true;
  scene.add(roof);
  var door2 = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.0),
    new THREE.MeshBasicMaterial({ color: 0x2a2620 }));
  door2.position.set(cx, 1.0, cz + d / 2 + 0.05);
  scene.add(door2);
}
var barkTex = makeCanvasTex(256, function (ctx, s) {
  ctx.fillStyle = '#5a4630';
  ctx.fillRect(0, 0, s, s);
  for (var vst = 0; vst < 120; vst++) {
    ctx.strokeStyle = 'rgba(' + Math.floor(36 + Math.random() * 44) + ',' + Math.floor(28 + Math.random() * 30) + ',' + Math.floor(18 + Math.random() * 22) + ',' + (0.3 + Math.random() * 0.4) + ')';
    ctx.lineWidth = 1 + Math.random() * 4;
    var vx = Math.random() * s;
    ctx.beginPath();
    ctx.moveTo(vx, 0);
    ctx.bezierCurveTo(vx + rand(-12, 12), s * 0.33, vx + rand(-12, 12), s * 0.66, vx + rand(-14, 14), s);
    ctx.stroke();
  }
  for (var hz = 0; hz < 26; hz++) {
    ctx.fillStyle = 'rgba(30,22,14,' + (0.1 + Math.random() * 0.2) + ')';
    ctx.fillRect(Math.random() * s, Math.random() * s, rand(6, 30), 1 + Math.random() * 2);
  }
  for (var ms = 0; ms < 16; ms++) {
    ctx.fillStyle = 'rgba(70,90,44,' + (0.1 + Math.random() * 0.2) + ')';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 4 + Math.random() * 14, 0, Math.PI * 2);
    ctx.fill();
  }
}, 1, 2);
var leafTex = makeCanvasTex(256, function (ctx, s) {
  ctx.fillStyle = '#3d5f2c';
  ctx.fillRect(0, 0, s, s);
  for (var lf = 0; lf < 1500; lf++) {
    var lg = Math.random();
    ctx.fillStyle = lg < 0.38 ? 'rgba(52,84,36,0.9)' : (lg < 0.72 ? 'rgba(68,104,48,0.85)' : (lg < 0.92 ? 'rgba(88,124,58,0.8)' : 'rgba(104,138,70,0.75)'));
    ctx.beginPath();
    ctx.ellipse(Math.random() * s, Math.random() * s, 3 + Math.random() * 6, 1.6 + Math.random() * 4, Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  for (var dk3 = 0; dk3 < 30; dk3++) {
    ctx.fillStyle = 'rgba(26,42,20,' + (0.2 + Math.random() * 0.3) + ')';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 8 + Math.random() * 24, 0, Math.PI * 2);
    ctx.fill();
  }
  for (var hl2 = 0; hl2 < 20; hl2++) {
    ctx.fillStyle = 'rgba(150,180,96,' + (0.06 + Math.random() * 0.12) + ')';
    ctx.beginPath();
    ctx.arc(Math.random() * s, Math.random() * s, 10 + Math.random() * 30, 0, Math.PI * 2);
    ctx.fill();
  }
}, 1, 1);
swapRealTex(barkTex, 'bark_diff.jpg', false);
var barkNorTex = null;
texLoader.load('assets/tex/bark_nor.jpg', function (t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 2);
  barkNorTex = t;
  barkMat.normalMap = t;
  barkMat.normalScale = new THREE.Vector2(0.9, 0.9);
  barkMat.needsUpdate = true;
}, undefined, function () {});
var crateRealMats = [0x8a6a42, 0x7a5c38, 0x9a7a4e].map(function (cc) {
  var m = new THREE.MeshStandardMaterial({ color: cc, roughness: 0.85 });
  texLoader.load('assets/tex/wood_crate_diff.jpg', function (t) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    m.map = t;
    m.color.set(0xffffff);
    m.needsUpdate = true;
  }, undefined, function () {});
  return m;
});
var shedRealMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.62, metalness: 0.22 });
texLoader.load('assets/tex/metal_shed_diff.jpg', function (t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  shedRealMat.map = t;
  shedRealMat.color.set(0xffffff);
  shedRealMat.needsUpdate = true;
}, undefined, function () {});
texLoader.load('assets/tex/metal_shed_nor.jpg', function (t) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 1);
  shedRealMat.normalMap = t;
  shedRealMat.normalScale = new THREE.Vector2(0.7, 0.7);
  shedRealMat.needsUpdate = true;
}, undefined, function () {});
/* ---------- real tree models (Quaternius NormalTrees, CC0) ---------- */
function makeFoliageTex() {
  var c = document.createElement('canvas');
  c.width = c.height = 512;
  var ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 512);
  var tones = ['#1c3a10', '#25491a', '#2e5a1c', '#3a6b22', '#4a7d2b', '#5f9436', '#78aa42'];
  for (var i = 0; i < 2600; i++) {
    var x = Math.random() * 512, y = Math.random() * 512;
    var rot = Math.random() * Math.PI;
    var ln = 7 + Math.random() * 11, wd = 3 + Math.random() * 5;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = tones[Math.floor(Math.random() * tones.length)];
    ctx.globalAlpha = 0.85 + Math.random() * 0.15;
    ctx.beginPath();
    ctx.ellipse(0, 0, ln, wd, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  var t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.encoding = THREE.sRGBEncoding;
  t.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy() || 4);
  return t;
}
var foliageTex = makeFoliageTex();
var treeTemplates = null;
var treeTemplateH = [];
var hdTreeTpl = null;
var hdTreeH = 5;
var humanTpl = null;
var planeTpl = null;
var rifleTpl = null;
var jeepTpl = null;
var houseTpl = null;
var tree2Tpl = null;
var m240Tpl = null;
var qbzTpl = null;
var armorTpl = null;
var houseSpots = [];
try {
  if (THREE.GLTFLoader) {
    new THREE.GLTFLoader().load('assets/trees.glb', function (gltf) {
      try {
        treeTemplates = [];
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse(function (o) {
          if (o.isMesh && o.material) {
            var mm = o.material;
            if (mm.transparent) {
              mm.map = foliageTex;
              mm.color.set(0xffffff);
              mm.transparent = false;
              mm.alphaTest = 0.4;
              mm.side = THREE.DoubleSide;
              mm.roughness = 1;
            } else {
              mm.roughness = 0.95;
              mm.metalness = 0;
              texLoader.load('assets/tex/bark_diff.jpg', function (bt) {
                bt.wrapS = bt.wrapT = THREE.RepeatWrapping;
                bt.encoding = THREE.sRGBEncoding;
                mm.map = bt;
                mm.needsUpdate = true;
              }, undefined, function () {});
              texLoader.load('assets/tex/bark_nor.jpg', function (bn) {
                bn.wrapS = bn.wrapT = THREE.RepeatWrapping;
                mm.normalMap = bn;
                mm.normalScale = new THREE.Vector2(0.8, 0.8);
                mm.needsUpdate = true;
              }, undefined, function () {});
            }
            mm.needsUpdate = true;
          }
        });
        var tplSeen = {};
        gltf.scene.traverse(function (o) {
          if (o.name && o.name.indexOf('NormalTree_') === 0 && !o.isMesh && o.children && o.children.length && !tplSeen[o.name]) {
            tplSeen[o.name] = true;
            var box = new THREE.Box3().setFromObject(o);
            var h = box.max.y - box.min.y;
            if (h > 0.5) { treeTemplates.push(o); treeTemplateH.push(h); }
          }
        });
        if (typeof treeSpots !== 'undefined' && treeSpots.length && procTreeMeshes.length) {
          for (var ts2 = 0; ts2 < procTreeMeshes.length; ts2++) scene.remove(procTreeMeshes[ts2]);
          procTreeMeshes.length = 0;
          for (var ts3 = 0; ts3 < treeSpots.length; ts3++) addTree(treeSpots[ts3].x, treeSpots[ts3].z, true);
        }
      } catch (eTpl) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/hd_tree.glb', function (gltf2) {
      try {
        gltf2.scene.updateMatrixWorld(true);
        var hb = new THREE.Box3().setFromObject(gltf2.scene);
        var hh = hb.max.y - hb.min.y;
        if (hh > 0.5) {
          gltf2.scene.traverse(function (o) {
            if (o.isMesh && o.material) {
              var mm = o.material;
              if (o.name === 'leaves') {
                mm.map = foliageTex;
                mm.color.set(0xffffff);
                mm.transparent = false;
                mm.alphaTest = 0.4;
                mm.side = THREE.DoubleSide;
                mm.roughness = 1;
              } else {
                mm.roughness = 0.95;
                mm.metalness = 0;
                texLoader.load('assets/tex/bark_diff.jpg', function (bt) {
                  bt.wrapS = bt.wrapT = THREE.RepeatWrapping;
                  bt.encoding = THREE.sRGBEncoding;
                  mm.map = bt;
                  mm.needsUpdate = true;
                }, undefined, function () {});
                texLoader.load('assets/tex/bark_nor.jpg', function (bn) {
                  bn.wrapS = bn.wrapT = THREE.RepeatWrapping;
                  mm.normalMap = bn;
                  mm.normalScale = new THREE.Vector2(0.8, 0.8);
                  mm.needsUpdate = true;
                }, undefined, function () {});
              }
              mm.needsUpdate = true;
            }
          });
          hdTreeTpl = gltf2.scene;
          hdTreeH = hh;
        }
      } catch (eHd2) {}
    }, undefined, function () {});
  }
 } catch (eGltf) {}

try {
  if (THREE.GLTFLoader) {
    new THREE.GLTFLoader().load('assets/human_rig.glb', function (gltfH) {
      try {
        humanTpl = gltfH.scene;
        humanTpl.updateMatrixWorld(true);
        if (player && player.mesh && !player.mesh.userData.human) {
          var nmH = makeCharacterMesh(0x4a5d3a);
          if (nmH && nmH.userData.human) {
            scene.remove(player.mesh);
            player.mesh = nmH;
            scene.add(player.mesh);
          }
        }
      } catch (eHum) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/airplane.glb', function (gltfA) {
      try {
        planeTpl = gltfA.scene;
        planeTpl.updateMatrixWorld(true);
        if (drop && drop.planeMesh) {
          while (drop.planeMesh.children.length) drop.planeMesh.remove(drop.planeMesh.children[0]);
          var apT = planeTpl.clone(true);
          apT.scale.set(0.5, 0.5, 0.5);
          apT.position.set(0, -0.4, 0.5);
          drop.planeMesh.add(apT);
        }
      } catch (eAir) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/rifle.glb', function (gR) {
      try { rifleTpl = gR.scene; rifleTpl.updateMatrixWorld(true); } catch (eR) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/jeep.glb', function (gJ) {
      try {
        jeepTpl = gJ.scene;
        jeepTpl.updateMatrixWorld(true);
        for (var vj = 0; vj < vehicles.length; vj++) {
          var vj2 = vehicles[vj];
          if (vj2.jeep && !vj2.jeepDone) {
            var nj2 = makeJeepMesh();
            if (nj2) {
              nj2.position.copy(vj2.mesh.position);
              nj2.rotation.copy(vj2.mesh.rotation);
              scene.remove(vj2.mesh);
              scene.add(nj2);
              vj2.mesh = nj2;
            }
            vj2.jeepDone = true;
          }
        }
      } catch (eJ) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/house.glb', function (gHo) {
      try {
        houseTpl = gHo.scene;
        houseTpl.updateMatrixWorld(true);
        for (var hs2 = 0; hs2 < houseSpots.length; hs2++) spawnModelHouse(houseSpots[hs2]);
      } catch (eHo) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/tree2.glb', function (gT2) {
      try {
        tree2Tpl = gT2.scene;
        tree2Tpl.updateMatrixWorld(true);
        if (typeof treeSpots !== 'undefined' && treeSpots.length && procTreeMeshes.length) {
          for (var ts4 = 0; ts4 < procTreeMeshes.length; ts4++) scene.remove(procTreeMeshes[ts4]);
          procTreeMeshes.length = 0;
          for (var ts5 = 0; ts5 < treeSpots.length; ts5++) addTree(treeSpots[ts5].x, treeSpots[ts5].z, true);
        }
      } catch (eT2) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/m240.glb', function (gM) {
      try { m240Tpl = gM.scene; m240Tpl.updateMatrixWorld(true); } catch (eM) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/qbz97.glb', function (gQ) {
      try { qbzTpl = gQ.scene; qbzTpl.updateMatrixWorld(true); } catch (eQ) {}
    }, undefined, function () {});
    new THREE.GLTFLoader().load('assets/armor.glb', function (gA) {
      try { armorTpl = gA.scene; armorTpl.updateMatrixWorld(true); } catch (eA2) {}
    }, undefined, function () {});
  }
} catch (eGltf2) {}

var refLeafDarkA = new THREE.MeshStandardMaterial({ color: 0x9cb48e, map: leafTex, roughness: 1 });
var refLeafDarkB = new THREE.MeshStandardMaterial({ color: 0x8ba47f, map: leafTex, roughness: 1 });
var refLeafLight = new THREE.MeshStandardMaterial({ color: 0xf2fadf, map: leafTex, roughness: 1 });
var barkMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: barkTex, roughness: 0.95 });
var pineLeafMat = new THREE.MeshStandardMaterial({ color: 0x39592a, map: leafTex, roughness: 1 });
var broadLeafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: leafTex, roughness: 1 });
var pineLeafMat2 = new THREE.MeshStandardMaterial({ color: 0x2e4d23, map: leafTex, roughness: 1 });
var broadLeafMat2 = new THREE.MeshStandardMaterial({ color: 0xdfe8cf, map: leafTex, roughness: 1 });

function lumpyLeafGeo(seed) {
  var geo = new THREE.SphereGeometry(1, 9, 8);
  var pos = geo.attributes.position;
  for (var vi = 0; vi < pos.count; vi++) {
    var vx = pos.getX(vi), vy = pos.getY(vi), vz = pos.getZ(vi);
    var n = 1 + 0.18 * Math.sin(vx * 3.1 + seed) * Math.cos(vz * 2.7 - seed) + 0.12 * Math.sin(vy * 4.3 + seed);
    pos.setXYZ(vi, vx * n, vy * n, vz * n);
  }
  geo.computeVertexNormals();
  return geo;
}
var leafGeoPool = [lumpyLeafGeo(1.3), lumpyLeafGeo(4.1), lumpyLeafGeo(7.7), lumpyLeafGeo(10.9)];

var treeSpots = [];
var procTreeMeshes = [];
function addTree(x, z, noColl) {
  var procRoot = null;
  if (!noColl) treeSpots.push({ x: x, z: z });
  if (tree2Tpl && Math.random() < 0.12) {
    var t2w = new THREE.Group();
    var t2i = new THREE.Group();
    t2i.rotation.x = -Math.PI / 2;
    t2i.add(tree2Tpl.clone(true));
    t2w.add(t2i);
    t2w.scale.multiplyScalar(rand(6.0, 8.0) / 5.8);
    t2w.rotation.y = rand(0, Math.PI * 2);
    t2w.position.set(x, 0, z);
    t2w.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    scene.add(t2w);
    procTreeMeshes.push(t2w);
    if (!noColl) colliders.push({ x: x, z: z, hx: 0.7, hz: 0.7 });
    return;
  }
  if (hdTreeTpl && Math.random() < 0.22) {
    var hdt = hdTreeTpl.clone();
    var hts = rand(6.5, 9.5) / hdTreeH;
    hdt.scale.multiplyScalar(hts);
    hdt.rotation.y = rand(0, Math.PI * 2);
    hdt.position.set(x, 0, z);
    hdt.traverse(function (o) {
      if (o.isMesh) { o.castShadow = !o.material.alphaTest; o.receiveShadow = false; }
    });
    scene.add(hdt);
    procTreeMeshes.push(hdt);
    if (!noColl) colliders.push({ x: x, z: z, hx: 0.7, hz: 0.7 });
    return;
  }
  if (treeTemplates && treeTemplates.length) {
    var ti = randi(0, treeTemplates.length - 1);
    var tpl = treeTemplates[ti];
    var tree = tpl.clone();
    var ts = rand(5.2, 8.4) / (treeTemplateH[ti] || 5);
    tree.scale.multiplyScalar(ts);
    tree.rotation.y = rand(0, Math.PI * 2);
    tree.position.set(x, 0, z);
    tree.traverse(function (o) {
      if (o.isMesh) { o.castShadow = !o.material.alphaTest; o.receiveShadow = false; }
    });
    scene.add(tree);
    procTreeMeshes.push(tree);
    if (!noColl) colliders.push({ x: x, z: z, hx: 0.7, hz: 0.7 });
    return;
  }
  var th = rand(3.0, 4.2);
  procRoot = new THREE.Group();
  var trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.5, th, 9), barkMat);
  trunk.position.set(x, th / 2, z);
  trunk.rotation.z = rand(-0.05, 0.05);
  trunk.rotation.x = rand(-0.05, 0.05);
  trunk.castShadow = true;
  procRoot.add(trunk);
  var flare = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 0.7, 8), barkMat);
  flare.position.set(x, 0.3, z);
  flare.castShadow = true;
  procRoot.add(flare);
  if (Math.random() < 0.4) {
    var pm = Math.random() < 0.5 ? pineLeafMat : pineLeafMat2;
    for (var pt = 0; pt < 4; pt++) {
      var f = 1 - pt / 4;
      var cone = new THREE.Mesh(new THREE.ConeGeometry(1.9 * f + 0.35, 2.1 * f + 0.7, 9), pm);
      cone.position.set(x, th + 0.6 + pt * th * 0.42, z);
      cone.rotation.y = rand(0, Math.PI);
      cone.rotation.z = rand(-0.04, 0.04);
      cone.castShadow = true;
      procRoot.add(cone);
    }
  } else {
    var bY = th + rand(0.9, 1.4);
    var darkM = Math.random() < 0.5 ? refLeafDarkA : refLeafDarkB;
    for (var br = 0; br < 3; br++) {
      var ba = br * 2.09 + rand(-0.35, 0.35);
      var blen = rand(1.6, 2.2);
      var branch = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.17, blen, 6), barkMat);
      branch.position.set(x + Math.cos(ba) * blen * 0.34, bY - 0.8 + br * 0.45, z + Math.sin(ba) * blen * 0.34);
      branch.rotation.z = Math.cos(ba) * 0.5;
      branch.rotation.x = -Math.sin(ba) * 0.5;
      branch.castShadow = true;
      procRoot.add(branch);
    }
    for (var cn = 0; cn < 11; cn++) {
      var ang = (cn / 11) * Math.PI * 2 + rand(-0.3, 0.3);
      var ringR = cn === 0 ? 0 : (cn % 2 === 0 ? rand(1.7, 2.4) : rand(0.9, 1.5));
      var hFrac = cn === 0 ? 0.5 : rand(0.2, 0.86);
      var cr = cn === 0 ? rand(2.3, 2.7) : rand(1.5, 2.1);
      var crown = new THREE.Mesh(leafGeoPool[randi(0, leafGeoPool.length - 1)],
        (hFrac > 0.62 && cn % 3 === 0) ? refLeafLight : darkM);
      crown.position.set(x + Math.cos(ang) * ringR, bY + hFrac * 2.4 - 0.7, z + Math.sin(ang) * ringR);
      crown.scale.set(cr, cr * rand(0.72, 0.85), cr);
      crown.rotation.y = rand(0, Math.PI * 2);
      crown.castShadow = true;
      procRoot.add(crown);
    }
  }
  scene.add(procRoot);
  procTreeMeshes.push(procRoot);
  colliders.push({ x: x, z: z, hx: 0.7, hz: 0.7 });
}

function addRock(x, z) {
  var s = rand(1, 2.4);
  var m = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0),
    new THREE.MeshStandardMaterial({ color: 0x8a8d90, roughness: 0.95 }));
  m.position.set(x, s * 0.5, z);
  m.rotation.set(rand(0, 3), rand(0, 3), rand(0, 3));
  m.castShadow = true;
  scene.add(m);
  colliders.push({ x: x, z: z, hx: s * 0.8, hz: s * 0.8 });
}

var towns = [];
for (var t = 0; t < 6; t++) {
  var tcx = rand(-HALF * 0.7, HALF * 0.7), tcz = rand(-HALF * 0.7, HALF * 0.7);
  towns.push({ x: tcx, z: tcz });
  var nb = randi(3, 5);
  for (var bi = 0; bi < nb; bi++) addBuilding(tcx + rand(-32, 32), tcz + rand(-32, 32));
  var ns = randi(2, 3);
  for (var si = 0; si < ns; si++) addShed(tcx + rand(-34, 34), tcz + rand(-34, 34));
  var nh2 = randi(1, 2);
  for (var hi2 = 0; hi2 < nh2; hi2++) addModelHouse(tcx + rand(-38, 38), tcz + rand(-38, 38), randi(0, 3) * Math.PI / 2);
}
for (var lh = 0; lh < 14; lh++) addBuilding(rand(-HALF * 0.85, HALF * 0.85), rand(-HALF * 0.85, HALF * 0.85));

/* ---------- military base (high-tier loot area) ---------- */
var BASE = { x: HALF * 0.62, z: -HALF * 0.62, w: 34 };
towns.push({ x: BASE.x, z: BASE.z });
addBuilding(BASE.x, BASE.z);
for (var bsw = 0; bsw < 3; bsw++) addShed(BASE.x - 20 + bsw * 20, BASE.z - 20);
for (var bsw2 = 0; bsw2 < 3; bsw2++) addShed(BASE.x - 20 + bsw2 * 20, BASE.z + 20);
var wallLen = BASE.w * 2, wallT = 3;
var wallC = 0x5a6068;
addBox(BASE.x - wallLen / 4, BASE.z - BASE.w, wallLen / 2, 0.8, wallT, wallC, true);
addBox(BASE.x + wallLen / 4, BASE.z - BASE.w, wallLen / 2, 0.8, wallT, wallC, true);
addBox(BASE.x - wallLen / 4, BASE.z + BASE.w, wallLen / 2, 0.8, wallT, wallC, true);
addBox(BASE.x + wallLen / 4, BASE.z + BASE.w, wallLen / 2, 0.8, wallT, wallC, true);
addBox(BASE.x - BASE.w, BASE.z - wallLen / 4, 0.8, wallLen / 2, wallT, wallC, true);
addBox(BASE.x - BASE.w, BASE.z + wallLen / 4, 0.8, wallLen / 2, wallT, wallC, true);
addBox(BASE.x + BASE.w, BASE.z - wallLen / 4, 0.8, wallLen / 2, wallT, wallC, true);
addBox(BASE.x + BASE.w, BASE.z + wallLen / 4, 0.8, wallLen / 2, wallT, wallC, true);
var twrC = 0x4e555e;
for (var tw2 = 0; tw2 < 4; tw2++) {
  var twx = BASE.x + (tw2 % 2 ? BASE.w - 2 : -BASE.w + 2), twz = BASE.z + (tw2 < 2 ? -BASE.w + 2 : BASE.w - 2);
  addBox(twx, twz, 3.2, 3.2, 9, twrC, true);
  addBox(twx, twz, 4.6, 4.6, 0.5, 0x3b4148, false);
}
for (var cr2 = 0; cr2 < 12; cr2++) {
  addBox(BASE.x + rand(-24, 24), BASE.z + rand(-24, 24), rand(1.4, 2.2), rand(1.4, 2.2), rand(1, 1.6), [0x7a6a4a, 0x5f6b52, 0x6e5e46][randi(0, 2)], true);
}

for (var lh2 = 0; lh2 < 8; lh2++) addModelHouse(rand(-HALF * 0.8, HALF * 0.8), rand(-HALF * 0.8, HALF * 0.8), randi(0, 3) * Math.PI / 2);
for (var ti = 0; ti < 160; ti++) {
  var tx = rand(-HALF * 0.95, HALF * 0.95), tz = rand(-HALF * 0.95, HALF * 0.95);
  var nearB = false;
  for (var ci = 0; ci < colliders.length; ci++) {
    var cc = colliders[ci];
    if (Math.abs(cc.x - tx) < 5 && Math.abs(cc.z - tz) < 5) { nearB = true; break; }
  }
  if (!nearB) addTree(tx, tz);
}
for (var ri = 0; ri < 50; ri++) addRock(rand(-HALF * 0.9, HALF * 0.9), rand(-HALF * 0.9, HALF * 0.9));

/* ---------- instanced grass tufts ---------- */
var tuftCanvas = document.createElement('canvas');
tuftCanvas.width = 64; tuftCanvas.height = 64;
var tuctx = tuftCanvas.getContext('2d');
for (var bl = 0; bl < 9; bl++) {
  var bx2 = 8 + bl * 6 + rand(-2, 2);
  var bg2 = 96 + Math.random() * 60;
  tuctx.strokeStyle = 'rgb(' + Math.floor(bg2 * 0.72) + ',' + Math.floor(bg2 * 0.95) + ',' + Math.floor(bg2 * 0.45) + ')';
  tuctx.lineWidth = 2.5;
  tuctx.beginPath();
  tuctx.moveTo(32 + rand(-6, 6), 64);
  tuctx.quadraticCurveTo(bx2 + rand(-8, 8), 34, bx2 + rand(-10, 10), 6 + Math.random() * 14);
  tuctx.stroke();
}
var tuftTex = new THREE.CanvasTexture(tuftCanvas);
tuftTex.encoding = THREE.sRGBEncoding;
function mergeCrossQuads(gw, gh) {
  var pA = new THREE.PlaneGeometry(gw, gh);
  var pB = pA.clone();
  pB.rotateY(Math.PI / 2);
  var pos = new Float32Array(pA.attributes.position.array.length + pB.attributes.position.array.length);
  pos.set(pA.attributes.position.array, 0);
  pos.set(pB.attributes.position.array, pA.attributes.position.array.length);
  var nor = new Float32Array(pA.attributes.normal.array.length + pB.attributes.normal.array.length);
  nor.set(pA.attributes.normal.array, 0);
  nor.set(pB.attributes.normal.array, pA.attributes.normal.array.length);
  var uv = new Float32Array(pA.attributes.uv.array.length + pB.attributes.uv.array.length);
  uv.set(pA.attributes.uv.array, 0);
  uv.set(pB.attributes.uv.array, pA.attributes.uv.array.length);
  var ia = pA.index.array, ib = pB.index.array;
  var idx = new Uint16Array(ia.length + ib.length);
  idx.set(ia, 0);
  for (var ii = 0; ii < ib.length; ii++) idx[ia.length + ii] = ib[ii] + pA.attributes.position.count;
  var g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  return g;
}
var tuftGeo = mergeCrossQuads(0.9, 0.5);
tuftGeo.translate(0, 0.25, 0);
var tuftMat = new THREE.MeshLambertMaterial({ color: 0x86914a, map: tuftTex, alphaTest: 0.35, side: THREE.DoubleSide });
var TUFT_COUNT = 420;
var tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, TUFT_COUNT);
var tuftM = new THREE.Matrix4(), tuftQ = new THREE.Quaternion(), tuftS = new THREE.Vector3(), tuftP = new THREE.Vector3(), tuftE = new THREE.Euler();
var tuftPlaced = 0, tuftGuard = 0;
while (tuftPlaced < TUFT_COUNT && tuftGuard < 4000) {
  tuftGuard++;
  var tgx = rand(-HALF * 0.95, HALF * 0.95), tgz = rand(-HALF * 0.95, HALF * 0.95);
  var tok = true;
  for (var tci = 0; tci < colliders.length; tci++) {
    var tcc = colliders[tci];
    if (Math.abs(tcc.x - tgx) < tcc.hx + 1.2 && Math.abs(tcc.z - tgz) < tcc.hz + 1.2) { tok = false; break; }
  }
  if (!tok) continue;
  tuftE.set(0, rand(0, Math.PI), 0);
  tuftQ.setFromEuler(tuftE);
  var tsc = rand(0.7, 1.5);
  tuftS.set(tsc, tsc * rand(0.8, 1.3), tsc);
  tuftP.set(tgx, 0, tgz);
  tuftM.compose(tuftP, tuftQ, tuftS);
  tufts.setMatrixAt(tuftPlaced, tuftM);
  tuftPlaced++;
}
tufts.count = tuftPlaced;
tufts.castShadow = false;
tufts.receiveShadow = true;
scene.add(tufts);

/* ---------- rural dressing: roads, dirt patches, bushes ---------- */
var roadMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: roadTex, normalMap: roadNormal, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.95 });
for (var rd = 0; rd < towns.length; rd++) {
  var rA = towns[rd], rB = towns[(rd + 1) % towns.length];
  var rLen = Math.hypot(rB.x - rA.x, rB.z - rA.z);
  var road = new THREE.Mesh(new THREE.BoxGeometry(6, 0.05, rLen), roadMat);
  road.position.set((rA.x + rB.x) / 2, 0.026, (rA.z + rB.z) / 2);
  road.rotation.y = Math.atan2(rB.x - rA.x, rB.z - rA.z);
  road.receiveShadow = true;
  scene.add(road);
  var rAng = Math.atan2(rB.x - rA.x, rB.z - rA.z);
  var perpX = Math.cos(rAng), perpZ = -Math.sin(rAng);
  var sideMat = new THREE.MeshStandardMaterial({ color: 0xb8b6ac, roughness: 0.95 });
  for (var sw = -1; sw <= 1; sw += 2) {
    var walk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, rLen), sideMat);
    walk.position.set((rA.x + rB.x) / 2 + perpX * 3.7 * sw, 0.07, (rA.z + rB.z) / 2 + perpZ * 3.7 * sw);
    walk.rotation.y = rAng;
    walk.receiveShadow = true;
    scene.add(walk);
  }
}
var dirtGeo = new THREE.CircleGeometry(1, 10);
var dirtColors = [0x8a6f4d, 0x9c7f56, 0x7d6543];
for (var dp = 0; dp < 90; dp++) {
  var dirt = new THREE.Mesh(dirtGeo, new THREE.MeshLambertMaterial({ color: dirtColors[randi(0, 2)] }));
  var dS = rand(2, 6);
  dirt.scale.set(dS, dS, dS);
  dirt.rotation.x = -Math.PI / 2;
  dirt.rotation.z = rand(0, Math.PI * 2);
  if (dp < 30) {
    var dtTown = towns[randi(0, towns.length - 1)];
    dirt.position.set(dtTown.x + rand(-30, 30), 0.015, dtTown.z + rand(-30, 30));
  } else {
    dirt.position.set(rand(-HALF * 0.9, HALF * 0.9), 0.015, rand(-HALF * 0.9, HALF * 0.9));
  }
  scene.add(dirt);
}
var bushGeo = new THREE.SphereGeometry(1, 7, 6);
for (var bu = 0; bu < 120; bu++) {
  var bush = new THREE.Mesh(bushGeo, new THREE.MeshLambertMaterial({ color: Math.random() < 0.5 ? 0x6b6b3a : 0x5d6b34 }));
  var bS = rand(0.5, 1.0);
  bush.scale.set(bS, bS * 0.65, bS);
  bush.position.set(rand(-HALF * 0.95, HALF * 0.95), bS * 0.4, rand(-HALF * 0.95, HALF * 0.95));
  bush.castShadow = true;
  scene.add(bush);
}

/* ---------- utility poles, crates, barrels, fences ---------- */
var poleGeo = new THREE.CylinderGeometry(0.09, 0.12, 7.5, 7);
var poleMat = new THREE.MeshLambertMaterial({ color: 0x5a4a38 });
var crossGeo = new THREE.BoxGeometry(1.6, 0.09, 0.09);
var poles = [];
for (var pi2 = 0; pi2 < 16; pi2++) {
  var px = -HALF * 0.8 + (pi2 % 8) * (HALF * 1.6 / 7);
  var pz = (pi2 < 8 ? -18 : 18) + rand(-6, 6);
  var pole = new THREE.Mesh(poleGeo, poleMat);
  pole.position.set(px, 3.75, pz);
  pole.castShadow = true;
  scene.add(pole);
  var cross = new THREE.Mesh(crossGeo, poleMat);
  cross.position.set(px, 6.9, pz);
  scene.add(cross);
  colliders.push({ x: px, z: pz, hx: 0.3, hz: 0.3 });
  poles.push({ x: px, z: pz, y: 6.9 });
}
var wireGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 4);
wireGeo.rotateX(Math.PI / 2);
var wireMat = new THREE.MeshBasicMaterial({ color: 0x2a2a2a });
for (var wl = 0; wl < 2; wl++) {
  for (var wi2 = 0; wi2 < poles.length - 1; wi2++) {
    var a = poles[wi2], b = poles[wi2 + 1];
    var segLen = Math.hypot(b.x - a.x, b.z - a.z);
    if (segLen > 80) continue;
    for (var wo = 0; wo < 2; wo++) {
      var off = wo === 0 ? -0.5 : 0.5;
      var wire = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, segLen, 4), wireMat);
      wire.geometry.rotateX(Math.PI / 2);
      var mid = new THREE.Vector3((a.x + b.x) / 2 + off * 0.0, (a.y + b.y) / 2 - 0.25 - wl * 0.3, (a.z + b.z) / 2 + off);
      wire.position.copy(mid);
      var target = new THREE.Vector3(b.x + off * 0.0, b.y - 0.25 - wl * 0.3, b.z + off);
      wire.lookAt(target);
      scene.add(wire);
    }
  }
}
var crateColors = [0x8a6a42, 0x7a5c38, 0x9a7a4e];
for (var cr = 0; cr < 34; cr++) {
  var ct = towns[randi(0, towns.length - 1)];
  var crx = ct.x + rand(-28, 28), crz = ct.z + rand(-28, 28);
  var cs = rand(0.7, 1.2);
  var crate = new THREE.Mesh(new THREE.BoxGeometry(cs, cs, cs),
    crateRealMats[randi(0, crateRealMats.length - 1)]);
  crate.position.set(crx, cs / 2, crz);
  crate.rotation.y = rand(0, Math.PI);
  crate.castShadow = crate.receiveShadow = true;
  scene.add(crate);
  if (Math.random() < 0.4) {
    var crate2 = crate.clone();
    crate2.position.y = cs * 1.5;
    crate2.rotation.y = rand(0, Math.PI);
    crate2.scale.setScalar(0.8);
    scene.add(crate2);
  }
  colliders.push({ x: crx, z: crz, hx: cs / 2 + 0.2, hz: cs / 2 + 0.2, h: 1.15 });
}
var barrelColors = [0x8a3a2e, 0x3e6b52, 0x6b6b70];
for (var ba = 0; ba < 22; ba++) {
  var bt = towns[randi(0, towns.length - 1)];
  var bx = bt.x + rand(-30, 30), bz = bt.z + rand(-30, 30);
  var bh2 = rand(0.9, 1.15);
  var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, bh2, 10),
    new THREE.MeshStandardMaterial({ color: barrelColors[randi(0, barrelColors.length - 1)], roughness: 0.55, metalness: 0.35 }));
  barrel.position.set(bx, bh2 / 2, bz);
  barrel.castShadow = true;
  scene.add(barrel);
  var rib = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.335, 0.06, 10),
    new THREE.MeshLambertMaterial({ color: 0x2e2e30 }));
  rib.position.set(bx, bh2 * 0.7, bz);
  scene.add(rib);
  var rib2 = rib.clone();
  rib2.position.y = bh2 * 0.3;
  scene.add(rib2);
  colliders.push({ x: bx, z: bz, hx: 0.5, hz: 0.5, h: 0.95 });
}
var fenceMat = new THREE.MeshLambertMaterial({ color: 0x7a6a52 });
for (var fn = 0; fn < 10; fn++) {
  var ft = towns[randi(0, towns.length - 1)];
  var fx = ft.x + rand(-34, 34), fz = ft.z + rand(-34, 34);
  var fang = rand(0, Math.PI);
  var fLen = randi(4, 8);
  for (var fp = 0; fp < fLen; fp++) {
    var postX = fx + Math.cos(fang) * fp * 1.6;
    var postZ = fz + Math.sin(fang) * fp * 1.6;
    if (Math.abs(postX) > HALF - 4 || Math.abs(postZ) > HALF - 4) break;
    var broken = Math.random() < 0.2;
    var post = new THREE.Mesh(new THREE.BoxGeometry(0.12, broken ? 0.6 : 1.3, 0.12), fenceMat);
    post.position.set(postX, broken ? 0.3 : 0.65, postZ);
    post.rotation.z = broken ? rand(-0.3, 0.3) : 0;
    post.castShadow = true;
    scene.add(post);
    if (!broken && fp < fLen - 1) {
      var rail = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.05), fenceMat);
      rail.position.set(postX + Math.cos(fang) * 0.8, 0.55 + rand(0, 0.45), postZ + Math.sin(fang) * 0.8);
      rail.rotation.y = -fang;
      scene.add(rail);
    }
  }
}

/* ---------- old rusted vehicles (drivable) ---------- */
var vehicles = [];
var RUST_COLORS = [0x8a5a3a, 0x6e4a30, 0x9a4f3d, 0x7d6a48, 0x8a7040, 0x5e4630];
function makeNumberPlateTex() {
  var c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  var x = c.getContext('2d');
  x.fillStyle = '#c9b98a';
  x.fillRect(0, 0, 128, 64);
  x.fillStyle = '#3a3226';
  x.font = 'bold 44px monospace';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillText('000', 64, 36);
  x.strokeStyle = 'rgba(60,50,36,0.6)';
  x.lineWidth = 4;
  x.strokeRect(3, 3, 122, 58);
  var t = new THREE.CanvasTexture(c);
  return t;
}
var plateTex = makeNumberPlateTex();
var plateMat = new THREE.MeshLambertMaterial({ color: 0xffffff, map: plateTex });
function makeVehicleMesh(color, isTruck) {
  var g = new THREE.Group();
  var bodyMat = new THREE.MeshStandardMaterial({ color: color, roughness: 0.42, metalness: 0.5 });
  var body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.75, 4.2), bodyMat);
  body.position.y = 0.85; body.castShadow = true; g.add(body);
  var hood = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.25, 1.2), bodyMat);
  hood.position.set(0, 1.32, 1.4); g.add(hood);
  var cabin = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 1.7),
    new THREE.MeshLambertMaterial({ color: 0x3a3f45 }));
  cabin.position.set(0, 1.5, -0.3); cabin.castShadow = true; g.add(cabin);
  var windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.5),
    new THREE.MeshLambertMaterial({ color: 0x2b3540 }));
  windshield.position.set(0, 1.5, 0.56); windshield.rotation.x = -0.25; g.add(windshield);
  if (isTruck) {
    var cab = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.15, 1.5), bodyMat);
    cab.position.set(0, 1.55, 1.35); cab.castShadow = true; g.add(cab);
    var cabWin = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.55),
      new THREE.MeshLambertMaterial({ color: 0x2b3540 }));
    cabWin.position.set(0, 1.85, 2.11); g.add(cabWin);
    var bedFloor = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.2, 3.0),
      new THREE.MeshLambertMaterial({ color: 0x4a3a28 }));
    bedFloor.position.set(0, 1.05, -0.75); g.add(bedFloor);
    var bedSideL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.6, 3.0), bodyMat);
    bedSideL.position.set(-1.0, 1.45, -0.75); bedSideL.castShadow = true; g.add(bedSideL);
    var bedSideR = bedSideL.clone();
    bedSideR.position.x = 1.0;
    g.add(bedSideR);
    var bedBack = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.6, 0.12), bodyMat);
    bedBack.position.set(0, 1.45, -2.22); g.add(bedBack);
    var plateL = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.65), plateMat);
    plateL.position.set(-1.07, 1.45, -0.75);
    plateL.rotation.y = -Math.PI / 2;
    g.add(plateL);
    var plateR = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.65), plateMat);
    plateR.position.set(1.07, 1.45, -0.75);
    plateR.rotation.y = Math.PI / 2;
    g.add(plateR);
  }
  for (var r = 0; r < 3; r++) {
    var rust = new THREE.Mesh(new THREE.BoxGeometry(rand(0.3, 0.6), rand(0.2, 0.4), rand(0.3, 0.6)),
      new THREE.MeshLambertMaterial({ color: 0x5e3a26 }));
    rust.position.set(rand(-0.9, 0.9), rand(0.6, 1.2), rand(-1.9, 1.9));
    g.add(rust);
  }
  var wheels = [];
  var wheelGeo = new THREE.CylinderGeometry(isTruck ? 0.52 : 0.42, isTruck ? 0.52 : 0.42, 0.32, 10);
  var wheelMat = new THREE.MeshLambertMaterial({ color: 0x1a1c1f });
  var wpos = isTruck
    ? [[-1.0, 1.6], [1.0, 1.6], [-1.0, -1.7], [1.0, -1.7]]
    : [[-1.0, 1.45], [1.0, 1.45], [-1.0, -1.45], [1.0, -1.45]];
  for (var w = 0; w < 4; w++) {
    var pivot = new THREE.Group();
    pivot.position.set(wpos[w][0], 0.42, wpos[w][1]);
    var wm = new THREE.Mesh(wheelGeo, wheelMat);
    wm.rotation.z = Math.PI / 2;
    wm.castShadow = true;
    pivot.add(wm);
    g.add(pivot);
    wheels.push(pivot);
  }
  g.userData.wheels = wheels;
  return g;
}
function spawnVehicle(x, z, rotY, isTruck) {
  var jeep = isTruck === 'jeep';
  var mesh = jeep ? makeJeepMesh() : null;
  if (!mesh) mesh = makeVehicleMesh(RUST_COLORS[randi(0, RUST_COLORS.length - 1)], isTruck);
  mesh.position.set(x, 0, z);
  mesh.rotation.y = rotY;
  scene.add(mesh);
  var v = { x: x, z: z, sx: x, sz: z, yaw: rotY, sy: rotY, speed: 0, occupied: false, mesh: mesh, jeep: jeep };
  vehicles.push(v);
  colliders.push({ x: x, z: z, hx: jeep ? 1.2 : 1.4, hz: jeep ? 1.6 : 2.4, v: v });
}
for (var vs = 0; vs < 12; vs++) {
  var tV = towns[randi(0, towns.length - 1)];
  var vx = 0, vz = 0, tries = 0, blocked = true;
  while (tries < 30 && blocked) {
    vx = tV.x + rand(-36, 36); vz = tV.z + rand(-36, 36);
    tries++;
    blocked = false;
    for (var vc = 0; vc < colliders.length; vc++) {
      var ccv = colliders[vc];
      if (Math.abs(ccv.x - vx) < ccv.hx + 4.5 && Math.abs(ccv.z - vz) < ccv.hz + 4.5) { blocked = true; break; }
    }
  }
  spawnVehicle(vx, vz, rand(0, Math.PI * 2), vs % 4 === 1 ? 'jeep' : vs % 3 === 0);
}

function nearVehicle(r) {
  var best = null, bd = r;
  for (var i = 0; i < vehicles.length; i++) {
    var v = vehicles[i];
    if (v.occupied) continue;
    var d = dist2d(player.x, player.z, v.x, v.z);
    if (d < bd) { bd = d; best = v; }
  }
  return best;
}
function enterVehicle(v) {
  player.inVehicle = v;
  v.occupied = true;
  player.mesh.visible = false;
  player.reloading = 0;
  engineStart();
}
function exitVehicle() {
  var v = player.inVehicle;
  if (!v) return;
  v.occupied = false; v.speed = 0;
  player.inVehicle = null;
  player.x = v.x + Math.cos(v.yaw) * 2.3;
  player.z = v.z - Math.sin(v.yaw) * 2.3;
  resolveCollision(player);
  player.mesh.visible = true;
  engineStop();
}
function driveVehicle(v, dt) {
  var acc = 0;
  if (keys.KeyW || keys.ArrowUp) acc = 11;
  else if (keys.KeyS || keys.ArrowDown) acc = -7;
  if (touchState.moveY < -0.3) acc = 11 * Math.min(1, -touchState.moveY);
  else if (touchState.moveY > 0.3) acc = -7 * Math.min(1, touchState.moveY);
  v.speed += acc * dt;
  v.speed *= (1 - 1.1 * dt);
  v.speed = clamp(v.speed, -8, 16);

  var steer = 0;
  if (keys.KeyA || keys.ArrowLeft) steer = 1;
  if (keys.KeyD || keys.ArrowRight) steer = -1;
  if (Math.abs(touchState.moveX) > 0.25) steer = -touchState.moveX;
  v.yaw += steer * 1.9 * dt * clamp(Math.abs(v.speed) / 6, 0, 1) * (v.speed < 0 ? -1 : 1);

  v.x += Math.sin(v.yaw) * v.speed * dt;
  v.z += Math.cos(v.yaw) * v.speed * dt;

  for (var ci = 0; ci < colliders.length; ci++) {
    var c = colliders[ci];
    if (c.v === v) continue;
    var dx = v.x - c.x, dz = v.z - c.z;
    if (Math.abs(dx) < c.hx + 1.4 && Math.abs(dz) < c.hz + 1.4) {
      var px = c.hx + 1.4 - Math.abs(dx), pz = c.hz + 1.4 - Math.abs(dz);
      if (px < pz) v.x = c.x + (dx >= 0 ? 1 : -1) * (c.hx + 1.4);
      else v.z = c.z + (dz >= 0 ? 1 : -1) * (c.hz + 1.4);
      v.speed *= -0.25;
    }
  }
  v.x = clamp(v.x, -HALF + 2, HALF - 2);
  v.z = clamp(v.z, -HALF + 2, HALF - 2);

  v.mesh.position.set(v.x, 0, v.z);
  v.mesh.rotation.y = v.yaw;
  var wheels = v.mesh.userData.wheels;
  for (var wi = 0; wi < wheels.length; wi++) wheels[wi].rotation.x += (v.speed * dt) / 0.42;
  engineUpdate(v.speed / 16);

  player.x = v.x; player.z = v.z;

  if (Math.abs(v.speed) > 5) {
    for (var bi = 0; bi < bots.length; bi++) {
      var b = bots[bi];
      if (b.alive && dist2d(b.x, b.z, v.x, v.z) < 1.8) killEntity(b, player);
    }
  }
}
function interactAction() {
  if (matchState !== 'running' || !player.alive) return;
  if (player.y > 0.5) return;
  if (player.knocked) return;
  if (player.inVehicle) { exitVehicle(); return; }
  if (!NET.mp) {
    var v = nearVehicle(3.2);
    if (v) { enterVehicle(v); return; }
    if (tryOpenAirdrop()) return;
  }
  if (NET.mp) {
    for (var ri = 0; ri < remotes.length; ri++) {
      var rk = remotes[ri];
      if (rk.alive && rk.knocked && dist2d(player.x, player.z, rk.x, rk.z) < 2.5) {
        NET.send({ t: 'revive', to: rk.netId });
        addFeed('🩹 ' + rk.name + '-কে তুলে দিচ্ছেন...');
        return;
      }
    }
  }
  tryPickup();
}

/* ---------- weapons ---------- */
var WEAPONS = {
  pistol:  { name: 'পিস্তল', dmg: 18, rpm: 300, mag: 12, reload: 1.4, spread: 0.018, range: 70, auto: false, ammoType: 'light', recoil: 0.011, sndF: 1900, sndD: 0.09 },
  smg:     { name: 'এসএমজি', dmg: 13, rpm: 780, mag: 30, reload: 2.0, spread: 0.035, range: 60, auto: true, ammoType: 'light', recoil: 0.010, sndF: 1700, sndD: 0.08 },
  rifle:   { name: 'অ্যাসল্ট রাইফেল', dmg: 26, rpm: 540, mag: 30, reload: 2.3, spread: 0.022, range: 140, auto: true, ammoType: 'heavy', recoil: 0.017, sndF: 1300, sndD: 0.13 },
  shotgun: { name: 'শটগান', dmg: 11, rpm: 70, mag: 6, reload: 2.6, spread: 0.09, range: 26, auto: false, pellets: 7, ammoType: 'shell', recoil: 0.045, sndF: 600, sndD: 0.22 },
  sniper:  { name: 'স্নাইপার', dmg: 78, rpm: 40, mag: 5, reload: 3.0, spread: 0.004, range: 300, auto: false, ammoType: 'heavy', recoil: 0.055, sndF: 750, sndD: 0.30 },
  lmg:     { name: 'M240B \u09ae\u09c7\u09b6\u09bf\u09a8\u0997\u09be\u09a8', dmg: 24, rpm: 640, mag: 75, reload: 4.6, spread: 0.05, range: 130, auto: true, ammoType: 'heavy', recoil: 0.032, sndF: 850, sndD: 0.22 }
};
var AMMO_CAP = { light: 240, heavy: 180, shell: 40 };
var GRENADE = { dmg: 95, radius: 8.5, fuse: 2.6, speed: 17, maxCount: 3 };

/* ---------- audio (synthesized, original) ---------- */
var AC = null;
function audio() {
  if (!AC) {
    AC = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = AC.createGain();
    masterGain.gain.value = settings.vol;
    masterGain.connect(AC.destination);
  }
  if (AC.state === 'suspended') AC.resume();
  return AC;
}
function noiseBuf(ac, dur, decay) {
  var buf = ac.createBuffer(1, Math.max(1, Math.floor(ac.sampleRate * dur)), ac.sampleRate);
  var d = buf.getChannelData(0);
  for (var i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, decay);
  return buf;
}
function playShot(type, vol) {
  try {
    var ac = audio();
    var w = WEAPONS[type];
    var v = (vol === undefined ? 1 : vol) * (type === 'sniper' ? 0.5 : 0.32);
    if (v <= 0.01) return;
    var f0 = w && w.sndF ? w.sndF : 1500;
    var d0 = w && w.sndD ? w.sndD : 0.12;
    var src = ac.createBufferSource();
    src.buffer = noiseBuf(ac, d0, 2.2);
    var f = ac.createBiquadFilter(); f.type = 'lowpass';
    f.frequency.value = f0;
    var g = ac.createGain(); g.gain.value = v;
    src.connect(f); f.connect(g); g.connect(masterGain);
    src.start();
    var o = ac.createOscillator(), og = ac.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(type === 'sniper' ? 110 : 160, ac.currentTime);
    o.frequency.exponentialRampToValueAtTime(40, ac.currentTime + 0.09);
    og.gain.setValueAtTime(v * 0.8, ac.currentTime);
    og.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.1);
    o.connect(og); og.connect(masterGain);
    o.start(); o.stop(ac.currentTime + 0.11);
    if (v > 0.28) {
      var dl = ac.createDelay();
      dl.delayTime.value = v > 0.7 ? (type === 'sniper' ? 0.32 : 0.2) : 0.45;
      var fb = ac.createGain(); fb.gain.value = 0.34;
      var lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 850;
      g.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(masterGain);
    }
  } catch (e) {}
}
function playHit() {
  try {
    var ac = audio(), o = ac.createOscillator(), g = ac.createGain();
    o.type = 'square'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.12, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.07);
    o.connect(g); g.connect(masterGain);
    o.start(); o.stop(ac.currentTime + 0.08);
  } catch (e) {}
}
function playFootstep() {
  try {
    var ac = audio();
    var src = ac.createBufferSource();
    src.buffer = noiseBuf(ac, 0.07, 4);
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 380;
    var g = ac.createGain(); g.gain.value = 0.14;
    src.connect(f); f.connect(g); g.connect(masterGain);
    src.start();
  } catch (e) {}
}
function playPickup() {
  try {
    var ac = audio(), o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(520, ac.currentTime);
    o.frequency.setValueAtTime(780, ac.currentTime + 0.07);
    g.gain.setValueAtTime(0.14, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.16);
    o.connect(g); g.connect(masterGain);
    o.start(); o.stop(ac.currentTime + 0.17);
  } catch (e) {}
}
function playReload() {
  try {
    var ac = audio();
    for (var i = 0; i < 2; i++) {
      var src = ac.createBufferSource();
      src.buffer = noiseBuf(ac, 0.04, 5);
      var f = ac.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1200;
      var g = ac.createGain(); g.gain.value = 0.18;
      src.connect(f); f.connect(g); g.connect(masterGain);
      src.start(ac.currentTime + i * 0.14);
    }
  } catch (e) {}
}
function playHurt() {
  try {
    var ac = audio(), o = ac.createOscillator(), g = ac.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(180, ac.currentTime);
    o.frequency.exponentialRampToValueAtTime(60, ac.currentTime + 0.18);
    g.gain.setValueAtTime(0.2, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.2);
    o.connect(g); g.connect(masterGain);
    o.start(); o.stop(ac.currentTime + 0.21);
  } catch (e) {}
}
function playSiren() {
  try {
    var ac = audio();
    for (var i = 0; i < 2; i++) {
      var o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine';
      var t0 = ac.currentTime + i * 0.45;
      o.frequency.setValueAtTime(520, t0);
      o.frequency.linearRampToValueAtTime(760, t0 + 0.2);
      o.frequency.linearRampToValueAtTime(520, t0 + 0.4);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.16, t0 + 0.05);
      g.gain.linearRampToValueAtTime(0.0001, t0 + 0.42);
      o.connect(g); g.connect(masterGain);
      o.start(t0); o.stop(t0 + 0.43);
    }
  } catch (e) {}
}
var engineNodes = null;
function engineStart() {
  try {
    if (engineNodes) return;
    var ac = audio();
    var o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 50;
    var f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320;
    var g = ac.createGain(); g.gain.value = 0.0;
    o.connect(f); f.connect(g); g.connect(masterGain);
    o.start();
    g.gain.linearRampToValueAtTime(0.16, ac.currentTime + 0.25);
    engineNodes = { o: o, f: f, g: g };
  } catch (e) {}
}
function engineUpdate(speedNorm) {
  try {
    if (!engineNodes) return;
    var n = clamp(Math.abs(speedNorm), 0, 1);
    engineNodes.o.frequency.value = 46 + n * 84;
    engineNodes.f.frequency.value = 260 + n * 520;
    engineNodes.g.gain.value = 0.09 + n * 0.1;
  } catch (e) {}
}
function engineStop() {
  try {
    if (!engineNodes) return;
    var en = engineNodes; engineNodes = null;
    en.g.gain.linearRampToValueAtTime(0.0001, AC.currentTime + 0.2);
    en.o.stop(AC.currentTime + 0.25);
  } catch (e) {}
}

/* ---------- entities ---------- */
function makeNormalMap(srcTex, strength) {
  var c = srcTex.sourceCanvas;
  var w = c.width, h = c.height;
  var img = c.getContext('2d').getImageData(0, 0, w, h).data;
  var out = document.createElement('canvas');
  out.width = w; out.height = h;
  var octx = out.getContext('2d');
  var oimg = octx.createImageData(w, h);
  var get = function (x, y) {
    x = (x + w) % w; y = (y + h) % h;
    return img[(y * w + x) * 4] / 255;
  };
  for (var y = 0; y < h; y++) {
    for (var x = 0; x < w; x++) {
      var dx = (get(x - 1, y) - get(x + 1, y)) * strength;
      var dy = (get(x, y - 1) - get(x, y + 1)) * strength;
      var len = Math.sqrt(dx * dx + dy * dy + 1);
      var i = (y * w + x) * 4;
      oimg.data[i] = ((dx / len) * 0.5 + 0.5) * 255;
      oimg.data[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      oimg.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      oimg.data[i + 3] = 255;
    }
  }
  octx.putImageData(oimg, 0, 0);
  var t = new THREE.CanvasTexture(out);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(srcTex.repeat.x, srcTex.repeat.y);
  return t;
}

var SKIN_TONES = [0xf1c7a5, 0xe0b48d, 0xd9b38c, 0xc79463, 0xa8734b, 0x8a5a3b, 0x6e452c];
var SHIRT_TONES = [0x4a5d3a, 0x5c6b4a, 0x6b705c, 0x7a5c44, 0x8b6f47, 0x3f4b3a, 0x74504a, 0x3f4b54, 0x4f4a3a, 0x2e4a4f];
var PANTS_TONES = [0x39424e, 0x4a4a3f, 0x2f3a2f, 0x33383d, 0x54462f, 0x2b2f36];
var HELMET_TONES = [0x3a4148, 0x2f3a2f, 0x4a4438, 0x33383d];

function makeCamoTex(base, cols) {
  var c = document.createElement('canvas');
  c.width = c.height = 128;
  var x = c.getContext('2d');
  x.fillStyle = base;
  x.fillRect(0, 0, 128, 128);
  for (var i = 0; i < 80; i++) {
    x.fillStyle = cols[randi(0, cols.length - 1)];
    x.beginPath();
    var bx = Math.random() * 128, by = Math.random() * 128, r = 4 + Math.random() * 15;
    for (var a = 0; a < 8; a++) {
      var ang = (a / 8) * Math.PI * 2;
      var rr = r * (0.55 + Math.random() * 0.65);
      if (a === 0) x.moveTo(bx + Math.cos(ang) * rr, by + Math.sin(ang) * rr);
      else x.lineTo(bx + Math.cos(ang) * rr, by + Math.sin(ang) * rr);
    }
    x.closePath();
    x.fill();
  }
  for (var nz = 0; nz < 900; nz++) {
    x.fillStyle = 'rgba(0,0,0,' + (Math.random() * 0.08) + ')';
    x.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
  }
  var t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
var camoTex = makeCamoTex('#5d6b4a', ['#3e4a32', '#6e6a4a', '#2f352a', '#7a7458', '#4a4436']);
var camoTexDesert = makeCamoTex('#8b7d5a', ['#6e5f3e', '#9c8f68', '#5c5138', '#a89a72', '#4a4028']);
var camoTexDark = makeCamoTex('#3a4038', ['#2a2f2a', '#4a5248', '#1f241f', '#555d50']);

function makeJeepMesh() {
  var g = new THREE.Group();
  if (!jeepTpl) return null;
  try {
    var wrap = new THREE.Group();
    wrap.rotation.y = Math.PI / 2;
    var inner = new THREE.Group();
    inner.rotation.x = -Math.PI / 2;
    var jm = jeepTpl.clone(true);
    jm.scale.set(1.15, 1.15, 1.15);
    jm.traverse(function (o) { if (o.isMesh) { o.castShadow = true; if (o.material) o.material = o.material.clone(); } });
    inner.add(jm);
    wrap.add(inner);
    g.add(wrap);
    var wheelGeoJ = new THREE.CylinderGeometry(0.42, 0.42, 0.32, 10);
    var wheelMatJ = new THREE.MeshLambertMaterial({ color: 0x1a1c1f });
    var wheelsJ = [];
    var wposJ = [[-1.05, 1.3], [1.05, 1.3], [-1.05, -1.3], [1.05, -1.3]];
    for (var wj = 0; wj < 4; wj++) {
      var pivotJ = new THREE.Group();
      pivotJ.position.set(wposJ[wj][0], 0.42, wposJ[wj][1]);
      var wmJ = new THREE.Mesh(wheelGeoJ, wheelMatJ);
      wmJ.rotation.z = Math.PI / 2;
      wmJ.castShadow = true;
      pivotJ.add(wmJ);
      g.add(pivotJ);
      wheelsJ.push(pivotJ);
    }
    g.userData.wheels = wheelsJ;
    return g;
  } catch (eJeep) { return null; }
}

function spawnModelHouse(spot) {
  try {
    var wrapH = new THREE.Group();
    wrapH.rotation.y = spot.rot;
    var innerH = new THREE.Group();
    innerH.rotation.x = -Math.PI / 2;
    var hm = houseTpl.clone(true);
    hm.traverse(function (o) { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material) o.material = o.material.clone(); } });
    innerH.add(hm);
    wrapH.add(innerH);
    wrapH.position.set(spot.x, 0, spot.z);
    scene.add(wrapH);
  } catch (eHo2) {}
}

function addModelHouse(cx, cz, rot) {
  var spot = { x: cx, z: cz, rot: rot };
  houseSpots.push(spot);
  colliders.push({ x: cx, z: cz, hx: 3.3, hz: 3.3 });
  if (houseTpl) spawnModelHouse(spot);
}

function buildGun() {
  var gun = new THREE.Group();
  if (qbzTpl) {
    try {
      var gq2 = qbzTpl.clone(true);
      gq2.traverse(function (o) { if (o.isMesh) { o.castShadow = true; if (o.material) { o.material = o.material.clone(); o.material.vertexColors = true; o.material.roughness = 0.55; o.material.metalness = 0.45; } } });
      gun.add(gq2);
      return gun;
    } catch (eQ2) {}
  }
  if (rifleTpl) {
    try {
      var gm2 = rifleTpl.clone(true);
      gm2.rotation.y = Math.PI / 2;
      gm2.scale.set(0.34, 0.34, 0.34);
      gm2.traverse(function (o) {
        if (o.isMesh) { o.castShadow = true; if (o.material) { o.material = o.material.clone(); o.material.roughness = 0.45; o.material.metalness = 0.55; } }
      });
      gun.add(gm2);
      return gun;
    } catch (eGunTpl) {}
  }
  var gunMat = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.45, metalness: 0.55 });
  var furnMat = new THREE.MeshStandardMaterial({ color: 0x4a4436, roughness: 0.8 });
  var receiver = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.13, 0.62), gunMat);
  gun.add(receiver);
  var handguard = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.09, 0.42), furnMat);
  handguard.position.set(0, 0.015, 0.5); gun.add(handguard);
  var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.34, 6), gunMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.02, 0.85); gun.add(barrel);
  var muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.08, 6), gunMat);
  muzzle.rotation.x = Math.PI / 2;
  muzzle.position.set(0, 0.02, 1.0); gun.add(muzzle);
  var stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.3), furnMat);
  stock.position.set(0, -0.02, -0.42); gun.add(stock);
  var cheek = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.2), gunMat);
  cheek.position.set(0, 0.05, -0.44); gun.add(cheek);
  var magBack = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.13, 0.09), gunMat);
  magBack.position.set(0, -0.17, 0.1); magBack.rotation.x = 0.12; gun.add(magBack);
  var magFront = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.08), gunMat);
  magFront.position.set(0, -0.27, 0.16); magFront.rotation.x = 0.55; gun.add(magFront);
  var grip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.07),
    new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.8 }));
  grip.position.set(0, -0.13, -0.18); grip.rotation.x = -0.3; gun.add(grip);
  var rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.55), gunMat);
  rail.position.set(0, 0.075, 0.25); gun.add(rail);
  var sight = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.1), gunMat);
  sight.position.set(0, 0.11, 0.12); gun.add(sight);
  var dotMat = new THREE.MeshBasicMaterial({ color: 0xd23c3c });
  var redDot = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), dotMat);
  redDot.position.set(0, 0.125, 0.12); gun.add(redDot);
  return gun;
}

function makeHumanCharacter(color) {
  var g = new THREE.Group();
  var src = humanTpl.clone(true);
  var shirtTone = new THREE.Color(color);
  var pantsTone = new THREE.Color(PANTS_TONES[randi(0, PANTS_TONES.length - 1)]);
  var skinTone = new THREE.Color(SKIN_TONES[randi(0, SKIN_TONES.length - 1)]);
  var hairTones = [0x1d1712, 0x2e2418, 0x3a2c1c, 0x14100c];
  var hairTone = new THREE.Color(hairTones[randi(0, hairTones.length - 1)]);
  src.traverse(function (o) {
    if (!o.isMesh || !o.material) return;
    o.castShadow = true;
    var mats = Array.isArray(o.material) ? o.material : [o.material];
    for (var mi = 0; mi < mats.length; mi++) {
      var m = mats[mi];
      if (!m) continue;
      if (m.name === 'shirt') { var c1 = m.clone(); c1.color.copy(shirtTone); mats[mi] = c1; }
      else if (m.name === 'pants') { var c2 = m.clone(); c2.color.copy(pantsTone); mats[mi] = c2; }
      else if (m.name === 'skin') { var c3 = m.clone(); c3.color.copy(skinTone); mats[mi] = c3; }
      else if (m.name === 'hair') { var c4 = m.clone(); c4.color.copy(hairTone); mats[mi] = c4; }
      else { mats[mi] = m.clone(); }
    }
    o.material = Array.isArray(o.material) ? mats : mats[0];
  });
  g.add(src);
  var u = { lKnee: null, rKnee: null, human: true };
  for (var ci = 0; ci < src.children.length; ci++) {
    var ch = src.children[ci];
    if (ch.name === 'legL') u.lLeg = ch;
    else if (ch.name === 'legR') u.rLeg = ch;
    else if (ch.name === 'armL') u.lArm = ch;
    else if (ch.name === 'armR') u.rArm = ch;
    else if (ch.name === 'body') { u.body = ch; ch.userData.baseY = ch.position.y; }
  }
  if (!u.lLeg || !u.rLeg || !u.body) throw new Error('rig incomplete');
  var gunHolderH = new THREE.Group();
  gunHolderH.position.set(0.26, 1.24, 0.38);
  gunHolderH.rotation.y = -0.12;
  gunHolderH.add(buildGun());
  g.add(gunHolderH);
  u.gunHolder = gunHolderH;
  u.gunKind = 'rifle';
  g.userData = u;
  return g;
}

function buildM240() {
  var gun = new THREE.Group();
  if (!m240Tpl) return buildGun();
  try {
    var mm2 = m240Tpl.clone(true);
    mm2.rotation.x = Math.PI / 2;
    mm2.scale.set(0.14, 0.14, 0.14);
    mm2.traverse(function (o) { if (o.isMesh) { o.castShadow = true; if (o.material) o.material = o.material.clone(); } });
    gun.add(mm2);
    return gun;
  } catch (eM240) { return buildGun(); }
}

function updateGunVisual(ent) {
  if (!ent || !ent.mesh || !ent.mesh.userData || !ent.mesh.userData.gunHolder) return;
  var u2 = ent.mesh.userData;
  var wk2 = ent.isPlayer ? (player.weapons[player.slot] || 'rifle') : (ent.weapon || 'rifle');
  var want = (wk2 === 'lmg' && m240Tpl) ? 'm240' : 'rifle';
  if (u2.gunKind === want) return;
  u2.gunKind = want;
  var h2 = u2.gunHolder;
  while (h2.children.length) h2.remove(h2.children[0]);
  h2.add(want === 'm240' ? buildM240() : buildGun());
}

function makeCharacterMesh(color) {
  if (humanTpl) {
    try { return makeHumanCharacter(color); } catch (eHum3) {}
  }
  var g = new THREE.Group();
  var skin = SKIN_TONES[randi(0, SKIN_TONES.length - 1)];
  var camoPick = Math.random() < 0.5 ? camoTex : (Math.random() < 0.5 ? camoTexDesert : camoTexDark);
  var pantsMat = new THREE.MeshStandardMaterial({ color: PANTS_TONES[randi(0, PANTS_TONES.length - 1)], map: camoPick, roughness: 0.92 });
  var shirtMat = new THREE.MeshStandardMaterial({ color: color, map: camoPick, roughness: 0.9 });
  var gearMat = new THREE.MeshStandardMaterial({ color: 0x272b31, roughness: 0.7, metalness: 0.1 });
  var skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.65 });
  var bootMat = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.85 });

  function leg(x) {
    var pivot = new THREE.Group();
    pivot.position.set(x, 0.9, 0);
    var m = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.105, 0.46, 8), pantsMat);
    m.position.y = -0.23; m.castShadow = true; pivot.add(m);
    var hip = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 7), pantsMat);
    pivot.add(hip);
    var kneePivot = new THREE.Group();
    kneePivot.position.y = -0.46;
    var knee = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 7), pantsMat);
    kneePivot.add(knee);
    var shin = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.08, 0.34, 8), pantsMat);
    shin.position.y = -0.17; shin.castShadow = true; kneePivot.add(shin);
    var boot = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.34), bootMat);
    boot.position.set(0, -0.36, 0.06); kneePivot.add(boot);
    var bootTop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.32),
      new THREE.MeshStandardMaterial({ color: 0x22262c, roughness: 0.85 }));
    bootTop.position.set(0, -0.27, 0.02); kneePivot.add(bootTop);
    var kneePad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.06), gearMat);
    kneePad.position.set(0, 0.02, 0.1); kneePivot.add(kneePad);
    pivot.add(kneePivot);
    pivot.userData.knee = kneePivot;
    g.add(pivot);
    return pivot;
  }
  var lLeg = leg(-0.17), rLeg = leg(0.17);
  var lKnee = lLeg.userData.knee, rKnee = rLeg.userData.knee;

  var torso = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.3), shirtMat);
  torso.position.y = 1.26; torso.castShadow = true; g.add(torso);
  var vest = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.4, 0.34), gearMat);
  vest.position.y = 1.3; vest.castShadow = true; g.add(vest);
  var pouchMat = new THREE.MeshLambertMaterial({ color: 0x2f343b });
  for (var pp = 0; pp < 3; pp++) {
    var pouch = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.14, 0.08), pouchMat);
    pouch.position.set(-0.15 + pp * 0.15, 1.14, 0.19);
    g.add(pouch);
  }
  var pack = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.5, 0.18),
    new THREE.MeshLambertMaterial({ color: randi(0, 1) ? 0x4f4433 : 0x3a4034 }));
  pack.position.set(0, 1.32, -0.25); pack.castShadow = true; g.add(pack);
  var packFlap = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.06),
    new THREE.MeshLambertMaterial({ color: 0x2e2a22 }));
  packFlap.position.set(0, 1.5, -0.33); g.add(packFlap);

  function arm(x) {
    var pivot = new THREE.Group();
    pivot.position.set(x, 1.52, 0);
    var m = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.62, 8), shirtMat);
    m.position.y = -0.31; m.castShadow = true; pivot.add(m);
    var shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 7), gearMat);
    shoulder.position.y = -0.04; pivot.add(shoulder);
    var elbow = new THREE.Mesh(new THREE.SphereGeometry(0.082, 8, 7), shirtMat);
    elbow.position.y = -0.6; pivot.add(elbow);
    var forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.07, 0.3, 8), shirtMat);
    forearm.position.y = -0.75; pivot.add(forearm);
    var hand = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 7),
      new THREE.MeshStandardMaterial({ color: 0x1f2226, roughness: 0.8 }));
    hand.position.y = -0.92; pivot.add(hand);
    g.add(pivot);
    return pivot;
  }
  var lArm = arm(-0.34), rArm = arm(0.34);
  rArm.rotation.x = -1.35;

  var head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), skinMat);
  head.scale.set(0.92, 1.05, 0.98);
  head.position.y = 1.86; head.castShadow = true; g.add(head);
  var neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.14, 8), skinMat);
  neck.position.y = 1.66; g.add(neck);

  var eyeMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.4 });
  var eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), eyeMat);
  eyeL.position.set(-0.08, 1.9, 0.19); g.add(eyeL);
  var eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 6), eyeMat);
  eyeR.position.set(0.08, 1.9, 0.19); g.add(eyeR);
  var earGeo = new THREE.SphereGeometry(0.045, 6, 6);
  var earL = new THREE.Mesh(earGeo, skinMat);
  earL.position.set(-0.2, 1.86, 0.02);
  earL.scale.set(0.5, 1, 0.7);
  g.add(earL);
  var earR = new THREE.Mesh(earGeo, skinMat);
  earR.position.set(0.2, 1.86, 0.02);
  earR.scale.set(0.5, 1, 0.7);
  g.add(earR);
  var browMat = new THREE.MeshStandardMaterial({ color: 0x2e2418, roughness: 0.9 });
  var browL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.018, 0.02), browMat);
  browL.position.set(-0.08, 1.955, 0.2); g.add(browL);
  var browR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.018, 0.02), browMat);
  browR.position.set(0.08, 1.955, 0.2); g.add(browR);
  var hairMat = new THREE.MeshStandardMaterial({ color: [0x1d1712, 0x2e2418, 0x3a2c1c][randi(0, 2)], roughness: 1 });
  var hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.215, 10, 8, Math.PI * 0.75, Math.PI * 1.5, Math.PI * 0.45, Math.PI * 0.5), hairMat);
  hairBack.position.y = 1.87;
  g.add(hairBack);
  var nose = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.07, 0.05), skinMat);
  nose.position.set(0, 1.85, 0.21); g.add(nose);
  var mouth = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.03),
    new THREE.MeshStandardMaterial({ color: 0x8a5a50, roughness: 0.6 }));
  mouth.position.set(0, 1.77, 0.2); g.add(mouth);

  var masked = Math.random() < 0.55;
  if (masked) {
    var mask = new THREE.Mesh(new THREE.SphereGeometry(0.225, 12, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.5),
      new THREE.MeshStandardMaterial({ color: randi(0, 1) ? 0x2b2f35 : 0x3d3a30, roughness: 0.85 }));
    mask.position.y = 1.845; g.add(mask);
    var scarf = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.245, 0.12, 12),
      new THREE.MeshStandardMaterial({ color: 0x33362e, roughness: 0.85 }));
    scarf.position.y = 1.72; g.add(scarf);
  }

  var headgear = new THREE.MeshLambertMaterial({ color: HELMET_TONES[randi(0, HELMET_TONES.length - 1)] });
  if (Math.random() < 0.75) {
    var helmet = new THREE.Mesh(new THREE.SphereGeometry(0.25, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), headgear);
    helmet.position.y = 1.87; helmet.castShadow = true; g.add(helmet);
    var strap = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.02, 6, 12),
      new THREE.MeshStandardMaterial({ color: 0x1d2024, roughness: 0.7 }));
    strap.position.y = 1.79; strap.rotation.x = Math.PI / 2; g.add(strap);
    var goggleBand = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.09, 12, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.5, side: THREE.DoubleSide }));
    goggleBand.position.y = 1.93; g.add(goggleBand);
    var lensMat = new THREE.MeshStandardMaterial({ color: 0x2a3d4a, roughness: 0.25, metalness: 0.5 });
    var lensL = new THREE.Mesh(new THREE.CircleGeometry(0.07, 10), lensMat);
    lensL.position.set(-0.1, 1.93, 0.225); lensL.rotation.y = 0.28; g.add(lensL);
    var lensR = new THREE.Mesh(new THREE.CircleGeometry(0.07, 10), lensMat);
    lensR.position.set(0.1, 1.93, 0.225); lensR.rotation.y = -0.28; g.add(lensR);
    if (Math.random() < 0.4) {
      var nvg = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.1),
        new THREE.MeshLambertMaterial({ color: 0x17191c }));
      nvg.position.set(0, 2.02, 0.2); g.add(nvg);
    }
  } else {
    var capTop = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.4), headgear);
    capTop.position.y = 1.88; g.add(capTop);
    var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.03, 10), headgear);
    brim.position.y = 1.94; g.add(brim);
    var peak = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.03, 0.16), headgear);
    peak.position.set(0, 1.94, 0.24); g.add(peak);
  }



  var gunHolder2 = new THREE.Group();
  gunHolder2.position.set(0.28, 1.28, 0.4);
  gunHolder2.rotation.y = -0.12;
  gunHolder2.add(buildGun());
  g.add(gunHolder2);

  g.userData = { lLeg: lLeg, rLeg: rLeg, lArm: lArm, rArm: rArm, body: torso, lKnee: lKnee, rKnee: rKnee, gunHolder: gunHolder2, gunKind: 'rifle' };
  return g;
}

function animateCharacter(mesh, moving, t, rate) {
  var u = mesh.userData;
  if (!u || !u.lLeg) return;
  var by = (u.body && u.body.userData && u.body.userData.baseY !== undefined) ? u.body.userData.baseY : 1.26;
  var r = rate || 9;
  if (moving) {
    var s = Math.sin(t * r) * 0.62;
    var c = Math.cos(t * r);
    u.lLeg.rotation.x = s;
    u.rLeg.rotation.x = -s;
    if (u.lKnee) u.lKnee.rotation.x = Math.max(0, -c) * 1.15;
    if (u.rKnee) u.rKnee.rotation.x = Math.max(0, c) * 1.15;
    u.lArm.rotation.x = -s * 0.75;
    u.rArm.rotation.x = -1.35 - s * 0.12;
    u.body.position.y = by + Math.abs(c) * 0.045;
    u.body.rotation.x = 0.07;
  } else {
    u.lLeg.rotation.x *= 0.85;
    u.rLeg.rotation.x *= 0.85;
    if (u.lKnee) u.lKnee.rotation.x *= 0.8;
    if (u.rKnee) u.rKnee.rotation.x *= 0.8;
    u.lArm.rotation.x *= 0.85;
    u.rArm.rotation.x = -1.35;
    u.body.position.y += (by - u.body.position.y) * 0.15;
    u.body.rotation.x *= 0.85;
  }
}

var player = {
  isPlayer: true, name: 'আপনি',
  x: 0, z: 0, yaw: 0, pitch: -0.15,
  hp: 100, armor: 0, alive: true,
  weapons: [null, null], slot: 0,
  ammo: { light: 60, heavy: 0, shell: 0 },
  mags: {},
  kills: 0, fireCd: 0, reloading: 0, healCd: 0, lastFireHeld: false, inVehicle: null,
  meds: 0, speed: 6.4, y: 0, chute: false, ads: false, crouch: false, prone: false, vy: 0, knocked: false, knockT: 0, helmet: false, recoilP: 0,
  grenades: 0, nadeCd: 0,
  mesh: makeCharacterMesh(0x4a5d3a)
};
scene.add(player.mesh);
player.chuteMesh = makeChute();
player.mesh.add(player.chuteMesh);

var bots = [];
var BOT_NAMES = ['রাহুল', 'সাদিয়া', 'অর্ণব', 'মিতালি', 'কাব্য', 'নীলা', 'রোহন', 'তানিয়া', 'ইমরান', 'ঝিলম',
  'অয়ন', 'শ্রেয়া', 'ফারহান', 'মৌমিতা', 'দেব', 'রিয়া', 'সায়ন', 'পূজা', 'নাফিস', 'লামিয়া', 'ভিক্টর', 'করিম',
  'তামিম', 'নুসরাত', 'জুনায়েদ', 'অমৃতা', 'শাকিব', 'মিম', 'রায়হান'];

function makeBot(i) {
  var name = BOT_NAMES[i % BOT_NAMES.length] + (i >= BOT_NAMES.length ? ' ২' : '');
  var b = {
    isPlayer: false, name: name,
    x: 0, z: 0, yaw: rand(0, Math.PI * 2),
    hp: 100, armor: (randi(0, 1) ? randi(30, 70) : 0), alive: true,
    weapon: ['pistol', 'smg', 'rifle', 'shotgun'][randi(0, 3)],
    skill: rand(0.45, 1),
    mag: 0, fireCd: 0, reloadT: 0, kills: 0, helmet: Math.random() < 0.3,
    state: 'loot', wanderX: 0, wanderZ: 0, thinkCd: 0, y: 0, chute: false,
    mesh: makeCharacterMesh(SHIRT_TONES[randi(0, SHIRT_TONES.length - 1)])
  };
  b.mag = WEAPONS[b.weapon].mag;
  updateGunVisual(b);
  b.chuteMesh = makeChute();
  b.mesh.add(b.chuteMesh);
  scene.add(b.mesh);
  return b;
}

/* ---------- loot ---------- */
var loot = [];
var lootGeoSmall = new THREE.BoxGeometry(0.55, 0.35, 0.55);
var MATS = {
  weapon: new THREE.MeshStandardMaterial({ color: 0xb89b56, roughness: 0.5, metalness: 0.4 }),
  armor: new THREE.MeshStandardMaterial({ color: 0x46687e, roughness: 0.7 }),
  helmet: new THREE.MeshStandardMaterial({ color: 0x3f5a3a, roughness: 0.5, metalness: 0.3 }),
  med: new THREE.MeshStandardMaterial({ color: 0x5f8f6b, roughness: 0.8 }),
  ammo: new THREE.MeshStandardMaterial({ color: 0x7d837d, roughness: 0.85 }),
  nade: new THREE.MeshStandardMaterial({ color: 0x4a5d3a, roughness: 0.55, metalness: 0.35 })
};
var LOOT_LABEL = { weapon: 'অস্ত্র', armor: 'আর্মার', med: 'মেডকিট', ammo: 'গুলি', nade: 'গ্রেনেড' };

LOOT_LABEL.helmet = 'হেলমেট';

function makePickupModel(kind) {
  var gp = new THREE.Group();
  if (kind === 'weapon') {
    var gm = new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.45, metalness: 0.55 });
    var fm = new THREE.MeshStandardMaterial({ color: 0x4a4436, roughness: 0.8 });
    var rec = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.12, 0.55), gm); gp.add(rec);
    var hg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.36), fm);
    hg.position.set(0, 0.01, 0.44); gp.add(hg);
    var brl = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 6), gm);
    brl.rotation.x = Math.PI / 2; brl.position.set(0, 0.015, 0.74); gp.add(brl);
    var st = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.26), fm);
    st.position.set(0, -0.01, -0.38); gp.add(st);
    var mg = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.2, 0.08), gm);
    mg.position.set(0, -0.15, 0.1); mg.rotation.x = 0.35; gp.add(mg);
    var st2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.09), gm);
    st2.position.set(0, 0.085, 0.1); gp.add(st2);
    gp.rotation.z = Math.PI / 2;
  } else if (kind === 'helmet') {
    var hm2 = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x3f5a3a, roughness: 0.5, metalness: 0.3 }));
    gp.add(hm2);
    var brim = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 12),
      new THREE.MeshStandardMaterial({ color: 0x33492f, roughness: 0.6 }));
    brim.position.y = 0.005; gp.add(brim);
  } else if (kind === 'nade') {
    var nb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x4a5d3a, roughness: 0.55, metalness: 0.35 }));
    gp.add(nb);
    var lever = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.03),
      new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.4, metalness: 0.7 }));
    lever.position.set(0.08, 0.17, 0); gp.add(lever);
    var pin = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 10),
      new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.4, metalness: 0.7 }));
    pin.position.set(0.14, 0.24, 0); gp.add(pin);
  } else if (kind === 'med') {
    var box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xe8e6e0, roughness: 0.6 }));
    gp.add(box);
    var cross1 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.09),
      new THREE.MeshBasicMaterial({ color: 0xd23c3c }));
    cross1.position.y = 0.16; gp.add(cross1);
    var cross2 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.02, 0.28),
      new THREE.MeshBasicMaterial({ color: 0xd23c3c }));
    cross2.position.y = 0.16; gp.add(cross2);
  } else if (kind === 'armor') {
    if (armorTpl) {
      try {
        var av2 = armorTpl.clone(true);
        av2.scale.set(0.6, 0.6, 0.6);
        av2.position.y = -0.3;
        av2.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
        gp.add(av2);
        return gp;
      } catch (eAv2) {}
    }
    var vest = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.5, 0.22),
      new THREE.MeshStandardMaterial({ color: 0x2f4d63, roughness: 0.75 }));
    gp.add(vest);
    var strap1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.07, 0.24),
      new THREE.MeshStandardMaterial({ color: 0x1d2730, roughness: 0.8 }));
    strap1.position.y = 0.12; gp.add(strap1);
    var strap2 = strap1.clone(); strap2.position.y = -0.12; gp.add(strap2);
  }
  return gp;
}
function spawnLoot(x, z, kind, item) {
  var special = (kind === 'weapon' || kind === 'med' || kind === 'armor' || kind === 'nade');
  var m = special ? makePickupModel(kind) : new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.4), MATS.ammo);
  m.position.set(x, 0.5, z);
  m.castShadow = true;
  scene.add(m);
  var beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 4, 8, 1, true),
    new THREE.MeshBasicMaterial({ color: MATS[kind].color, transparent: true, opacity: 0.09, side: THREE.DoubleSide }));
  beam.position.set(x, 2.5, z);
  scene.add(beam);
  loot.push({ x: x, z: z, kind: kind, item: item, mesh: m, beam: beam, taken: false });
}

function randomLootAt(x, z) {
  var r = Math.random();
  if (r < 0.42) {
    var wk = ['pistol', 'pistol', 'smg', 'smg', 'rifle', 'shotgun', 'rifle', 'sniper', 'lmg'][randi(0, 8)];
    spawnLoot(x, z, 'weapon', wk);
  } else if (r < 0.57) spawnLoot(x, z, 'armor', 'vest');
  else if (r < 0.615) spawnLoot(x, z, 'helmet', 'helmet');
  else if (r < 0.76) spawnLoot(x, z, 'med', 'medkit');
  else if (r < 0.84) spawnLoot(x, z, 'nade', 'grenade');
  else spawnLoot(x, z, 'ammo', ['light', 'heavy', 'shell'][randi(0, 2)]);
}

function populateLoot() {
  for (var i = 0; i < towns.length; i++) {
    var t = towns[i];
    for (var j = 0; j < 7; j++) randomLootAt(t.x + rand(-26, 26), t.z + rand(-26, 26));
  }
  for (var k = 0; k < 70; k++) randomLootAt(rand(-HALF * 0.9, HALF * 0.9), rand(-HALF * 0.9, HALF * 0.9));
  for (var eb = 0; eb < enterables.length; eb++) {
    var ebB = enterables[eb];
    var nIn = Math.random() < 0.5 ? 1 : 2;
    for (var ebj = 0; ebj < nIn; ebj++) randomLootAt(ebB.x + rand(-ebB.w / 3, ebB.w / 3), ebB.z + rand(-ebB.d / 3, ebB.d / 3));
  }
  if (typeof BASE !== 'undefined') {
    var milW = ['sniper', 'lmg', 'rifle', 'sniper'];
    for (var mb = 0; mb < 8; mb++) spawnLoot(BASE.x + rand(-26, 26), BASE.z + rand(-26, 26), 'weapon', milW[randi(0, 3)]);
    for (var mb2 = 0; mb2 < 6; mb2++) spawnLoot(BASE.x + rand(-26, 26), BASE.z + rand(-26, 26), Math.random() < 0.5 ? 'armor' : 'helmet', 'vest');
    for (var mb3 = 0; mb3 < 4; mb3++) spawnLoot(BASE.x + rand(-26, 26), BASE.z + rand(-26, 26), 'nade', 'grenade');
    for (var mb4 = 0; mb4 < 4; mb4++) spawnLoot(BASE.x + rand(-26, 26), BASE.z + rand(-26, 26), 'ammo', 'heavy');
  }
}

/* ---------- zone ---------- */
var PHASES = [
  { wait: 20, shrink: 22, r: 0.62, dps: 2 },
  { wait: 18, shrink: 20, r: 0.40, dps: 4 },
  { wait: 15, shrink: 16, r: 0.24, dps: 8 },
  { wait: 12, shrink: 14, r: 0.12, dps: 14 },
  { wait: 10, shrink: 12, r: 0.05, dps: 22 },
  { wait: 8, shrink: 10, r: 0.02, dps: 30 }
];
var zone = { cx: 0, cz: 0, r: HALF * 1.15, tx: 0, tz: 0, tr: HALF * 1.15, phase: 0, timer: 12, waiting: true, dps: 1 };
var zoneWall = new THREE.Mesh(
  new THREE.CylinderGeometry(1, 1, 60, 64, 1, true),
  new THREE.MeshBasicMaterial({ color: 0x3a6ac8, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })
);
zoneWall.position.y = 29;
scene.add(zoneWall);

function zoneCircle() {
  var p = PHASES[zone.phase];
  zone.tr = zone.r * p.r;
  var maxOff = Math.max(0, zone.r - zone.tr);
  var rf = (NET.mp && NET.rng) ? NET.rng : Math.random;
  var a = rf() * Math.PI * 2, d = rf() * maxOff;
  zone.tx = clamp(zone.cx + Math.cos(a) * d, -HALF + zone.tr, HALF - zone.tr);
  zone.tz = clamp(zone.cz + Math.sin(a) * d, -HALF + zone.tr, HALF - zone.tr);
}

function updateZone(dt) {
  if (drop.active) return;
  if (zone.phase >= PHASES.length) return;
  zone.timer -= dt;
  var p = PHASES[zone.phase];
  if (zone.waiting) {
    if (zone.timer <= 0) { zone.waiting = false; zone.timer = p.shrink; zoneCircle(); }
  } else {
    var k = clamp(dt / Math.max(0.001, p.shrink), 0, 1);
    zone.cx += (zone.tx - zone.cx) * k;
    zone.cz += (zone.tz - zone.cz) * k;
    zone.r += (zone.tr - zone.r) * k;
    if (zone.timer <= 0) {
      zone.cx = zone.tx; zone.cz = zone.tz; zone.r = zone.tr;
      zone.phase++; zone.waiting = true; zone.dps = p.dps;
      zone.timer = zone.phase < PHASES.length ? PHASES[zone.phase].wait : 9999;
      playSiren();
      addFeed('⚠ সেফ জোন সংকুচিত হচ্ছে!');
    }
  }
  zoneWall.position.x = zone.cx; zoneWall.position.z = zone.cz;
  zoneWall.scale.set(zone.r, 1, zone.r);
}

/* ---------- plane & parachute drop ---------- */
var drop = { active: false, stage: 'plane', px: 0, pz: 0, dx: 1, dz: 0, t: 0, speed: 48, planeMesh: null };

function makePlaneMesh() {
  var g = new THREE.Group();
  if (planeTpl) {
    try {
      var apM = planeTpl.clone(true);
      apM.scale.set(0.5, 0.5, 0.5);
      apM.position.set(0, -0.4, 0.5);
      apM.traverse(function (o) { if (o.isMesh) o.castShadow = true; });
      g.add(apM);
      g.visible = false;
      scene.add(g);
      return g;
    } catch (ePlaneM) {}
  }
  var bodyMat = new THREE.MeshStandardMaterial({ color: 0xb8c4cc, roughness: 0.45, metalness: 0.6 });
  var fus = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.4, 14, 10), bodyMat);
  fus.rotation.x = Math.PI / 2;
  g.add(fus);
  var nose = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), bodyMat);
  nose.position.set(0, 0, 7);
  nose.scale.set(1, 1, 0.7);
  g.add(nose);
  var wing = new THREE.Mesh(new THREE.BoxGeometry(22, 0.24, 3.4), bodyMat);
  wing.position.y = 0.4;
  g.add(wing);
  var tail = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 1.6), bodyMat);
  tail.position.set(0, 0.6, -6.2);
  g.add(tail);
  var fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 2),
    new THREE.MeshStandardMaterial({ color: 0xc05038, roughness: 0.6 }));
  fin.position.set(0, 1.9, -6.4);
  g.add(fin);
  g.visible = false;
  scene.add(g);
  return g;
}

function makeChute() {
  var g = new THREE.Group();
  var canopy = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0xc8483c, roughness: 0.85, side: THREE.DoubleSide })
  );
  canopy.scale.y = 0.6;
  canopy.position.y = 2.1;
  g.add(canopy);
  var lineMat = new THREE.LineBasicMaterial({ color: 0x222222 });
  for (var i = 0; i < 4; i++) {
    var a = i * Math.PI / 2 + Math.PI / 4;
    var geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(a) * 1.8, 2.1, Math.sin(a) * 1.8)
    ]);
    g.add(new THREE.Line(geo, lineMat));
  }
  g.visible = false;
  return g;
}

function dropJump() {
  if (drop.stage !== 'plane') return;
  drop.stage = 'fall';
  player.y = 118;
  player.mesh.visible = true;
}

function openChute(p) {
  p.chute = true;
  if (p.chuteMesh) p.chuteMesh.visible = true;
  if (p.isPlayer) playPickup();
}

function landPlayer() {
  player.y = 0;
  player.chute = false;
  if (player.chuteMesh) player.chuteMesh.visible = false;
  player.mesh.visible = true;
  drop.active = false;
  drop.planeMesh.visible = false;
  playFootstep();
  addFeed('🪂 ল্যান্ডিং সম্পন্ন! লুট সংগ্রহ করুন');
}

function updateBotDrop(b, dt) {
  b.y -= (b.y > 55 ? 30 : 8.5) * dt;
  var da = Math.atan2(b.dropX - b.x, b.dropZ - b.z);
  b.x += Math.sin(da) * 6 * dt;
  b.z += Math.cos(da) * 6 * dt;
  b.yaw = da;
  b.x = clamp(b.x, -HALF + 2, HALF - 2);
  b.z = clamp(b.z, -HALF + 2, HALF - 2);
  var ch = b.y < 70 && b.y > 0;
  if (ch && !b.chute) openChute(b);
  if (!ch && b.chuteMesh) b.chuteMesh.visible = false;
  b.chute = ch;
  if (b.y <= 0) {
    b.y = 0; b.chute = false;
    if (b.chuteMesh) b.chuteMesh.visible = false;
  }
}

function updateDrop(dt) {
  drop.t += drop.speed * dt;
  drop.px += drop.dx * drop.speed * dt;
  drop.pz += drop.dz * drop.speed * dt;
  drop.planeMesh.position.set(drop.px, 120, drop.pz);
  drop.planeMesh.rotation.y = Math.atan2(drop.dx, drop.dz);
  if (drop.t > (HALF + 70) * 2 + 120) drop.planeMesh.visible = false;
  for (var bj = 0; bj < bots.length; bj++) {
    var bb = bots[bj];
    if (bb.alive && !bb.jumped &&
      (Math.hypot(drop.px - bb.dropX, drop.pz - bb.dropZ) < 16 || drop.t > HALF + 160)) {
      bb.jumped = true;
      bb.x = drop.px; bb.z = drop.pz; bb.y = 118;
      bb.mesh.visible = true;
    }
  }
  if (drop.stage === 'plane') {
    player.x = drop.px; player.z = drop.pz; player.y = 120;
    if (mouseDown || touchState.firing || keys.Space || drop.t > HALF + 160) dropJump();
  } else {
    player.y -= (player.chute ? 8.5 : 34) * dt;
    if (!player.chute && player.y < 70) openChute(player);
    var mx = 0, mz = 0;
    if (keys.KeyW || keys.ArrowUp) mz += 1;
    if (keys.KeyS || keys.ArrowDown) mz -= 1;
    if (keys.KeyA || keys.ArrowLeft) mx -= 1;
    if (keys.KeyD || keys.ArrowRight) mx += 1;
    mx += touchState.moveX; mz += -touchState.moveY;
    var len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    var sp = player.chute ? 10 : 6;
    var sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
    player.x += (sinY * mz + cosY * mx) * sp * dt;
    player.z += (cosY * mz - sinY * mx) * sp * dt;
    player.x = clamp(player.x, -HALF + 2, HALF - 2);
    player.z = clamp(player.z, -HALF + 2, HALF - 2);
    player.mesh.position.set(player.x, player.y, player.z);
    player.mesh.rotation.y = player.yaw;
    if (player.y <= 0) landPlayer();
  }
}

drop.planeMesh = makePlaneMesh();

/* ---------- PUBG-style mechanics: airdrop, red zone (offline only) ---------- */
var airdrop = { state: 'none', timer: 30, x: 0, z: 0, y: 0, crate: null, chute: null, smoke: [], opened: false, planeT: 0, dx: 1, dz: 0 };
var redzone = { active: false, x: 0, z: 0, r: 42, timer: 0, next: 40, blastCd: 0, wall: null };

/* ---------- grenades ---------- */
var grenades = [];
var nadeGeo = new THREE.SphereGeometry(0.11, 8, 6);
var nadeMat = new THREE.MeshStandardMaterial({ color: 0x4a5d3a, roughness: 0.55, metalness: 0.35 });

function throwGrenade() {
  if (matchState !== 'running' || !player.alive || player.knocked) return;
  if (player.grenades <= 0 || player.nadeCd > 0 || player.y > 1.0) return;
  player.grenades--;
  player.nadeCd = 0.8;
  var dir = aimDirOf(player);
  var m = new THREE.Mesh(nadeGeo, nadeMat);
  m.position.set(player.x + dir.x * 0.7, player.y + 1.4 + dir.y * 0.7, player.z + dir.z * 0.7);
  m.castShadow = true;
  scene.add(m);
  grenades.push({
    mesh: m,
    vx: dir.x * GRENADE.speed,
    vy: dir.y * GRENADE.speed + 4.5,
    vz: dir.z * GRENADE.speed,
    fuse: GRENADE.fuse
  });
  playReload();
  updateHud();
}

function updateGrenades(dt) {
  for (var i = grenades.length - 1; i >= 0; i--) {
    var g = grenades[i];
    g.fuse -= dt;
    if (g.fuse <= 0) {
      var p = g.mesh.position;
      explodeGrenade(p.x, p.y, p.z);
      scene.remove(g.mesh);
      grenades.splice(i, 1);
      continue;
    }
    g.vy -= 20 * dt;
    var nx = g.mesh.position.x + g.vx * dt;
    var ny = g.mesh.position.y + g.vy * dt;
    var nz = g.mesh.position.z + g.vz * dt;
    if (ny <= 0.12 && g.vy < 0) {
      ny = 0.12;
      g.vy = -g.vy * 0.35;
      g.vx *= 0.65; g.vz *= 0.65;
    }
    g.mesh.position.set(nx, ny, nz);
  }
}

function explodeGrenade(ex, ey, ez) {
  var R = GRENADE.radius;
  var m = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xff8a3c, transparent: true, opacity: 0.92 }));
  m.scale.set(R * 0.6, R * 0.6, R * 0.6);
  m.position.set(ex, Math.max(0.6, ey), ez);
  scene.add(m);
  effects.push({ mesh: m, life: 0.55, fadeAfter: 0.12 });
  playBoom(dist2d(player.x, player.z, ex, ez));
  if (player.alive && player.y <= 2 && !player.knocked) {
    var pd = dist2d(player.x, player.z, ex, ez);
    if (pd < R) applyDamage(player, GRENADE.dmg * (1 - pd / R) + 10, null, false);
  }
  for (var bi = 0; bi < bots.length; bi++) {
    var b = bots[bi];
    if (!b.alive || b.y > 2) continue;
    var bd = dist2d(b.x, b.z, ex, ez);
    if (bd < R) applyDamage(b, GRENADE.dmg * (1 - bd / R) + 10, player, false);
  }
  for (var ri = 0; ri < remotes.length; ri++) {
    var rk = remotes[ri];
    if (!rk.alive) continue;
    var rd = dist2d(rk.x, rk.z, ex, ez);
    if (rd < R) applyDamage(rk, GRENADE.dmg * (1 - rd / R) + 10, player, false);
  }
}

function playBoom(dist) {
  try {
    var ac = audio();
    if (!ac || !noiseBuf) return;
    var srcB = ac.createBufferSource();
    srcB.buffer = noiseBuf(ac, 1.1, 2.2);
    var lp = ac.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(320, ac.currentTime);
    lp.frequency.exponentialRampToValueAtTime(60, ac.currentTime + 1.0);
    var g = ac.createGain();
    var v = clamp(1 - dist / 160, 0.05, 1) * 0.6;
    g.gain.setValueAtTime(v, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 1.1);
    srcB.connect(lp); lp.connect(g); g.connect(ac.destination);
    srcB.start();
  } catch (err) {}
}

var redSmokeTex = (function () {
  var c = document.createElement('canvas'); c.width = 128; c.height = 128;
  var x = c.getContext('2d');
  var g = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(224,64,40,0.85)');
  g.addColorStop(0.5, 'rgba(200,50,32,0.4)');
  g.addColorStop(1, 'rgba(180,40,28,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
})();

function spawnAirdrop() {
  airdrop.x = clamp(zone.cx + (Math.random() * 2 - 1) * zone.r * 0.55, -HALF + 20, HALF - 20);
  airdrop.z = clamp(zone.cz + (Math.random() * 2 - 1) * zone.r * 0.55, -HALF + 20, HALF - 20);
  var ang = Math.random() * Math.PI * 2;
  airdrop.dx = Math.sin(ang); airdrop.dz = Math.cos(ang);
  if (!airdrop.crate) {
    var crate = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 1.8), new THREE.MeshStandardMaterial({ color: 0x4a5f7a, roughness: 0.6, metalness: 0.35 }));
    crate.castShadow = true;
    scene.add(crate); airdrop.crate = crate;
    var chute = new THREE.Mesh(new THREE.SphereGeometry(2.6, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xd8d2c4, side: THREE.DoubleSide }));
    chute.scale.y = 0.6;
    scene.add(chute); airdrop.chute = chute;
    for (var s = 0; s < 4; s++) {
      var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: redSmokeTex, transparent: true, opacity: 0, depthWrite: false }));
      scene.add(sp); airdrop.smoke.push(sp);
    }
  }
  airdrop.state = 'falling'; airdrop.y = 150; airdrop.opened = false;
  airdrop.crate.visible = true; airdrop.chute.visible = true;
  airdrop.planeT = 0;
  for (var s2 = 0; s2 < airdrop.smoke.length; s2++) airdrop.smoke[s2].visible = false;
  addFeed('🎁 এয়ার ড্রপ আসছে — লাল ধোঁয়া দেখুন!');
}

function updateAirdrop(dt) {
  if (NET.mp) return;
  var now = performance.now() / 1000;
  if (airdrop.state === 'none') {
    airdrop.timer -= dt;
    if (airdrop.timer <= 0 && zone.phase >= 1) spawnAirdrop();
    return;
  }
  if (airdrop.state === 'falling') {
    airdrop.planeT += dt * 60;
    if (drop.planeMesh) {
      if (airdrop.planeT < 700) {
        drop.planeMesh.visible = true;
        drop.planeMesh.position.set(airdrop.x - airdrop.dx * (350 - airdrop.planeT), 160, airdrop.z - airdrop.dz * (350 - airdrop.planeT));
        drop.planeMesh.rotation.y = Math.atan2(airdrop.dx, airdrop.dz);
      } else drop.planeMesh.visible = false;
    }
    airdrop.y -= 7 * dt;
    airdrop.crate.position.set(airdrop.x, airdrop.y, airdrop.z);
    airdrop.chute.position.set(airdrop.x, airdrop.y + 2.4, airdrop.z);
    if (airdrop.y <= 0.9) {
      airdrop.y = 0.9; airdrop.state = 'landed';
      airdrop.chute.visible = false;
      airdrop.crate.position.set(airdrop.x, 0.9, airdrop.z);
      for (var s = 0; s < airdrop.smoke.length; s++) airdrop.smoke[s].visible = true;
      playBoom(dist2d(player.x, player.z, airdrop.x, airdrop.z));
      addFeed('🎁 এয়ার ড্রপ নেমেছে!');
    }
  } else if (airdrop.state === 'landed') {
    for (var s2 = 0; s2 < airdrop.smoke.length; s2++) {
      var sp2 = airdrop.smoke[s2];
      var ph = (now * 0.5 + s2 / 4) % 1;
      sp2.position.set(airdrop.x + Math.sin(s2 * 2.1) * 0.8, 1.2 + ph * 7, airdrop.z + Math.cos(s2 * 1.7) * 0.8);
      var sc = 2.5 + ph * 4;
      sp2.scale.set(sc, sc, 1);
      sp2.material.opacity = 0.5 * (1 - ph);
    }
    for (var bi = 0; bi < bots.length; bi++) {
      var b = bots[bi];
      if (b.alive && b.y <= 0.01 && dist2d(b.x, b.z, airdrop.x, airdrop.z) < 170) {
        b.wanderX = airdrop.x + rand(-3, 3); b.wanderZ = airdrop.z + rand(-3, 3);
      }
    }
  }
}

function tryOpenAirdrop() {
  if (NET.mp || airdrop.state !== 'landed' || airdrop.opened) return false;
  if (dist2d(player.x, player.z, airdrop.x, airdrop.z) > 2.8) return false;
  airdrop.opened = true;
  var empty = -1;
  for (var s = 0; s < 2; s++) if (!player.weapons[s]) { empty = s; break; }
  if (empty >= 0) {
    player.weapons[empty] = 'sniper';
    player.mags.sniper = WEAPONS.sniper.mag;
    if (!player.weapons[player.slot]) player.slot = empty;
  } else {
    player.weapons[player.slot] = 'sniper';
    player.mags.sniper = WEAPONS.sniper.mag;
  }
  player.ammo.heavy = Math.min(AMMO_CAP.heavy, player.ammo.heavy + 25);
  player.armor = 100;
  player.meds = Math.min(5, player.meds + 2);
  airdrop.crate.visible = false;
  for (var s3 = 0; s3 < airdrop.smoke.length; s3++) airdrop.smoke[s3].visible = false;
  airdrop.state = 'none'; airdrop.timer = 55;
  playPickup(); updateHud();
  addFeed('🎁 স্নাইপার + লেভেল-৩ আর্মার পেয়েছেন!');
  return true;
}

function updateRedzone(dt) {
  if (NET.mp) return;
  var now = performance.now() / 1000;
  if (!redzone.active) {
    redzone.next -= dt;
    if (redzone.next <= 0 && zone.phase >= 1) {
      var cands = [];
      if (player.alive && player.y <= 0.01) cands.push(player);
      for (var i = 0; i < bots.length; i++) if (bots[i].alive && bots[i].y <= 0.01) cands.push(bots[i]);
      var tgt = cands.length ? cands[Math.floor(Math.random() * cands.length)] : null;
      var bx = tgt ? tgt.x : zone.cx, bz = tgt ? tgt.z : zone.cz;
      redzone.x = clamp(bx + (Math.random() * 2 - 1) * 60, -HALF + 10, HALF - 10);
      redzone.z = clamp(bz + (Math.random() * 2 - 1) * 60, -HALF + 10, HALF - 10);
      redzone.r = 42; redzone.timer = 18; redzone.blastCd = 0.5;
      redzone.active = true;
      if (!redzone.wall) {
        redzone.wall = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 80, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0xd04838, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
        redzone.wall.position.y = 39;
        scene.add(redzone.wall);
      }
      redzone.wall.visible = true;
      redzone.wall.scale.set(redzone.r, 1, redzone.r);
      redzone.wall.position.x = redzone.x; redzone.wall.position.z = redzone.z;
      playSiren();
      addFeed('🧨 রেড জোন! বোমা পড়ছে — সরে যান!');
    }
    return;
  }
  redzone.timer -= dt;
  redzone.blastCd -= dt;
  redzone.wall.material.opacity = 0.13 + Math.sin(now * 3) * 0.05;
  if (redzone.blastCd <= 0) {
    redzone.blastCd = 0.65;
    var ang2 = Math.random() * Math.PI * 2;
    var rr = Math.random() * redzone.r * 0.85;
    var ex = redzone.x + Math.sin(ang2) * rr, ez = redzone.z + Math.cos(ang2) * rr;
    var m = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({ color: 0xffb050, transparent: true, opacity: 0.9 }));
    m.scale.set(9, 9, 9); m.position.set(ex, 1.5, ez);
    scene.add(m);
    effects.push({ mesh: m, life: 0.6, fadeAfter: 0.1 });
    var d = dist2d(player.x, player.z, ex, ez);
    playBoom(d);
    if (player.alive && player.y <= 0.01 && d < 7) {
      applyDamage(player, 42 * (1 - d / 7) + 8, null);
    }
    for (var bi2 = 0; bi2 < bots.length; bi2++) {
      var b2 = bots[bi2];
      if (!b2.alive || b2.y > 0.01) continue;
      var bd = dist2d(b2.x, b2.z, ex, ez);
      if (bd < 7) applyDamage(b2, 42 * (1 - bd / 7) + 8, null);
    }
  }
  if (redzone.timer <= 0) {
    redzone.active = false;
    redzone.next = rand(40, 70);
    redzone.wall.visible = false;
  }
}

/* ---------- effects: blood, pools, muzzle flash ---------- */
var effects = [];
var bloodDrops = [];
var bloodMat = new THREE.MeshBasicMaterial({ color: 0x8a1010, transparent: true, opacity: 0.9 });
var poolMat = new THREE.MeshBasicMaterial({ color: 0x6e0c0c, transparent: true, opacity: 0.8 });
var flashMat = new THREE.MeshBasicMaterial({ color: 0xe8c880, transparent: true, opacity: 0.8 });
var bloodGeo = new THREE.SphereGeometry(0.06, 5, 4);
var poolGeo = new THREE.CircleGeometry(1, 12);
var flashGeo = new THREE.SphereGeometry(0.16, 6, 6);

function spawnBloodBurst(x, z, big) {
  var n = big ? 9 : 4;
  for (var i = 0; i < n; i++) {
    var m = new THREE.Mesh(bloodGeo, bloodMat.clone());
    m.position.set(x, 1.2 + Math.random() * 0.5, z);
    scene.add(m);
    bloodDrops.push({
      mesh: m,
      vx: rand(-1.4, 1.4) * (big ? 1.4 : 1),
      vy: rand(0.8, 2.6),
      vz: rand(-1.4, 1.4) * (big ? 1.4 : 1),
      life: rand(1.2, 2)
    });
  }
}

function spawnBloodPool(x, z) {
  var m = new THREE.Mesh(poolGeo, poolMat.clone());
  m.rotation.x = -Math.PI / 2;
  m.rotation.z = rand(0, Math.PI * 2);
  var r = rand(0.55, 0.95);
  m.scale.set(r, r, r);
  m.position.set(x + rand(-0.3, 0.3), 0.03, z + rand(-0.3, 0.3));
  scene.add(m);
  effects.push({ mesh: m, life: 25, fadeAfter: 15 });
  if (effects.length > 45) {
    var old = effects.shift();
    scene.remove(old.mesh);
  }
}

function spawnMuzzleFlash(x, y, z) {
  var m = new THREE.Mesh(flashGeo, flashMat.clone());
  m.position.set(x, y, z);
  scene.add(m);
  effects.push({ mesh: m, life: 0.05, fadeAfter: 99 });
}

/* ---------- tracers / collision ---------- */
var tracers = [];
function tracer(from, to, color) {
  var g = new THREE.BufferGeometry().setFromPoints([from, to]);
  var line = new THREE.Line(g, new THREE.LineBasicMaterial({ color: color || 0xf2dfa8, transparent: true, opacity: 0.55 }));
  scene.add(line);
  tracers.push({ line: line, life: 0.06 });
}

function resolveCollision(ent) {
  for (var i = 0; i < colliders.length; i++) {
    var c = colliders[i];
    if (c.v) {
      if (c.v.occupied) continue;
      c.x = c.v.x; c.z = c.v.z;
    }
    if (c.h && (ent.y || 0) > c.h) continue;
    var dx = ent.x - c.x, dz = ent.z - c.z;
    if (Math.abs(dx) < c.hx + 0.45 && Math.abs(dz) < c.hz + 0.45) {
      var px = c.hx + 0.45 - Math.abs(dx), pz = c.hz + 0.45 - Math.abs(dz);
      if (px < pz) ent.x = c.x + (dx >= 0 ? 1 : -1) * (c.hx + 0.45);
      else ent.z = c.z + (dz >= 0 ? 1 : -1) * (c.hz + 0.45);
    }
  }
  ent.x = clamp(ent.x, -HALF + 1, HALF - 1);
  ent.z = clamp(ent.z, -HALF + 1, HALF - 1);
}

/* ---------- combat ---------- */
function eyePos(ent) { return new THREE.Vector3(ent.x, 1.5, ent.z); }

function hitscan(shooter, dir, weapon, targets, perpLimit) {
  var origin = eyePos(shooter);
  var maxRange = weapon.range;
  var best = null, bestT = maxRange;
  var headHit = false;
  for (var i = 0; i < targets.length; i++) {
    var t = targets[i];
    if (t.y && t.y > 2) continue;
    var stance = t.prone ? 0.4 : (t.crouch ? 0.75 : 1);
    var toH = new THREE.Vector3(t.x, 1.1 * stance + 0.52, t.z).sub(origin);
    var projH = toH.dot(dir);
    if (projH > 0 && projH < bestT) {
      var perpH = toH.sub(dir.clone().multiplyScalar(projH)).length();
      if (perpH < 0.26) { best = t; bestT = projH; headHit = true; continue; }
    }
    var tp = new THREE.Vector3(t.x, 1.1 * stance, t.z);
    var to = tp.clone().sub(origin);
    var proj = to.dot(dir);
    if (proj < 0 || proj > bestT) continue;
    var perp = to.clone().sub(dir.clone().multiplyScalar(proj)).length();
    if (perp < (perpLimit || 0.75) * (t.prone ? 0.55 : (t.crouch ? 0.78 : 1))) { best = t; bestT = proj; headHit = false; }
  }
  var wallT = maxRange;
  var blocked = false;
  var cand = [];
  for (var ci0 = 0; ci0 < colliders.length; ci0++) {
    var c0 = colliders[ci0];
    if (Math.abs(c0.x - origin.x) <= maxRange + c0.hx + 1 && Math.abs(c0.z - origin.z) <= maxRange + c0.hz + 1) cand.push(c0);
  }
  for (var s = 1.2; s < Math.min(bestT, maxRange); s += 1.2) {
    var px = origin.x + dir.x * s, pz = origin.z + dir.z * s;
    for (var ci = 0; ci < cand.length; ci++) {
      var c = cand[ci];
      if (px > c.x - c.hx && px < c.x + c.hx && pz > c.z - c.hz && pz < c.z + c.hz) { blocked = true; break; }
    }
    if (blocked) { wallT = s; break; }
  }
  var hitT = Math.min(bestT, wallT);
  var end = origin.clone().add(dir.clone().multiplyScalar(hitT));
  tracer(origin.clone().add(new THREE.Vector3(0, -0.15, 0)), end);
  if (best && bestT <= wallT) { applyDamage(best, weapon.dmg, shooter, headHit); return true; }
  return false;
}

function applyDamage(target, dmg, shooter, isHead) {
  if (!target.alive) return;
  if (NET.mp && target.netId) {
    spawnBloodBurst(target.x, target.z, false);
    if (shooter && shooter.isPlayer) {
      playHit();
      var hmk = document.getElementById('hitmarker');
      hmk.style.opacity = 1;
      setTimeout(function () { hmk.style.opacity = 0; }, 90);
    }
    NET.send({ t: 'hit', to: target.netId, dmg: Math.round(dmg * 10) / 10, h: isHead ? 1 : 0 });
    return;
  }
  if (isHead) {
    dmg *= 2.2;
    if (target.helmet) {
      dmg *= 0.55;
      target.helmet = false;
      if (target.isPlayer) addFeed('🪖 আপনার হেলমেট ভেঙে গেছে!');
      else if (shooter && shooter.isPlayer) addFeed('🪖 হেলমেট ভেঙেছে!');
    }
  }
  if (target.armor > 0) {
    var absorbed = Math.min(target.armor, dmg * 0.5);
    target.armor -= absorbed;
    dmg -= absorbed;
  }
  if (target.isPlayer) target.lastAttacker = shooter || null;
  target.hp -= dmg;
  spawnBloodBurst(target.x, target.z, false);
  if (shooter && shooter.isPlayer) {
    playHit();
    var hm = document.getElementById('hitmarker');
    hm.style.opacity = 1;
    setTimeout(function () { hm.style.opacity = 0; }, 90);
  }
  if (target.isPlayer) {
    playHurt();
    var df = document.getElementById('damageFlash');
    df.style.opacity = 0.85;
    setTimeout(function () { df.style.opacity = 0; }, 180);
  }
  if (target.hp <= 0) {
    if (NET.mp && target.isPlayer && !target.knocked && aliveCount() > 1) {
      target.knocked = true; target.hp = 1; target.knockT = 45;
      target.mesh.rotation.z = Math.PI / 2;
      addFeed('🩸 আপনি নক হয়েছেন — বন্ধু [E] চাপলে তুলে দেবে!');
      NET.send({ t: 'knock', by: shooter && shooter.netId ? shooter.netId : 0 });
      updateAliveHud();
      return;
    }
    killEntity(target, shooter);
  }
}

/* ---------- kill cam ---------- */
var killCam = { active: false, t: 0, killer: null, dist: 0 };

function killEntity(t, killer) {
  t.alive = false; t.hp = 0; t.knocked = false; t.prone = false;
  t.mesh.rotation.z = Math.PI / 2;
  t.mesh.position.y = 0.4;
  spawnBloodBurst(t.x, t.z, true);
  spawnBloodPool(t.x, t.z);
  if (killer) killer.kills++;
  var kn = killer ? killer.name : 'জোন';
  addFeed('💀 ' + kn + ' → ' + t.name);
  if (killer && killer.isPlayer) {
    spawnLoot(t.x + rand(-1, 1), t.z + rand(-1, 1), 'ammo', ['light', 'heavy'][randi(0, 1)]);
    if (Math.random() < 0.5) spawnLoot(t.x + rand(-2, 2), t.z + rand(-2, 2), 'med', 'medkit');
    if (Math.random() < 0.3) spawnLoot(t.x + rand(-2, 2), t.z + rand(-2, 2), 'nade', 'grenade');
  }
  if (t.isPlayer) {
    if (NET.mp) NET.send({ t: 'dead', id: NET.id, by: killer && killer.netId ? killer.netId : 0 });
    if (killer && killer !== t && killer.name) {
      killCam.active = true; killCam.t = 3; killCam.killer = killer;
      killCam.dist = Math.round(dist2d(t.x, t.z, killer.x, killer.z));
    } else killCam.active = false;
    endMatch(false);
  }
  updateAliveHud();
  checkWin();
}

function aliveCount() {
  return (player.alive ? 1 : 0) + (NET.mp ? remotes.filter(function (r) { return r.alive; }).length : bots.filter(function (b) { return b.alive; }).length);
}
function checkWin() {
  if (!player.alive) return;
  if (NET.mp) {
    if (remotes.length > 0 && remotes.every(function (r) { return !r.alive; })) endMatch(true);
  } else if (bots.every(function (b) { return !b.alive; })) endMatch(true);
}

/* ---------- weapon logic ---------- */
function aimDirOf(ent) {
  if (ent.isPlayer) {
    return new THREE.Vector3(
      Math.sin(player.yaw) * Math.cos(player.pitch),
      Math.sin(player.pitch),
      Math.cos(player.yaw) * Math.cos(player.pitch)
    ).normalize();
  }
  return new THREE.Vector3(player.x - ent.x, 0.1, player.z - ent.z).normalize();
}

function fireWeapon(ent, weaponKey) {
  var w = WEAPONS[weaponKey];
  if (ent.fireCd > 0 || ent.reloading > 0) return;
  if (ent.isPlayer && (player.y > 1.0 || player.knocked)) return;
  if (ent.isPlayer) {
    if ((player.mags[weaponKey] || 0) <= 0) { startReload(player, weaponKey); return; }
  } else if (ent.mag <= 0) { ent.reloadT = w.reload; return; }

  ent.fireCd = 60 / w.rpm;
  if (ent.isPlayer) player.mags[weaponKey]--;
  else ent.mag--;
  if (ent.isPlayer && player.y <= 0.01) {
    player.pitch = clamp(player.pitch + w.recoil * 0.6, -1.1, 1.1);
    player.recoilP = (player.recoilP || 0) + w.recoil;
  }

  if (ent.isPlayer) playShot(weaponKey, 1);
  else {
    var sd = dist2d(ent.x, ent.z, player.x, player.z);
    if (sd < 95) playShot(weaponKey, clamp(1 - sd / 95, 0.04, 0.75));
  }
  var originFx = eyePos(ent);
  var dirFx = aimDirOf(ent);
  spawnMuzzleFlash(
    originFx.x + dirFx.x * 0.8,
    originFx.y + dirFx.y * 0.8,
    originFx.z + dirFx.z * 0.8
  );
  var dir0 = aimDirOf(ent);
  var targets;
  if (ent.isPlayer) {
    targets = (NET.mp ? remotes : bots).filter(function (b) { return b.alive; });
    if (NET.mp) NET.send({ t: 'shot', x: Math.round(player.x * 10) / 10, z: Math.round(player.z * 10) / 10, yaw: Math.round(player.yaw * 100) / 100, w: weaponKey });
  } else targets = player.alive ? [player] : [];
  var shots = w.pellets || 1;
  for (var i = 0; i < shots; i++) {
    var dir = dir0.clone();
    var sprMul = ent.isPlayer ? ((player.ads || touchState.ads) ? 0.45 : ((player.crouch || touchState.crouch) ? 0.8 : 1)) : 1;
    dir.x += rand(-w.spread, w.spread) * sprMul;
    dir.y += rand(-w.spread, w.spread) * 0.4 * sprMul;
    dir.z += rand(-w.spread, w.spread) * sprMul;
    dir.normalize();
    hitscan(ent, dir, w, targets, ent.isPlayer ? 0.75 : 0.8);
  }
}

function startReload(ent, weaponKey) {
  if (ent.isPlayer) playReload();
  var w = WEAPONS[weaponKey];
  if (ent.isPlayer) {
    if (ent.reloading > 0) return;
    var cur = player.mags[weaponKey] || 0;
    if (cur >= w.mag || player.ammo[w.ammoType] <= 0) return;
    ent.reloading = w.reload;
  } else {
    if (ent.reloadT > 0 || ent.mag >= w.mag) return;
    ent.reloadT = w.reload;
  }
}

function finishReloadPlayer(weaponKey) {
  var w = WEAPONS[weaponKey];
  var cur = player.mags[weaponKey] || 0;
  var take = Math.min(w.mag - cur, player.ammo[w.ammoType]);
  player.mags[weaponKey] = cur + take;
  player.ammo[w.ammoType] -= take;
}

/* ---------- input ---------- */
var keys = {};
addEventListener('keydown', function (e) {
  keys[e.code] = true;
  if (matchState !== 'running' || !player.alive) return;
  if (e.code === 'KeyC' && !e.repeat && player.y <= 0.01) { player.crouch = !player.crouch; if (player.crouch) player.prone = false; }
  if (e.code === 'KeyZ' && !e.repeat && player.y <= 0.01) { player.prone = !player.prone; if (player.prone) player.crouch = false; }
  var w = player.weapons[player.slot];
  if (e.code === 'KeyR' && w) startReload(player, w);
  if (e.code === 'Digit1') switchSlot(0);
  if (e.code === 'Digit2') switchSlot(1);
  if (e.code === 'KeyE') interactAction();
  if (e.code === 'KeyH') useMed();
  if (e.code === 'KeyG' && !e.repeat) throwGrenade();
  if (e.code === 'Tab') {
    e.preventDefault();
    buildScoreboard();
  }
});
addEventListener('keyup', function (e) {
  keys[e.code] = false;
  if (e.code === 'Tab') hideScoreboard();
});

var mouseDown = false;
canvas.addEventListener('mousedown', function (e) {
  if (!IS_TOUCH && e.button === 0) { mouseDown = true; audio(); }
  if (!IS_TOUCH && e.button === 2) player.ads = true;
});
addEventListener('mouseup', function () { mouseDown = false; player.ads = false; });
addEventListener('contextmenu', function (e) { e.preventDefault(); });
addEventListener('mousemove', function (e) {
  if (!IS_TOUCH && document.pointerLockElement === canvas) {
    player.yaw -= e.movementX * 0.0023 * settings.sens;
    player.pitch = clamp(player.pitch - e.movementY * 0.0023 * settings.sens, -1.1, 1.1);
  }
});
canvas.addEventListener('click', function () {
  if (!IS_TOUCH && matchState === 'running' && document.pointerLockElement !== canvas) canvas.requestPointerLock();
});

function currentWeapon() { return player.weapons[player.slot]; }
function switchSlot(s) {
  if (s !== player.slot && player.weapons[s]) {
    player.slot = s; player.reloading = 0;
    player.fireCd = Math.max(player.fireCd, 0.25);
    updateGunVisual(player);
    updateHud();
  }
}

function tryPickup() {
  var bestI = -1, bestD = 2.6;
  for (var i = 0; i < loot.length; i++) {
    var L = loot[i];
    if (L.taken) continue;
    var d = dist2d(player.x, player.z, L.x, L.z);
    if (d < bestD) { bestD = d; bestI = i; }
  }
  if (bestI < 0) return;
  var L = loot[bestI];
  if (L.kind === 'weapon') {
    var empty = -1;
    for (var s = 0; s < 2; s++) if (!player.weapons[s]) { empty = s; break; }
    if (empty >= 0) {
      player.weapons[empty] = L.item;
      player.mags[L.item] = WEAPONS[L.item].mag;
      if (!player.weapons[player.slot]) player.slot = empty;
    } else {
      player.weapons[player.slot] = L.item;
      player.mags[L.item] = WEAPONS[L.item].mag;
    }
    updateGunVisual(player);
  } else if (L.kind === 'armor') {
    player.armor = Math.min(100, player.armor + randi(40, 70));
  } else if (L.kind === 'helmet') {
    player.helmet = true;
    addFeed('🪖 হেলমেট পেয়েছেন — মাথায় গুলি লাগলে ক্ষতি কমবে!');
  } else if (L.kind === 'med') {
    player.meds = Math.min(5, player.meds + 1);
  } else if (L.kind === 'nade') {
    if (player.grenades >= GRENADE.maxCount) return;
    player.grenades++;
  } else if (L.kind === 'ammo') {
    var add = { light: 40, heavy: 30, shell: 12 }[L.item];
    player.ammo[L.item] = Math.min(AMMO_CAP[L.item], player.ammo[L.item] + add);
  }
  L.taken = true;
  scene.remove(L.mesh); scene.remove(L.beam);
  playPickup();
  if (NET.mp) NET.send({ t: 'loot', i: bestI });
  updateHud();
}

function useMed() {
  if (player.meds > 0 && player.hp < 100 && player.healCd <= 0) {
    player.meds--;
    player.hp = Math.min(100, player.hp + 45);
    player.healCd = 1.2;
    updateHud();
  }
}

/* ---------- touch controls ---------- */
var touchState = { moveX: 0, moveY: 0, firing: false, ads: false, crouch: false, prone: false };
function setupJoystick(elId, knobId, cb) {
  var el = document.getElementById(elId), knob = document.getElementById(knobId);
  var activeId = null, cx = 0, cy = 0;
  var R = 40;
  el.addEventListener('touchstart', function (e) {
    e.preventDefault(); audio();
    var t = e.changedTouches[0];
    activeId = t.identifier;
    var r = el.getBoundingClientRect();
    cx = r.left + r.width / 2; cy = r.top + r.height / 2;
  }, { passive: false });
  el.addEventListener('touchmove', function (e) {
    e.preventDefault();
    for (var i = 0; i < e.changedTouches.length; i++) {
      var t = e.changedTouches[i];
      if (t.identifier === activeId) {
        var dx = t.clientX - cx, dy = t.clientY - cy;
        var len = Math.hypot(dx, dy);
        if (len > R) { dx = dx / len * R; dy = dy / len * R; }
        knob.style.transform = 'translate(calc(-50% + ' + dx + 'px), calc(-50% + ' + dy + 'px))';
        cb(dx / R, dy / R);
      }
    }
  }, { passive: false });
  function end(e) {
    for (var i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === activeId) {
        activeId = null;
        knob.style.transform = 'translate(-50%,-50%)';
        cb(0, 0);
      }
    }
  }
  el.addEventListener('touchend', end);
  el.addEventListener('touchcancel', end);
}
setupJoystick('joyL', 'knobL', function (x, y) { touchState.moveX = x; touchState.moveY = y; });
setupJoystick('joyR', 'knobR', function (x, y) {
  if (Math.hypot(x, y) > 0.25) {
    player.yaw -= x * 0.05 * settings.sens;
    player.pitch = clamp(player.pitch - y * 0.03 * settings.sens, -1.1, 1.1);
  }
});
document.getElementById('btnFire').addEventListener('touchstart', function (e) { e.preventDefault(); audio(); touchState.firing = true; }, { passive: false });
document.getElementById('btnFire').addEventListener('touchend', function () { touchState.firing = false; });
document.getElementById('btnAct').addEventListener('touchstart', function (e) { e.preventDefault(); interactAction(); }, { passive: false });
document.getElementById('btnHeal').addEventListener('touchstart', function (e) { e.preventDefault(); useMed(); }, { passive: false });
document.getElementById('btnNade').addEventListener('touchstart', function (e) { e.preventDefault(); audio(); throwGrenade(); }, { passive: false });
document.getElementById('btnAds').addEventListener('touchstart', function (e) { e.preventDefault(); touchState.ads = !touchState.ads; document.getElementById('btnAds').style.background = touchState.ads ? 'rgba(255,180,60,.75)' : 'rgba(120,120,140,.5)'; }, { passive: false });
document.getElementById('btnProne').addEventListener('touchstart', function (e) { e.preventDefault(); touchState.prone = !touchState.prone; if (touchState.prone) touchState.crouch = false; document.getElementById('btnProne').style.background = touchState.prone ? 'rgba(255,180,60,.75)' : 'rgba(120,120,140,.5)'; }, { passive: false });
document.getElementById('btnCrouch').addEventListener('touchstart', function (e) { e.preventDefault(); touchState.crouch = !touchState.crouch; document.getElementById('btnCrouch').style.background = touchState.crouch ? 'rgba(255,180,60,.75)' : 'rgba(120,120,140,.5)'; }, { passive: false });

/* ---------- bot AI ---------- */
var perfNow = 0;
function nearestTown(x, z) {
  var best = null, bd = 1e9;
  for (var i = 0; i < towns.length; i++) {
    var d = dist2d(x, z, towns[i].x, towns[i].z);
    if (d < bd) { bd = d; best = towns[i]; }
  }
  return bd < 70 ? best : null;
}
function botThink(b, dt) {
  b.thinkCd -= dt;
  if (b.reloadT > 0) {
    b.reloadT -= dt;
    if (b.reloadT <= 0) b.mag = WEAPONS[b.weapon].mag;
  }
  var inZone = dist2d(b.x, b.z, zone.cx, zone.cz) < zone.r * 0.92;

  var target = null, bestD = 60;
  var enemies = [];
  if (player.alive) enemies.push(player);
  for (var i = 0; i < bots.length; i++) if (bots[i] !== b && bots[i].alive) enemies.push(bots[i]);
  for (var j = 0; j < enemies.length; j++) {
    var d = dist2d(b.x, b.z, enemies[j].x, enemies[j].z);
    if (d < bestD) { bestD = d; target = enemies[j]; }
  }

  if (!inZone) {
    var a = Math.atan2(zone.cx - b.x, zone.cz - b.z);
    b.x += Math.sin(a) * 6.2 * dt;
    b.z += Math.cos(a) * 6.2 * dt;
    b.yaw = a;
    b.state = 'rotate';
    if (b.thinkCd <= 0) b.thinkCd = 0.8;
  } else if (b.hp < 42 && target && bestD < 34) {
    b.state = 'retreat';
    var away = Math.atan2(b.x - target.x, b.z - target.z);
    var tx = b.x + Math.sin(away) * 30, tz = b.z + Math.cos(away) * 30;
    var nt = nearestTown(b.x, b.z);
    if (nt) { tx = nt.x; tz = nt.z; }
    var ra = Math.atan2(tx - b.x, tz - b.z);
    var zig = Math.sin(perfNow * 2.3 + b.z) * 0.5;
    b.x += Math.sin(ra + zig) * 5.4 * dt;
    b.z += Math.cos(ra + zig) * 5.4 * dt;
    b.yaw = ra;
    if (bestD > 24 && b.hp < 70) b.hp = Math.min(70, b.hp + 3.5 * dt);
  } else if (target && bestD < 45) {
    b.state = 'fight';
    b.yaw = Math.atan2(target.x - b.x, target.z - b.z);
    var strafe = Math.sin(perfNow * (1.2 + b.skill) + b.x) > 0 ? 1 : -1;
    var moveA = b.yaw + strafe * 1.25;
    var ideal = b.weapon === 'shotgun' ? 9 : b.weapon === 'sniper' ? 38 : 18;
    var sp = 4.4;
    if (bestD > ideal + 9) { moveA = b.yaw; sp = 4.8; }
    else if (bestD < ideal - 6) { moveA = b.yaw + Math.PI; sp = 3.2; }
    b.x += Math.sin(moveA) * sp * dt;
    b.z += Math.cos(moveA) * sp * dt;
    b.fireCd -= dt;
    if (b.reloadT <= 0 && b.fireCd <= 0) {
      if (b.mag <= 0) b.reloadT = WEAPONS[b.weapon].reload;
      else {
        b.fireCd = 60 / WEAPONS[b.weapon].rpm * rand(2.5, 4.5) / (0.6 + b.skill * 0.5);
        var w = WEAPONS[b.weapon];
        var dir = new THREE.Vector3(target.x - b.x, 0.1, target.z - b.z).normalize();
        var spr = 0.09 - b.skill * 0.05;
        var shots = w.pellets || 1;
        var targets = [];
        if (player.alive) targets.push(player);
        for (var q = 0; q < bots.length; q++) if (bots[q] !== b && bots[q].alive) targets.push(bots[q]);
        for (var s2 = 0; s2 < shots; s2++) {
          var dd = dir.clone();
          dd.x += rand(-spr, spr); dd.z += rand(-spr, spr);
          dd.normalize();
          hitscan(b, dd, w, targets, 0.8);
        }
      }
    }
  } else {
    if (b.thinkCd <= 0) {
      b.thinkCd = rand(2, 5);
      var tw = towns[randi(0, towns.length - 1)];
      var gx, gz;
      if (Math.random() < 0.5) { gx = tw.x + rand(-20, 20); gz = tw.z + rand(-20, 20); }
      else { gx = clamp(zone.cx + rand(-zone.r, zone.r) * 0.7, -HALF + 2, HALF - 2); gz = clamp(zone.cz + rand(-zone.r, zone.r) * 0.7, -HALF + 2, HALF - 2); }
      if (dist2d(gx, gz, zone.cx, zone.cz) < zone.r) { b.wanderX = gx; b.wanderZ = gz; }
      else { b.wanderX = zone.cx; b.wanderZ = zone.cz; }
    }
    var wd = dist2d(b.x, b.z, b.wanderX, b.wanderZ);
    if (wd > 2) {
      var wa = Math.atan2(b.wanderX - b.x, b.wanderZ - b.z);
      b.x += Math.sin(wa) * 4.6 * dt;
      b.z += Math.cos(wa) * 4.6 * dt;
      b.yaw = wa;
    }
    for (var li = 0; li < loot.length; li++) {
      var L = loot[li];
      if (L.taken) continue;
      if (dist2d(b.x, b.z, L.x, L.z) < 2) {
        if (L.kind === 'nade') continue;
        L.taken = true; scene.remove(L.mesh); scene.remove(L.beam);
        if (L.kind === 'armor') b.armor = Math.min(100, b.armor + 50);
        if (L.kind === 'med') b.hp = Math.min(100, b.hp + 40);
        if (L.kind === 'weapon' && Math.random() < 0.5) { b.weapon = L.item; b.mag = WEAPONS[L.item].mag; updateGunVisual(b); }
        break;
      }
    }
    if (b.hp < 100) b.hp = Math.min(100, b.hp + 1.2 * dt);
  }
  resolveCollision(b);
}

/* ---------- HUD ---------- */
function addFeed(txt) {
  var kf = document.getElementById('killfeed');
  var d = document.createElement('div');
  d.textContent = txt;
  kf.insertBefore(d, kf.firstChild);
  setTimeout(function () { d.remove(); }, 5200);
  while (kf.children.length > 5) kf.removeChild(kf.lastChild);
}
function weaponLabel(key) { return key ? WEAPONS[key].name : 'খালি'; }
function updateHud() {
  var $ = function (id) { return document.getElementById(id); };
  $('hpFill').style.width = clamp(player.hp, 0, 100) + '%';
  $('hpTxt').textContent = Math.ceil(clamp(player.hp, 0, 100));
  $('armorFill').style.width = clamp(player.armor, 0, 100) + '%';
  $('armorTxt').textContent = Math.ceil(player.armor) + (player.helmet ? ' 🪖' : '');
  var w = currentWeapon();
  if (w) {
    var W = WEAPONS[w];
    $('ammoBox').innerHTML = (player.mags[w] || 0) + ' <small>/ ' + player.ammo[W.ammoType] + '</small>';
  } else {
    $('ammoBox').innerHTML = '— <small>অস্ত্র নেই</small>';
  }
  $('slot1').querySelector('.wname').textContent = weaponLabel(player.weapons[0]);
  $('slot2').querySelector('.wname').textContent = weaponLabel(player.weapons[1]);
  $('slot1').classList.toggle('active', player.slot === 0);
  $('slot2').classList.toggle('active', player.slot === 1);
  $('killNum').textContent = player.kills;
  var nadeEl = document.getElementById('nadeNum');
  if (nadeEl) nadeEl.textContent = player.grenades;
}
function updateAliveHud() { document.getElementById('aliveNum').textContent = aliveCount(); }

/* ---------- scoreboard (Tab) ---------- */
function buildScoreboard() {
  var el = document.getElementById('scoreboard');
  if (!el) return;
  var rows = [{ name: player.name, kills: player.kills, alive: player.alive, me: true }];
  var list = NET.mp ? remotes : bots;
  for (var i = 0; i < list.length; i++) {
    rows.push({ name: list[i].name, kills: list[i].kills, alive: list[i].alive, me: false });
  }
  rows.sort(function (a, b) { return b.kills - a.kills; });
  var html = '<h3>🏆 স্কোরবোর্ড</h3><table><tr><th>#</th><th>খেলোয়াড়</th><th>কিল</th><th>অবস্থা</th></tr>';
  for (var j = 0; j < rows.length; j++) {
    html += '<tr class="' + (rows[j].me ? 'me' : '') + (rows[j].alive ? '' : ' dead') + '"><td>' + (j + 1) +
      '</td><td>' + rows[j].name + '</td><td>' + rows[j].kills + '</td><td>' + (rows[j].alive ? 'জীবিত' : 'বাদ') + '</td></tr>';
  }
  el.innerHTML = html + '</table>';
  el.style.display = 'block';
}
function hideScoreboard() {
  var el = document.getElementById('scoreboard');
  if (el) el.style.display = 'none';
}

/* ---------- minimap ---------- */
var mm = document.getElementById('minimap'), mmx = mm.getContext('2d');
function drawMinimap() {
  var S = 140, k = S / MAP_SIZE;
  mmx.clearRect(0, 0, S, S);
  mmx.fillStyle = '#22331f';
  mmx.fillRect(0, 0, S, S);
  mmx.fillStyle = '#7a7f6a';
  for (var i = 0; i < towns.length; i++) mmx.fillRect(S / 2 + towns[i].x * k - 2, S / 2 + towns[i].z * k - 2, 4, 4);
  mmx.strokeStyle = '#54a0ff'; mmx.lineWidth = 1.5;
  mmx.beginPath();
  mmx.arc(S / 2 + zone.cx * k, S / 2 + zone.cz * k, zone.r * k, 0, Math.PI * 2);
  mmx.stroke();
  if (!zone.waiting && zone.phase < PHASES.length) {
    mmx.strokeStyle = '#ffffff'; mmx.setLineDash([2, 2]);
    mmx.beginPath();
    mmx.arc(S / 2 + zone.tx * k, S / 2 + zone.tz * k, zone.tr * k, 0, Math.PI * 2);
    mmx.stroke();
    mmx.setLineDash([]);
  }
  if (redzone.active) {
    mmx.strokeStyle = '#ff4030'; mmx.lineWidth = 1.5;
    mmx.beginPath();
    mmx.arc(S / 2 + redzone.x * k, S / 2 + redzone.z * k, redzone.r * k, 0, Math.PI * 2);
    mmx.stroke();
  }
  if (airdrop.state === 'landed' && !airdrop.opened) {
    mmx.fillStyle = '#ff5a3c';
    mmx.fillRect(S / 2 + airdrop.x * k - 3, S / 2 + airdrop.z * k - 3, 6, 6);
  }
  mmx.fillStyle = '#ffd76a';
  for (var l = 0; l < loot.length; l++) {
    if (!loot[l].taken) mmx.fillRect(S / 2 + loot[l].x * k - 1, S / 2 + loot[l].z * k - 1, 2, 2);
  }
  if (player.alive) {
    mmx.fillStyle = '#4cd137';
    mmx.beginPath();
    mmx.arc(S / 2 + player.x * k, S / 2 + player.z * k, 3, 0, Math.PI * 2);
    mmx.fill();
  }
}

/* ---------- camera ---------- */
var scopeVisible = false;
var scopeEl = document.getElementById('scopeOverlay');
var crosshairEl = document.getElementById('crosshair');
function updateCamera() {
  if (drop.active && player.y > 0.01) {
    var ddx = Math.sin(player.yaw), ddz = Math.cos(player.yaw);
    if (drop.stage === 'plane') {
      camera.position.set(player.x - drop.dx * 24, 128, player.z - drop.dz * 24);
      camera.lookAt(player.x + drop.dx * 110, 0, player.z + drop.dz * 110);
    } else {
      camera.position.set(player.x - ddx * 7, player.y + 6.5, player.z - ddz * 7);
      camera.lookAt(player.x, player.y - 5, player.z);
    }
    if (camera.fov !== 70) { camera.fov = 70; camera.updateProjectionMatrix(); }
    if (scopeEl && scopeVisible) {
      scopeVisible = false;
      scopeEl.style.display = 'none';
      if (crosshairEl) crosshairEl.style.display = 'block';
    }
    return;
  }
  var pCr2 = player.crouch || touchState.crouch, pAds2 = player.ads || touchState.ads, pPr2 = player.prone || touchState.prone;
  var eyeY = pPr2 ? 0.55 : (pCr2 ? 1.15 : 1.62), back = pAds2 ? 3.2 : 4.2;
  var scoped = pAds2 && currentWeapon() === 'sniper';
  var targetFov = scoped ? 20 : (pAds2 ? 52 : 70);
  if (Math.abs(camera.fov - targetFov) > 0.2) { camera.fov += (targetFov - camera.fov) * 0.18; camera.updateProjectionMatrix(); }
  if (scopeEl && scoped !== scopeVisible) {
    scopeVisible = scoped;
    scopeEl.style.display = scoped ? 'block' : 'none';
    if (crosshairEl) crosshairEl.style.display = scoped ? 'none' : 'block';
  }
  var cx = player.x - Math.sin(player.yaw) * Math.cos(player.pitch) * back;
  var cy = player.y + eyeY - Math.sin(player.pitch) * back + 1.0;
  var cz = player.z - Math.cos(player.yaw) * Math.cos(player.pitch) * back;
  camera.position.set(cx, Math.max(0.6, cy), cz);
  camera.lookAt(new THREE.Vector3(
    player.x + Math.sin(player.yaw) * 8,
    player.y + eyeY + Math.sin(player.pitch) * 8,
    player.z + Math.cos(player.yaw) * 8
  ));
}

/* ---------- multiplayer (online) ---------- */
var remotes = [];
var NET = {
  ws: null, mp: false, id: 0, rng: null, names: {}, status: 'off', myName: '',
  send: function (o) {
    try { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(o)); } catch (e) {}
  },
  connect: function (cb) {
    var self = this;
    try {
      var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
      var ws = new WebSocket(proto + location.host + '/ws');
      self.ws = ws; self.status = 'connecting';
      ws.onopen = function () {
        self.status = 'open';
        self.send({ t: 'join', name: self.myName });
        if (cb) cb(true);
      };
      ws.onmessage = function (ev) {
        try { self.onMsg(JSON.parse(ev.data)); } catch (e) {}
      };
      ws.onerror = function () { self.status = 'error'; if (cb) cb(false); };
      ws.onclose = function () { self.status = 'closed'; self.mp = false; };
    } catch (e) { self.status = 'error'; if (cb) cb(false); }
  },
  onMsg: function (m) {
    var self = NET;
    if (m.t === 'welcome') { self.id = m.id; self.myName = m.name; }
    else if (m.t === 'lobby') netUpdateLobby(m);
    else if (m.t === 'start') { self.mp = true; self.rng = mulberry32(m.seed); startMatch({ mp: true, seed: m.seed, roster: m.players }); }
    else if (m.t === 'state') netOnState(m);
    else if (m.t === 'shot') netOnShot(m);
    else if (m.t === 'hit' && m.to === self.id) netOnHit(m);
    else if (m.t === 'revived' && m.to === self.id) netOnRevive(m);
    else if (m.t === 'knock') netOnKnock(m);
    else if (m.t === 'loot') {
      var L = loot[m.i];
      if (L && !L.taken) { L.taken = true; scene.remove(L.mesh); scene.remove(L.beam); }
    }
    else if (m.t === 'dead') netOnDead(m);
    else if (m.t === 'leave') netOnLeave(m);
  }
};
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function makeRemote(p) {
  var r = {
    netId: p.id, isPlayer: false, name: p.name,
    x: p.x, z: p.z, tx: p.x, tz: p.z, yaw: p.yaw || 0,
    hp: 100, armor: 0, alive: true, weapon: 'pistol', mag: 0,
    fireCd: 0, reloadT: 0, kills: 0, moving: false, y: p.y || 0, chute: false, knocked: false, helmet: false,
    mesh: makeCharacterMesh(SHIRT_TONES[randi(0, SHIRT_TONES.length - 1)])
  };
  r.chuteMesh = makeChute();
  r.mesh.add(r.chuteMesh);
  r.mesh.visible = false;
  scene.add(r.mesh);
  return r;
}
function netRemoteById(id) {
  for (var i = 0; i < remotes.length; i++) if (remotes[i].netId === id) return remotes[i];
  return null;
}
function netOnState(m) {
  var r = netRemoteById(m.id);
  if (!r) { r = makeRemote(m); remotes.push(r); updateAliveHud(); }
  r.tx = m.x; r.tz = m.z; r.yaw = m.yaw;
  r.y = m.y || 0;
  r.chute = !!m.ch;
  r.knocked = !!m.kn;
  if (r.chuteMesh) r.chuteMesh.visible = r.y > 0.01 && r.y < 75;
  r.mesh.visible = r.alive;
  r.moving = !!m.mv;
  if (r.alive && m.hp <= 0) { r.alive = false; r.mesh.visible = false; spawnBloodPool(r.x, r.z); updateAliveHud(); }
  r.hp = m.hp;
}
function netOnShot(m) {
  var r = netRemoteById(m.id);
  if (!r || !r.alive) return;
  var dir = new THREE.Vector3(Math.sin(m.yaw), 0, Math.cos(m.yaw));
  var from = new THREE.Vector3(m.x, 1.4, m.z);
  tracer(from, from.clone().add(dir.multiplyScalar(45)));
  spawnMuzzleFlash(m.x + Math.sin(m.yaw) * 0.8, 1.4, m.z + Math.cos(m.yaw) * 0.8);
  var d = dist2d(m.x, m.z, player.x, player.z);
  if (d < 95) playShot(m.w, clamp(1 - d / 95, 0.04, 0.75));
}
function netOnHit(m) {
  if (!player.alive || matchState !== 'running') return;
  applyDamage(player, m.dmg, netRemoteById(m.from) || null, m.h);
}
function netOnRevive(m) {
  if (!player.knocked) return;
  player.knocked = false; player.knockT = 0; player.hp = 60;
  player.mesh.rotation.z = 0;
  addFeed('🩹 ' + (NET.names[m.by] || 'বন্ধু') + ' আপনাকে তুলে দিয়েছেন!');
  updateHud();
}
function netOnKnock(m) {
  var r = netRemoteById(m.id);
  if (r) { r.knocked = true; addFeed('🩸 ' + (NET.names[m.by] || '?') + ' → ' + r.name + ' (নক!)'); }
}
function netOnDead(m) {
  var r = netRemoteById(m.id);
  if (r && r.alive) {
    r.alive = false;
    r.mesh.visible = false;
    spawnBloodBurst(r.x, r.z, true);
    spawnBloodPool(r.x, r.z);
    var k = NET.names[m.by];
    addFeed('\ud83d\udc80 ' + (k || '?') + ' \u2192 ' + r.name);
    updateAliveHud();
    checkWin();
  }
}
function netOnLeave(m) {
  var r = netRemoteById(m.id);
  if (r) {
    scene.remove(r.mesh);
    remotes.splice(remotes.indexOf(r), 1);
    updateAliveHud();
  }
}
function netUpdateLobby(m) {
  NET.names = {};
  for (var i = 0; i < m.players.length; i++) NET.names[m.players[i].id] = m.players[i].name;
  var el = document.getElementById('mpStatus');
  if (el) el.textContent = '\u0985\u09a8\u09b2\u09be\u0987\u09a8 \u09b2\u09ac\u09cd\u09ac\u09c7: ' + m.players.length + ' \u099c\u09a8 \u2014 ' + (m.players.length >= 2 ? '\u09ae\u09cd\u09af\u09be\u099a \u09b6\u09c1\u09b0\u09c1 \u09b9\u099a\u09cd\u099b\u09c7...' : '\u0985\u09a8\u09cd\u09af \u09aa\u09cd\u09b2\u09c7\u09af\u09bc\u09be\u09b0\u09c7\u09b0 \u0985\u09aa\u09c7\u0995\u09cd\u09b7\u09be\u09af\u09bc...');
}
var netSendCd = 0;
function netTick(dt) {
  netSendCd -= dt;
  for (var i = 0; i < remotes.length; i++) {
    var r = remotes[i];
    var k = clamp(dt * 10, 0, 1);
    r.x += (r.tx - r.x) * k;
    r.z += (r.tz - r.z) * k;
    r.mesh.position.set(r.x, r.knocked ? 0.35 : (r.y || 0), r.z);
    r.mesh.rotation.y = r.yaw;
    r.mesh.rotation.z = r.knocked ? Math.PI / 2 : 0;
    animateCharacter(r.mesh, r.moving && r.alive && !r.knocked, perfNow + i, 9);
  }
  if (netSendCd <= 0 && player.alive && matchState === 'running') {
    netSendCd = 1 / 12;
    NET.send({
      t: 'state',
      x: Math.round(player.x * 10) / 10,
      z: Math.round(player.z * 10) / 10,
      yaw: Math.round(player.yaw * 100) / 100,
      y: Math.round(player.y),
      ch: player.chute ? 1 : 0,
      kn: player.knocked ? 1 : 0,
      mv: Math.hypot(player.x - (player.lastNetX || player.x), player.z - (player.lastNetZ || player.z)) > 0.01,
      hp: Math.ceil(player.hp)
    });
    player.lastNetX = player.x; player.lastNetZ = player.z;
  }
}
function netBackToLobby() {
  matchState = 'lobby';
  document.getElementById('deathScreen').style.display = 'none';
  document.getElementById('winScreen').style.display = 'none';
  document.getElementById('hud').style.display = 'none';
  document.getElementById('startScreen').style.display = 'flex';
  document.getElementById('touchUI').style.display = 'none';
  NET.mp = false;
  NET.send({ t: 'join', name: NET.myName });
}

/* ---------- match flow ---------- */
var matchState = 'lobby';

function startMatch(opts) {
  var mp = !!(opts && opts.mp);
  player.x = rand(-HALF * 0.6, HALF * 0.6); player.z = rand(-HALF * 0.6, HALF * 0.6);
  if (mp && opts.roster) {
    for (var rp = 0; rp < opts.roster.length; rp++) {
      if (opts.roster[rp].id === NET.id) { player.x = opts.roster[rp].x; player.z = opts.roster[rp].z; }
    }
  }
  player.yaw = rand(0, Math.PI * 2); player.pitch = -0.1;
  player.hp = 100; player.armor = 0; player.alive = true;
  player.weapons = [null, null]; player.slot = 0;
  updateGunVisual(player);
  player.ammo = { light: 60, heavy: 0, shell: 0 };
  player.mags = {}; player.kills = 0; player.reloading = 0; player.fireCd = 0;
  player.meds = 1;
  player.grenades = 0; player.nadeCd = 0;
  player.y = 0; player.chute = false;
  if (player.chuteMesh) player.chuteMesh.visible = false;

  for (var i = 0; i < bots.length; i++) scene.remove(bots[i].mesh);
  bots.length = 0;
  for (var ri = 0; ri < remotes.length; ri++) scene.remove(remotes[ri].mesh);
  remotes.length = 0;
  if (!mp) {
    for (var j = 0; j < BOT_COUNT; j++) {
      var b = makeBot(j);
      var tries = 0;
      do {
        b.x = rand(-HALF * 0.8, HALF * 0.8); b.z = rand(-HALF * 0.8, HALF * 0.8);
        tries++;
      } while (dist2d(b.x, b.z, player.x, player.z) < 60 && tries < 30);
      b.dropX = b.x; b.dropZ = b.z;
      b.jumped = false; b.y = 0; b.chute = false;
      if (b.chuteMesh) b.chuteMesh.visible = false;
      b.mesh.visible = false;
      bots.push(b);
    }
  } else if (opts.roster) {
    for (var rr = 0; rr < opts.roster.length; rr++) {
      if (opts.roster[rr].id !== NET.id) remotes.push(makeRemote(opts.roster[rr]));
    }
  }

  for (var l = 0; l < loot.length; l++) { scene.remove(loot[l].mesh); scene.remove(loot[l].beam); }
  loot.length = 0;
  for (var gi = 0; gi < grenades.length; gi++) scene.remove(grenades[gi].mesh);
  grenades.length = 0;
  if (mp && NET.rng) {
    var realRandom = Math.random;
    Math.random = NET.rng;
    populateLoot();
    Math.random = realRandom;
  } else populateLoot();

  airdrop.state = 'none'; airdrop.timer = 30; airdrop.opened = false;
  if (airdrop.crate) {
    airdrop.crate.visible = false; airdrop.chute.visible = false;
    for (var as = 0; as < airdrop.smoke.length; as++) airdrop.smoke[as].visible = false;
  }
  redzone.active = false; redzone.next = 40;
  if (redzone.wall) redzone.wall.visible = false;
  player.ads = false; player.crouch = false; player.prone = false; player.knocked = false; player.helmet = false; player.recoilP = 0; player.vy = 0;
  var ra = (mp && NET.rng ? NET.rng : Math.random)() * Math.PI * 2;
  drop.dx = Math.sin(ra); drop.dz = Math.cos(ra);
  var dropOff = ((mp && NET.rng ? NET.rng : Math.random)() * 240 - 120);
  drop.px = -drop.dx * (HALF + 70) + Math.cos(ra) * dropOff;
  drop.pz = -drop.dz * (HALF + 70) - Math.sin(ra) * dropOff;
  drop.t = 0; drop.stage = 'plane'; drop.active = true;
  drop.planeMesh.visible = true;
  drop.planeMesh.position.set(drop.px, 120, drop.pz);
  drop.planeMesh.rotation.y = Math.atan2(drop.dx, drop.dz);
  player.x = drop.px; player.z = drop.pz; player.y = 120;
  player.mesh.visible = false;

  player.inVehicle = null;
  for (var vv = 0; vv < vehicles.length; vv++) {
    var veh = vehicles[vv];
    veh.occupied = false; veh.speed = 0;
    veh.x = veh.sx; veh.z = veh.sz; veh.yaw = veh.sy;
    veh.mesh.position.set(veh.sx, 0, veh.sz);
    veh.mesh.rotation.y = veh.sy;
  }

  zone.cx = 0; zone.cz = 0; zone.r = HALF * 1.15;
  zone.phase = 0; zone.waiting = true; zone.timer = PHASES[0].wait; zone.dps = 1;

  document.getElementById('killfeed').innerHTML = '';
  hideScoreboard();
  killCam.active = false;
  var kcEl0 = document.getElementById('killcam');
  if (kcEl0) kcEl0.style.display = 'none';
  document.getElementById('startScreen').style.display = 'none';
  document.getElementById('deathScreen').style.display = 'none';
  document.getElementById('winScreen').style.display = 'none';
  document.getElementById('hud').style.display = 'block';
  document.getElementById('touchUI').style.display = IS_TOUCH ? 'block' : 'none';
  matchState = 'running';
  updateHud(); updateAliveHud();
  addFeed('🛩️ বিমান থেকে লাফ দিন!');
  addFeed('🪂 ম্যাচ শুরু! লুট সংগ্রহ করুন');
}

function endMatch(won) {
  if (matchState !== 'running') return;
  matchState = 'over';
  if (document.exitPointerLock) document.exitPointerLock();
  hideScoreboard();
  if (scopeEl) { scopeEl.style.display = 'none'; scopeVisible = false; }
  if (crosshairEl) crosshairEl.style.display = 'block';
  document.getElementById('hud').style.display = 'none';
  var totalPlayers = NET.mp ? remotes.length + 1 : bots.length + 1;
  var rank = won ? 1 : aliveCount() + 1;
  var gained = player.kills * 120 + (won ? 500 : 0) + Math.max(0, totalPlayers - rank) * 8;
  profile.xp += gained; profile.matches++; profile.kills += player.kills;
  if (won) profile.wins++;
  saveProfile();
  var lv = levelOf(profile.xp), rk = rankOf(lv);
  var xpCur = profile.xp - xpForLevel(lv), xpNeed = xpForLevel(lv + 1) - xpForLevel(lv);
  var stats = 'র‍্যাঙ্ক: <b>#' + rank + '</b> &nbsp;•&nbsp; কিল: <b>' + player.kills + '</b> &nbsp;•&nbsp; মোট খেলোয়াড়: ' + totalPlayers;
  stats += '<br><span style="color:#7ec8e8">+' + gained + ' XP</span> — লেভেল <b>' + lv + '</b> <span style="color:' + rk.c + '">(' + rk.n + ')</span> • মোট XP: ' + profile.xp;
  if (won) {
    document.getElementById('winStats').innerHTML = stats;
    document.getElementById('winScreen').style.display = 'flex';
  } else {
    document.getElementById('resultStats').innerHTML = stats;
    if (killCam.active) {
      var kcEl = document.getElementById('killcam');
      var kw = killCam.killer && killCam.killer.weapon && WEAPONS[killCam.killer.weapon];
      if (kcEl) {
        kcEl.textContent = '☠ ' + killCam.killer.name + ' আপনাকে মেরেছে • ' + killCam.dist + ' মিটার' + (kw ? ' • ' + kw.name : '');
        kcEl.style.display = 'block';
      }
    } else {
      document.getElementById('deathScreen').style.display = 'flex';
    }
  }
}

function showDeathScreen() {
  var kcEl = document.getElementById('killcam');
  if (kcEl) kcEl.style.display = 'none';
  document.getElementById('deathScreen').style.display = 'flex';
}

document.getElementById('startBtn').addEventListener('click', function () { audio(); if (NET.mp) { NET.mp = false; } startMatch(); });
document.getElementById('retryBtn').addEventListener('click', function () { if (NET.ws && NET.status === 'open') netBackToLobby(); else startMatch(); });
document.getElementById('againBtn').addEventListener('click', function () { if (NET.ws && NET.status === 'open') netBackToLobby(); else startMatch(); });

/* ---------- main loop ---------- */
var lastT = performance.now();
var stepAcc = 0;
var zoneUiCd = 0;

function loop(t) {
  requestAnimationFrame(loop);
  var dt = Math.min(0.05, (t - lastT) / 1000);
  lastT = t;
  perfNow = t / 1000;
  if (matchState !== 'running') {
    if (killCam.active) {
      killCam.t -= dt;
      var kcK = killCam.killer;
      if (kcK) {
        camera.position.set(
          player.x + (kcK.x - player.x) * 0.25,
          Math.max(1.2, player.y + 4.5),
          player.z + (kcK.z - player.z) * 0.25 + 3
        );
        camera.lookAt(kcK.x, 1.2, kcK.z);
      }
      if (killCam.t <= 0) { killCam.active = false; showDeathScreen(); }
    }
    renderScene();
    return;
  }

  if (player.alive) {
    if (drop.active && player.y > 0.01) {
      updateDrop(dt);
    } else {
    if (player.inVehicle) driveVehicle(player.inVehicle, dt);
    if (!player.inVehicle) {
    var mx = 0, mz = 0;
    if (keys.KeyW || keys.ArrowUp) mz += 1;
    if (keys.KeyS || keys.ArrowDown) mz -= 1;
    if (keys.KeyA || keys.ArrowLeft) mx -= 1;
    if (keys.KeyD || keys.ArrowRight) mx += 1;
    mx += touchState.moveX; mz += -touchState.moveY;
    var len = Math.hypot(mx, mz);
    if (len > 1) { mx /= len; mz /= len; }
    var sprint = (keys.ShiftLeft || keys.ShiftRight) ? 1.45 : 1;
    var pCr = player.crouch || touchState.crouch, pAds = player.ads || touchState.ads, pPr = player.prone || touchState.prone;
    var pKn = player.knocked;
    var spdMul = (pPr ? 0.32 : pCr ? 0.55 : sprint) * (pAds ? 0.72 : 1) * (pKn ? 0.3 : 1);
    if (keys.Space && player.y <= 0.01 && !pCr && !pPr && !pKn && !player.inVehicle) player.vy = 5.2;
    var sinY = Math.sin(player.yaw), cosY = Math.cos(player.yaw);
    var prevPx = player.x, prevPz = player.z;
    player.x += (sinY * mz + cosY * mx) * player.speed * spdMul * dt;
    player.z += (cosY * mz - sinY * mx) * player.speed * spdMul * dt;
    if (player.y > 0.01 || player.vy > 0) {
      player.vy -= 22 * dt;
      player.y += player.vy * dt;
      if (player.y <= 0) { player.y = 0; player.vy = 0; playFootstep(); }
    }
    resolveCollision(player);
    player.mesh.position.set(player.x, pKn ? 0.35 : player.y, player.z);
    player.mesh.scale.y = pPr ? 0.3 : (pCr ? 0.72 : 1);
    player.mesh.scale.x = player.mesh.scale.z = pPr ? 1.25 : 1;
    player.mesh.rotation.y = player.yaw;
    animateCharacter(player.mesh, Math.hypot(player.x - prevPx, player.z - prevPz) > 0.01, perfNow, sprint > 1 ? 13 : 9);
    stepAcc += Math.hypot(player.x - prevPx, player.z - prevPz) * (sprint > 1 ? 1.3 : 1);
    if (stepAcc > 2.1) { stepAcc = 0; playFootstep(); }

    var w = currentWeapon();
    player.fireCd -= dt;
    if (player.reloading > 0) {
      player.reloading -= dt;
      if (player.reloading <= 0 && w) finishReloadPlayer(w);
    } else if (w) {
      var held = mouseDown || touchState.firing;
      if (WEAPONS[w].auto) {
        if (held) fireWeapon(player, w);
      } else if (held && !player.lastFireHeld) {
        fireWeapon(player, w);
      }
      if ((player.mags[w] || 0) <= 0 && held) startReload(player, w);
      player.lastFireHeld = held;
    }
    }
    }

    if (player.knocked) {
      player.knockT -= dt;
      if (player.knockT <= 0) { player.knocked = false; killEntity(player, player.lastAttacker || null); }
    }
    if (player.recoilP > 0) {
      var rec = Math.min(player.recoilP, player.recoilP * dt * 3.5 + 0.0001);
      player.pitch = clamp(player.pitch - rec, -1.1, 1.1);
      player.recoilP -= rec;
      if (player.recoilP < 0.0005) player.recoilP = 0;
    }

    player.healCd -= dt;
    player.nadeCd -= dt;

    if (player.y < 0.5 && dist2d(player.x, player.z, zone.cx, zone.cz) > zone.r) {
      player.hp -= zone.dps * dt;
      if (player.hp <= 0) killEntity(player, null);
    }

    var near = null;
    for (var n = 0; n < loot.length; n++) {
      if (!loot[n].taken && dist2d(player.x, player.z, loot[n].x, loot[n].z) < 2.6) { near = loot[n]; break; }
    }
    var nearVeh = player.inVehicle ? null : nearVehicle(3.2);
    var hintEl = document.getElementById('hint');
    if (player.knocked) {
      hintEl.style.display = 'block';
      hintEl.textContent = '🩸 নক! বন্ধু [E] চাপলে তুলে দেবে — ' + Math.ceil(player.knockT) + ' সেকেন্ড';
    } else if (drop.active) {
      hintEl.style.display = 'block';
      hintEl.textContent = drop.stage === 'plane' ? '[🔥] লাফ দিতে ক্লিক / Space চাপুন' : 'জয়স্টিক দিয়ে নামার জায়গা বেছে নিন';
    } else if (player.inVehicle) {
      hintEl.style.display = 'block';
      hintEl.textContent = '[E] গাড়ি থেকে নামুন';
    } else if (redzone.active && dist2d(player.x, player.z, redzone.x, redzone.z) < redzone.r) {
      hintEl.style.display = 'block';
      hintEl.textContent = '🧨 রেড জোন — দ্রুত সরে যান!';
    } else if (airdrop.state === 'landed' && !airdrop.opened && dist2d(player.x, player.z, airdrop.x, airdrop.z) < 2.8) {
      hintEl.style.display = 'block';
      hintEl.textContent = '[E] এয়ার ড্রপ খুলুন';
    } else if (nearVeh) {
      hintEl.style.display = 'block';
      hintEl.textContent = '[E] গাড়িতে ওঠুন';
    } else if (near) {
      hintEl.style.display = 'block';
      hintEl.textContent = near.kind === 'weapon' ? '[E] ' + WEAPONS[near.item].name + ' নিন' : '[E] ' + LOOT_LABEL[near.kind] + ' নিন';
    } else hintEl.style.display = 'none';
  }

  for (var bi = 0; !NET.mp && bi < bots.length; bi++) {
    var b = bots[bi];
    if (!b.alive) continue;
    var prevBx = b.x, prevBz = b.z;
    if (b.y > 0.01) {
      updateBotDrop(b, dt);
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.rotation.y = b.yaw;
      continue;
    }
    if (redzone.active && dist2d(b.x, b.z, redzone.x, redzone.z) < redzone.r + 4) {
      var fa = Math.atan2(b.x - redzone.x, b.z - redzone.z);
      b.x += Math.sin(fa) * 5.2 * dt;
      b.z += Math.cos(fa) * 5.2 * dt;
      b.yaw = fa;
      resolveCollision(b);
    } else botThink(b, dt);
    b.mesh.position.set(b.x, 0, b.z);
    b.mesh.rotation.y = b.yaw;
    animateCharacter(b.mesh, Math.hypot(b.x - prevBx, b.z - prevBz) > 0.01, perfNow + b.x * 0.7, 9);
    if (b.y < 0.5 && dist2d(b.x, b.z, zone.cx, zone.cz) > zone.r) {
      b.hp -= zone.dps * dt;
      if (b.hp <= 0) killEntity(b, null);
    }
  }

  if (NET.mp) netTick(dt);

  updateZone(dt);
  updateAirdrop(dt);
  updateRedzone(dt);
  updateGrenades(dt);

  for (var cc2 = 0; cc2 < clouds.length; cc2++) {
    clouds[cc2].position.x += dt * 2;
    if (clouds[cc2].position.x > 550) clouds[cc2].position.x = -550;
  }
  sun.position.set(player.x + 120, 200, player.z + 80);
  sun.target.position.set(player.x, 0, player.z);
  zoneWall.material.opacity = 0.11 + Math.sin(perfNow * 2) * 0.035;
  water.position.y = -0.4 + Math.sin(perfNow * 0.6) * 0.05;
  if (water.material.normalMap) water.material.normalMap.offset.y = perfNow * 0.01;

  for (var bd = bloodDrops.length - 1; bd >= 0; bd--) {
    var d = bloodDrops[bd];
    d.life -= dt;
    if (d.mesh.position.y > 0.06) {
      d.vy -= 9.8 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      if (d.mesh.position.y <= 0.06) d.mesh.position.y = 0.06;
    } else {
      d.mesh.material.opacity = Math.max(0, d.life / 2 * 0.9);
    }
    if (d.life <= 0) {
      scene.remove(d.mesh);
      bloodDrops.splice(bd, 1);
    }
  }
  for (var ef = effects.length - 1; ef >= 0; ef--) {
    var e = effects[ef];
    e.life -= dt;
    if (e.life < e.fadeAfter) e.mesh.material.opacity = Math.max(0, e.mesh.material.opacity - dt * 0.25);
    if (e.life <= 0) {
      scene.remove(e.mesh);
      effects.splice(ef, 1);
    }
  }

  for (var tr = tracers.length - 1; tr >= 0; tr--) {
    tracers[tr].life -= dt;
    if (tracers[tr].life <= 0) {
      scene.remove(tracers[tr].line);
      tracers.splice(tr, 1);
    }
  }
  for (var lo = 0; lo < loot.length; lo++) {
    if (!loot[lo].taken) {
      loot[lo].mesh.rotation.y += dt * 1.5;
      loot[lo].mesh.position.y = 0.5 + Math.sin(perfNow * 2 + loot[lo].x) * 0.08;
    }
  }

  zoneUiCd -= dt;
  if (zoneUiCd <= 0) {
    zoneUiCd = 0.25;
    var $ = function (id) { return document.getElementById(id); };
    var m = Math.max(0, Math.ceil(zone.timer));
    if (zone.phase >= PHASES.length) {
      $('zoneLabel').textContent = 'ফাইনাল জোন';
      $('zoneTimer').textContent = '—';
      $('zoneTimer').classList.remove('danger');
    } else {
      $('zoneLabel').textContent = zone.waiting ? 'জোন সংকুচিত হবে' : 'জোন সংকুচিত হচ্ছে';
      $('zoneTimer').textContent = Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0');
      $('zoneTimer').classList.toggle('danger', !zone.waiting);
    }
    updateHud();
    drawMinimap();
  }

  updateCamera();
  renderScene();
}
requestAnimationFrame(loop);

addEventListener('resize', function () {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  if (composer) composer.setSize(innerWidth, innerHeight);
});

/* ---------- menus: settings, profile, multiplayer ---------- */
function updateProfileBadge() {
  var el = document.getElementById('profileBadge');
  if (!el) return;
  var lv = levelOf(profile.xp), rk = rankOf(lv);
  var xpCur = profile.xp - xpForLevel(lv), xpNeed = xpForLevel(lv + 1) - xpForLevel(lv);
  var pct = Math.min(100, Math.round(xpCur / xpNeed * 100));
  el.innerHTML = '<span style="color:' + rk.c + ';font-weight:bold">' + rk.n + '</span> • লেভেল ' + lv +
    ' • XP: ' + profile.xp + ' • জয়: ' + profile.wins + '/' + profile.matches +
    '<div style="background:#2a3340;height:6px;border-radius:3px;margin-top:6px;overflow:hidden"><div style="background:' + rk.c + ';height:6px;width:' + pct + '%"></div></div>';
}
function bindMenu() {
  var sm = document.getElementById('settingsModal');
  var sBtn = document.getElementById('settingsBtn');
  var sClose = document.getElementById('settingsClose');
  var sensR = document.getElementById('sensRange'), sensV = document.getElementById('sensVal');
  var volR = document.getElementById('volRange'), volV = document.getElementById('volVal');
  var qSel = document.getElementById('qualitySel');
  if (!sm || !sBtn) return;
  sensR.value = settings.sens; sensV.textContent = settings.sens.toFixed(1);
  volR.value = Math.round(settings.vol * 100); volV.textContent = Math.round(settings.vol * 100) + '%';
  qSel.value = settings.quality;
  sBtn.addEventListener('click', function () { sm.style.display = 'flex'; });
  sClose.addEventListener('click', function () { sm.style.display = 'none'; });
  sensR.addEventListener('input', function () { settings.sens = parseFloat(sensR.value); sensV.textContent = settings.sens.toFixed(1); saveSettings(); });
  volR.addEventListener('input', function () { settings.vol = parseInt(volR.value, 10) / 100; volV.textContent = volR.value + '%'; saveSettings(); });
  qSel.addEventListener('change', function () { settings.quality = qSel.value; saveSettings(); });
  var mpBtn = document.getElementById('mpBtn');
  if (mpBtn) mpBtn.addEventListener('click', function () {
    if (NET.status === 'open') return;
    var st = document.getElementById('mpStatus');
    if (st) st.textContent = 'সার্ভারের সাথে যোগ হচ্ছে...';
    NET.connect(function (ok) {
      if (st && !ok) st.textContent = 'সার্ভার পাওয়া যায়নি — নিজের সার্ভার চালু করুন (start-windows.bat) এবং সেই অ্যাড্রেস দিয়ে খুলুন।';
    });
  });
}
bindMenu();
updateProfileBadge();
applySettings();
