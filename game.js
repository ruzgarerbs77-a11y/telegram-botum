import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/* ============================================================
   AYARLAR
   ============================================================ */
const DEFAULT_SETTINGS = {
  sensitivity: 1.0,
  autoFire: true,
  gunFlip: false,
  bikeFlip: false,
  sound: true,
  btnScale: 1.0,
  btnAlpha: 0.85,
  buttons: {
    joy: [16, 80],
    jump: [80, 70],
    run: [56, 84],
    fire: [82, 84],
    bike: [50, 72]
  }
};

const SETTINGS_KEY = 'rio3d_settings_v3';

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
scene.background = new THREE.Color(0x7dd3fc);
scene.fog = new THREE.Fog(0xbae6fd, 160, 750);

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.08, 2200);
camera.position.set(0, 1.62, 0);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false
});
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x475569, 1.55));
const sun = new THREE.DirectionalLight(0xfffbeb, 1.8);
sun.position.set(80, 140, 60);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xbae6fd, 0.55);
fill.position.set(-60, 40, -40);
scene.add(fill);

const sunDisc = new THREE.Mesh(
  new THREE.SphereGeometry(18, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0xfff8dc, fog: false })
);
sunDisc.position.set(320, 260, -520);
scene.add(sunDisc);

/* ============================================================
   YÜKLEME (SİYAH EKRAN KORUMALI)
   ============================================================ */
const loadingText = document.getElementById('loading-text');
const loadingFill = document.getElementById('loading-fill');
const startBtn = document.getElementById('start-btn');

const MODEL_FILES = ['city.glb', 'gun.glb', 'fps.glb', 'motor.glb'];
const TOTAL_MODELS = MODEL_FILES.length;
const failedModels = [];
let settledModels = 0;
let gameReady = false;

function setLoadingText(t) { if (loadingText) loadingText.textContent = t; }
function setLoadingProgress(p) {
  if (loadingFill) loadingFill.style.width = Math.max(0, Math.min(100, p)) + '%';
}

function markModelSettled(file, ok) {
  settledModels++;
  if (!ok) failedModels.push(file);
  const pct = Math.round((settledModels / TOTAL_MODELS) * 100);
  setLoadingProgress(pct);
  setLoadingText(`Yükleniyor: ${file} (${settledModels}/${TOTAL_MODELS})`);
  if (settledModels >= TOTAL_MODELS) finishLoading();
}

function finishLoading() {
  if (gameReady) return;
  gameReady = true;
  startBtn.disabled = false;
  setLoadingProgress(100);

  if (failedModels.length > 0) {
    setLoadingText(`Yedek mod aktif (${failedModels.join(', ')} eksik) — başlayabilirsin.`);
  } else {
    setLoadingText('Hazır! Oyuna başlayabilirsin.');
  }
}

setTimeout(() => {
  if (!gameReady) finishLoading();
}, 6000);

/* ============================================================
   ARENA & YEDEK ZEMİN
   ============================================================ */
const ARENA_RADIUS = 135;
let cityRoot = null;
let cityLoaded = false;

function createBackupGround() {
  const size = 1400;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#334155';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.05)';
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  g.strokeStyle = 'rgba(148,163,184,0.18)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(size / 8, size / 8);
  tex.colorSpace = THREE.SRGBColorSpace;

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.visible = true;
  scene.add(ground);
  return ground;
}
const backupGround = createBackupGround();

function clampToArena(pos) {
  const d = Math.hypot(pos.x, pos.z);
  if (d > ARENA_RADIUS) {
    const k = ARENA_RADIUS / d;
    pos.x *= k;
    pos.z *= k;
  }
}

/* ============================================================
   ÇARPIŞMA (EV İÇİNDE DOĞMA ENGELİ)
   ============================================================ */
const cityColliders = [];

function buildCityColliders(city) {
  cityColliders.length = 0;
  city.updateMatrixWorld(true);

  city.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;
    const box = new THREE.Box3().setFromObject(child);
    if (!isFinite(box.min.x) || !isFinite(box.max.x)) return;

    const size = new THREE.Vector3();
    box.getSize(size);

    // Düz yol/zemin parçalarını dışla, duvar/bina kutularını tut
    if (size.y < 1.3) return;
    if (Math.max(size.x, size.z) < 0.35) return;
    if (size.x > 160 && size.z > 160) return;

    cityColliders.push({ box });
  });
}

function collidesAt(pos, radius = 0.45) {
  if (cityColliders.length === 0) return false;
  const yMin = pos.y + 0.15;
  const yMax = pos.y + 1.65;

  for (let i = 0; i < cityColliders.length; i++) {
    const b = cityColliders[i].box;
    if (b.max.y < yMin || b.min.y > yMax) continue;
    if (pos.x + radius < b.min.x || pos.x - radius > b.max.x) continue;
    if (pos.z + radius < b.min.z || pos.z - radius > b.max.z) continue;
    return true;
  }
  return false;
}

function findClearPosition(startX = 0, startZ = 0, radius = 0.55) {
  const groundY = getGroundY(startX, startZ);
  if (!collidesAt({ x: startX, y: groundY, z: startZ }, radius)) {
    return { x: startX, y: groundY, z: startZ };
  }
  for (let r = 2; r < 110; r += 2) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
      const x = startX + Math.cos(a) * r;
      const z = startZ + Math.sin(a) * r;
      if (Math.hypot(x, z) > ARENA_RADIUS - 4) continue;
      const y = getGroundY(x, z);
      if (!collidesAt({ x, y, z }, radius)) return { x, y, z };
    }
  }
  return { x: 0, y: 0, z: 0 };
}

function isPointInBuilding(x, y, z) {
  for (let i = 0; i < cityColliders.length; i++) {
    const b = cityColliders[i].box;
    if (x > b.min.x && x < b.max.x && y > b.min.y && y < b.max.y && z > b.min.z && z < b.max.z) {
      return true;
    }
  }
  return false;
}

/* ---------- OYUNCU & SİLAH RIG ---------- */
const player = new THREE.Group();
player.position.set(0, 0, 0);
scene.add(player);

const fpsRig = new THREE.Group();
camera.add(fpsRig);

const muzzleLight = new THREE.PointLight(0xffb703, 0, 10);
muzzleLight.position.set(0.24, -0.16, -0.75);
fpsRig.add(muzzleLight);

const flashMat = new THREE.MeshBasicMaterial({
  color: 0xffd166, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false
});
const muzzleFlash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), flashMat);
muzzleFlash.position.set(0.24, -0.14, -0.72);
fpsRig.add(muzzleFlash);

/* ---------- ZEMİN YÜKSEKLİĞİ ---------- */
const groundRay = new THREE.Raycaster();
const downVec = new THREE.Vector3(0, -1, 0);

function getGroundY(x, z) {
  if (!cityLoaded || !cityRoot) return 0;
  groundRay.set(new THREE.Vector3(x, 120, z), downVec);
  groundRay.far = 260;
  const hits = groundRay.intersectObject(cityRoot, true);
  if (!hits.length) return 0;
  for (const h of hits) {
    if (h.point.y <= 8) return h.point.y;
  }
  return 0;
}

/* ---------- LOADER ---------- */
const loader = new GLTFLoader();

function safeLoadGLTF(url, label, onSuccess) {
  const timer = setTimeout(() => {
    markModelSettled(label, false);
  }, 5500);

  loader.load(
    url,
    (gltf) => {
      clearTimeout(timer);
      try {
        onSuccess(gltf);
        markModelSettled(label, true);
      } catch (e) {
        console.warn(label + ' işleme hatası:', e);
        markModelSettled(label, false);
      }
    },
    undefined,
    (err) => {
      clearTimeout(timer);
      console.warn(label + ' yüklenemedi:', err);
      markModelSettled(label, false);
    }
  );
}

/* ---------- city.glb ---------- */
safeLoadGLTF('./city.glb', 'city.glb', (gltf) => {
  const city = gltf.scene;
  city.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(city);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxSpan = Math.max(size.x, size.z, 1);

  const targetSpan = 240;
  const scale = targetSpan / maxSpan;
  city.scale.setScalar(scale);
  city.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(city);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  city.position.x -= center.x;
  city.position.z -= center.z;
  city.position.y -= scaledBox.min.y;
  city.updateMatrixWorld(true);

  scene.add(city);
  cityRoot = city;
  cityLoaded = true;
  backupGround.visible = false;

  buildCityColliders(city);

  const safeSpawn = findClearPosition(0, 0, 0.55);
  player.position.set(safeSpawn.x, safeSpawn.y, safeSpawn.z);

  const safeBike = findClearPosition(safeSpawn.x + 4, safeSpawn.z - 4, 0.65);
  bike.pos.set(safeBike.x, safeBike.y, safeBike.z);
  bike.group.position.copy(bike.pos);
});

/* ============================================================
   SİLAH + KOL + MOTOR
   ============================================================ */
let fpsGunPivot = null;
let fpsGunModel = null;
let procArmsGroup = null;
let fpsArmsLoaded = false;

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
  const maxLen = Math.max(size.x, size.y, size.z, 0.001);
  orient.scale.setScalar(0.36 / maxLen);

  finalGroup.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(finalGroup);
  const c2 = new THREE.Vector3();
  box2.getCenter(c2);
  orient.position.sub(c2);

  return finalGroup;
}

function buildProceduralArms(gunGroup) {
  const group = new THREE.Group();
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.095), gloveMat);
  rightHand.position.set(0.02, -0.085, 0.11);
  group.add(rightHand);
  group.add(createLimb(new THREE.Vector3(0.03, -0.1, 0.14), new THREE.Vector3(0.16, -0.32, 0.42), 0.038, 0.055, sleeveMat));

  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.085), gloveMat);
  leftHand.position.set(-0.025, -0.075, -0.06);
  group.add(leftHand);
  group.add(createLimb(new THREE.Vector3(-0.03, -0.09, -0.03), new THREE.Vector3(-0.15, -0.3, 0.2), 0.036, 0.052, sleeveMat));

  gunGroup.add(group);
  return group;
}

safeLoadGLTF('./gun.glb', 'gun.glb', (gltf) => {
  fpsGunPivot = new THREE.Group();
  fpsGunModel = buildNormalizedGun(gltf.scene);
  fpsGunPivot.add(fpsGunModel);
  fpsGunPivot.position.set(0.23, -0.21, -0.48);
  fpsRig.add(fpsGunPivot);

  procArmsGroup = buildProceduralArms(fpsGunModel);
  procArmsGroup.visible = !fpsArmsLoaded;
  applyGunOrientation();
});

safeLoadGLTF('./fps.glb', 'fps.glb', (gltf) => {
  const arms = gltf.scene;
  arms.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(arms);
  const size = new THREE.Vector3();
  box.getSize(size);
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  if (maxDim > 3) arms.scale.multiplyScalar(2.5 / maxDim);
  else if (maxDim < 0.35) arms.scale.multiplyScalar(1.1 / maxDim);

  arms.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(arms);
  const c = new THREE.Vector3();
  box2.getCenter(c);
  arms.position.set(-c.x, -(box2.min.y + 0.42), -(c.z + 0.18));

  fpsRig.add(arms);
  fpsArmsLoaded = true;
  if (procArmsGroup) procArmsGroup.visible = false;
});

function applyGunOrientation() {
  if (fpsGunModel) fpsGunModel.rotation.y = settings.gunFlip ? Math.PI : 0;
  if (fpsGunPivot) fpsGunPivot.position.x = settings.gunFlip ? -0.23 : 0.23;
}

const bike = {
  group: new THREE.Group(),
  holder: new THREE.Group(),
  ready: false,
  speed: 0,
  yaw: 0,
  lean: 0,
  pos: new THREE.Vector3(5, 0, -8)
};
bike.group.add(bike.holder);
bike.group.position.copy(bike.pos);
scene.add(bike.group);

safeLoadGLTF('./motor.glb', 'motor.glb', (gltf) => {
  const group = new THREE.Group();
  const orient = new THREE.Group();
  orient.add(gltf.scene.clone(true));
  group.add(orient);

  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = new THREE.Vector3();
  box.getSize(size);
  const len = Math.max(size.x, size.z, 0.001);
  orient.scale.setScalar(2.25 / len);

  group.updateMatrixWorld(true);
  const box2 = new THREE.Box3().setFromObject(group);
  const c = new THREE.Vector3();
  box2.getCenter(c);
  orient.position.set(-c.x, -box2.min.y, -c.z);

  bike.holder.add(group);
  bike.holder.rotation.y = settings.bikeFlip ? Math.PI : 0;
  bike.ready = true;
});

function applyBikeOrientation() {
  bike.holder.rotation.y = settings.bikeFlip ? Math.PI : 0;
}

/* ============================================================
   HEDEFLER & EFEKTLER
   ============================================================ */
const targets = [];
const TARGET_COUNT = 12;
let score = 0, combo = 0, comboTimer = 0;

const coreGeo = new THREE.OctahedronGeometry(0.55, 0);
const ringGeo = new THREE.TorusGeometry(0.75, 0.08, 6, 14);
const coreMatBase = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.2, roughness: 0.3 });
const coreMatHit = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.0 });
const ringMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.6 });

function createTargetMesh() {
  const group = new THREE.Group();
  const coreMaterial = coreMatBase.clone();
  const core = new THREE.Mesh(coreGeo, coreMaterial);
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;

  const barBg = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.11), new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide, depthWrite: false }));
  barBg.position.y = 1.05;
  const barFill = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.07), new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, depthWrite: false }));
  barFill.position.set(0, 1.05, 0.005);

  group.add(core, ring, barBg, barFill);
  group.userData = { core, ring, barBg, barFill, coreMaterial, hp: 3, maxHp: 3, alive: true, respawnTimer: 0, baseY: 2.5, phase: Math.random() * Math.PI * 2, hitFlash: 0 };
  return group;
}

function randomTargetSpawnPosition() {
  for (let i = 0; i < 15; i++) {
    const angle = (Math.random() - 0.5) * Math.PI * 1.3;
    const dist = 16 + Math.random() * 40;
    let x = player.position.x - Math.sin(yaw) * dist + Math.cos(yaw) * Math.sin(angle) * 14;
    let z = player.position.z - Math.cos(yaw) * dist - Math.sin(yaw) * Math.sin(angle) * 14;
    const y = getGroundY(x, z) + 2.2 + Math.random() * 3.0;
    const d = Math.hypot(x, z);
    if (d > ARENA_RADIUS - 15) { x *= (ARENA_RADIUS - 15) / d; z *= (ARENA_RADIUS - 15) / d; }
    if (!isPointInBuilding(x, y, z)) return { x, y, z };
  }
  return { x: player.position.x - Math.sin(yaw) * 20, y: player.position.y + 3, z: player.position.z - Math.cos(yaw) * 20 };
}

function initTargets() {
  for (let i = 0; i < TARGET_COUNT; i++) {
    const t = createTargetMesh();
    const pos = randomTargetSpawnPosition();
    t.position.set(pos.x, pos.y, pos.z);
    t.userData.baseY = pos.y;
    scene.add(t);
    targets.push(t);
  }
}

const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1, 5);
tracerGeo.rotateX(Math.PI / 2);
const particles = [];
const particleGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
const particleMatCache = {};

function getParticleMat(hex) {
  if (!particleMatCache[hex]) particleMatCache[hex] = new THREE.MeshBasicMaterial({ color: hex });
  return particleMatCache[hex];
}

function spawnTracer(startVec, endVec) {
  const dist = startVec.distanceTo(endVec);
  if (dist < 0.3) return;
  const mesh = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, depthWrite: false }));
  mesh.position.copy(startVec).lerp(endVec, 0.5);
  mesh.lookAt(endVec);
  mesh.scale.set(1, 1, dist);
  scene.add(mesh);
  tracers.push({ mesh, life: 0.08, maxLife: 0.08 });
}

function spawnParticles(pos, hex, count = 8, speed = 4) {
  const mat = getParticleMat(hex);
  for (let i = 0; i < count; i++) {
    const p = new THREE.Mesh(particleGeo, mat);
    p.position.copy(pos);
    const dir = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5) * 2).normalize();
    scene.add(p);
    particles.push({ mesh: p, vel: dir.multiplyScalar(speed * (0.5 + Math.random())), life: 0.55, maxLife: 0.7 });
  }
}

/* ============================================================
   SES
   ============================================================ */
let audioCtx = null, glockBuffer = null, motorBuffer = null;
let engine = { source: null, gain: null };

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

async function loadSounds() {
  if (!audioCtx) return;
  try {
    const r = await fetch('./glockses.mp3');
    if (r.ok) glockBuffer = await audioCtx.decodeAudioData(await r.arrayBuffer());
  } catch {}
  try {
    const r = await fetch('./motorses.mp3');
    if (r.ok) {
      motorBuffer = await audioCtx.decodeAudioData(await r.arrayBuffer());
      if (bikeMounted) startEngine();
    }
  } catch {}
}

function playGunshotSound() {
  if (!settings.sound || !audioCtx) return;
  if (glockBuffer) {
    const src = audioCtx.createBufferSource();
    src.buffer = glockBuffer;
    src.playbackRate.value = 0.96 + Math.random() * 0.08;
    const g = audioCtx.createGain();
    g.gain.value = 0.55;
    src.connect(g).connect(audioCtx.destination);
    src.start();
    return;
  }
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(160, now);
  osc.frequency.exponentialRampToValueAtTime(45, now + 0.08);
  g.gain.setValueAtTime(0.28, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.1);
}

function playHitSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.frequency.setValueAtTime(980, now);
  g.gain.setValueAtTime(0.14, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.08);
}

function playExplosionSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(120, now);
  osc.frequency.exponentialRampToValueAtTime(32, now + 0.25);
  g.gain.setValueAtTime(0.25, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.3);
}

function startEngine() {
  if (!settings.sound || !audioCtx || !motorBuffer || engine.source) return;
  const src = audioCtx.createBufferSource();
  src.buffer = motorBuffer;
  src.loop = true;
  const gain = audioCtx.createGain();
  gain.gain.value = 0;
  src.connect(gain).connect(audioCtx.destination);
  src.start();
  engine = { source: src, gain };
}

function stopEngine() {
  if (!engine.source) return;
  try { engine.source.stop(); } catch {}
  engine = { source: null, gain: null };
}

function updateEngine(ratio) {
  if (!engine.source || !engine.gain) return;
  const now = audioCtx.currentTime;
  engine.gain.gain.setTargetAtTime(0.12 + 0.3 * ratio, now, 0.06);
  engine.source.playbackRate.setTargetAtTime(0.7 + 1.15 * ratio, now, 0.06);
}

/* ============================================================
   DURUM & UI
   ============================================================ */
let isPlaying = false, yaw = 0, pitch = -0.05, velY = 0, onGround = true;
const GRAVITY = -24, JUMP_SPEED = 8.6;
const keys = {};
let joyVec = { x: 0, y: 0 }, isRunning = false, isFiring = false, fireCooldown = 0;
let recoilKick = 0, recoilPitchKick = 0, cameraShake = 0, bobTimer = 0;
let bikeMounted = false, mountCooldown = 0, editingPositions = false;
const BIKE = { MAX_SPEED: 30, MAX_REVERSE: 9, ACCEL: 12, BRAKE: 22, TURN_RATE: 2.2 };

const tmpForward = new THREE.Vector3(), tmpRight = new THREE.Vector3(), tmpMove = new THREE.Vector3();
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

const joyBase = document.getElementById('joy-base');
const joyStick = document.getElementById('joy-stick');
const lookZone = document.getElementById('look-zone');
const btnJump = document.getElementById('btn-jump');
const btnRun = document.getElementById('btn-run');
const btnFire = document.getElementById('btn-fire');
const btnBike = document.getElementById('btn-bike');
const buttonEls = { joy: joyBase, jump: btnJump, run: btnRun, fire: btnFire, bike: btnBike };

const comboPill = document.createElement('div');
comboPill.className = 'hud-pill';
comboPill.style.cssText = 'display:none;border-color:rgba(244,114,182,0.5);color:#f472b6;background:rgba(244,114,182,0.12);';
document.querySelector('.hud-left')?.appendChild(comboPill);

function updateComboUI() {
  comboPill.style.display = combo >= 2 ? '' : 'none';
  if (combo >= 2) comboPill.textContent = `COMBO x${combo}`;
}
function showToast(text) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

function applyButtonPositions() {
  for (const k in buttonEls) {
    const el = buttonEls[k];
    if (!el) continue;
    const [x, y] = settings.buttons[k] || DEFAULT_SETTINGS.buttons[k];
    el.style.left = x + '%';
    el.style.top = y + '%';
  }
}
function applyButtonStyle() {
  for (const k in buttonEls) {
    const el = buttonEls[k];
    if (!el) continue;
    el.style.transform = `translate(-50%, -50%) scale(${settings.btnScale})`;
    el.style.opacity = settings.btnAlpha;
  }
}
function resetButtonPositions() {
  settings.buttons = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.buttons));
  applyButtonPositions();
  saveSettings();
}

function setGameRunning(running) {
  isPlaying = running;
  menuEl.classList.toggle('hidden', running);
  hudEl.classList.toggle('hidden', !running);
  touchEl.classList.toggle('hidden', !running);
  if (!running) {
    isFiring = false;
    stopEngine();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

startBtn.onclick = () => {
  initAudio();
  loadSounds();
  setGameRunning(true);
};
document.getElementById('pause-btn').onclick = () => setGameRunning(false);
document.getElementById('open-settings-btn').onclick = () => { menuEl.classList.add('hidden'); settingsEl.classList.remove('hidden'); };
document.getElementById('back-from-settings').onclick = () => { saveSettings(); settingsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); applyGunOrientation(); applyBikeOrientation(); };
document.getElementById('open-controls-btn').onclick = () => { menuEl.classList.add('hidden'); controlsEl.classList.remove('hidden'); };
document.getElementById('back-from-controls').onclick = () => { saveSettings(); controlsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); applyButtonStyle(); };
document.getElementById('reset-pos-btn').onclick = resetButtonPositions;

function startPositionEditing() {
  editingPositions = true;
  controlsEl.classList.add('hidden');
  posEditorUI.classList.remove('hidden');
  touchEl.classList.remove('hidden');
  btnBike.classList.remove('hidden');
  document.body.classList.add('pos-editing');
  applyButtonPositions();
  applyButtonStyle();
  isFiring = false;
  stopEngine();
}
function stopPositionEditing() {
  editingPositions = false;
  posEditorUI.classList.add('hidden');
  controlsEl.classList.remove('hidden');
  touchEl.classList.add('hidden');
  btnBike.classList.add('hidden');
  document.body.classList.remove('pos-editing');
  saveSettings();
  applyButtonPositions();
}
document.getElementById('open-pos-editor').onclick = startPositionEditing;
document.getElementById('pos-editor-done').onclick = stopPositionEditing;

let dragPointer = null;
function attachDrag(el, key) {
  if (!el) return;
  el.addEventListener('pointerdown', (e) => {
    if (!editingPositions) return;
    e.preventDefault(); e.stopPropagation();
    dragPointer = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch {}
  });
  el.addEventListener('pointermove', (e) => {
    if (!editingPositions || dragPointer !== e.pointerId) return;
    e.preventDefault();
    settings.buttons[key] = [
      THREE.MathUtils.clamp((e.clientX / innerWidth) * 100, 4, 96),
      THREE.MathUtils.clamp((e.clientY / innerHeight) * 100, 6, 94)
    ];
    applyButtonPositions();
  });
  const end = (e) => { if (dragPointer === e.pointerId) dragPointer = null; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
attachDrag(joyBase, 'joy');
attachDrag(btnJump, 'jump');
attachDrag(btnRun, 'run');
attachDrag(btnFire, 'fire');
attachDrag(btnBike, 'bike');

const autoOnBtn = document.getElementById('auto-on'), autoOffBtn = document.getElementById('auto-off');
const gunNormalBtn = document.getElementById('gun-rot-normal'), gunFlipBtn = document.getElementById('gun-rot-flip');
const bikeNormalBtn = document.getElementById('bike-rot-normal'), bikeFlipBtn = document.getElementById('bike-rot-flip');
const soundOnBtn = document.getElementById('sound-on'), soundOffBtn = document.getElementById('sound-off');

function syncSettingsUI() {
  autoOnBtn.classList.toggle('active', settings.autoFire);
  autoOffBtn.classList.toggle('active', !settings.autoFire);
  gunNormalBtn.classList.toggle('active', !settings.gunFlip);
  gunFlipBtn.classList.toggle('active', settings.gunFlip);
  bikeNormalBtn.classList.toggle('active', !settings.bikeFlip);
  bikeFlipBtn.classList.toggle('active', settings.bikeFlip);
  soundOnBtn.classList.toggle('active', settings.sound);
  soundOffBtn.classList.toggle('active', !settings.sound);
}
autoOnBtn.onclick = () => { settings.autoFire = true; syncSettingsUI(); };
autoOffBtn.onclick = () => { settings.autoFire = false; syncSettingsUI(); };
gunNormalBtn.onclick = () => { settings.gunFlip = false; syncSettingsUI(); applyGunOrientation(); };
gunFlipBtn.onclick = () => { settings.gunFlip = true; syncSettingsUI(); applyGunOrientation(); };
bikeNormalBtn.onclick = () => { settings.bikeFlip = false; syncSettingsUI(); applyBikeOrientation(); };
bikeFlipBtn.onclick = () => { settings.bikeFlip = true; syncSettingsUI(); applyBikeOrientation(); };
soundOnBtn.onclick = () => { settings.sound = true; syncSettingsUI(); if (bikeMounted) startEngine(); };
soundOffBtn.onclick = () => { settings.sound = false; syncSettingsUI(); stopEngine(); };

const sensSlider = document.getElementById('sens-slider'), sensVal = document.getElementById('sens-val');
sensSlider.value = settings.sensitivity; sensVal.textContent = settings.sensitivity.toFixed(1);
sensSlider.oninput = (e) => { settings.sensitivity = parseFloat(e.target.value); sensVal.textContent = settings.sensitivity.toFixed(1); };

const btnScaleSlider = document.getElementById('btn-scale-slider'), btnScaleVal = document.getElementById('btn-scale-val');
btnScaleSlider.value = settings.btnScale; btnScaleVal.textContent = Math.round(settings.btnScale * 100) + '%';
btnScaleSlider.oninput = (e) => { settings.btnScale = parseFloat(e.target.value); btnScaleVal.textContent = Math.round(settings.btnScale * 100) + '%'; applyButtonStyle(); };

const btnAlphaSlider = document.getElementById('btn-alpha-slider'), btnAlphaVal = document.getElementById('btn-alpha-val');
btnAlphaSlider.value = settings.btnAlpha; btnAlphaVal.textContent = Math.round(settings.btnAlpha * 100) + '%';
btnAlphaSlider.oninput = (e) => { settings.btnAlpha = parseFloat(e.target.value); btnAlphaVal.textContent = Math.round(settings.btnAlpha * 100) + '%'; applyButtonStyle(); };

/* ---------- KONTROLLER ---------- */
let joyId = null, joyCenter = { x: 0, y: 0 };
function updateJoy(cx, cy) {
  const dx = cx - joyCenter.x, dy = cy - joyCenter.y, max = 42;
  const clamped = Math.min(Math.hypot(dx, dy), max);
  const angle = Math.atan2(dy, dx);
  const ox = Math.cos(angle) * clamped, oy = Math.sin(angle) * clamped;
  joyStick.style.transform = `translate(${ox}px, ${oy}px)`;
  joyVec.x = ox / max; joyVec.y = oy / max;
}
joyBase.addEventListener('touchstart', (e) => {
  if (editingPositions) return; e.preventDefault();
  const t = e.changedTouches[0]; joyId = t.identifier;
  const r = joyBase.getBoundingClientRect(); joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  updateJoy(t.clientX, t.clientY);
}, { passive: false });
joyBase.addEventListener('touchmove', (e) => {
  if (editingPositions) return; e.preventDefault();
  for (const t of e.changedTouches) if (t.identifier === joyId) updateJoy(t.clientX, t.clientY);
}, { passive: false });
const resetJoy = (e) => {
  for (const t of e.changedTouches) if (t.identifier === joyId) { joyId = null; joyVec.x = 0; joyVec.y = 0; joyStick.style.transform = 'translate(0, 0)'; }
};
joyBase.addEventListener('touchend', resetJoy); joyBase.addEventListener('touchcancel', resetJoy);

let lookId = null, lastLook = { x: 0, y: 0 };
lookZone.addEventListener('touchstart', (e) => {
  if (editingPositions) return;
  const t = e.changedTouches[0]; lookId = t.identifier; lastLook = { x: t.clientX, y: t.clientY };
}, { passive: true });
lookZone.addEventListener('touchmove', (e) => {
  if (editingPositions) return; e.preventDefault();
  for (const t of e.changedTouches) if (t.identifier === lookId) {
    yaw -= (t.clientX - lastLook.x) * 0.0052 * settings.sensitivity;
    pitch = THREE.MathUtils.clamp(pitch - (t.clientY - lastLook.y) * 0.0042 * settings.sensitivity, -1.05, 1.05);
    lastLook = { x: t.clientX, y: t.clientY };
  }
}, { passive: false });
const resetLook = (e) => { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; };
lookZone.addEventListener('touchend', resetLook); lookZone.addEventListener('touchcancel', resetLook);

renderer.domElement.addEventListener('click', () => {
  if (isPlaying && !('ontouchstart' in window) && document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock?.();
  }
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === renderer.domElement && isPlaying) {
    yaw -= e.movementX * 0.0022 * settings.sensitivity;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022 * settings.sensitivity, -1.05, 1.05);
  }
});

function doJump() { if (isPlaying && !bikeMounted && !editingPositions && onGround) { velY = JUMP_SPEED; onGround = false; } }
function toggleRun(force) { if (!editingPositions) { isRunning = force !== undefined ? force : !isRunning; btnRun.classList.toggle('active', isRunning); } }
function startFire() { if (!editingPositions && !bikeMounted) { isFiring = true; btnFire.classList.add('active'); fireGun(); } }
function stopFire() { isFiring = false; btnFire.classList.remove('active'); }

btnJump.addEventListener('touchstart', (e) => { e.preventDefault(); doJump(); }, { passive: false });
btnJump.addEventListener('mousedown', doJump);
btnRun.addEventListener('touchstart', (e) => { e.preventDefault(); toggleRun(); }, { passive: false });
btnRun.addEventListener('mousedown', () => toggleRun());
btnFire.addEventListener('touchstart', (e) => { e.preventDefault(); startFire(); }, { passive: false });
btnFire.addEventListener('touchend', stopFire); btnFire.addEventListener('touchcancel', stopFire);
btnFire.addEventListener('mousedown', startFire); addEventListener('mouseup', () => { if (isFiring) stopFire(); });

function toggleMount() {
  if (editingPositions || !bike.ready) return;
  if (!bikeMounted) {
    if (Math.hypot(player.position.x - bike.pos.x, player.position.z - bike.pos.z) > 4.5) return;
    bikeMounted = true; bike.speed = 0; yaw = bike.yaw; pitch = -0.05; isFiring = false;
    startEngine(); showToast('MOTORA BİNDİN');
  } else {
    bikeMounted = false; bike.speed = 0; mountCooldown = 0.7;
    const exitPos = findClearPosition(bike.pos.x + Math.cos(bike.yaw) * 1.6, bike.pos.z - Math.sin(bike.yaw) * 1.6, 0.45);
    player.position.set(exitPos.x, exitPos.y, exitPos.z);
    clampToArena(player.position);
    stopEngine(); showToast('MOTORDAN İNDİN');
  }
}
btnBike.addEventListener('touchstart', (e) => { e.preventDefault(); toggleMount(); }, { passive: false });
btnBike.addEventListener('mousedown', toggleMount);

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); doJump(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = true;
  if (e.code === 'KeyE' && isPlaying && !editingPositions) toggleMount();
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = false;
});
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

/* ---------- ATEŞ & HEDEFLER ---------- */
function fireGun() {
  if (!isPlaying || bikeMounted || fireCooldown > 0) return;
  fireCooldown = 0.13;
  recoilKick = Math.min(1.3, recoilKick + 1.0);
  recoilPitchKick = Math.min(0.14, recoilPitchKick + 0.075);
  cameraShake = Math.min(0.05, cameraShake + 0.035);
  crosshairEl.classList.add('firing');
  setTimeout(() => crosshairEl.classList.remove('firing'), 80);
  muzzleLight.intensity = 6; flashMat.opacity = 1; muzzleFlash.rotation.z = Math.random() * Math.PI;
  playGunshotSound();

  raycaster.setFromCamera(screenCenter, camera);
  raycaster.far = 220;
  let hitTarget = null, hitPoint = null;
  for (const t of targets) {
    if (!t.userData.alive) continue;
    const hits = raycaster.intersectObject(t.userData.core, false);
    if (hits.length > 0) { hitTarget = t; hitPoint = hits[0].point.clone(); break; }
  }

  const muzzlePos = new THREE.Vector3();
  if (fpsGunPivot) { fpsGunPivot.getWorldPosition(muzzlePos); muzzlePos.y += 0.06; }
  else muzzlePos.copy(camera.position).add(new THREE.Vector3(0.2, -0.2, -0.5));

  const endPoint = hitPoint || raycaster.ray.origin.clone().add(raycaster.ray.direction.clone().multiplyScalar(110));
  spawnTracer(muzzlePos, endPoint);
  if (hitTarget) damageTarget(hitTarget, hitPoint);
  else spawnParticles(endPoint, 0xfef08a, 5, 2.5);
}

function damageTarget(target, hitPoint) {
  const u = target.userData;
  if (!u.alive) return;
  u.hp--; u.hitFlash = 0.12; u.core.material = coreMatHit;
  const ratio = Math.max(0, u.hp / u.maxHp);
  u.barFill.scale.x = ratio;
  u.barFill.position.x = -(1 - ratio) * 0.45;
  u.barFill.material.color.setHex(ratio > 0.5 ? 0x22c55e : ratio > 0.2 ? 0xfacc15 : 0xef4444);
  hitmarkerEl.classList.add('show');
  setTimeout(() => hitmarkerEl.classList.remove('show'), 110);
  playHitSound();
  spawnParticles(hitPoint, 0xf97316, 6, 3);
  if (u.hp <= 0) {
    u.alive = false; u.core.visible = u.ring.visible = u.barBg.visible = u.barFill.visible = false;
    u.respawnTimer = 3.2; combo++; comboTimer = 3.5; updateComboUI();
    const pts = 100 + Math.min(combo - 1, 10) * 20;
    score += pts; scorePill.textContent = `SKOR: ${score}`;
    spawnParticles(target.position, 0xf97316, 14, 6);
    playExplosionSound();
    showToast(combo >= 2 ? `HEDEF İMHA! +${pts} (x${combo})` : `HEDEF İMHA! +${pts}`);
  }
}

function updateTargets(dt) {
  const time = performance.now() * 0.001;
  for (const t of targets) {
    const u = t.userData;
    if (!u.alive) {
      u.respawnTimer -= dt;
      if (u.respawnTimer <= 0) {
        const pos = randomTargetSpawnPosition();
        t.position.set(pos.x, pos.y, pos.z);
        u.baseY = pos.y; u.hp = u.maxHp; u.alive = true;
        u.core.visible = u.ring.visible = u.barBg.visible = u.barFill.visible = true;
        u.barFill.scale.x = 1; u.barFill.position.x = 0; u.barFill.material.color.setHex(0x22c55e);
        u.core.material = u.coreMaterial;
      }
      continue;
    }
    t.position.y = u.baseY + Math.sin(time * 1.8 + u.phase) * 0.35;
    u.ring.rotation.z += dt * 1.4; u.core.rotation.y += dt * 1.8;
    if (u.hitFlash > 0 && (u.hitFlash -= dt) <= 0) u.core.material = u.coreMaterial;
    u.barBg.lookAt(camera.position); u.barFill.lookAt(camera.position);
  }
}

function updateEffects(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i]; tr.life -= dt;
    tr.mesh.material.opacity = Math.max(0, tr.life / tr.maxLife);
    if (tr.life <= 0) { scene.remove(tr.mesh); tr.mesh.material.dispose(); tracers.splice(i, 1); }
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life -= dt; p.vel.y += GRAVITY * 0.45 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.scale.setScalar(Math.max(0.01, p.life / p.maxLife));
    if (p.life <= 0) { scene.remove(p.mesh); particles.splice(i, 1); }
  }
}

/* ---------- HAREKET & DÖNGÜ ---------- */
function tryMove(posObj, dx, dz, radius, isBike) {
  const tryX = !collidesAt({ x: posObj.x + dx, y: posObj.y, z: posObj.z }, radius);
  const tryZ = !collidesAt({ x: posObj.x, y: posObj.y, z: posObj.z + dz }, radius);
  const tryBoth = !collidesAt({ x: posObj.x + dx, y: posObj.y, z: posObj.z + dz }, radius);

  if (tryBoth) { posObj.x += dx; posObj.z += dz; }
  else {
    if (tryX) posObj.x += dx;
    if (tryZ) posObj.z += dz;
    if (isBike && (!tryX || !tryZ)) bike.speed *= 0.35;
  }
  clampToArena(posObj);
}

function updateBikeHud() {
  if (editingPositions) return;
  const dist = Math.hypot(player.position.x - bike.pos.x, player.position.z - bike.pos.z);
  if (bikeMounted) { btnBike.classList.remove('hidden'); btnBike.textContent = 'İN'; }
  else if (bike.ready && dist < 4.5 && mountCooldown <= 0) { btnBike.classList.remove('hidden'); btnBike.textContent = 'MOTORA BİN'; }
  else btnBike.classList.add('hidden');
  btnJump.classList.toggle('hidden', bikeMounted);
  btnRun.classList.toggle('hidden', bikeMounted);
  btnFire.classList.toggle('hidden', bikeMounted);
  crosshairEl.classList.toggle('hidden', bikeMounted);
  fpsRig.visible = !bikeMounted;
  speedPill.classList.toggle('hidden', !bikeMounted);
}

function updatePlayer(dt) {
  if (mountCooldown > 0) mountCooldown -= dt;
  let mx = joyVec.x, mz = joyVec.y;
  if (keys['KeyW'] || keys['ArrowUp']) mz -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) mx += 1;
  const mag = Math.hypot(mx, mz), moving = mag > 0.15;
  if (moving) { mx /= Math.max(1, mag); mz /= Math.max(1, mag); }

  if (bikeMounted) {
    let thr = -joyVec.y, str = joyVec.x;
    if (keys['KeyW'] || keys['ArrowUp']) thr += 1;
    if (keys['KeyS'] || keys['ArrowDown']) thr -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) str += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) str -= 1;
    thr = THREE.MathUtils.clamp(thr, -1, 1); str = THREE.MathUtils.clamp(str, -1, 1);

    if (thr > 0.01) bike.speed += BIKE.ACCEL * thr * dt;
    else if (thr < -0.01) bike.speed += (bike.speed > 0.5 ? -BIKE.BRAKE : BIKE.ACCEL * 0.55) * Math.abs(thr) * dt * (bike.speed > 0.5 ? 1 : -1);
    bike.speed *= Math.exp(-(Math.abs(thr) > 0.05 ? 0.35 : 1.1) * dt);
    bike.speed = THREE.MathUtils.clamp(bike.speed, -BIKE.MAX_REVERSE, BIKE.MAX_SPEED);

    const sp = Math.abs(bike.speed);
    bike.yaw -= str * BIKE.TURN_RATE * dt * Math.min(1, sp / 7) * Math.sign(bike.speed || 1);
    tryMove(bike.pos, -Math.sin(bike.yaw) * bike.speed * dt, -Math.cos(bike.yaw) * bike.speed * dt, 0.65, true);
    bike.pos.y = getGroundY(bike.pos.x, bike.pos.z);

    bike.lean += (-str * Math.min(1, sp / 22) * 0.5 - bike.lean) * Math.min(1, dt * 8);
    if (bike.ready) { bike.group.position.copy(bike.pos); bike.group.rotation.set(0, bike.yaw, bike.lean); }
    player.position.copy(bike.pos);

    camera.position.set(bike.pos.x + Math.sin(bike.yaw) * 0.45, bike.pos.y + 1.45, bike.pos.z + Math.cos(bike.yaw) * 0.45);
    camera.rotation.order = 'YXZ'; camera.rotation.y = yaw; camera.rotation.x = pitch; camera.rotation.z = bike.lean * 0.35;
    updateEngine(Math.min(1, sp / BIKE.MAX_SPEED));
    speedPill.textContent = `HIZ: ${Math.round(sp * 3.6)} km/h`;
    return;
  }

  const speed = (isRunning ? 15.5 : 7.8) * dt;
  tmpForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
  tmpMove.set(0, 0, 0).addScaledVector(tmpForward, -mz * speed).addScaledVector(tmpRight, mx * speed);
  tryMove(player.position, tmpMove.x, tmpMove.z, 0.45, false);

  const floorY = getGroundY(player.position.x, player.position.z);
  velY += GRAVITY * dt;
  player.position.y += velY * dt;
  if (player.position.y <= floorY) { player.position.y = floorY; velY = 0; onGround = true; }
  else onGround = false;

  bobTimer += dt * (moving ? (isRunning ? 14 : 9) : 2.5);
  camera.position.set(player.position.x, player.position.y + 1.62 + (moving ? Math.sin(bobTimer) * 0.035 : 0), player.position.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = THREE.MathUtils.clamp(pitch + recoilPitchKick, -1.2, 1.2);
  camera.rotation.z = (Math.random() - 0.5) * cameraShake;

  recoilKick = Math.max(0, recoilKick - dt * 7);
  recoilPitchKick = Math.max(0, recoilPitchKick - dt * 5.5);
  cameraShake = Math.max(0, cameraShake - dt * 0.35);
  if (comboTimer > 0 && (comboTimer -= dt) <= 0) { combo = 0; updateComboUI(); }
  if (fireCooldown > 0) fireCooldown -= dt;
  if (isFiring && settings.autoFire) fireGun();
  muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 55);
  flashMat.opacity = Math.max(0, flashMat.opacity - dt * 14);

  if (fpsGunPivot) {
    const baseX = settings.gunFlip ? -0.23 : 0.23;
    fpsGunPivot.position.set(baseX + (moving ? Math.cos(bobTimer * 0.5) * 0.01 : 0), -0.21 + recoilKick * 0.045, -0.48 + recoilKick * 0.18);
    fpsGunPivot.rotation.x = recoilKick * 0.38;
  }
}

const clock = new THREE.Clock();
let frameCount = 0, fpsTimer = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  frameCount++; fpsTimer += dt;
  if (fpsTimer >= 0.5) { fpsEl.textContent = `FPS: ${Math.round(frameCount / fpsTimer)}`; frameCount = 0; fpsTimer = 0; }
  if (isPlaying) { updatePlayer(dt); updateBikeHud(); }
  updateTargets(dt);
  updateEffects(dt);
  renderer.render(scene, camera);
}

initTargets();
syncSettingsUI();
applyGunOrientation();
applyBikeOrientation();
applyButtonPositions();
applyButtonStyle();
animate();
