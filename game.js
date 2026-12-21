import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ============================================================
   AYARLAR
   ============================================================ */
const DEFAULT_SETTINGS = {
  sensitivity: 1.0,
  autoFire: true,
  gunFlip: false,
  carFlip: false,
  sound: true,
  btnScale: 1.0,
  btnAlpha: 0.85,
  buttons: {
    joy: [16, 80],
    jump: [80, 70],
    run: [56, 84],
    fire: [82, 84],
    car: [50, 72]
  }
};

const SETTINGS_KEY = 're_highway_settings_v2';

function loadSettings() {
  const d = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return d;
    const s = JSON.parse(raw);
    const out = { ...d, ...s };
    out.buttons = { ...d.buttons, ...(s.buttons || {}) };
    return out;
  } catch { return d; }
}
function saveSettings() {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {}
}
const settings = loadSettings();

/* ============================================================
   SAHNE
   ============================================================ */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x38bdf8);
scene.fog = new THREE.Fog(0x7dd3fc, 120, 680);

const BASE_FOV = 68;
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.05, 2200);
camera.position.set(0, 1.65, 0);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.6));
const sun = new THREE.DirectionalLight(0xfffbeb, 1.85);
sun.position.set(80, 140, 60);
scene.add(sun);

/* ============================================================
   YÜKLEME
   ============================================================ */
const loadingText = document.getElementById('loading-text');
const loadingFill = document.getElementById('loading-fill');
const startBtn = document.getElementById('start-btn');

const MODEL_FILES = ['hight.glb', 'gun.glb', 'fps1.glb', 'car.glb'];
const failedModels = [];
let settledModels = 0;
let gameReady = false;

function setLoadingText(t) { if (loadingText) loadingText.textContent = t; }
function setLoadingProgress(p) { if (loadingFill) loadingFill.style.width = Math.max(0, Math.min(100, p)) + '%'; }

function markModelSettled(file, ok) {
  settledModels++;
  if (!ok) failedModels.push(file);
  setLoadingProgress(Math.round((settledModels / MODEL_FILES.length) * 100));
  setLoadingText(`Yükleniyor: ${file} (${settledModels}/${MODEL_FILES.length})`);
  if (settledModels >= MODEL_FILES.length) finishLoading();
}

function finishLoading() {
  if (gameReady) return;
  gameReady = true;
  startBtn.disabled = false;
  setLoadingProgress(100);
  setLoadingText(
    failedModels.length
      ? `Yedek mod aktif (${failedModels.join(', ')} eksik) — başlayabilirsin.`
      : 'Hazır! Oyuna başlayabilirsin.'
  );
}

setTimeout(() => { if (!gameReady) finishLoading(); }, 6000);

const loader = new GLTFLoader();
function safeLoadGLTF(url, label, onSuccess) {
  const timer = setTimeout(() => markModelSettled(label, false), 5500);
  loader.load(
    url,
    (gltf) => {
      clearTimeout(timer);
      try { onSuccess(gltf); markModelSettled(label, true); }
      catch (e) { console.warn(label, e); markModelSettled(label, false); }
    },
    undefined,
    (err) => { clearTimeout(timer); console.warn(label, err); markModelSettled(label, false); }
  );
}

/* ============================================================
   SONSUZ YENİLENEN OTOYOL (hight.glb)
   ============================================================ */
const highwayGroup = new THREE.Group();
scene.add(highwayGroup);

const CHUNK_COUNT = 3;
let chunkLength = 90;
let roadHalfWidth = 10;
const roadSurfaceY = 0;
let hightTemplate = null;
const roadChunks = [];

function createFallbackChunk(index) {
  const g = new THREE.Group();
  const road = new THREE.Mesh(
    new THREE.BoxGeometry(roadHalfWidth * 2, 0.4, chunkLength),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.9 })
  );
  road.position.y = -0.2;
  g.add(road);

  const grassL = new THREE.Mesh(
    new THREE.BoxGeometry(8, 0.35, chunkLength),
    new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.95 })
  );
  grassL.position.set(-(roadHalfWidth + 4), -0.22, 0);
  const grassR = grassL.clone();
  grassR.position.x = roadHalfWidth + 4;
  g.add(grassL, grassR);

  for (let z = -chunkLength / 2 + 8; z < chunkLength / 2; z += 18) {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.16, 6, 6),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.5 })
    );
    pole.position.set(-(roadHalfWidth + 0.8), 3, z);
    g.add(pole);
  }
  g.position.z = -index * chunkLength;
  return g;
}

function buildHighwayChunks() {
  for (const c of roadChunks) highwayGroup.remove(c);
  roadChunks.length = 0;

  for (let i = 0; i < CHUNK_COUNT; i++) {
    const chunk = hightTemplate ? hightTemplate.clone(true) : createFallbackChunk(i);
    chunk.position.set(0, 0, -i * chunkLength);
    highwayGroup.add(chunk);
    roadChunks.push(chunk);
  }
}

function updateHighwayChunks() {
  if (!roadChunks.length) return;
  const anchorZ = carMounted ? car.pos.z : player.position.z;
  const recycleThreshold = anchorZ + chunkLength * 0.8;

  let minZ = Infinity;
  for (const c of roadChunks) if (c.position.z < minZ) minZ = c.position.z;

  for (const c of roadChunks) {
    if (c.position.z > recycleThreshold) {
      minZ -= chunkLength;
      c.position.z = minZ;
    }
  }
}

buildHighwayChunks();

safeLoadGLTF('./hight.glb', 'hight.glb', (gltf) => {
  const raw = gltf.scene;
  raw.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(raw);
  const size = new THREE.Vector3();
  box.getSize(size);

  const orient = new THREE.Group();
  orient.add(raw);
  if (size.x > size.z * 1.25) orient.rotation.y = Math.PI / 2;
  orient.updateMatrixWorld(true);

  const oBox = new THREE.Box3().setFromObject(orient);
  const oSize = new THREE.Vector3();
  oBox.getSize(oSize);

  const targetLen = 90;
  const scale = targetLen / Math.max(oSize.z, 1);
  orient.scale.setScalar(scale);
  orient.updateMatrixWorld(true);

  const sBox = new THREE.Box3().setFromObject(orient);
  const sSize = new THREE.Vector3();
  const sCenter = new THREE.Vector3();
  sBox.getSize(sSize);
  sBox.getCenter(sCenter);

  orient.position.set(-sCenter.x, -sBox.max.y, -sCenter.z);

  const wrapper = new THREE.Group();
  wrapper.add(orient);

  chunkLength = Math.max(40, sSize.z);
  roadHalfWidth = Math.max(5.5, Math.min(28, sSize.x * 0.45));
  hightTemplate = wrapper;

  buildHighwayChunks();
  player.position.y = roadSurfaceY;
  car.pos.y = roadSurfaceY;
  car.group.position.y = roadSurfaceY;
});

/* ============================================================
   OYUNCU, SİLAH (KARŞIYA BAKAN) & fps1.glb
   ============================================================ */
const player = new THREE.Group();
player.position.set(0, 0, 0);
scene.add(player);

const fpsRig = new THREE.Group();
camera.add(fpsRig);

const muzzleLight = new THREE.PointLight(0xffb703, 0, 10);
muzzleLight.position.set(0.24, -0.16, -0.75);
fpsRig.add(muzzleLight);

const flashMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
const muzzleFlash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), flashMat);
muzzleFlash.position.set(0.24, -0.14, -0.72);
fpsRig.add(muzzleFlash);

let fpsGunPivot = null;
let fpsGunModel = null;
let fpsArmsNode = null;
let procArmsGroup = null;
let hasGun = true;

function createLimb(start, end, r1, r2, mat) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = Math.max(0.01, dir.length());
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r2, r1, len, 6), mat);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}

function buildNormalizedGun(gltfScene) {
  const finalGroup = new THREE.Group();
  const orient = new THREE.Group();
  orient.add(gltfScene.clone(true));
  finalGroup.add(orient);

  finalGroup.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(finalGroup);
  const size = new THREE.Vector3();
  box.getSize(size);
  orient.scale.setScalar(0.34 / Math.max(size.x, size.y, size.z, 0.001));

  finalGroup.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(finalGroup);
  const c2 = new THREE.Vector3();
  box2.getCenter(c2);
  orient.position.sub(c2);

  // Namlu karşıya (-Z) baksın
  orient.rotation.y = Math.PI;
  return finalGroup;
}

function buildProceduralArms(gunGroup) {
  const group = new THREE.Group();
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.09), gloveMat);
  rightHand.position.set(0.02, -0.08, 0.1);
  group.add(rightHand, createLimb(new THREE.Vector3(0.03, -0.09, 0.13), new THREE.Vector3(0.14, -0.28, 0.38), 0.035, 0.05, sleeveMat));

  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.075, 0.08), gloveMat);
  leftHand.position.set(-0.025, -0.07, -0.05);
  group.add(leftHand, createLimb(new THREE.Vector3(-0.03, -0.08, -0.02), new THREE.Vector3(-0.14, -0.26, 0.18), 0.033, 0.048, sleeveMat));

  gunGroup.add(group);
  return group;
}

safeLoadGLTF('./gun.glb', 'gun.glb', (gltf) => {
  fpsGunPivot = new THREE.Group();
  fpsGunModel = buildNormalizedGun(gltf.scene);
  fpsGunPivot.add(fpsGunModel);
  fpsGunPivot.position.set(0.24, -0.22, -0.5);
  fpsRig.add(fpsGunPivot);

  procArmsGroup = buildProceduralArms(fpsGunModel);
  procArmsGroup.visible = !fpsArmsNode;
  applyGunOrientation();
});

safeLoadGLTF('./fps1.glb', 'fps1.glb', (gltf) => {
  if (fpsArmsNode) fpsRig.remove(fpsArmsNode);

  const holder = new THREE.Group();
  const model = gltf.scene;
  model.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(model);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);

  model.scale.setScalar(0.38 / maxDim);
  model.updateMatrixWorld(true);

  const box2 = new THREE.Box3().setFromObject(model);
  const c = new THREE.Vector3();
  box2.getCenter(c);
  model.position.set(-c.x, -c.y, -c.z);

  holder.add(model);
  holder.position.set(0.12, -0.38, -0.36);
  holder.rotation.set(0.12, Math.PI, 0);

  fpsRig.add(holder);
  fpsArmsNode = holder;
  if (procArmsGroup) procArmsGroup.visible = false;
});

function applyGunOrientation() {
  if (fpsGunModel) fpsGunModel.rotation.y = settings.gunFlip ? 0 : Math.PI;
  if (fpsGunPivot) fpsGunPivot.position.x = settings.gunFlip ? -0.24 : 0.24;
}

/* ============================================================
   ARABA (car.glb) — 3. ŞAHIS KAMERA TAKİPLİ
   ============================================================ */
const car = {
  group: new THREE.Group(),
  holder: new THREE.Group(),
  ready: false,
  speed: 0,
  yaw: 0,
  steer: 0,
  pos: new THREE.Vector3(0, roadSurfaceY + 0.2, -9)
};
car.group.add(car.holder);
car.group.position.copy(car.pos);
scene.add(car.group);

function buildFallbackCar() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.9, 0.75, 4.1),
    new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35, metalness: 0.4 })
  );
  body.position.y = 0.65;
  const cabin = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.55, 2.0),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.6 })
  );
  cabin.position.set(0, 1.22, 0.15);
  g.add(body, cabin);
  return g;
}
car.holder.add(buildFallbackCar());

safeLoadGLTF('./car.glb', 'car.glb', (gltf) => {
  car.holder.clear();
  const orient = new THREE.Group();
  orient.add(gltf.scene);
  orient.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(orient);
  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.x > size.z * 1.15) orient.rotation.y = Math.PI / 2;
  orient.updateMatrixWorld(true);

  const box2 = new THREE.Box3().setFromObject(orient);
  const size2 = new THREE.Vector3();
  box2.getSize(size2);

  orient.scale.setScalar(4.1 / Math.max(size2.z, 0.001));
  orient.updateMatrixWorld(true);

  const box3 = new THREE.Box3().setFromObject(orient);
  const c3 = new THREE.Vector3();
  box3.getCenter(c3);
  orient.position.set(-c3.x, -box3.min.y, -c3.z);

  car.holder.add(orient);
  car.holder.rotation.y = settings.carFlip ? Math.PI : 0;
  car.ready = true;
});

function applyCarOrientation() {
  car.holder.rotation.y = settings.carFlip ? Math.PI : 0;
}

const thirdPersonCamPos = new THREE.Vector3();
const thirdPersonLookAt = new THREE.Vector3();
let camInitialized = false;

/* ============================================================
   HEDEFLER, EFEKTLER & SES
   ============================================================ */
const targets = [];
const TARGET_COUNT = 10;
let score = 0, combo = 0, comboTimer = 0;

const coreGeo = new THREE.OctahedronGeometry(0.65, 0);
const ringGeo = new THREE.TorusGeometry(0.88, 0.09, 6, 14);
const coreMatBase = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.2 });
const coreMatHit = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.0 });
const ringMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.6 });

function createTargetMesh() {
  const group = new THREE.Group();
  const coreMaterial = coreMatBase.clone();
  const core = new THREE.Mesh(coreGeo, coreMaterial);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;

  const barBg = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.12), new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide, depthWrite: false }));
  barBg.position.y = 1.2;
  const barFill = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.08), new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, depthWrite: false }));
  barFill.position.set(0, 1.2, 0.005);

  group.add(core, ring, barBg, barFill);
  group.userData = { core, ring, barBg, barFill, coreMaterial, hp: 3, maxHp: 3, alive: true, respawnTimer: 0, baseY: 2.6, phase: Math.random() * Math.PI * 2, hitFlash: 0 };
  return group;
}

function randomTargetPos() {
  const laneX = (Math.random() - 0.5) * Math.min(roadHalfWidth * 1.4, 12);
  const z = player.position.z - (22 + Math.random() * 68);
  const y = roadSurfaceY + 2.2 + Math.random() * 3.0;
  return { x: laneX, y, z };
}

function initTargets() {
  for (let i = 0; i < TARGET_COUNT; i++) {
    const t = createTargetMesh();
    const p = randomTargetPos();
    t.position.set(p.x, p.y, p.z);
    t.userData.baseY = p.y;
    scene.add(t);
    targets.push(t);
  }
}

const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1, 5);
tracerGeo.rotateX(Math.PI / 2);
const particles = [];
const particleGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);
const particleMatCache = {};

function spawnTracer(a, b) {
  const d = a.distanceTo(b);
  if (d < 0.3) return;
  const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, depthWrite: false }));
  m.position.copy(a).lerp(b, 0.5); m.lookAt(b); m.scale.set(1, 1, d);
  scene.add(m); tracers.push({ mesh: m, life: 0.08, maxLife: 0.08 });
}
function spawnParticles(pos, hex, count = 8, speed = 4) {
  if (!particleMatCache[hex]) particleMatCache[hex] = new THREE.MeshBasicMaterial({ color: hex });
  for (let i = 0; i < count; i++) {
    const p = new THREE.Mesh(particleGeo, particleMatCache[hex]);
    p.position.copy(pos);
    const v = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5) * 2).normalize().multiplyScalar(speed * (0.5 + Math.random()));
    scene.add(p); particles.push({ mesh: p, vel: v, life: 0.55, maxLife: 0.7 });
  }
}

let audioCtx = null, glockBuffer = null;
function initAudio() {
  if (!audioCtx) { const AC = window.AudioContext || window.webkitAudioContext; if (AC) audioCtx = new AC(); }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}
async function loadGlockSound() {
  if (!audioCtx || glockBuffer) return;
  try { const r = await fetch('./glockses.mp3'); if (r.ok) glockBuffer = await audioCtx.decodeAudioData(await r.arrayBuffer()); } catch {}
}

function playGunshotSound() {
  if (!settings.sound || !audioCtx) return;
  if (glockBuffer) {
    const s = audioCtx.createBufferSource();
    s.buffer = glockBuffer;
    s.playbackRate.value = 0.96 + Math.random() * 0.08;
    const g = audioCtx.createGain();
    g.gain.value = 0.6;
    s.connect(g).connect(audioCtx.destination);
    s.start(0);
    return;
  }

  const now = audioCtx.currentTime;
  const bs = Math.floor(audioCtx.sampleRate * 0.12);
  const buf = audioCtx.createBuffer(1, bs, audioCtx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < bs; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bs * 0.25));

  const noise = audioCtx.createBufferSource();
  noise.buffer = buf;

  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1800, now);
  filter.frequency.exponentialRampToValueAtTime(300, now + 0.1);

  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.35, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
  noise.connect(filter).connect(gain).connect(audioCtx.destination);
  noise.start(now);

  const osc = audioCtx.createOscillator(), og = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(160, now);
  osc.frequency.exponentialRampToValueAtTime(45, now + 0.08);
  og.gain.setValueAtTime(0.3, now);
  og.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
  osc.connect(og).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.1);
}

function playStepSound(running) {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator(), g = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(running ? 115 : 85, now);
  osc.frequency.exponentialRampToValueAtTime(38, now + 0.05);
  g.gain.setValueAtTime(running ? 0.07 : 0.04, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.065);
}

function playHitSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime, o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.frequency.setValueAtTime(980, now); g.gain.setValueAtTime(0.14, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
  o.connect(g).connect(audioCtx.destination); o.start(now); o.stop(now + 0.08);
}
function playExplosionSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime, o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = 'sawtooth'; o.frequency.setValueAtTime(120, now); o.frequency.exponentialRampToValueAtTime(32, now + 0.25);
  g.gain.setValueAtTime(0.25, now); g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
  o.connect(g).connect(audioCtx.destination); o.start(now); o.stop(now + 0.3);
}

/* ============================================================
   DURUM & UI
   ============================================================ */
let isPlaying = false, yaw = 0, pitch = -0.04, velY = 0, onGround = true;
const GRAVITY = -22, JUMP_SPEED = 7.4;
const keys = {};
let joyVec = { x: 0, y: 0 }, isRunning = false, isFiring = false, fireCooldown = 0;
let recoilKick = 0, recoilPitchKick = 0, cameraShake = 0, bobTimer = 0, stepAccum = 0;
let currentMoveSpeed = 0;
let carMounted = false, mountCooldown = 0, editingPositions = false;
const CAR = { MAX_SPEED: 38, MAX_REVERSE: 10, ACCEL: 15, BRAKE: 24, TURN_RATE: 1.75 };

const raycaster = new THREE.Raycaster(), screenCenter = new THREE.Vector2(0, 0);

const menuEl = document.getElementById('menu-screen');
const settingsEl = document.getElementById('settings-screen');
const controlsEl = document.getElementById('controls-screen');
const posEditorUI = document.getElementById('pos-editor-ui');
const hudEl = document.getElementById('hud');
const touchEl = document.getElementById('touch-controls');
const scorePill = document.getElementById('score-pill');
const speedPill = document.getElementById('speed-pill');
const crosshairEl = document.getElementById('crosshair');
const hitmarkerEl = document.getElementById('hitmarker');
const toastContainer = document.getElementById('toast-container');
const fpsEl = document.getElementById('fps-counter');

const joyBase = document.getElementById('joy-base'), joyStick = document.getElementById('joy-stick');
const lookZone = document.getElementById('look-zone');
const btnJump = document.getElementById('btn-jump'), btnRun = document.getElementById('btn-run');
const btnFire = document.getElementById('btn-fire'), btnCar = document.getElementById('btn-car');
const buttonEls = { joy: joyBase, jump: btnJump, run: btnRun, fire: btnFire, car: btnCar };

const btnDrop = document.createElement('button');
btnDrop.id = 'btn-drop-gun';
btnDrop.className = 'act-btn btn-pos';
btnDrop.textContent = 'BIRAK';
btnDrop.style.cssText = 'left:88%;top:54%;width:64px;height:40px;border-radius:12px;font-size:11px;background:rgba(71,85,105,0.85);';
touchEl.appendChild(btnDrop);

function toggleGun() {
  if (editingPositions || carMounted) return;
  hasGun = !hasGun;
  if (!hasGun) { isFiring = false; btnFire.classList.remove('active'); btnDrop.textContent = 'AL'; showToast('SİLAH BIRAKILDI'); }
  else { btnDrop.textContent = 'BIRAK'; showToast('SİLAH ALINDI'); }
}
btnDrop.addEventListener('touchstart', (e) => { e.preventDefault(); toggleGun(); }, { passive: false });
btnDrop.addEventListener('mousedown', toggleGun);

const comboPill = document.createElement('div');
comboPill.className = 'hud-pill';
comboPill.style.cssText = 'display:none;border-color:rgba(244,114,182,0.5);color:#f472b6;background:rgba(244,114,182,0.12);';
document.querySelector('.hud-left')?.appendChild(comboPill);

function updateComboUI() {
  comboPill.style.display = combo >= 2 ? '' : 'none';
  if (combo >= 2) comboPill.textContent = `COMBO x${combo}`;
}
function showToast(t) {
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = t;
  toastContainer.appendChild(el); setTimeout(() => el.remove(), 1500);
}

function applyButtonPositions() {
  for (const k in buttonEls) {
    const el = buttonEls[k]; if (!el) continue;
    const [x, y] = settings.buttons[k] || DEFAULT_SETTINGS.buttons[k];
    el.style.left = x + '%'; el.style.top = y + '%';
  }
}
function applyButtonStyle() {
  for (const k in buttonEls) {
    const el = buttonEls[k]; if (!el) continue;
    el.style.transform = `translate(-50%, -50%) scale(${settings.btnScale})`;
    el.style.opacity = settings.btnAlpha;
  }
}
function resetButtonPositions() { settings.buttons = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.buttons)); applyButtonPositions(); saveSettings(); }

function setGameRunning(r) {
  isPlaying = r;
  menuEl.classList.toggle('hidden', r); hudEl.classList.toggle('hidden', !r); touchEl.classList.toggle('hidden', !r);
  if (!r) { isFiring = false; if (document.pointerLockElement) document.exitPointerLock(); }
}

document.getElementById('start-btn').onclick = () => { initAudio(); loadGlockSound(); setGameRunning(true); };
document.getElementById('pause-btn').onclick = () => setGameRunning(false);
document.getElementById('open-settings-btn').onclick = () => { menuEl.classList.add('hidden'); settingsEl.classList.remove('hidden'); };
document.getElementById('back-from-settings').onclick = () => { saveSettings(); settingsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); applyGunOrientation(); applyCarOrientation(); };
document.getElementById('open-controls-btn').onclick = () => { menuEl.classList.add('hidden'); controlsEl.classList.remove('hidden'); };
document.getElementById('back-from-controls').onclick = () => { saveSettings(); controlsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); applyButtonStyle(); };
document.getElementById('reset-pos-btn').onclick = resetButtonPositions;

function startPosEdit() {
  editingPositions = true; controlsEl.classList.add('hidden'); posEditorUI.classList.remove('hidden');
  touchEl.classList.remove('hidden'); btnCar.classList.remove('hidden'); document.body.classList.add('pos-editing');
  applyButtonPositions(); applyButtonStyle();
}
function stopPosEdit() {
  editingPositions = false; posEditorUI.classList.add('hidden'); controlsEl.classList.remove('hidden');
  touchEl.classList.add('hidden'); btnCar.classList.add('hidden'); document.body.classList.remove('pos-editing');
  saveSettings(); applyButtonPositions();
}
document.getElementById('open-pos-editor').onclick = startPosEdit;
document.getElementById('pos-editor-done').onclick = stopPosEdit;

let dragPointer = null;
function attachDrag(el, key) {
  if (!el) return;
  el.addEventListener('pointerdown', (e) => { if (!editingPositions) return; e.preventDefault(); e.stopPropagation(); dragPointer = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch {} });
  el.addEventListener('pointermove', (e) => {
    if (!editingPositions || dragPointer !== e.pointerId) return; e.preventDefault();
    settings.buttons[key] = [THREE.MathUtils.clamp((e.clientX / innerWidth) * 100, 4, 96), THREE.MathUtils.clamp((e.clientY / innerHeight) * 100, 6, 94)];
    applyButtonPositions();
  });
  const end = (e) => { if (dragPointer === e.pointerId) dragPointer = null; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}
for (const k in buttonEls) attachDrag(buttonEls[k], k);

const autoOn = document.getElementById('auto-on'), autoOff = document.getElementById('auto-off');
const gunN = document.getElementById('gun-rot-normal'), gunF = document.getElementById('gun-rot-flip');
const carN = document.getElementById('car-rot-normal'), carF = document.getElementById('car-rot-flip');
const sndOn = document.getElementById('sound-on'), sndOff = document.getElementById('sound-off');

function syncSettingsUI() {
  autoOn.classList.toggle('active', settings.autoFire); autoOff.classList.toggle('active', !settings.autoFire);
  gunN.classList.toggle('active', !settings.gunFlip); gunF.classList.toggle('active', settings.gunFlip);
  carN.classList.toggle('active', !settings.carFlip); carF.classList.toggle('active', settings.carFlip);
  sndOn.classList.toggle('active', settings.sound); sndOff.classList.toggle('active', !settings.sound);
}
autoOn.onclick = () => { settings.autoFire = true; syncSettingsUI(); };
autoOff.onclick = () => { settings.autoFire = false; syncSettingsUI(); };
gunN.onclick = () => { settings.gunFlip = false; syncSettingsUI(); applyGunOrientation(); };
gunF.onclick = () => { settings.gunFlip = true; syncSettingsUI(); applyGunOrientation(); };
carN.onclick = () => { settings.carFlip = false; syncSettingsUI(); applyCarOrientation(); };
carF.onclick = () => { settings.carFlip = true; syncSettingsUI(); applyCarOrientation(); };
sndOn.onclick = () => { settings.sound = true; syncSettingsUI(); };
sndOff.onclick = () => { settings.sound = false; syncSettingsUI(); };

const sensSlider = document.getElementById('sens-slider'), sensVal = document.getElementById('sens-val');
sensSlider.value = settings.sensitivity; sensVal.textContent = settings.sensitivity.toFixed(1);
sensSlider.oninput = (e) => { settings.sensitivity = parseFloat(e.target.value); sensVal.textContent = settings.sensitivity.toFixed(1); };

const scaleSlider = document.getElementById('btn-scale-slider'), scaleVal = document.getElementById('btn-scale-val');
scaleSlider.value = settings.btnScale; scaleVal.textContent = Math.round(settings.btnScale * 100) + '%';
scaleSlider.oninput = (e) => { settings.btnScale = parseFloat(e.target.value); scaleVal.textContent = Math.round(settings.btnScale * 100) + '%'; applyButtonStyle(); };

const alphaSlider = document.getElementById('btn-alpha-slider'), alphaVal = document.getElementById('btn-alpha-val');
alphaSlider.value = settings.btnAlpha; alphaVal.textContent = Math.round(settings.btnAlpha * 100) + '%';
alphaSlider.oninput = (e) => { settings.btnAlpha = parseFloat(e.target.value); alphaVal.textContent = Math.round(settings.btnAlpha * 100) + '%'; applyButtonStyle(); };

let joyId = null, joyCenter = { x: 0, y: 0 };
function updateJoy(cx, cy) {
  const dx = cx - joyCenter.x, dy = cy - joyCenter.y, max = 42, cl = Math.min(Math.hypot(dx, dy), max), a = Math.atan2(dy, dx);
  const ox = Math.cos(a) * cl, oy = Math.sin(a) * cl;
  joyStick.style.transform = `translate(${ox}px, ${oy}px)`; joyVec.x = ox / max; joyVec.y = oy / max;
}
joyBase.addEventListener('touchstart', (e) => { if (editingPositions) return; e.preventDefault(); const t = e.changedTouches[0]; joyId = t.identifier; const r = joyBase.getBoundingClientRect(); joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; updateJoy(t.clientX, t.clientY); }, { passive: false });
joyBase.addEventListener('touchmove', (e) => { if (editingPositions) return; e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === joyId) updateJoy(t.clientX, t.clientY); }, { passive: false });
const resetJoy = (e) => { for (const t of e.changedTouches) if (t.identifier === joyId) { joyId = null; joyVec.x = 0; joyVec.y = 0; joyStick.style.transform = 'translate(0, 0)'; } };
joyBase.addEventListener('touchend', resetJoy); joyBase.addEventListener('touchcancel', resetJoy);

let lookId = null, lastLook = { x: 0, y: 0 };
lookZone.addEventListener('touchstart', (e) => { if (editingPositions) return; const t = e.changedTouches[0]; lookId = t.identifier; lastLook = { x: t.clientX, y: t.clientY }; }, { passive: true });
lookZone.addEventListener('touchmove', (e) => { if (editingPositions) return; e.preventDefault(); for (const t of e.changedTouches) if (t.identifier === lookId) { yaw -= (t.clientX - lastLook.x) * 0.0052 * settings.sensitivity; pitch = THREE.MathUtils.clamp(pitch - (t.clientY - lastLook.y) * 0.0042 * settings.sensitivity, -1.05, 1.05); lastLook = { x: t.clientX, y: t.clientY }; } }, { passive: false });
const resetLook = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
lookZone.addEventListener('touchend', resetLook); lookZone.addEventListener('touchcancel', resetLook);

renderer.domElement.addEventListener('click', () => { if (isPlaying && !('ontouchstart' in window) && document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock?.(); });
document.addEventListener('mousemove', (e) => { if (document.pointerLockElement === renderer.domElement && isPlaying) { yaw -= e.movementX * 0.0022 * settings.sensitivity; pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022 * settings.sensitivity, -1.05, 1.05); } });

function doJump() { if (isPlaying && !carMounted && !editingPositions && onGround) { velY = JUMP_SPEED; onGround = false; } }
function toggleRun(f) { if (!editingPositions) { isRunning = f !== undefined ? f : !isRunning; btnRun.classList.toggle('active', isRunning); } }
function startFire() { if (!editingPositions && !carMounted && hasGun) { isFiring = true; btnFire.classList.add('active'); fireGun(); } }
function stopFire() { isFiring = false; btnFire.classList.remove('active'); }

btnJump.addEventListener('touchstart', (e) => { e.preventDefault(); doJump(); }, { passive: false }); btnJump.addEventListener('mousedown', doJump);
btnRun.addEventListener('touchstart', (e) => { e.preventDefault(); toggleRun(); }, { passive: false }); btnRun.addEventListener('mousedown', () => toggleRun());
btnFire.addEventListener('touchstart', (e) => { e.preventDefault(); startFire(); }, { passive: false }); btnFire.addEventListener('touchend', stopFire); btnFire.addEventListener('touchcancel', stopFire); btnFire.addEventListener('mousedown', startFire); addEventListener('mouseup', () => { if (isFiring) stopFire(); });

function toggleCarMount() {
  if (editingPositions) return;
  if (!carMounted) {
    if (Math.hypot(player.position.x - car.pos.x, player.position.z - car.pos.z) > 6.0) return;
    carMounted = true; car.speed = 0; yaw = car.yaw; pitch = -0.14; isFiring = false; camInitialized = false;
    showToast('ARABAYA BİNDİN (3. ŞAHIS)');
  } else {
    carMounted = false; car.speed = 0; mountCooldown = 0.7; camInitialized = false;
    const exitX = THREE.MathUtils.clamp(car.pos.x + Math.cos(car.yaw) * 2.5, -roadHalfWidth + 1, roadHalfWidth - 1);
    player.position.set(exitX, roadSurfaceY, car.pos.z);
    showToast('ARABADAN İNDİN');
  }
}
btnCar.addEventListener('touchstart', (e) => { e.preventDefault(); toggleCarMount(); }, { passive: false }); btnCar.addEventListener('mousedown', toggleCarMount);

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); doJump(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = true;
  if (e.code === 'KeyE' && isPlaying && !editingPositions) toggleCarMount();
  if (e.code === 'KeyG' && isPlaying && !editingPositions) toggleGun();
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = false; });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });

function fireGun() {
  if (!isPlaying || carMounted || !hasGun || fireCooldown > 0) return;
  fireCooldown = 0.13;
  playGunshotSound();
  recoilKick = Math.min(1.3, recoilKick + 1.0); recoilPitchKick = Math.min(0.14, recoilPitchKick + 0.075); cameraShake = Math.min(0.05, cameraShake + 0.035);
  crosshairEl.classList.add('firing'); setTimeout(() => crosshairEl.classList.remove('firing'), 80);
  muzzleLight.intensity = 6; flashMat.opacity = 1; muzzleFlash.rotation.z = Math.random() * Math.PI;

  raycaster.setFromCamera(screenCenter, camera); raycaster.far = 220;
  let hitTarget = null, hitPoint = null;
  for (const t of targets) { if (!t.userData.alive) continue; const h = raycaster.intersectObject(t.userData.core, false); if (h.length) { hitTarget = t; hitPoint = h[0].point.clone(); break; } }

  const muzzle = new THREE.Vector3();
  if (fpsGunPivot) { fpsGunPivot.getWorldPosition(muzzle); muzzle.y += 0.06; } else muzzle.copy(camera.position).add(new THREE.Vector3(0.2, -0.2, -0.5));
  const end = hitPoint || raycaster.ray.origin.clone().add(raycaster.ray.direction.clone().multiplyScalar(110));
  spawnTracer(muzzle, end);
  if (hitTarget) {
    const u = hitTarget.userData; u.hp--; u.hitFlash = 0.12; u.core.material = coreMatHit;
    const ratio = Math.max(0, u.hp / u.maxHp);
    u.barFill.scale.x = ratio; u.barFill.position.x = -(1 - ratio) * 0.5;
    u.barFill.material.color.setHex(ratio > 0.5 ? 0x22c55e : ratio > 0.2 ? 0xfacc15 : 0xef4444);
    hitmarkerEl.classList.add('show'); setTimeout(() => hitmarkerEl.classList.remove('show'), 110); playHitSound(); spawnParticles(hitPoint, 0xf97316, 6, 3);
    if (u.hp <= 0) {
      u.alive = false; u.core.visible = u.ring.visible = u.barBg.visible = u.barFill.visible = false; u.respawnTimer = 2.8;
      combo++; comboTimer = 3.5; updateComboUI();
      const pts = 100 + Math.min(combo - 1, 10) * 20; score += pts; scorePill.textContent = `SKOR: ${score}`;
      spawnParticles(hitTarget.position, 0xf97316, 14, 6); playExplosionSound();
      showToast(combo >= 2 ? `HEDEF İMHA! +${pts} (x${combo})` : `HEDEF İMHA! +${pts}`);
    }
  } else spawnParticles(end, 0xfef08a, 5, 2.5);
}

function updateTargets(dt) {
  const now = performance.now() * 0.001;
  for (const t of targets) {
    const u = t.userData;
    if (!u.alive) {
      if ((u.respawnTimer -= dt) <= 0) {
        const p = randomTargetPos(); t.position.set(p.x, p.y, p.z); u.baseY = p.y; u.hp = u.maxHp; u.alive = true;
        u.core.visible = u.ring.visible = u.barBg.visible = u.barFill.visible = true;
        u.barFill.scale.x = 1; u.barFill.position.x = 0; u.barFill.material.color.setHex(0x22c55e); u.core.material = u.coreMaterial;
      }
      continue;
    }
    if (t.position.z > player.position.z + 18) { const p = randomTargetPos(); t.position.set(p.x, p.y, p.z); u.baseY = p.y; }
    t.position.y = u.baseY + Math.sin(now * 1.8 + u.phase) * 0.35;
    u.ring.rotation.z += dt * 1.4; u.core.rotation.y += dt * 1.8;
    if (u.hitFlash > 0 && (u.hitFlash -= dt) <= 0) u.core.material = u.coreMaterial;
    u.barBg.lookAt(camera.position); u.barFill.lookAt(camera.position);
  }
}

function updateEffects(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) { const tr = tracers[i]; tr.life -= dt; tr.mesh.material.opacity = Math.max(0, tr.life / tr.maxLife); if (tr.life <= 0) { scene.remove(tr.mesh); tr.mesh.material.dispose(); tracers.splice(i, 1); } }
  for (let i = particles.length - 1; i >= 0; i--) { const p = particles[i]; p.life -= dt; p.vel.y += GRAVITY * 0.45 * dt; p.mesh.position.addScaledVector(p.vel, dt); p.mesh.scale.setScalar(Math.max(0.01, p.life / p.maxLife)); if (p.life <= 0) { scene.remove(p.mesh); particles.splice(i, 1); } }
}

function updateCarHud() {
  if (editingPositions) return;
  const dist = Math.hypot(player.position.x - car.pos.x, player.position.z - car.pos.z);
  if (carMounted) { btnCar.classList.remove('hidden'); btnCar.textContent = 'İN'; }
  else if (dist < 6.0 && mountCooldown <= 0) { btnCar.classList.remove('hidden'); btnCar.textContent = 'ARABAYA BİN'; }
  else btnCar.classList.add('hidden');
  btnJump.classList.toggle('hidden', carMounted);
  btnRun.classList.toggle('hidden', carMounted);
  btnFire.classList.toggle('hidden', carMounted || !hasGun);
  btnDrop.classList.toggle('hidden', carMounted);
  crosshairEl.classList.toggle('hidden', carMounted || !hasGun);
  fpsRig.visible = !carMounted && hasGun;
  speedPill.classList.toggle('hidden', !carMounted);
}

function updatePlayer(dt) {
  if (mountCooldown > 0) mountCooldown -= dt;
  let mx = joyVec.x, mz = joyVec.y;
  if (keys['KeyW'] || keys['ArrowUp']) mz -= 1; if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1; if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
  const mag = Math.hypot(mx, mz), moving = mag > 0.15;
  if (moving) { mx /= Math.max(1, mag); mz /= Math.max(1, mag); }

  if (carMounted) {
    let thr = -joyVec.y, str = joyVec.x;
    if (keys['KeyW'] || keys['ArrowUp']) thr += 1; if (keys['KeyS'] || keys['ArrowDown']) thr -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) str += 1; if (keys['KeyA'] || keys['ArrowLeft']) str -= 1;
    thr = THREE.MathUtils.clamp(thr, -1, 1); str = THREE.MathUtils.clamp(str, -1, 1);

    if (thr > 0.01) car.speed += CAR.ACCEL * thr * dt;
    else if (thr < -0.01) car.speed += (car.speed > 0.5 ? -CAR.BRAKE : CAR.ACCEL * 0.6) * thr * dt;
    car.speed *= Math.exp(-(Math.abs(thr) > 0.05 ? 0.35 : 1.1) * dt);
    car.speed = THREE.MathUtils.clamp(car.speed, -CAR.MAX_REVERSE, CAR.MAX_SPEED);

    const sp = Math.abs(car.speed);
    car.yaw -= str * CAR.TURN_RATE * dt * Math.min(1, sp / 8) * Math.sign(car.speed || 1);
    car.pos.x = THREE.MathUtils.clamp(car.pos.x - Math.sin(car.yaw) * car.speed * dt, -roadHalfWidth + 1.2, roadHalfWidth - 1.2);
    car.pos.z -= Math.cos(car.yaw) * car.speed * dt;
    car.pos.y = roadSurfaceY;

    car.steer += (-str * Math.min(1, sp / 26) * 0.12 - car.steer) * Math.min(1, dt * 8);
    car.group.position.copy(car.pos); car.group.rotation.set(0, car.yaw, car.steer);
    player.position.copy(car.pos);

    const distBack = 7.4 + Math.min(2.6, sp * 0.05);
    const heightUp = 3.1;
    thirdPersonCamPos.set(
      car.pos.x + Math.sin(yaw) * distBack,
      car.pos.y + heightUp + Math.sin(-pitch) * 2.2,
      car.pos.z + Math.cos(yaw) * distBack
    );
    if (!camInitialized) { camera.position.copy(thirdPersonCamPos); camInitialized = true; }
    else camera.position.lerp(thirdPersonCamPos, Math.min(1, dt * 9));

    thirdPersonLookAt.set(
      car.pos.x - Math.sin(yaw) * 4.5,
      car.pos.y + 1.35,
      car.pos.z - Math.cos(yaw) * 4.5
    );
    camera.lookAt(thirdPersonLookAt);
    camera.fov += (BASE_FOV + Math.min(8, sp * 0.18) - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();

    speedPill.textContent = `HIZ: ${Math.round(sp * 3.6)} km/h`;
    updateHighwayChunks();
    return;
  }

  const targetSpd = moving ? (isRunning ? 8.6 : 4.6) : 0;
  currentMoveSpeed += (targetSpd - currentMoveSpeed) * Math.min(1, dt * (moving ? 9 : 12));

  const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const moveX = moving ? (fx * -mz + rx * mx) : 0;
  const moveZ = moving ? (fz * -mz + rz * mx) : 0;

  player.position.x = THREE.MathUtils.clamp(player.position.x + moveX * currentMoveSpeed * dt, -roadHalfWidth + 0.6, roadHalfWidth - 0.6);
  player.position.z += moveZ * currentMoveSpeed * dt;

  velY += GRAVITY * dt; player.position.y += velY * dt;
  if (player.position.y <= roadSurfaceY) { player.position.y = roadSurfaceY; velY = 0; onGround = true; } else onGround = false;

  const speedRatio = Math.min(1, currentMoveSpeed / 8.6);
  bobTimer += dt * (2.2 + speedRatio * 10.5);
  if (onGround && currentMoveSpeed > 1.2) {
    stepAccum += currentMoveSpeed * dt;
    const stride = isRunning ? 3.2 : 2.3;
    if (stepAccum >= stride) { stepAccum = 0; playStepSound(isRunning); }
  } else stepAccum = 0;

  const targetFov = BASE_FOV + (isRunning && currentMoveSpeed > 5 ? 5.5 : 0);
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
  camera.updateProjectionMatrix();

  camera.position.set(
    player.position.x,
    player.position.y + 1.65 + (currentMoveSpeed > 0.3 ? Math.sin(bobTimer) * 0.03 * speedRatio : 0),
    player.position.z
  );
  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = THREE.MathUtils.clamp(pitch + recoilPitchKick, -1.2, 1.2);
  camera.rotation.z = (Math.random() - 0.5) * cameraShake + (currentMoveSpeed > 0.3 ? Math.cos(bobTimer * 0.5) * 0.008 * speedRatio : 0);

  recoilKick = Math.max(0, recoilKick - dt * 7); recoilPitchKick = Math.max(0, recoilPitchKick - dt * 5.5); cameraShake = Math.max(0, cameraShake - dt * 0.35);
  if (comboTimer > 0 && (comboTimer -= dt) <= 0) { combo = 0; updateComboUI(); }
  if (fireCooldown > 0) fireCooldown -= dt;
  if (isFiring && settings.autoFire && hasGun) fireGun();
  muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 55); flashMat.opacity = Math.max(0, flashMat.opacity - dt * 14);

  if (fpsGunPivot) {
    const bx = settings.gunFlip ? -0.24 : 0.24;
    fpsGunPivot.position.set(
      bx + (currentMoveSpeed > 0.3 ? Math.cos(bobTimer * 0.5) * 0.012 * speedRatio : 0),
      -0.22 + recoilKick * 0.045 - (currentMoveSpeed > 0.3 ? Math.abs(Math.sin(bobTimer * 0.5)) * 0.015 * speedRatio : 0),
      -0.5 + recoilKick * 0.18
    );
    fpsGunPivot.rotation.x = recoilKick * 0.38;
  }
  updateHighwayChunks();
}

const clock = new THREE.Clock();
let fc = 0, ft = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  fc++; ft += dt; if (ft >= 0.5) { fpsEl.textContent = `FPS: ${Math.round(fc / ft)}`; fc = 0; ft = 0; }
  if (isPlaying) { updatePlayer(dt); updateCarHud(); }
  updateTargets(dt); updateEffects(dt);
  renderer.render(scene, camera);
}

initTargets(); syncSettingsUI(); applyGunOrientation(); applyCarOrientation(); applyButtonPositions(); applyButtonStyle(); animate();
