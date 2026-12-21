import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================
// AYARLAR
// ============================================================
const DEFAULT_SETTINGS = {
  name: 'Oyuncu',
  server: '',
  sensitivity: 1.0,
  autoFire: true,
  gunFlip: false,
  sound: true,
  btnScale: 1.0,
  btnAlpha: 0.85
};

function loadSettings() {
  try {
    const raw = localStorage.getItem('rio_pvp_settings');
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch { return { ...DEFAULT_SETTINGS }; }
}
function saveSettings() {
  try { localStorage.setItem('rio_pvp_settings', JSON.stringify(settings)); } catch {}
}
const settings = loadSettings();

// ============================================================
// SİLAH TANIMLARI
// ============================================================
const GUNS = {
  glock: { name: 'Glock 19', damage: 24, fireRate: 0.13, magSize: 17, spread: 0.015, recoil: 1.0, sound: './ses.mp3' },
  smg:   { name: 'SMG',      damage: 16, fireRate: 0.08, magSize: 30, spread: 0.025, recoil: 0.7, sound: './ses.mp3' },
  rifle: { name: 'Tüfek',    damage: 34, fireRate: 0.19, magSize: 20, spread: 0.01,  recoil: 1.4, sound: './ses.mp3' }
};

// ============================================================
// SAHNE
// ============================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color('#7dd3fc');
scene.fog = new THREE.Fog('#bae6fd', 90, 380);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 800);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.5));
const sun = new THREE.DirectionalLight(0xfffbeb, 1.5);
sun.position.set(60, 120, 45);
scene.add(sun);

// ============================================================
// BOŞ PVP ALANI (DÜZ ZEMİN + BASİT BARİYERLER)
// ============================================================
const ARENA_SIZE = 220;
const arenaGroup = new THREE.Group();
scene.add(arenaGroup);

// Zemin
const groundGeo = new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE, 1, 1);
const groundMat = new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 1 });
const ground = new THREE.Mesh(groundGeo, groundMat);
ground.rotation.x = -Math.PI / 2;
ground.position.y = 0;
arenaGroup.add(ground);

// Ufuk için ince duvar/bariyer halkası
const wallMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
const wallH = 2.2;
for (let i = 0; i < 4; i++) {
  const wall = new THREE.Mesh(new THREE.BoxGeometry(ARENA_SIZE, wallH, 1), wallMat);
  if (i === 0) wall.position.set(0, wallH / 2, -ARENA_SIZE / 2);
  if (i === 1) wall.position.set(0, wallH / 2, ARENA_SIZE / 2);
  if (i === 2) { wall.rotation.y = Math.PI / 2; wall.position.set(-ARENA_SIZE / 2, wallH / 2, 0); }
  if (i === 3) { wall.rotation.y = Math.PI / 2; wall.position.set(ARENA_SIZE / 2, wallH / 2, 0); }
  arenaGroup.add(wall);
}

// Birkaç konteyner/engel
const crateMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.7 });
for (let i = 0; i < 18; i++) {
  const w = 2 + Math.random() * 3;
  const h = 1.4 + Math.random() * 2;
  const d = 2 + Math.random() * 3;
  const crate = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), crateMat);
  crate.position.set(
    (Math.random() - 0.5) * (ARENA_SIZE - 30),
    h / 2,
    (Math.random() - 0.5) * (ARENA_SIZE - 30)
  );
  crate.rotation.y = Math.random() * Math.PI;
  arenaGroup.add(crate);
}

// ============================================================
// OYUNCU (SADECE FPS)
// ============================================================
const player = new THREE.Group();
player.position.set(0, 0, 30);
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

// ============================================================
// UI
// ============================================================
const loadingText = document.getElementById('loading-text');
const startBtn = document.getElementById('start-btn');
const menuEl = document.getElementById('menu-screen');
const settingsEl = document.getElementById('settings-screen');
const controlsEl = document.getElementById('controls-screen');
const hudEl = document.getElementById('hud');
const touchEl = document.getElementById('touch-controls');
const phoneScreen = document.getElementById('phone-screen');
const scorePill = document.getElementById('score-pill');
const ammoPill = document.getElementById('ammo-pill');
const crosshairEl = document.getElementById('crosshair');
const hitmarkerEl = document.getElementById('hitmarker');
const toastContainer = document.getElementById('toast-container');
const nameInput = document.getElementById('name-input');
const serverInput = document.getElementById('server-input');

nameInput.value = settings.name;
serverInput.value = settings.server;

function setLoading(t) { if (loadingText) loadingText.textContent = t; }
function showToast(text) {
  if (!toastContainer) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

// ============================================================
// SES DOSYALARI (ses.mp3 / motor.mp3)
// ============================================================
const gunAudioPool = [];
for (let i = 0; i < 4; i++) {
  const a = new Audio('./ses.mp3');
  a.preload = 'auto';
  gunAudioPool.push(a);
}
let gunAudioIdx = 0;

function playGunSound() {
  if (!settings.sound) return;
  const a = gunAudioPool[gunAudioIdx++ % gunAudioPool.length];
  try {
    a.currentTime = 0;
    a.volume = 0.55;
    a.play().catch(() => {});
  } catch {}
}

const motorAudio = new Audio('./motor.mp3');
motorAudio.loop = true;
motorAudio.preload = 'auto';
motorAudio.volume = 0.0;

function setMotorSound(on, speedFactor = 1) {
  if (!settings.sound || !on) {
    motorAudio.pause();
    return;
  }
  motorAudio.volume = 0.5;
  motorAudio.playbackRate = 0.85 + Math.min(0.7, speedFactor * 0.5);
  motorAudio.play().catch(() => {});
}

// ============================================================
// SİLAH MODELİ (gun.glb) + YEDEK GEOMETRİ
// ============================================================
let fpsGunPivot = null;
let fpsGunModel = null;
let gunMixer = null;
let gunAction = null;
let currentGunKey = 'glock';
let currentAmmo = GUNS.glock.magSize;
let burstShots = 0; // 10 atışta toplu tepme için

function createLimb(start, end, r1, r2, mat) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, 6);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}

function buildFallbackGun() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.32), bodyMat);
  body.position.z = -0.08;
  g.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 8), bodyMat);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.02, -0.28);
  g.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.09), gripMat);
  grip.position.set(0, -0.11, 0.04);
  grip.rotation.x = -0.18;
  g.add(grip);
  return g;
}

function attachProceduralArms(gunGroup) {
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.095), gloveMat);
  rightHand.position.set(0.02, -0.085, 0.11);
  rightHand.rotation.x = -0.2;
  gunGroup.add(rightHand);

  gunGroup.add(createLimb(
    new THREE.Vector3(0.03, -0.1, 0.14),
    new THREE.Vector3(0.16, -0.32, 0.42),
    0.038, 0.055, sleeveMat
  ));

  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.085), gloveMat);
  leftHand.position.set(-0.025, -0.075, -0.06);
  leftHand.rotation.x = 0.15;
  gunGroup.add(leftHand);

  gunGroup.add(createLimb(
    new THREE.Vector3(-0.03, -0.09, -0.03),
    new THREE.Vector3(-0.15, -0.3, 0.2),
    0.036, 0.052, sleeveMat
  ));
}

function setupGunModel(model, animations) {
  if (fpsGunPivot) {
    fpsRig.remove(fpsGunPivot);
    fpsGunPivot = null;
  }

  fpsGunPivot = new THREE.Group();
  fpsGunModel = model;
  fpsGunPivot.add(fpsGunModel);
  fpsGunPivot.position.set(0.23, -0.21, -0.48);
  fpsRig.add(fpsGunPivot);

  gunMixer = null;
  gunAction = null;
  if (animations && animations.length > 0) {
    gunMixer = new THREE.AnimationMixer(fpsGunModel);
    gunAction = gunMixer.clipAction(animations[0]);
    gunAction.setLoop(THREE.LoopOnce);
    gunAction.clampWhenFinished = false;
  }

  applyGunOrientation();
}

function applyGunOrientation() {
  if (!fpsGunPivot) return;
  fpsGunPivot.rotation.y = settings.gunFlip ? Math.PI : 0;
  fpsGunPivot.position.x = settings.gunFlip ? -0.23 : 0.23;
}

const gltfLoader = new GLTFLoader();
gltfLoader.load(
  './gun.glb',
  (gltf) => {
    const finalGroup = new THREE.Group();
    const raw = gltf.scene;
    raw.updateMatrixWorld(true);

    // Boyut/eksen normalizasyonu (basit)
    const box = new THREE.Box3().setFromObject(raw);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxLen = Math.max(size.x, size.y, size.z, 0.001);
    const s = 0.36 / maxLen;
    raw.scale.setScalar(s);
    raw.updateMatrixWorld(true);

    const box2 = new THREE.Box3().setFromObject(raw);
    const center = new THREE.Vector3();
    box2.getCenter(center);
    raw.position.sub(center);

    finalGroup.add(raw);
    attachProceduralArms(finalGroup);

    // İlk silah olarak ayarla
    setupGunModel(finalGroup, gltf.animations);

    // Diğer silahlar için klonları sakla
    gunModelCache.glock = finalGroup;
    gunModelCache.smg = finalGroup.clone(true);
    gunModelCache.rifle = finalGroup.clone(true);

    setLoading('Hazır! Silah yüklendi.');
  },
  undefined,
  () => {
    // gun.glb yoksa yedek geometri
    const fallback = buildFallbackGun();
    attachProceduralArms(fallback);
    gunModelCache.glock = fallback;
    gunModelCache.smg = fallback.clone(true);
    gunModelCache.rifle = fallback.clone(true);
    setupGunModel(fallback, null);
    setLoading('gun.glb yok, yedek silah kullanılıyor.');
  }
);

const gunModelCache = {};

function selectGun(key) {
  currentGunKey = key;
  currentAmmo = GUNS[key].magSize;
  burstShots = 0;
  updateAmmoUI();

  let model = gunModelCache[key];
  if (!model) {
    // Henüz gun.glb yüklenmediyse fallback
    model = buildFallbackGun();
    attachProceduralArms(model);
  } else {
    model = model.clone(true);
  }
  setupGunModel(model, null);
  showToast(`${GUNS[key].name} seçildi`);
  refreshBag();
}

function updateAmmoUI() {
  const g = GUNS[currentGunKey];
  ammoPill.textContent = `MERMİ: ${currentAmmo}/${g.magSize}`;
}

// ============================================================
// DÜŞMANLAR (ÇUBUK ADAM / LOW-POLY ASKER)
// ============================================================
const enemies = [];
const ENEMY_COUNT = 8;
const enemyMatBody = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.7 });
const enemyMatHead = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.6 });
const enemyMatGun = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 });

function createStickEnemy() {
  const g = new THREE.Group();

  // Gövde
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.7, 0.24), enemyMatBody);
  torso.position.y = 1.15;
  g.add(torso);

  // Kafa
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), enemyMatHead);
  head.position.y = 1.72;
  g.add(head);

  // Bacaklar
  const legGeo = new THREE.BoxGeometry(0.15, 0.75, 0.15);
  const legL = new THREE.Mesh(legGeo, enemyMatBody);
  legL.position.set(-0.12, 0.42, 0);
  const legR = new THREE.Mesh(legGeo, enemyMatBody);
  legR.position.set(0.12, 0.42, 0);
  g.add(legL, legR);

  // Kollar
  const armGeo = new THREE.BoxGeometry(0.12, 0.65, 0.12);
  const armL = new THREE.Mesh(armGeo, enemyMatBody);
  armL.position.set(-0.3, 1.15, -0.1);
  armL.rotation.x = -1.2;
  const armR = new THREE.Mesh(armGeo, enemyMatBody);
  armR.position.set(0.3, 1.15, -0.1);
  armR.rotation.x = -1.2;
  g.add(armL, armR);

  // Basit silah
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.35), enemyMatGun);
  gun.position.set(0.3, 1.22, -0.35);
  g.add(gun);

  // Can barı
  const barBg = new THREE.Mesh(
    new THREE.PlaneGeometry(0.8, 0.09),
    new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide, depthWrite: false })
  );
  barBg.position.y = 2.05;
  const barFill = new THREE.Mesh(
    new THREE.PlaneGeometry(0.76, 0.06),
    new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, depthWrite: false })
  );
  barFill.position.set(0, 2.05, 0.005);
  g.add(barBg, barFill);

  g.userData = {
    hp: 100,
    maxHp: 100,
    alive: true,
    respawn: 0,
    barBg,
    barFill,
    torso,
    head,
    legL, legR,
    armL, armR,
    gun,
    walkPhase: Math.random() * Math.PI * 2,
    shootCooldown: 1.5 + Math.random() * 2,
    hitFlash: 0,
    name: 'Bot' + Math.floor(Math.random() * 100)
  };

  return g;
}

function randomArenaPoint() {
  return new THREE.Vector3(
    (Math.random() - 0.5) * (ARENA_SIZE - 30),
    0,
    (Math.random() - 0.5) * (ARENA_SIZE - 30)
  );
}

function spawnEnemy() {
  const e = createStickEnemy();
  const p = randomArenaPoint();
  e.position.copy(p);
  scene.add(e);
  enemies.push(e);
  return e;
}

function initEnemies() {
  for (let i = 0; i < ENEMY_COUNT; i++) spawnEnemy();
}

// ============================================================
// KAN PARÇACIKLARI & MERMİ İZİ
// ============================================================
const bloodParticles = [];
const bloodGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5);
tracerGeo.rotateX(Math.PI / 2);
const tracerMatBase = new THREE.MeshBasicMaterial({
  color: 0xfef08a, transparent: true, opacity: 0.9, depthWrite: false
});

function spawnBlood(pos, count = 8) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xb91c1c });
  for (let i = 0; i < count; i++) {
    const p = new THREE.Mesh(bloodGeo, mat);
    p.position.copy(pos);
    const dir = new THREE.Vector3(
      (Math.random() - 0.5) * 2,
      Math.random() * 1.4 + 0.2,
      (Math.random() - 0.5) * 2
    ).normalize();
    scene.add(p);
    bloodParticles.push({
      mesh: p,
      vel: dir.multiplyScalar(2 + Math.random() * 4),
      life: 0.5 + Math.random() * 0.3,
      maxLife: 0.8
    });
  }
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
  tracers.push({ mesh, life: 0.07, maxLife: 0.07 });
}

// ============================================================
// MOTOR SİSTEMİ (motor.glb - 2 adet)
// ============================================================
const bikes = [];
let bikeModelTemplate = null;
let inBike = null;

// motor.glb yükle
gltfLoader.load(
  './motor.glb',
  (gltf) => {
    const model = gltf.scene;
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = new THREE.Vector3();
    box.getSize(size);
    const maxLen = Math.max(size.x, size.y, size.z, 0.001);
    const s = 2.0 / maxLen;
    model.scale.setScalar(s);
    model.updateMatrixWorld(true);
    const box2 = new THREE.Box3().setFromObject(model);
    model.position.y -= box2.min.y;
    bikeModelTemplate = model;
    setLoading('motor.glb yüklendi.');
  },
  undefined,
  () => {
    // motor.glb yoksa basit motor geometrisi
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.4, 1.5),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.5 })
    );
    body.position.y = 0.6;
    g.add(body);
    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.16, 12);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827 });
    const w1 = new THREE.Mesh(wheelGeo, wheelMat);
    w1.rotation.z = Math.PI / 2;
    w1.position.set(0, 0.32, -0.7);
    const w2 = w1.clone();
    w2.position.z = 0.7;
    g.add(w1, w2);
    bikeModelTemplate = g;
    setLoading('motor.glb yok, yedek motor kullanılıyor.');
  }
);

function spawnBike(pos) {
  let model;
  if (bikeModelTemplate) {
    model = bikeModelTemplate.clone(true);
  } else {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.4, 1.5),
      new THREE.MeshStandardMaterial({ color: 0xef4444 })
    );
    body.position.y = 0.6;
    g.add(body);
    model = g;
  }

  const bike = new THREE.Group();
  bike.add(model);
  bike.position.copy(pos);
  bike.userData = {
    velocity: 0,
    yaw: 0,
    rider: null
  };
  scene.add(bike);
  bikes.push(bike);
  return bike;
}

function callBikes() {
  // İki motor çağır
  const base = player.position.clone();
  for (let i = 0; i < 2; i++) {
    const offset = new THREE.Vector3(
      (i === 0 ? -1 : 1) * 3,
      0,
      -4 - i * 2
    ).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const p = base.clone().add(offset);
    p.y = 0;
    spawnBike(p);
  }
  showToast('2 motor çağrıldı! Yaklaş ve bin.');
}

// ============================================================
// TELEFON UI
// ============================================================
const phoneBtn = document.getElementById('phone-btn');
const phoneClose = document.getElementById('phone-close');
const tabVehicle = document.getElementById('tab-vehicle');
const tabShop = document.getElementById('tab-shop');
const tabBag = document.getElementById('tab-bag');
const panelVehicle = document.getElementById('panel-vehicle');
const panelShop = document.getElementById('panel-shop');
const panelBag = document.getElementById('panel-bag');
const callMotoBtn = document.getElementById('call-moto');
const bagList = document.getElementById('bag-list');

function openPhone() {
  phoneScreen.classList.remove('hidden');
  refreshBag();
}
function closePhone() {
  phoneScreen.classList.add('hidden');
}
phoneBtn.onclick = openPhone;
phoneClose.onclick = closePhone;

tabVehicle.onclick = () => {
  tabVehicle.classList.add('active'); tabShop.classList.remove('active'); tabBag.classList.remove('active');
  panelVehicle.classList.remove('hidden'); panelShop.classList.add('hidden'); panelBag.classList.add('hidden');
};
tabShop.onclick = () => {
  tabShop.classList.add('active'); tabVehicle.classList.remove('active'); tabBag.classList.remove('active');
  panelShop.classList.remove('hidden'); panelVehicle.classList.add('hidden'); panelBag.classList.add('hidden');
};
tabBag.onclick = () => {
  tabBag.classList.add('active'); tabVehicle.classList.remove('active'); tabShop.classList.remove('active');
  panelBag.classList.remove('hidden'); panelVehicle.classList.add('hidden'); panelShop.classList.add('hidden');
  refreshBag();
};

callMotoBtn.onclick = () => {
  callBikes();
  closePhone();
};

document.querySelectorAll('.shop-item').forEach((btn) => {
  btn.onclick = () => {
    const gunKey = btn.dataset.gun;
    selectGun(gunKey);
    closePhone();
  };
});

function refreshBag() {
  if (!bagList) return;
  const g = GUNS[currentGunKey];
  bagList.innerHTML = `
    <div><b>Aktif Silah:</b> ${g.name}</div>
    <div><b>Mermi:</b> ${currentAmmo} / ${g.magSize}</div>
    <div><b>Hasar:</b> ${g.damage}</div>
    <div><b>Ateş Hızı:</b> ${(1 / g.fireRate).toFixed(1)} / sn</div>
    <div style="margin-top:8px;"><b>Silahlar:</b> Glock 19, SMG, Tüfek</div>
    <div><b>Motorlar:</b> ${bikes.length} adet çağrıldı</div>
  `;
}

// ============================================================
// ONLINE (WebSocket - opsiyonel)
// ============================================================
let ws = null;
const remotePlayers = new Map();

function connectOnline() {
  const url = (serverInput.value || '').trim();
  if (!url) {
    showToast('Online sunucu yok, botlarla oynuyorsun.');
    return;
  }
  try {
    ws = new WebSocket(url);
    ws.onopen = () => {
      showToast('Sunucuya bağlandı!');
      ws.send(JSON.stringify({ type: 'join', name: settings.name }));
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        handleServerMessage(msg);
      } catch {}
    };
    ws.onclose = () => {
      showToast('Sunucu bağlantısı kapandı.');
    };
    ws.onerror = () => {
      showToast('Sunucuya bağlanılamadı.');
    };
  } catch {
    showToast('Sunucu adresi geçersiz.');
  }
}

function handleServerMessage(msg) {
  if (msg.type === 'state') {
    // Diğer oyuncuların pozisyonları
    if (msg.players) {
      for (const id in msg.players) {
        if (id === msg.selfId) continue;
        updateRemotePlayer(id, msg.players[id]);
      }
    }
  }
}

function updateRemotePlayer(id, data) {
  let rp = remotePlayers.get(id);
  if (!rp) {
    const g = createStickEnemy();
    g.userData.isRemote = true;
    g.userData.name = data.name || 'Oyuncu';
    scene.add(g);
    remotePlayers.set(id, g);
    rp = g;
  }
  rp.position.set(data.x || 0, 0, data.z || 0);
  rp.rotation.y = data.yaw || 0;
}

function sendPlayerState() {
  if (!ws || ws.readyState !== 1) return;
  ws.send(JSON.stringify({
    type: 'state',
    x: player.position.x,
    y: player.position.y,
    z: player.position.z,
    yaw,
    gun: currentGunKey
  }));
}

// ============================================================
// GİRİŞ & MENÜ OLAYLARI
// ============================================================
function startGame() {
  settings.name = (nameInput.value || 'Oyuncu').trim().slice(0, 14) || 'Oyuncu';
  settings.server = (serverInput.value || '').trim();
  saveSettings();

  menuEl.classList.add('hidden');
  hudEl.classList.remove('hidden');
  touchEl.classList.remove('hidden');
  isPlaying = true;
  applyButtonStyle();
  updateAmmoUI();
  refreshBag();
  connectOnline();
  setMotorSound(false);
}

function pauseGame() {
  isPlaying = false;
  isFiring = false;
  hudEl.classList.add('hidden');
  touchEl.classList.add('hidden');
  phoneScreen.classList.add('hidden');
  menuEl.classList.remove('hidden');
  setMotorSound(false);
  if (document.pointerLockElement) document.exitPointerLock();
}

function bind(el, fn) {
  if (!el) return;
  el.addEventListener('click', fn);
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(e); }, { passive: false });
}

bind(startBtn, startGame);
bind(document.getElementById('pause-btn'), pauseGame);
bind(document.getElementById('open-settings-btn'), () => {
  menuEl.classList.add('hidden'); settingsEl.classList.remove('hidden');
});
bind(document.getElementById('back-from-settings'), () => {
  saveSettings(); settingsEl.classList.add('hidden'); menuEl.classList.remove('hidden');
});
bind(document.getElementById('open-controls-btn'), () => {
  menuEl.classList.add('hidden'); controlsEl.classList.remove('hidden');
});
bind(document.getElementById('back-from-controls'), () => {
  saveSettings(); controlsEl.classList.add('hidden'); menuEl.classList.remove('hidden');
  applyButtonStyle();
});

const autoOnBtn = document.getElementById('auto-on');
const autoOffBtn = document.getElementById('auto-off');
const gunNormalBtn = document.getElementById('gun-rot-normal');
const gunFlipBtn = document.getElementById('gun-rot-flip');
const soundOnBtn = document.getElementById('sound-on');
const soundOffBtn = document.getElementById('sound-off');

bind(autoOnBtn, () => { settings.autoFire = true; syncSettingsUI(); });
bind(autoOffBtn, () => { settings.autoFire = false; syncSettingsUI(); });
bind(gunNormalBtn, () => { settings.gunFlip = false; syncSettingsUI(); applyGunOrientation(); });
bind(gunFlipBtn, () => { settings.gunFlip = true; syncSettingsUI(); applyGunOrientation(); });
bind(soundOnBtn, () => { settings.sound = true; syncSettingsUI(); });
bind(soundOffBtn, () => { settings.sound = false; syncSettingsUI(); });

function syncSettingsUI() {
  autoOnBtn.classList.toggle('active', settings.autoFire);
  autoOffBtn.classList.toggle('active', !settings.autoFire);
  gunNormalBtn.classList.toggle('active', !settings.gunFlip);
  gunFlipBtn.classList.toggle('active', settings.gunFlip);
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

function applyButtonStyle() {
  const joy = document.getElementById('joy-base');
  const pad = document.getElementById('action-pad');
  if (joy) {
    joy.style.transform = `scale(${settings.btnScale})`;
    joy.style.transformOrigin = 'bottom left';
    joy.style.opacity = settings.btnAlpha;
  }
  if (pad) {
    pad.style.transform = `scale(${settings.btnScale})`;
    pad.style.transformOrigin = 'bottom right';
    pad.style.opacity = settings.btnAlpha;
  }
}

// ============================================================
// JOYSTICK & KAMERA
// ============================================================
let yaw = 0;
let pitch = -0.05;
let isPlaying = false;
let velY = 0;
let onGround = true;
const GRAVITY = -24;
const JUMP_SPEED = 8.6;
const keys = {};
let joyVec = { x: 0, y: 0 };
let isRunning = false;
let isFiring = false;
let fireCooldown = 0;

let recoilZ = 0;
let recoilPitch = 0;
let recoilRoll = 0;
let camShake = 0;
let bobTimer = 0;

const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);

const joyBase = document.getElementById('joy-base');
const joyStick = document.getElementById('joy-stick');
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
  e.preventDefault();
  const t = e.changedTouches[0];
  joyId = t.identifier;
  const r = joyBase.getBoundingClientRect();
  joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  updateJoy(t.clientX, t.clientY);
}, { passive: false });

joyBase.addEventListener('touchmove', (e) => {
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

const lookZone = document.getElementById('look-zone');
let lookId = null;
let lastLook = { x: 0, y: 0 };

lookZone.addEventListener('touchstart', (e) => {
  const t = e.changedTouches[0];
  lookId = t.identifier;
  lastLook.x = t.clientX;
  lastLook.y = t.clientY;
}, { passive: true });

lookZone.addEventListener('touchmove', (e) => {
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

// ============================================================
// AKSİYON BUTONLARI
// ============================================================
const btnJump = document.getElementById('btn-jump');
const btnRun = document.getElementById('btn-run');
const btnFire = document.getElementById('btn-fire');

function doJump() {
  if (!isPlaying) return;
  if (onGround && !inBike) {
    velY = JUMP_SPEED;
    onGround = false;
  }
}

btnJump.addEventListener('touchstart', (e) => {
  e.preventDefault(); btnJump.classList.add('active'); doJump();
}, { passive: false });
btnJump.addEventListener('touchend', () => btnJump.classList.remove('active'));
btnJump.addEventListener('mousedown', doJump);

function toggleRun(force) {
  isRunning = force !== undefined ? force : !isRunning;
  btnRun.classList.toggle('active', isRunning);
}
btnRun.addEventListener('touchstart', (e) => { e.preventDefault(); toggleRun(); }, { passive: false });
btnRun.addEventListener('mousedown', () => toggleRun());

function startFire() {
  isFiring = true;
  btnFire.classList.add('active');
  fireGun();
}
function stopFire() {
  isFiring = false;
  btnFire.classList.remove('active');
}
btnFire.addEventListener('touchstart', (e) => { e.preventDefault(); startFire(); }, { passive: false });
btnFire.addEventListener('touchend', stopFire);
btnFire.addEventListener('touchcancel', stopFire);
btnFire.addEventListener('mousedown', startFire);
addEventListener('mouseup', () => { if (isFiring) stopFire(); });

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); doJump(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = true;
  if (e.code === 'KeyE' && isPlaying) {
    // Bin / in
    if (inBike) {
      inBike = null;
      setMotorSound(false);
    } else {
      let nearest = null, nd = 4;
      for (const b of bikes) {
        const d = b.position.distanceTo(player.position);
        if (d < nd) { nd = d; nearest = b; }
      }
      if (nearest) {
        inBike = nearest;
        showToast('Motora bindin!');
        setMotorSound(true, 0.2);
      }
    }
  }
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

// ============================================================
// ATEŞ (HER ATIŞTA TEPME + 10'DA BİR TOPLU TEPME)
// ============================================================
function fireGun() {
  if (!isPlaying || fireCooldown > 0 || inBike) return;

  const gun = GUNS[currentGunKey];
  fireCooldown = gun.fireRate;

  if (currentAmmo <= 0) {
    // Şarjör değiştir
    currentAmmo = gun.magSize;
    updateAmmoUI();
    showToast('Şarjör değiştirildi');
    return;
  }

  currentAmmo--;
  updateAmmoUI();
  burstShots++;

  // Her atışta tepme
  let recoilFactor = gun.recoil;
  if (burstShots >= 10) {
    // 10 atışta bir toplu tepme
    burstShots = 0;
    recoilFactor *= 2.2;
    camShake = 0.03;
  } else {
    camShake = 0.01;
  }

  recoilZ = 0.13 * recoilFactor;
  recoilPitch = 0.035 * recoilFactor;
  recoilRoll = (Math.random() - 0.5) * 0.03 * recoilFactor;

  crosshairEl.classList.add('firing');
  setTimeout(() => crosshairEl.classList.remove('firing'), 80);

  muzzleLight.intensity = 6;
  flashMat.opacity = 1;
  muzzleFlash.rotation.z = Math.random() * Math.PI;

  if (gunAction) { gunAction.reset(); gunAction.play(); }
  playGunSound();

  // Raycast
  raycaster.setFromCamera(screenCenter, camera);
  raycaster.far = 220;

  // Dağılım
  const spread = gun.spread;
  if (spread > 0) {
    raycaster.ray.direction.x += (Math.random() - 0.5) * spread;
    raycaster.ray.direction.y += (Math.random() - 0.5) * spread;
    raycaster.ray.direction.z += (Math.random() - 0.5) * spread;
    raycaster.ray.direction.normalize();
  }

  let hitEnemy = null;
  let hitPoint = null;

  for (const e of enemies) {
    if (!e.userData.alive) continue;
    const hits = raycaster.intersectObject(e, true);
    if (hits.length > 0) {
      hitEnemy = e;
      hitPoint = hits[0].point.clone();
      break;
    }
  }

  const muzzlePos = new THREE.Vector3();
  if (fpsGunPivot) {
    fpsGunPivot.getWorldPosition(muzzlePos);
    muzzlePos.y += 0.06;
  } else {
    muzzlePos.copy(player.position).add(new THREE.Vector3(0.3, 1.3, -0.3));
  }

  const endPoint = hitPoint
    ? hitPoint
    : raycaster.ray.origin.clone().add(raycaster.ray.direction.clone().multiplyScalar(120));

  spawnTracer(muzzlePos, endPoint);

  if (hitEnemy) {
    damageEnemy(hitEnemy, gun.damage, hitPoint);
  }
}

function damageEnemy(enemy, dmg, hitPoint) {
  const u = enemy.userData;
  if (!u.alive) return;

  u.hp -= dmg;
  u.hitFlash = 0.12;

  // Kan çıksın
  spawnBlood(hitPoint, 10);

  hitmarkerEl.classList.add('show');
  setTimeout(() => hitmarkerEl.classList.remove('show'), 110);

  const ratio = Math.max(0, u.hp / u.maxHp);
  u.barFill.scale.x = ratio;
  u.barFill.position.x = -(1 - ratio) * 0.38;
  u.barFill.material.color.setHex(ratio > 0.5 ? 0x22c55e : ratio > 0.2 ? 0xfacc15 : 0xef4444);

  if (u.hp <= 0) killEnemy(enemy);
}

function killEnemy(enemy) {
  const u = enemy.userData;
  u.alive = false;
  u.respawn = 4;
  score += 100;
  scorePill.textContent = `SKOR: ${score}`;
  showToast('Düşman indirildi! +100');

  enemy.visible = false;
  spawnBlood(enemy.position.clone().setY(1.2), 20);
}

// ============================================================
// MOTOR SÜRÜŞÜ
// ============================================================
function updateBikes(dt) {
  for (const b of bikes) {
    // Basit sürüş: binildiğinde oyuncu kontrolünde
    if (inBike === b) {
      let moveZ = 0;
      if (keys['KeyW'] || keys['ArrowUp']) moveZ -= 1;
      if (keys['KeyS'] || keys['ArrowDown']) moveZ += 1;
      if (Math.abs(joyVec.y) > 0.18) moveZ += joyVec.y * 1.2;

      const accel = 14;
      b.userData.velocity += -moveZ * accel * dt;
      b.userData.velocity *= 0.94;

      if (b.userData.velocity > 18) b.userData.velocity = 18;
      if (b.userData.velocity < -8) b.userData.velocity = -8;

      b.userData.yaw = yaw;

      const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      b.position.addScaledVector(forward, -b.userData.velocity * dt);
      b.rotation.y = yaw;

      // Oyuncuyu motora oturt
      player.position.set(b.position.x, 0.9, b.position.z);
      player.rotation.y = yaw;

      setMotorSound(true, Math.abs(b.userData.velocity) / 18);
    }
  }
}

// ============================================================
// DÜŞMAN GÜNCELLEME (BOTLAR)
// ============================================================
function updateEnemies(dt) {
  for (const e of enemies) {
    const u = e.userData;

    if (!u.alive) {
      u.respawn -= dt;
      if (u.respawn <= 0) {
        const p = randomArenaPoint();
        e.position.copy(p);
        u.hp = u.maxHp;
        u.alive = true;
        e.visible = true;
        u.barFill.scale.x = 1;
        u.barFill.position.x = 0;
        u.barFill.material.color.setHex(0x22c55e);
      }
      continue;
    }

    // Oyuncuya doğru yürü
    const dir = new THREE.Vector3().subVectors(player.position, e.position);
    dir.y = 0;
    const dist = dir.length();
    if (dist > 0.001) dir.normalize();

    const speed = 1.5 + Math.random() * 0.5;
    if (dist > 7) {
      e.position.addScaledVector(dir, speed * dt);
    }

    // Oyuncuya dön
    const targetYaw = Math.atan2(-dir.x, -dir.z);
    e.rotation.y = targetYaw;

    // Yürüme animasyonu (basit bacak salınımı)
    u.walkPhase += dt * 6;
    const swing = Math.sin(u.walkPhase) * 0.5;
    u.legL.rotation.x = swing;
    u.legR.rotation.x = -swing;

    // Hit flash
    if (u.hitFlash > 0) {
      u.hitFlash -= dt;
      u.torso.material = enemyMatBody;
    }

    // Can barı kameraya dönsün
    u.barBg.lookAt(camera.position);
    u.barFill.lookAt(camera.position);

    // Ateş etme (basit)
    u.shootCooldown -= dt;
    if (u.shootCooldown <= 0 && dist < 45 && dist > 4) {
      u.shootCooldown = 1.8 + Math.random() * 2.2;
      // Ses/efekt
      playGunSound();
    }
  }
}

// ============================================================
// EFEKTLER
// ============================================================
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

  for (let i = bloodParticles.length - 1; i >= 0; i--) {
    const p = bloodParticles[i];
    p.life -= dt;
    p.vel.y += GRAVITY * 0.4 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt * 8;
    p.mesh.rotation.y += dt * 6;
    const s = Math.max(0.01, p.life / p.maxLife);
    p.mesh.scale.setScalar(s);
    if (p.life <= 0) {
      scene.remove(p.mesh);
      bloodParticles.splice(i, 1);
    }
  }
}

// ============================================================
// ANA DÖNGÜ
// ============================================================
const clock = new THREE.Clock();
const fpsEl = document.getElementById('fps-counter');
let frameCount = 0;
let fpsTimer = 0;
let sendTimer = 0;
let score = 0;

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

  if (gunMixer) gunMixer.update(dt);

  if (isPlaying) {
    let moveX = joyVec.x;
    let moveZ = joyVec.y;

    if (keys['KeyW'] || keys['ArrowUp']) moveZ -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) moveZ += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;

    const inputMag = Math.hypot(moveX, moveZ);
    const moving = inputMag > 0.18;

    if (moving) {
      moveX /= Math.max(1, inputMag);
      moveZ /= Math.max(1, inputMag);
    }

    if (!inBike) {
      const speed = (isRunning ? 15.5 : 7.8) * dt;
      tmpForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));

      tmpMove.set(0, 0, 0);
      tmpMove.addScaledVector(tmpForward, -moveZ * speed);
      tmpMove.addScaledVector(tmpRight, moveX * speed);
      player.position.add(tmpMove);

      // Arena sınırları
      const lim = ARENA_SIZE / 2 - 4;
      player.position.x = THREE.MathUtils.clamp(player.position.x, -lim, lim);
      player.position.z = THREE.MathUtils.clamp(player.position.z, -lim, lim);

      velY += GRAVITY * dt;
      player.position.y += velY * dt;
      if (player.position.y <= 0) {
        player.position.y = 0;
        velY = 0;
        onGround = true;
      }
    }

    player.rotation.y = yaw;

    // Kamera FPS
    bobTimer += dt * (moving ? (isRunning ? 14 : 9) : 2.5);
    const bobY = moving && !inBike ? Math.sin(bobTimer) * 0.035 : 0;

    camera.position.set(
      player.position.x,
      player.position.y + (inBike ? 1.25 : 1.62) + bobY,
      player.position.z
    );

    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch + recoilPitch;
    camera.rotation.z = recoilRoll + (Math.random() - 0.5) * camShake;

    const targetFov = isRunning && moving && !inBike ? 74 : 68;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
    camera.updateProjectionMatrix();

    // Tepme sönümü
    recoilZ = THREE.MathUtils.lerp(recoilZ, 0, Math.min(1, dt * 16));
    recoilPitch = THREE.MathUtils.lerp(recoilPitch, 0, Math.min(1, dt * 12));
    recoilRoll = THREE.MathUtils.lerp(recoilRoll, 0, Math.min(1, dt * 12));
    camShake = THREE.MathUtils.lerp(camShake, 0, Math.min(1, dt * 22));

    if (fireCooldown > 0) fireCooldown -= dt;
    if (isFiring && settings.autoFire) fireGun();

    muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 55);
    flashMat.opacity = Math.max(0, flashMat.opacity - dt * 14);

    if (fpsGunPivot) {
      const swayX = moving ? Math.cos(bobTimer * 0.5) * 0.01 : 0;
      const swayY = moving ? Math.sin(bobTimer) * 0.012 : Math.sin(performance.now() * 0.002) * 0.004;
      const baseX = settings.gunFlip ? -0.23 : 0.23;
      fpsGunPivot.position.set(
        baseX + swayX,
        -0.21 + swayY + recoilZ * 0.12,
        -0.48 + recoilZ
      );
      fpsGunPivot.rotation.x = recoilZ * 1.8;
    }

    updateBikes(dt);
    updateEnemies(dt);

    // Online state gönder (10 Hz)
    sendTimer += dt;
    if (sendTimer > 0.1) {
      sendTimer = 0;
      sendPlayerState();
    }
  }

  updateEffects(dt);
  renderer.render(scene, camera);
}

// ============================================================
// BAŞLAT
// ============================================================
initEnemies();
syncSettingsUI();
applyButtonStyle();
updateAmmoUI();
animate();
