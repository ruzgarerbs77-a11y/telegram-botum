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

const SETTINGS_KEY = 'rio3d_settings_v2';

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
   SAHNE — GÖKYÜZÜ + IŞIK GARANTİLİ
   ============================================================ */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x7dd3fc);
scene.fog = new THREE.Fog(0xbae6fd, 160, 700);

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 2000);
camera.position.set(0, 1.62, 0);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
  alpha: false
});
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.appendChild(renderer.domElement);

// Işıklar
const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x475569, 1.55);
scene.add(hemi);

const sun = new THREE.DirectionalLight(0xfffbeb, 1.8);
sun.position.set(80, 140, 60);
scene.add(sun);

const fill = new THREE.DirectionalLight(0xbae6fd, 0.55);
fill.position.set(-60, 40, -40);
scene.add(fill);

// Güneş diski (görsel)
const sunDisc = new THREE.Mesh(
  new THREE.SphereGeometry(18, 16, 16),
  new THREE.MeshBasicMaterial({ color: 0xfff8dc, fog: false })
);
sunDisc.position.set(320, 260, -520);
scene.add(sunDisc);

/* ============================================================
   YÜKLEME
   ============================================================ */
const loadingText = document.getElementById('loading-text');
const loadingFill = document.getElementById('loading-fill');
const startBtn = document.getElementById('start-btn');

const TOTAL_FILES = 5; // city + gun + fps + motor + (sesler)
const failedFiles = [];
let gameReady = false;

function setLoadingText(t) { if (loadingText) loadingText.textContent = t; }
function setLoadingProgress(p) {
  if (loadingFill) loadingFill.style.width = Math.max(0, Math.min(100, p)) + '%';
}

function finishLoading() {
  if (gameReady) return;
  gameReady = true;
  startBtn.disabled = false;
  setLoadingProgress(100);

  if (failedFiles.length > 0) {
    setLoadingText('Bazı modeller yüklenemedi: ' + failedFiles.join(', ') + ' — yine de başlayabilirsin.');
  } else {
    setLoadingText('Hazır! Oyuna başlayabilirsin.');
  }
}

const manager = new THREE.LoadingManager();
manager.onStart = () => setLoadingText(`Modeller yükleniyor... (0/${TOTAL_FILES})`);
manager.onProgress = (url, loaded, total) => {
  const totalSafe = total || TOTAL_FILES;
  setLoadingProgress(Math.round((loaded / totalSafe) * 100));
  const name = (url || '').split('/').pop() || '';
  setLoadingText(`Yükleniyor: ${name} (${loaded}/${totalSafe})`);
};
manager.onError = (url) => {
  const name = (url || '').split('/').pop() || url;
  failedFiles.push(name);
  console.warn('GLB yüklenemedi:', url);
};
manager.onLoad = () => finishLoading();

setTimeout(() => {
  if (!gameReady) {
    console.warn('Yükleme zaman aşımına uğradı, oyun yine de açılıyor.');
    finishLoading();
  }
}, 12000);

const loader = new GLTFLoader(manager);

/* ============================================================
   ARENA SINIRI / YEDEK ZEMİN
   ============================================================ */
const ARENA_RADIUS = 130;
let cityLoaded = false;

function createBackupGround() {
  const size = 1200;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#3d4450';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) {
    g.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.05)';
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  g.strokeStyle = 'rgba(255,255,255,0.12)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(size / 6, size / 6);
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.96, metalness: 0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = 0;
  ground.name = 'backupGround';
  ground.visible = false;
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
   ŞEHİR (city.glb) — TEKRAR AÇILDI
   ============================================================ */
const cityColliders = [];

function buildCityColliders(city) {
  cityColliders.length = 0;
  city.updateMatrixWorld(true);

  city.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;

    const box = new THREE.Box3().setFromObject(child);
    const size = new THREE.Vector3();
    box.getSize(size);

    if (size.y < 1.2) return;
    if (size.y > 80) return;
    if (Math.max(size.x, size.z) > 60) return;
    if (Math.max(size.x, size.z) < 0.4) return;

    cityColliders.push({ box });
  });
  console.log(`[Collision] ${cityColliders.length} bina çarpışma kutusu.`);
}

function collidesAt(pos) {
  if (cityColliders.length === 0) return false;
  const r = 0.42;
  const yMin = pos.y + 0.15;
  const yMax = pos.y + 1.7;

  for (let i = 0; i < cityColliders.length; i++) {
    const b = cityColliders[i].box;
    if (b.max.y < yMin) continue;
    if (b.min.y > yMax) continue;
    if (pos.x + r < b.min.x) continue;
    if (pos.x - r > b.max.x) continue;
    if (pos.z + r < b.min.z) continue;
    if (pos.z - r > b.max.z) continue;
    return true;
  }
  return false;
}

function isPointInBuilding(x, y, z) {
  for (let i = 0; i < cityColliders.length; i++) {
    const b = cityColliders[i].box;
    if (x > b.min.x && x < b.max.x &&
        y > b.min.y && y < b.max.y &&
        z > b.min.z && z < b.max.z) return true;
  }
  return false;
}

function findClearSpawn() {
  if (!collidesAt({ x: 0, y: 0, z: 0 })) return;
  for (let r = 3; r < 90; r += 3) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      if (!collidesAt({ x, y: 0, z })) {
        player.position.set(x, 0, z);
        console.log(`[Spawn] Güvenli nokta: (${x.toFixed(1)}, 0, ${z.toFixed(1)})`);
        return;
      }
    }
  }
}

/* ---------- OYUNCU RIG (city'den önce tanımlı olmalı) ---------- */
const player = new THREE.Group();
player.position.set(0, 0, 0);
scene.add(player);

const fpsRig = new THREE.Group();
camera.add(fpsRig);

const muzzleLight = new THREE.PointLight(0xffb703, 0, 10);
muzzleLight.position.set(0.24, -0.16, -0.75);
fpsRig.add(muzzleLight);

const flashMat = new THREE.MeshBasicMaterial({
  color: 0xffd166,
  transparent: true,
  opacity: 0,
  side: THREE.DoubleSide,
  depthWrite: false
});
const muzzleFlash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), flashMat);
muzzleFlash.position.set(0.24, -0.14, -0.72);
fpsRig.add(muzzleFlash);

/* ---------- city.glb yükle ---------- */
loader.load(
  './city.glb',
  (gltf) => {
    const city = gltf.scene;
    city.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(city);
    const size = new THREE.Vector3();
    box.getSize(size);

    const targetSpan = 230;
    const scale = targetSpan / Math.max(size.x, size.z, 1);
    city.scale.setScalar(scale);
    city.updateMatrixWorld(true);

    const scaledBox = new THREE.Box3().setFromObject(city);
    const center = new THREE.Vector3();
    scaledBox.getCenter(center);

    city.position.x -= center.x;
    city.position.z -= center.z;
    city.position.y = 0;
    scene.add(city);
    city.updateMatrixWorld(true);

    // Zemin hizalama
    const rayOrigin = new THREE.Vector3(player.position.x, 500, player.position.z);
    const rayDir = new THREE.Vector3(0, -1, 0);
    const ray = new THREE.Raycaster(rayOrigin, rayDir, 0, 1000);
    const hits = ray.intersectObject(city, true);

    if (hits.length > 0) {
      const hitY = hits[0].point.y;
      const groundY = scaledBox.min.y;
      if (Math.abs(hitY - groundY) < 8) city.position.y -= hitY;
      else city.position.y -= groundY;
    } else {
      city.position.y -= scaledBox.min.y;
    }

    city.updateMatrixWorld(true);
    player.position.y = 0;

    buildCityColliders(city);
    findClearSpawn();

    backupGround.visible = false;
    cityLoaded = true;
  },
  undefined,
  (err) => {
    console.warn('city.glb yüklenemedi, düz zemin kullanılıyor:', err);
    backupGround.visible = true;
  }
);

/* ============================================================
   SİLAH + KOL + MOTOR NORMALİZASYONU
   ============================================================ */
let fpsGunPivot = null;
let fpsGunModel = null;
let procArmsGroup = null;
let fpsArmsLoaded = false;

function createLimb(start, end, r1, r2, mat) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, 6);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}

function buildNormalizedGun(gltfScene) {
  const finalGroup = new THREE.Group();
  const orient = new THREE.Group();
  orient.add(gltfScene.clone(true));
  finalGroup.add(orient);

  function samplePoints() {
    finalGroup.updateMatrixWorld(true);
    const pts = [];
    finalGroup.traverse((child) => {
      if (child.isMesh && child.geometry) {
        const pos = child.geometry.attributes.position;
        if (!pos) return;
        const v = new THREE.Vector3();
        const step = Math.max(1, Math.floor(pos.count / 1500));
        for (let i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i).applyMatrix4(child.matrixWorld);
          pts.push(v.clone());
        }
      }
    });
    return pts;
  }

  let pts = samplePoints();
  let box = new THREE.Box3().setFromPoints(pts);
  const size = new THREE.Vector3();
  box.getSize(size);

  if (size.x > size.z * 1.05) {
    orient.rotation.y = -Math.PI / 2;
    pts = samplePoints();
    box.setFromPoints(pts);
    box.getSize(size);
  }

  const center = new THREE.Vector3();
  box.getCenter(center);

  let minYPosZ = Infinity;
  let minYNegZ = Infinity;
  for (const p of pts) {
    if (p.z > center.z) minYPosZ = Math.min(minYPosZ, p.y);
    else minYNegZ = Math.min(minYNegZ, p.y);
  }

  if (minYNegZ < minYPosZ - 0.001) {
    orient.rotation.y += Math.PI;
    pts = samplePoints();
    box.setFromPoints(pts);
    box.getSize(size);
  }

  const maxLen = Math.max(size.x, size.y, size.z, 0.001);
  orient.scale.setScalar(0.36 / maxLen);

  pts = samplePoints();
  box.setFromPoints(pts);
  const center2 = new THREE.Vector3();
  box.getCenter(center2);
  orient.position.sub(center2);

  return finalGroup;
}

function buildProceduralArms(gunGroup) {
  const group = new THREE.Group();
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.095), gloveMat);
  rightHand.position.set(0.02, -0.085, 0.11);
  rightHand.rotation.x = -0.2;
  group.add(rightHand);

  group.add(createLimb(
    new THREE.Vector3(0.03, -0.1, 0.14),
    new THREE.Vector3(0.16, -0.32, 0.42),
    0.038, 0.055, sleeveMat
  ));

  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.085), gloveMat);
  leftHand.position.set(-0.025, -0.075, -0.06);
  leftHand.rotation.x = 0.15;
  group.add(leftHand);

  group.add(createLimb(
    new THREE.Vector3(-0.03, -0.09, -0.03),
    new THREE.Vector3(-0.15, -0.3, 0.2),
    0.036, 0.052, sleeveMat
  ));

  gunGroup.add(group);
  return group;
}

loader.load(
  './gun.glb',
  (gltf) => {
    fpsGunPivot = new THREE.Group();
    fpsGunModel = buildNormalizedGun(gltf.scene);
    fpsGunPivot.add(fpsGunModel);
    fpsGunPivot.position.set(0.23, -0.21, -0.48);
    fpsRig.add(fpsGunPivot);

    procArmsGroup = buildProceduralArms(fpsGunModel);
    procArmsGroup.visible = !fpsArmsLoaded;

    applyGunOrientation();
  },
  undefined,
  (err) => console.warn('gun.glb yüklenemedi:', err)
);

loader.load(
  './fps.glb',
  (gltf) => {
    const arms = gltf.scene;
    arms.updateMatrixWorld(true);

    let box = new THREE.Box3().setFromObject(arms);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.001);

    if (maxDim > 3) arms.scale.multiplyScalar(2.5 / maxDim);
    else if (maxDim < 0.35) arms.scale.multiplyScalar(1.1 / maxDim);

    arms.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(arms);
    const c = new THREE.Vector3();
    box.getCenter(c);

    arms.position.x -= c.x;
    arms.position.z -= c.z + 0.18;
    arms.position.y -= box.min.y + 0.42;

    fpsRig.add(arms);
    fpsArmsLoaded = true;
    if (procArmsGroup) procArmsGroup.visible = false;
  },
  undefined,
  (err) => console.warn('fps.glb yüklenemedi (prosedürel kollar kullanılacak):', err)
);

function applyGunOrientation() {
  if (fpsGunModel) fpsGunModel.rotation.y = settings.gunFlip ? Math.PI : 0;
  if (fpsGunPivot) fpsGunPivot.position.x = settings.gunFlip ? -0.23 : 0.23;
}

/* ---------- motor.glb ---------- */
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

function normalizeVehicle(root, targetLength) {
  const group = new THREE.Group();
  const orient = new THREE.Group();
  orient.add(root.clone(true));
  group.add(orient);

  function sample() {
    group.updateMatrixWorld(true);
    const pts = [];
    group.traverse((c) => {
      if (c.isMesh && c.geometry && c.geometry.attributes.position) {
        const pos = c.geometry.attributes.position;
        const v = new THREE.Vector3();
        const step = Math.max(1, Math.floor(pos.count / 2000));
        for (let i = 0; i < pos.count; i += step) {
          v.fromBufferAttribute(pos, i).applyMatrix4(c.matrixWorld);
          pts.push(v.clone());
        }
      }
    });
    return pts;
  }

  let pts = sample();
  let box = new THREE.Box3().setFromPoints(pts);
  let size = new THREE.Vector3();
  box.getSize(size);

  if (size.x > size.z) {
    orient.rotation.y = Math.PI / 2;
    pts = sample();
    box.setFromPoints(pts);
    box.getSize(size);
  }

  const len = Math.max(size.x, size.z, 0.001);
  orient.scale.setScalar(targetLength / len);

  pts = sample();
  box.setFromPoints(pts);
  const c = new THREE.Vector3();
  box.getCenter(c);

  orient.position.x -= c.x;
  orient.position.z -= c.z;
  orient.position.y -= box.min.y;

  return group;
}

loader.load(
  './motor.glb',
  (gltf) => {
    const model = normalizeVehicle(gltf.scene, 2.25);
    bike.holder.add(model);
    bike.holder.rotation.y = settings.bikeFlip ? Math.PI : 0;
    bike.ready = true;
  },
  undefined,
  (err) => console.warn('motor.glb yüklenemedi:', err)
);

function applyBikeOrientation() {
  bike.holder.rotation.y = settings.bikeFlip ? Math.PI : 0;
}

/* ============================================================
   HEDEFLER
   ============================================================ */
const targets = [];
const TARGET_COUNT = 12;
let score = 0;
let combo = 0;
let comboTimer = 0;

const coreGeo = new THREE.OctahedronGeometry(0.55, 0);
const ringGeo = new THREE.TorusGeometry(0.75, 0.08, 6, 14);
const coreMatBase = new THREE.MeshStandardMaterial({
  color: 0xf97316, emissive: 0xea580c, emissiveIntensity: 1.2, roughness: 0.3
});
const coreMatHit = new THREE.MeshStandardMaterial({
  color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 2.0
});
const ringMat = new THREE.MeshStandardMaterial({
  color: 0x1e293b, roughness: 0.5, metalness: 0.6
});

function createTargetMesh() {
  const group = new THREE.Group();

  const coreMaterial = coreMatBase.clone();
  const core = new THREE.Mesh(coreGeo, coreMaterial);
  group.add(core);

  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);

  const barBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.95, 0.11),
    new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide, depthWrite: false })
  );
  barBg.position.y = 1.05;

  const barFill = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, 0.07),
    new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, depthWrite: false })
  );
  barFill.position.set(0, 1.05, 0.005);

  group.add(barBg, barFill);

  group.userData = {
    core, ring, barFill, barBg, coreMaterial,
    hp: 3, maxHp: 3,
    alive: true, respawnTimer: 0,
    baseY: 2.5, phase: Math.random() * Math.PI * 2, hitFlash: 0
  };

  return group;
}

function randomTargetSpawnPosition() {
  for (let attempt = 0; attempt < 15; attempt++) {
    const angle = (Math.random() - 0.5) * Math.PI * 1.3;
    const dist = 16 + Math.random() * 40;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);

    let x = player.position.x + fx * dist + rx * Math.sin(angle) * 14;
    let z = player.position.z + fz * dist + rz * Math.sin(angle) * 14;
    const y = 2.2 + Math.random() * 3.2;

    const d = Math.hypot(x, z);
    if (d > ARENA_RADIUS - 15) {
      const k = (ARENA_RADIUS - 15) / d;
      x *= k; z *= k;
    }

    if (!isPointInBuilding(x, y, z)) return { x, y, z };
  }
  return {
    x: player.position.x - Math.sin(yaw) * 20,
    y: 3,
    z: player.position.z - Math.cos(yaw) * 20
  };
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

/* ============================================================
   EFEKTLER
   ============================================================ */
const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1, 5);
tracerGeo.rotateX(Math.PI / 2);
const tracerMatBase = new THREE.MeshBasicMaterial({
  color: 0xfef08a, transparent: true, opacity: 0.9, depthWrite: false
});

const particles = [];
const particleGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
const particleMatCache = {};

function getParticleMat(colorHex) {
  if (!particleMatCache[colorHex]) {
    particleMatCache[colorHex] = new THREE.MeshBasicMaterial({ color: colorHex });
  }
  return particleMatCache[colorHex];
}

function spawnTracer(startVec, endVec) {
  const dist = startVec.distanceTo(endVec);
  if (dist < 0.3) return;

  const mat = tracerMatBase.clone();
  const mesh = new THREE.Mesh(tracerGeo, mat);
  mesh.position.copy(startVec).lerp(endVec, 0.5);
  mesh.lookAt(endVec);
  mesh.scale.set(1, 1, dist);

  scene.add(mesh);
  tracers.push({ mesh, life: 0.08, maxLife: 0.08 });
}

function spawnParticles(pos, colorHex, count = 8, speed = 4) {
  const mat = getParticleMat(colorHex);
  for (let i = 0; i < count; i++) {
    const p = new THREE.Mesh(particleGeo, mat);
    p.position.copy(pos);
    const dir = new THREE.Vector3(
      (Math.random() - 0.5) * 2,
      Math.random() * 1.2,
      (Math.random() - 0.5) * 2
    ).normalize();

    scene.add(p);
    particles.push({
      mesh: p,
      vel: dir.multiplyScalar(speed * (0.5 + Math.random())),
      life: 0.45 + Math.random() * 0.25,
      maxLife: 0.7
    });
  }
}

/* ============================================================
   SES
   ============================================================ */
let audioCtx = null;
let glockBuffer = null;
let motorBuffer = null;
let glockLoading = false;
let motorLoading = false;

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

async function loadGlockSound() {
  if (!audioCtx || glockBuffer || glockLoading) return;
  glockLoading = true;
  try {
    const r = await fetch('./glockses.mp3');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    glockBuffer = await audioCtx.decodeAudioData(await r.arrayBuffer());
  } catch (e) {
    console.warn('[Ses] glockses.mp3 yüklenemedi, sentez kullanılacak:', e);
  } finally { glockLoading = false; }
}

async function loadMotorSound() {
  if (!audioCtx || motorBuffer || motorLoading) return;
  motorLoading = true;
  try {
    const r = await fetch('./motorses.mp3');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    motorBuffer = await audioCtx.decodeAudioData(await r.arrayBuffer());
    if (bikeMounted) startEngine();
  } catch (e) {
    console.warn('[Ses] motorses.mp3 yüklenemedi:', e);
  } finally { motorLoading = false; }
}

document.addEventListener('touchstart', () => {
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}, { passive: true });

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
  const bs = audioCtx.sampleRate * 0.12;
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

  const osc = audioCtx.createOscillator();
  const og = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(160, now);
  osc.frequency.exponentialRampToValueAtTime(45, now + 0.08);
  og.gain.setValueAtTime(0.3, now);
  og.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
  osc.connect(og).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.1);
}

function playHitSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(980, now);
  osc.frequency.exponentialRampToValueAtTime(1400, now + 0.04);
  g.gain.setValueAtTime(0.16, now);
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
  g.gain.setValueAtTime(0.28, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
  osc.connect(g).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.3);
}

/* ---------- Motor sesi ---------- */
let engine = { source: null, gain: null };

function startEngine() {
  if (!settings.sound || !audioCtx || !motorBuffer || engine.source) return;

  const src = audioCtx.createBufferSource();
  src.buffer = motorBuffer;
  src.loop = true;

  const gain = audioCtx.createGain();
  gain.gain.value = 0;

  src.connect(gain).connect(audioCtx.destination);
  src.playbackRate.value = 0.8;
  src.start();

  engine = { source: src, gain };
}

function stopEngine() {
  if (!engine.source) return;
  const { source, gain } = engine;
  const now = audioCtx.currentTime;
  try {
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.25);
    source.stop(now + 0.32);
  } catch {}
  engine = { source: null, gain: null };
}

function updateEngine(speedRatio) {
  if (!engine.source || !engine.gain) return;
  const now = audioCtx.currentTime;
  engine.gain.gain.setTargetAtTime(0.12 + 0.3 * speedRatio, now, 0.06);
  engine.source.playbackRate.setTargetAtTime(0.7 + 1.15 * speedRatio, now, 0.06);
}

/* ============================================================
   DURUM
   ============================================================ */
let isPlaying = false;
let yaw = 0;
let pitch = -0.05;

let velY = 0;
let onGround = true;
const GRAVITY = -24;
const JUMP_SPEED = 8.6;

const keys = {};
let joyVec = { x: 0, y: 0 };
let isRunning = false;
let isFiring = false;
let fireCooldown = 0;

let recoilKick = 0;
let recoilPitchKick = 0;
let cameraShake = 0;
let bobTimer = 0;

let bikeMounted = false;
let mountCooldown = 0;
let editingPositions = false;

const BIKE = {
  MAX_SPEED: 30,
  MAX_REVERSE: 9,
  ACCEL: 12,
  BRAKE: 22,
  TURN_RATE: 2.2
};

const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);

/* ============================================================
   DOM
   ============================================================ */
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

const buttonEls = {
  joy: joyBase,
  jump: btnJump,
  run: btnRun,
  fire: btnFire,
  bike: btnBike
};

/* ============================================================
   BUTON POZİSYONLARI
   ============================================================ */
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
  const s = settings.btnScale;
  const a = settings.btnAlpha;
  for (const k in buttonEls) {
    const el = buttonEls[k];
    if (!el) continue;
    el.style.transform = `translate(-50%, -50%) scale(${s})`;
    el.style.opacity = a;
  }
}

function resetButtonPositions() {
  settings.buttons = JSON.parse(JSON.stringify(DEFAULT_SETTINGS.buttons));
  applyButtonPositions();
  saveSettings();
}

/* ============================================================
   UI / MENÜ
   ============================================================ */
const comboPill = document.createElement('div');
comboPill.id = 'combo-pill';
comboPill.className = 'hud-pill';
comboPill.style.cssText =
  'display:none;border-color:rgba(244,114,182,0.5);color:#f472b6;background:rgba(244,114,182,0.12);';
const hudLeftEl = document.querySelector('.hud-left');
if (hudLeftEl) hudLeftEl.appendChild(comboPill);

function updateComboUI() {
  if (!comboPill) return;
  if (combo >= 2) {
    comboPill.style.display = '';
    comboPill.textContent = `COMBO x${combo}`;
  } else {
    comboPill.style.display = 'none';
  }
}

function showToast(text) {
  if (!toastContainer) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

function setGameRunning(running) {
  isPlaying = running;
  if (running) {
    menuEl.classList.add('hidden');
    hudEl.classList.remove('hidden');
    touchEl.classList.remove('hidden');
  } else {
    hudEl.classList.add('hidden');
    touchEl.classList.add('hidden');
    menuEl.classList.remove('hidden');
    isFiring = false;
    stopEngine();
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

startBtn.onclick = () => {
  initAudio();
  loadGlockSound();
  loadMotorSound();
  setGameRunning(true);
};

document.getElementById('pause-btn').onclick = () => setGameRunning(false);

document.getElementById('open-settings-btn').onclick = () => {
  menuEl.classList.add('hidden');
  settingsEl.classList.remove('hidden');
};

document.getElementById('back-from-settings').onclick = () => {
  saveSettings();
  settingsEl.classList.add('hidden');
  menuEl.classList.remove('hidden');
  applyGunOrientation();
  applyBikeOrientation();
};

document.getElementById('open-controls-btn').onclick = () => {
  menuEl.classList.add('hidden');
  controlsEl.classList.remove('hidden');
};

document.getElementById('back-from-controls').onclick = () => {
  saveSettings();
  controlsEl.classList.add('hidden');
  menuEl.classList.remove('hidden');
  applyButtonStyle();
};

document.getElementById('reset-pos-btn').onclick = resetButtonPositions;

/* ---------- Pozisyon Düzenleme ---------- */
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
    e.preventDefault();
    e.stopPropagation();
    dragPointer = e.pointerId;
    try { el.setPointerCapture(e.pointerId); } catch {}
  });

  el.addEventListener('pointermove', (e) => {
    if (!editingPositions || dragPointer !== e.pointerId) return;
    e.preventDefault();
    const x = THREE.MathUtils.clamp((e.clientX / innerWidth) * 100, 4, 96);
    const y = THREE.MathUtils.clamp((e.clientY / innerHeight) * 100, 6, 94);
    settings.buttons[key] = [x, y];
    applyButtonPositions();
  });

  const end = (e) => {
    if (dragPointer !== e.pointerId) return;
    dragPointer = null;
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

attachDrag(joyBase, 'joy');
attachDrag(btnJump, 'jump');
attachDrag(btnRun, 'run');
attachDrag(btnFire, 'fire');
attachDrag(btnBike, 'bike');

/* ============================================================
   AYAR PANELİ
   ============================================================ */
const autoOnBtn = document.getElementById('auto-on');
const autoOffBtn = document.getElementById('auto-off');
const gunNormalBtn = document.getElementById('gun-rot-normal');
const gunFlipBtn = document.getElementById('gun-rot-flip');
const bikeNormalBtn = document.getElementById('bike-rot-normal');
const bikeFlipBtn = document.getElementById('bike-rot-flip');
const soundOnBtn = document.getElementById('sound-on');
const soundOffBtn = document.getElementById('sound-off');

autoOnBtn.onclick = () => { settings.autoFire = true; syncSettingsUI(); };
autoOffBtn.onclick = () => { settings.autoFire = false; syncSettingsUI(); };

gunNormalBtn.onclick = () => { settings.gunFlip = false; syncSettingsUI(); applyGunOrientation(); };
gunFlipBtn.onclick = () => { settings.gunFlip = true; syncSettingsUI(); applyGunOrientation(); };

bikeNormalBtn.onclick = () => { settings.bikeFlip = false; syncSettingsUI(); applyBikeOrientation(); };
bikeFlipBtn.onclick = () => { settings.bikeFlip = true; syncSettingsUI(); applyBikeOrientation(); };

soundOnBtn.onclick = () => {
  settings.sound = true;
  syncSettingsUI();
  if (bikeMounted) startEngine();
};
soundOffBtn.onclick = () => {
  settings.sound = false;
  syncSettingsUI();
  stopEngine();
};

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

const sensSlider = document.getElementById('sens-slider');
const sensVal = document.getElementById('sens-val');
sensSlider.value = settings.sensitivity;
sensVal.textContent = settings.sensitivity.toFixed(1);
sensSlider.oninput = (e) => {
  settings.sensitivity = parseFloat(e.target.value);
  sensVal.textContent = settings.sensitivity.toFixed(1);
};

const btnScaleSlider = document.getElementById('btn-scale-slider');
const btnScaleVal = document.getElementById('btn-scale-val');
btnScaleSlider.value = settings.btnScale;
btnScaleVal.textContent = Math.round(settings.btnScale * 100) + '%';
btnScaleSlider.oninput = (e) => {
  settings.btnScale = parseFloat(e.target.value);
  btnScaleVal.textContent = Math.round(settings.btnScale * 100) + '%';
  applyButtonStyle();
};

const btnAlphaSlider = document.getElementById('btn-alpha-slider');
const btnAlphaVal = document.getElementById('btn-alpha-val');
btnAlphaSlider.value = settings.btnAlpha;
btnAlphaVal.textContent = Math.round(settings.btnAlpha * 100) + '%';
btnAlphaSlider.oninput = (e) => {
  settings.btnAlpha = parseFloat(e.target.value);
  btnAlphaVal.textContent = Math.round(settings.btnAlpha * 100) + '%';
  applyButtonStyle();
};

/* ============================================================
   JOYSTICK
   ============================================================ */
let joyId = null;
let joyCenter = { x: 0, y: 0 };

function updateJoy(clientX, clientY) {
  const dx = clientX - joyCenter.x;
  const dy = clientY - joyCenter.y;
  const max = 42;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, max);
  const angle = Math.atan2(dy, dx);
  const ox = Math.cos(angle) * clamped;
  const oy = Math.sin(angle) * clamped;

  joyStick.style.transform = `translate(${ox}px, ${oy}px)`;
  joyVec.x = ox / max;
  joyVec.y = oy / max;
}

joyBase.addEventListener('touchstart', (e) => {
  if (editingPositions) return;
  e.preventDefault();
  const t = e.changedTouches[0];
  joyId = t.identifier;
  const r = joyBase.getBoundingClientRect();
  joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  updateJoy(t.clientX, t.clientY);
}, { passive: false });

joyBase.addEventListener('touchmove', (e) => {
  if (editingPositions) return;
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) updateJoy(t.clientX, t.clientY);
  }
}, { passive: false });

function resetJoy(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === joyId) {
      joyId = null;
      joyVec.x = 0;
      joyVec.y = 0;
      joyStick.style.transform = 'translate(0, 0)';
    }
  }
}
joyBase.addEventListener('touchend', resetJoy);
joyBase.addEventListener('touchcancel', resetJoy);

/* ============================================================
   KAMERA DÖNDÜRME
   ============================================================ */
let lookId = null;
let lastLook = { x: 0, y: 0 };

lookZone.addEventListener('touchstart', (e) => {
  if (editingPositions) return;
  const t = e.changedTouches[0];
  lookId = t.identifier;
  lastLook.x = t.clientX;
  lastLook.y = t.clientY;
}, { passive: true });

lookZone.addEventListener('touchmove', (e) => {
  if (editingPositions) return;
  e.preventDefault();
  for (const t of e.changedTouches) {
    if (t.identifier === lookId) {
      const dx = t.clientX - lastLook.x;
      const dy = t.clientY - lastLook.y;
      yaw -= dx * 0.0052 * settings.sensitivity;
      pitch = THREE.MathUtils.clamp(pitch - dy * 0.0042 * settings.sensitivity, -1.05, 1.05);
      lastLook.x = t.clientX;
      lastLook.y = t.clientY;
    }
  }
}, { passive: false });

function resetLook(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === lookId) lookId = null;
  }
}
lookZone.addEventListener('touchend', resetLook);
lookZone.addEventListener('touchcancel', resetLook);

renderer.domElement.addEventListener('click', () => {
  if (!isPlaying) return;
  if (!('ontouchstart' in window) && document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock?.();
  }
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === renderer.domElement && isPlaying) {
    yaw -= e.movementX * 0.0022 * settings.sensitivity;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022 * settings.sensitivity, -1.05, 1.05);
  }
});

/* ============================================================
   BUTON AKSİYONLARI
   ============================================================ */
function doJump() {
  if (!isPlaying || bikeMounted || editingPositions) return;
  if (onGround) {
    velY = JUMP_SPEED;
    onGround = false;
  }
}

btnJump.addEventListener('touchstart', (e) => {
  if (editingPositions) return;
  e.preventDefault();
  btnJump.classList.add('active');
  doJump();
}, { passive: false });
btnJump.addEventListener('touchend', () => btnJump.classList.remove('active'));
btnJump.addEventListener('touchcancel', () => btnJump.classList.remove('active'));
btnJump.addEventListener('mousedown', () => { if (!editingPositions) doJump(); });

function toggleRun(forceState) {
  if (editingPositions) return;
  isRunning = forceState !== undefined ? forceState : !isRunning;
  btnRun.classList.toggle('active', isRunning);
}

btnRun.addEventListener('touchstart', (e) => {
  if (editingPositions) return;
  e.preventDefault();
  toggleRun();
}, { passive: false });
btnRun.addEventListener('mousedown', () => toggleRun());

function startFire() {
  if (editingPositions || bikeMounted) return;
  isFiring = true;
  btnFire.classList.add('active');
  fireGun();
}
function stopFire() {
  isFiring = false;
  btnFire.classList.remove('active');
}

btnFire.addEventListener('touchstart', (e) => {
  if (editingPositions) return;
  e.preventDefault();
  startFire();
}, { passive: false });
btnFire.addEventListener('touchend', stopFire);
btnFire.addEventListener('touchcancel', stopFire);
btnFire.addEventListener('mousedown', startFire);
addEventListener('mouseup', () => { if (isFiring) stopFire(); });

/* ---------- Motor binme ---------- */
function toggleMount() {
  if (editingPositions) return;
  if (!bike.ready) return;

  if (!bikeMounted) {
    const dist = Math.hypot(player.position.x - bike.pos.x, player.position.z - bike.pos.z);
    if (dist > 4.5) return;

    bikeMounted = true;
    bike.speed = 0;
    yaw = bike.yaw;
    pitch = -0.05;
    isFiring = false;
    startEngine();
    showToast('MOTORA BİNDİN 🏍️');
  } else {
    bikeMounted = false;
    bike.speed = 0;
    mountCooldown = 0.7;

    const rx = Math.cos(bike.yaw);
    const rz = -Math.sin(bike.yaw);
    player.position.set(bike.pos.x + rx * 1.5, 0, bike.pos.z + rz * 1.5);
    clampToArena(player.position);

    yaw = bike.yaw;
    stopEngine();
    showToast('MOTORDAN İNDİN');
  }
}

btnBike.addEventListener('touchstart', (e) => {
  if (editingPositions) return;
  e.preventDefault();
  btnBike.classList.add('active');
  toggleMount();
}, { passive: false });
btnBike.addEventListener('touchend', () => btnBike.classList.remove('active'));
btnBike.addEventListener('touchcancel', () => btnBike.classList.remove('active'));
btnBike.addEventListener('mousedown', () => { if (!editingPositions) toggleMount(); });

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

/* ============================================================
   ATEŞ — HER ATIŞTA GERİ TEPME
   ============================================================ */
function fireGun() {
  if (!isPlaying || bikeMounted || fireCooldown > 0) return;

  fireCooldown = 0.13;

  recoilKick = Math.min(1.3, recoilKick + 1.0);
  recoilPitchKick = Math.min(0.14, recoilPitchKick + 0.075);
  cameraShake = Math.min(0.05, cameraShake + 0.035);

  crosshairEl.classList.add('firing');
  setTimeout(() => crosshairEl.classList.remove('firing'), 80);

  muzzleLight.intensity = 6;
  flashMat.opacity = 1;
  muzzleFlash.rotation.z = Math.random() * Math.PI;

  playGunshotSound();

  raycaster.setFromCamera(screenCenter, camera);
  raycaster.far = 220;

  let hitTarget = null;
  let hitPoint = null;

  for (const t of targets) {
    if (!t.userData.alive) continue;
    const hits = raycaster.intersectObject(t.userData.core, false);
    if (hits.length > 0) {
      hitTarget = t;
      hitPoint = hits[0].point.clone();
      break;
    }
  }

  const muzzlePos = new THREE.Vector3();
  if (fpsGunPivot) {
    fpsGunPivot.getWorldPosition(muzzlePos);
    muzzlePos.y += 0.06;
  } else {
    muzzlePos.copy(player.position).add(new THREE.Vector3(0.3, 1.3, -0.4));
  }

  const endPoint = hitPoint
    ? hitPoint
    : raycaster.ray.origin.clone().add(raycaster.ray.direction.clone().multiplyScalar(110));

  spawnTracer(muzzlePos, endPoint);

  if (hitTarget) {
    damageTarget(hitTarget, hitPoint);
  } else {
    spawnParticles(endPoint, 0xfef08a, 5, 2.5);
  }
}

function damageTarget(target, hitPoint) {
  const u = target.userData;
  if (!u.alive) return;

  u.hp--;
  u.hitFlash = 0.12;
  u.core.material = coreMatHit;

  const ratio = Math.max(0, u.hp / u.maxHp);
  u.barFill.scale.x = ratio;
  u.barFill.position.x = -(1 - ratio) * 0.45;
  u.barFill.material.color.setHex(ratio > 0.5 ? 0x22c55e : ratio > 0.2 ? 0xfacc15 : 0xef4444);

  hitmarkerEl.classList.add('show');
  setTimeout(() => hitmarkerEl.classList.remove('show'), 110);
  playHitSound();

  spawnParticles(hitPoint, 0xf97316, 6, 3);

  if (u.hp <= 0) destroyTarget(target);
}

function destroyTarget(target) {
  const u = target.userData;
  u.alive = false;
  u.core.visible = false;
  u.ring.visible = false;
  u.barBg.visible = false;
  u.barFill.visible = false;
  u.respawnTimer = 3.2;

  combo++;
  comboTimer = 3.5;
  updateComboUI();

  const points = 100 + Math.min(combo - 1, 10) * 20;
  score += points;
  scorePill.textContent = `SKOR: ${score}`;

  spawnParticles(target.position, 0xf97316, 14, 6);
  spawnParticles(target.position, 0xfef08a, 10, 4.5);
  playExplosionSound();

  if (combo >= 2) showToast(`HEDEF İMHA! +${points} (COMBO x${combo})`);
  else showToast(`HEDEF İMHA EDİLDİ! +${points}`);
}

/* ============================================================
   HEDEFLERİ GÜNCELLE
   ============================================================ */
function updateTargets(dt) {
  const time = performance.now() * 0.001;

  for (const t of targets) {
    const u = t.userData;

    if (!u.alive) {
      u.respawnTimer -= dt;
      if (u.respawnTimer <= 0) {
        const pos = randomTargetSpawnPosition();
        t.position.set(pos.x, pos.y, pos.z);
        u.baseY = pos.y;
        u.hp = u.maxHp;
        u.alive = true;
        u.core.visible = true;
        u.ring.visible = true;
        u.barBg.visible = true;
        u.barFill.visible = true;
        u.barFill.scale.x = 1;
        u.barFill.position.x = 0;
        u.barFill.material.color.setHex(0x22c55e);
        u.core.material = u.coreMaterial;
      }
      continue;
    }

    t.position.y = u.baseY + Math.sin(time * 1.8 + u.phase) * 0.35;
    u.ring.rotation.z += dt * 1.4;
    u.core.rotation.y += dt * 1.8;

    if (u.hitFlash > 0) {
      u.hitFlash -= dt;
      if (u.hitFlash <= 0) u.core.material = u.coreMaterial;
    }

    u.barBg.lookAt(camera.position);
    u.barFill.lookAt(camera.position);
  }
}

/* ============================================================
   EFEKTLERİ GÜNCELLE
   ============================================================ */
function updateEffects(dt) {
  for (let i = tracers.length - 1; i >= 0; i--) {
    const tr = tracers[i];
    tr.life -= dt;
    tr.mesh.material.opacity = Math.max(0, tr.life / tr.maxLife);
    if (tr.life <= 0) {
      scene.remove(tr.mesh);
      tr.mesh.material.dispose();
      tracers.splice(i, 1);
    }
  }

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    p.vel.y += GRAVITY * 0.45 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 8;
    p.mesh.rotation.y += dt * 6;
    const s = Math.max(0.01, p.life / p.maxLife);
    p.mesh.scale.setScalar(s);
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
    }
  }
}

/* ============================================================
   MOTOR / HUD GÖRÜNÜRLÜK
   ============================================================ */
function updateBikeHud() {
  if (editingPositions) return;

  const dist = Math.hypot(player.position.x - bike.pos.x, player.position.z - bike.pos.z);

  if (bikeMounted) {
    btnBike.classList.remove('hidden');
    btnBike.textContent = 'İN';
  } else if (bike.ready && dist < 4.5 && mountCooldown <= 0) {
    btnBike.classList.remove('hidden');
    btnBike.textContent = 'MOTORA BİN';
  } else {
    btnBike.classList.add('hidden');
  }

  btnJump.classList.toggle('hidden', bikeMounted);
  btnRun.classList.toggle('hidden', bikeMounted);
  btnFire.classList.toggle('hidden', bikeMounted);
  crosshairEl.classList.toggle('hidden', bikeMounted);
  fpsRig.visible = !bikeMounted;
  speedPill.classList.toggle('hidden', !bikeMounted);
}

/* ============================================================
   HAREKET (ÇARPIŞMALI)
   ============================================================ */
function tryMovePlayer(dx, dz) {
  const p = player.position;

  if (cityColliders.length === 0) {
    p.x += dx; p.z += dz;
    clampToArena(p);
    return;
  }

  // Tam adım
  if (!collidesAt({ x: p.x + dx, y: p.y, z: p.z + dz })) {
    p.x += dx; p.z += dz;
    clampToArena(p);
    return;
  }

  // X ekseninde kay
  if (dx !== 0 && !collidesAt({ x: p.x + dx, y: p.y, z: p.z })) {
    p.x += dx;
  }
  // Z ekseninde kay
  if (dz !== 0 && !collidesAt({ x: p.x, y: p.y, z: p.z + dz })) {
    p.z += dz;
  }
  clampToArena(p);
}

function tryMoveBike(dx, dz) {
  const p = bike.pos;

  if (cityColliders.length === 0) {
    p.x += dx; p.z += dz;
    clampToArena(p);
    return;
  }

  if (!collidesAt({ x: p.x + dx, y: 0, z: p.z + dz })) {
    p.x += dx; p.z += dz;
    clampToArena(p);
    return;
  }

  if (dx !== 0 && !collidesAt({ x: p.x + dx, y: 0, z: p.z })) p.x += dx;
  if (dz !== 0 && !collidesAt({ x: p.x, y: 0, z: p.z + dz })) p.z += dz;
  clampToArena(p);

  // Çarptıysa hızı düşür
  bike.speed *= 0.35;
}

/* ============================================================
   OYUNCU + MOTOR GÜNCELLEME
   ============================================================ */
function updatePlayer(dt) {
  if (mountCooldown > 0) mountCooldown -= dt;

  let mx = joyVec.x;
  let mz = joyVec.y;

  if (keys['KeyW'] || keys['ArrowUp']) mz -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) mz += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) mx -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) mx += 1;

  const mag = Math.hypot(mx, mz);
  const moving = mag > 0.15;
  if (moving) {
    mx /= Math.max(1, mag);
    mz /= Math.max(1, mag);
  }

  /* ---------------- MOTOR SÜRÜŞÜ ---------------- */
  if (bikeMounted) {
    let thr = 0;
    let str = 0;

    if (keys['KeyW'] || keys['ArrowUp']) thr += 1;
    if (keys['KeyS'] || keys['ArrowDown']) thr -= 1;
    thr -= joyVec.y;
    thr = THREE.MathUtils.clamp(thr, -1, 1);

    if (keys['KeyD'] || keys['ArrowRight']) str += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) str -= 1;
    str += joyVec.x;
    str = THREE.MathUtils.clamp(str, -1, 1);

    if (thr > 0.01) {
      bike.speed += BIKE.ACCEL * thr * dt;
    } else if (thr < -0.01) {
      if (bike.speed > 0.5) bike.speed -= BIKE.BRAKE * (-thr) * dt;
      else bike.speed += BIKE.ACCEL * 0.55 * thr * dt;
    }

    const dragCoef = Math.abs(thr) > 0.05 ? 0.35 : 1.1;
    bike.speed *= Math.exp(-dragCoef * dt);
    if (Math.abs(bike.speed) < 0.15 && Math.abs(thr) < 0.05) bike.speed = 0;
    bike.speed = THREE.MathUtils.clamp(bike.speed, -BIKE.MAX_REVERSE, BIKE.MAX_SPEED);

    const sp = Math.abs(bike.speed);
    const turnFactor = Math.min(1, sp / 7) * Math.sign(bike.speed || 1);
    bike.yaw -= str * BIKE.TURN_RATE * dt * turnFactor;

    const dx = -Math.sin(bike.yaw) * bike.speed * dt;
    const dz = -Math.cos(bike.yaw) * bike.speed * dt;
    tryMoveBike(dx, dz);

    const targetLean = -str * Math.min(1, sp / 22) * 0.5;
    bike.lean += (targetLean - bike.lean) * Math.min(1, dt * 8);

    if (bike.ready) {
      bike.group.position.set(bike.pos.x, 0, bike.pos.z);
      bike.group.rotation.y = bike.yaw;
      bike.group.rotation.z = bike.lean;
    }

    player.position.set(bike.pos.x, 0, bike.pos.z);
    onGround = true;
    velY = 0;

    const back = 0.45;
    const camX = bike.pos.x + Math.sin(bike.yaw) * back;
    const camZ = bike.pos.z + Math.cos(bike.yaw) * back;

    camera.position.set(camX, 1.45, camZ);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = THREE.MathUtils.clamp(pitch, -1.05, 1.05);
    camera.rotation.z = bike.lean * 0.35 + (Math.random() - 0.5) * cameraShake;

    const speedRatio = Math.min(1, sp / BIKE.MAX_SPEED);
    const targetFov = 68 + speedRatio * 14;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
    camera.updateProjectionMatrix();

    updateEngine(speedRatio);
    speedPill.textContent = `HIZ: ${Math.round(sp * 3.6)} km/s`;

    recoilKick = Math.max(0, recoilKick - dt * 7);
    recoilPitchKick = Math.max(0, recoilPitchKick - dt * 5.5);
    cameraShake = Math.max(0, cameraShake - dt * 0.35);

    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) { combo = 0; updateComboUI(); }
    }

    return;
  }

  /* ---------------- YAYA ---------------- */
  const speed = (isRunning ? 15.5 : 7.8) * dt;

  tmpForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
  tmpMove.set(0, 0, 0);
  tmpMove.addScaledVector(tmpForward, -mz * speed);
  tmpMove.addScaledVector(tmpRight, mx * speed);

  tryMovePlayer(tmpMove.x, tmpMove.z);
  player.rotation.y = yaw;

  velY += GRAVITY * dt;
  player.position.y += velY * dt;

  if (player.position.y <= 0) {
    if (!onGround) {
      spawnParticles(
        new THREE.Vector3(player.position.x, 0.1, player.position.z),
        0xcbd5e1, 6, 2
      );
    }
    player.position.y = 0;
    velY = 0;
    onGround = true;
  } else {
    onGround = false;
  }

  bobTimer += dt * (moving ? (isRunning ? 14 : 9) : 2.5);
  const bobY = moving ? Math.sin(bobTimer) * 0.035 : 0;

  camera.position.set(player.position.x, player.position.y + 1.62 + bobY, player.position.z);
  camera.rotation.order = 'YXZ';
  camera.rotation.y = yaw;
  camera.rotation.x = THREE.MathUtils.clamp(pitch + recoilPitchKick, -1.2, 1.2);
  camera.rotation.z = (Math.random() - 0.5) * cameraShake;

  const targetFov = isRunning && moving ? 74 : 68;
  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
  camera.updateProjectionMatrix();

  recoilKick = Math.max(0, recoilKick - dt * 7);
  recoilPitchKick = Math.max(0, recoilPitchKick - dt * 5.5);
  cameraShake = Math.max(0, cameraShake - dt * 0.35);

  if (comboTimer > 0) {
    comboTimer -= dt;
    if (comboTimer <= 0) { combo = 0; updateComboUI(); }
  }

  if (fireCooldown > 0) fireCooldown -= dt;
  if (isFiring && settings.autoFire) fireGun();

  muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 55);
  flashMat.opacity = Math.max(0, flashMat.opacity - dt * 14);

  if (fpsGunPivot) {
    const swayX = moving ? Math.cos(bobTimer * 0.5) * 0.01 : 0;
    const swayY = moving
      ? Math.sin(bobTimer) * 0.012
      : Math.sin(performance.now() * 0.002) * 0.004;
    const baseX = settings.gunFlip ? -0.23 : 0.23;

    fpsGunPivot.position.set(
      baseX + swayX,
      -0.21 + swayY + recoilKick * 0.045,
      -0.48 + recoilKick * 0.18
    );
    fpsGunPivot.rotation.x = recoilKick * 0.38;
  }
}

/* ============================================================
   DÖNGÜ
   ============================================================ */
const clock = new THREE.Clock();
let frameCount = 0;
let fpsTimer = 0;

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);

  frameCount++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    fpsEl.textContent = `FPS: ${Math.round(frameCount / fpsTimer)}`;
    frameCount = 0;
    fpsTimer = 0;
  }

  if (isPlaying) {
    updatePlayer(dt);
    updateBikeHud();
  }

  updateTargets(dt);
  updateEffects(dt);

  renderer.render(scene, camera);
}

/* ============================================================
   BAŞLAT
   ============================================================ */
initTargets();
syncSettingsUI();
applyGunOrientation();
applyBikeOrientation();
applyButtonPositions();
applyButtonStyle();
animate();
