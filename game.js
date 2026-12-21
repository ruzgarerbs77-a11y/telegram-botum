import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// HATA YAKALAYICI: ekranda göster
function showFatal(msg) {
  const el = document.getElementById('fatal-error');
  if (el) {
    el.style.display = 'block';
    el.textContent += msg + '\n';
  }
  console.error(msg);
}
window.addEventListener('error', (e) => showFatal('JS HATA: ' + e.message + ' @ ' + e.filename + ':' + e.lineno));
window.addEventListener('unhandledrejection', (e) => showFatal('PROMISE HATA: ' + (e.reason?.message || e.reason)));

// ============================================================
// AYARLAR
// ============================================================
const DEFAULT_SETTINGS = {
  name: 'Oyuncu', sensitivity: 1.0, autoFire: true, gunFlip: false, sound: true, btnScale: 1.0, btnAlpha: 0.85
};
function loadSettings() {
  try { const raw = localStorage.getItem('rio_pvp_settings'); return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS }; }
  catch { return { ...DEFAULT_SETTINGS }; }
}
function saveSettings() { try { localStorage.setItem('rio_pvp_settings', JSON.stringify(settings)); } catch {} }
const settings = loadSettings();

const MAP_FILE = './city.glb';
const GUN_SOUND_FILE = './glockses.mp3';

const GUNS = {
  glock: { name: 'Glock 19', damage: 24, fireRate: 0.13, magSize: 17, spread: 0.015, recoil: 1.0 },
  smg:   { name: 'SMG',      damage: 16, fireRate: 0.08, magSize: 30, spread: 0.025, recoil: 0.7 },
  rifle: { name: 'Tüfek',    damage: 34, fireRate: 0.19, magSize: 20, spread: 0.01,  recoil: 1.4 }
};

// ============================================================
// SAHNE
// ============================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color('#60a5fa');
scene.fog = new THREE.Fog('#93c5fd', 90, 360);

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

const fallbackGround = new THREE.Mesh(
  new THREE.PlaneGeometry(300, 300),
  new THREE.MeshStandardMaterial({ color: 0x3f6212, roughness: 1 })
);
fallbackGround.rotation.x = -Math.PI / 2;
fallbackGround.position.y = -0.02;
scene.add(fallbackGround);

// ============================================================
// OYUNCU RIG
// ============================================================
const player = new THREE.Group();
player.position.set(0, 0, 30);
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

nameInput.value = settings.name;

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
// SES
// ============================================================
const gunAudioPool = [];
for (let i = 0; i < 4; i++) {
  const a = new Audio(GUN_SOUND_FILE);
  a.preload = 'auto';
  gunAudioPool.push(a);
}
let gunAudioIdx = 0;
function playGunSound() {
  if (!settings.sound) return;
  const a = gunAudioPool[gunAudioIdx++ % gunAudioPool.length];
  try { a.currentTime = 0; a.volume = 0.6; a.play().catch(() => {}); } catch {}
}

// ============================================================
// ŞEHİR YÜKLEME
// ============================================================
const gltfLoader = new GLTFLoader();
let cityReady = false;

gltfLoader.load(
  MAP_FILE,
  (gltf) => {
    try {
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

      const ray = new THREE.Raycaster(
        new THREE.Vector3(player.position.x, 500, player.position.z),
        new THREE.Vector3(0, -1, 0), 0, 1000
      );
      const hits = ray.intersectObject(city, true);
      if (hits.length > 0) city.position.y -= hits[0].point.y;
      else city.position.y -= scaledBox.min.y;
      city.updateMatrixWorld(true);

      fallbackGround.visible = false;
      cityReady = true;
      setLoading('Şehir hazır!');
    } catch (e) {
      showFatal('city.glb işleme hatası: ' + e.message);
    }
  },
  undefined,
  () => { fallbackGround.visible = true; setLoading('city.glb yok, düz zeminde oynuyorsun.'); }
);

// ============================================================
// SİLAH
// ============================================================
let fpsGunPivot = null, fpsGunModel = null, gunMixer = null, gunAction = null;
let currentGunKey = 'glock', currentAmmo = GUNS.glock.magSize, burstShots = 0;

function createLimb(start, end, r1, r2, mat) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, 6);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  return mesh;
}
function attachProceduralArms(gunGroup) {
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });
  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.085, 0.095), gloveMat);
  rightHand.position.set(0.02, -0.085, 0.11); rightHand.rotation.x = -0.2; gunGroup.add(rightHand);
  gunGroup.add(createLimb(new THREE.Vector3(0.03, -0.1, 0.14), new THREE.Vector3(0.16, -0.32, 0.42), 0.038, 0.055, sleeveMat));
  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.085), gloveMat);
  leftHand.position.set(-0.025, -0.075, -0.06); leftHand.rotation.x = 0.15; gunGroup.add(leftHand);
  gunGroup.add(createLimb(new THREE.Vector3(-0.03, -0.09, -0.03), new THREE.Vector3(-0.15, -0.3, 0.2), 0.036, 0.052, sleeveMat));
}
function buildFallbackGun() {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.5 });
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x3f3f46, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.32), bodyMat); body.position.z = -0.08; g.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.2, 8), bodyMat);
  barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.28); g.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.16, 0.09), gripMat);
  grip.position.set(0, -0.11, 0.04); grip.rotation.x = -0.18; g.add(grip);
  return g;
}

const gunModelCache = {};

function setupGunModel(model, animations) {
  if (fpsGunPivot) { fpsRig.remove(fpsGunPivot); fpsGunPivot = null; }
  fpsGunPivot = new THREE.Group();
  fpsGunModel = model;
  fpsGunPivot.add(fpsGunModel);
  fpsGunPivot.position.set(0.23, -0.21, -0.48);
  fpsRig.add(fpsGunPivot);
  gunMixer = null; gunAction = null;
  if (animations && animations.length > 0) {
    gunMixer = new THREE.AnimationMixer(fpsGunModel);
    gunAction = gunMixer.clipAction(animations[0]);
    gunAction.setLoop(THREE.LoopOnce); gunAction.clampWhenFinished = false;
  }
  applyGunOrientation();
}
function applyGunOrientation() {
  if (!fpsGunPivot) return;
  fpsGunPivot.rotation.y = settings.gunFlip ? Math.PI : 0;
  fpsGunPivot.position.x = settings.gunFlip ? -0.23 : 0.23;
}
function selectGun(key) {
  currentGunKey = key; currentAmmo = GUNS[key].magSize; burstShots = 0;
  updateAmmoUI();
  let model = gunModelCache[key];
  if (!model) { model = buildFallbackGun(); attachProceduralArms(model); }
  else model = model.clone(true);
  setupGunModel(model, null);
  showToast(`${GUNS[key].name} seçildi`);
  refreshBag();
}
function updateAmmoUI() {
  const g = GUNS[currentGunKey];
  ammoPill.textContent = `MERMİ: ${currentAmmo}/${g.magSize}`;
}

gltfLoader.load(
  './gun.glb',
  (gltf) => {
    try {
      const finalGroup = new THREE.Group();
      const raw = gltf.scene;
      raw.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(raw);
      const size = new THREE.Vector3(); box.getSize(size);
      const maxLen = Math.max(size.x, size.y, size.z, 0.001);
      raw.scale.setScalar(0.36 / maxLen);
      raw.updateMatrixWorld(true);
      const box2 = new THREE.Box3().setFromObject(raw);
      const center = new THREE.Vector3(); box2.getCenter(center);
      raw.position.sub(center);
      finalGroup.add(raw);
      attachProceduralArms(finalGroup);
      gunModelCache.glock = finalGroup;
      gunModelCache.smg = finalGroup.clone(true);
      gunModelCache.rifle = finalGroup.clone(true);
      setupGunModel(finalGroup, gltf.animations);
    } catch (e) { showFatal('gun.glb işleme hatası: ' + e.message); }
  },
  undefined,
  () => {
    const f = buildFallbackGun(); attachProceduralArms(f);
    gunModelCache.glock = f; gunModelCache.smg = f.clone(true); gunModelCache.rifle = f.clone(true);
    setupGunModel(f, null);
  }
);

// ============================================================
// DÜŞMANLAR
// ============================================================
const enemies = [];
const ENEMY_COUNT = 8;
const enemyMatBody = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.7 });
const enemyMatHead = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.6 });
const enemyMatGun = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 });

function createStickEnemy() {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.7, 0.24), enemyMatBody.clone());
  torso.position.y = 1.15; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), enemyMatHead);
  head.position.y = 1.72; g.add(head);
  const legGeo = new THREE.BoxGeometry(0.15, 0.75, 0.15);
  const legL = new THREE.Mesh(legGeo, enemyMatBody); legL.position.set(-0.12, 0.42, 0);
  const legR = new THREE.Mesh(legGeo, enemyMatBody); legR.position.set(0.12, 0.42, 0);
  g.add(legL, legR);
  const armGeo = new THREE.BoxGeometry(0.12, 0.65, 0.12);
  const armL = new THREE.Mesh(armGeo, enemyMatBody); armL.position.set(-0.3, 1.15, -0.1); armL.rotation.x = -1.2;
  const armR = new THREE.Mesh(armGeo, enemyMatBody); armR.position.set(0.3, 1.15, -0.1); armR.rotation.x = -1.2;
  g.add(armL, armR);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.1, 0.35), enemyMatGun);
  gun.position.set(0.3, 1.22, -0.35); g.add(gun);
  const barBg = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.09), new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide, depthWrite: false }));
  barBg.position.y = 2.05;
  const barFill = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.06), new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide, depthWrite: false }));
  barFill.position.set(0, 2.05, 0.005);
  g.add(barBg, barFill);
  g.userData = { hp: 100, maxHp: 100, alive: true, respawn: 0, barBg, barFill, torso, head, legL, legR, armL, armR, gun, walkPhase: Math.random() * Math.PI * 2, shootCooldown: 1.5 + Math.random() * 2, hitFlash: 0 };
  return g;
}
function randomSpawnPoint() {
  return new THREE.Vector3((Math.random() - 0.5) * 120, 0, (Math.random() - 0.5) * 120);
}
function initEnemies() {
  for (let i = 0; i < ENEMY_COUNT; i++) {
    const e = createStickEnemy(); e.position.copy(randomSpawnPoint()); scene.add(e); enemies.push(e);
  }
}

// ============================================================
// EFEKTLER
// ============================================================
const bloodParticles = [];
const bloodGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.012, 0.012, 1, 5);
tracerGeo.rotateX(Math.PI / 2);
const tracerMatBase = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.9, depthWrite: false });

function spawnBlood(pos, count = 8) {
  const mat = new THREE.MeshBasicMaterial({ color: 0xb91c1c });
  for (let i = 0; i < count; i++) {
    const p = new THREE.Mesh(bloodGeo, mat); p.position.copy(pos);
    const dir = new THREE.Vector3((Math.random() - 0.5) * 2, Math.random() * 1.4 + 0.2, (Math.random() - 0.5) * 2).normalize();
    scene.add(p);
    bloodParticles.push({ mesh: p, vel: dir.multiplyScalar(2 + Math.random() * 4), life: 0.5 + Math.random() * 0.3, maxLife: 0.8 });
  }
}
function spawnTracer(startVec, endVec) {
  const dist = startVec.distanceTo(endVec); if (dist < 0.3) return;
  const mat = tracerMatBase.clone();
  const mesh = new THREE.Mesh(tracerGeo, mat);
  mesh.position.copy(startVec).lerp(endVec, 0.5);
  mesh.lookAt(endVec); mesh.scale.set(1, 1, dist);
  scene.add(mesh); tracers.push({ mesh, life: 0.07, maxLife: 0.07 });
}

// ============================================================
// TELEFON
// ============================================================
const phoneBtn = document.getElementById('phone-btn');
const phoneClose = document.getElementById('phone-close');
const tabShop = document.getElementById('tab-shop');
const tabBag = document.getElementById('tab-bag');
const panelShop = document.getElementById('panel-shop');
const panelBag = document.getElementById('panel-bag');
const bagList = document.getElementById('bag-list');

function openPhone() { phoneScreen.classList.remove('hidden'); refreshBag(); }
function closePhone() { phoneScreen.classList.add('hidden'); }
phoneBtn.onclick = openPhone;
phoneClose.onclick = closePhone;
tabShop.onclick = () => { tabShop.classList.add('active'); tabBag.classList.remove('active'); panelShop.classList.remove('hidden'); panelBag.classList.add('hidden'); };
tabBag.onclick = () => { tabBag.classList.add('active'); tabShop.classList.remove('active'); panelBag.classList.remove('hidden'); panelShop.classList.add('hidden'); refreshBag(); };
document.querySelectorAll('.shop-item').forEach((btn) => {
  btn.onclick = () => { selectGun(btn.dataset.gun); closePhone(); };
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
  `;
}

// ============================================================
// DURUM & KAMERA
// ============================================================
let yaw = 0, pitch = -0.05, isPlaying = false, velY = 0, onGround = true;
const GRAVITY = -24, JUMP_SPEED = 8.6;
const keys = {};
let joyVec = { x: 0, y: 0 };
let isRunning = false, isFiring = false, fireCooldown = 0;
let recoilZ = 0, recoilPitch = 0, recoilRoll = 0, camShake = 0, bobTimer = 0;

const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);

function applyButtonStyle() {
  const joy = document.getElementById('joy-base');
  const pad = document.getElementById('action-pad');
  if (joy) { joy.style.transform = `scale(${settings.btnScale})`; joy.style.transformOrigin = 'bottom left'; joy.style.opacity = settings.btnAlpha; }
  if (pad) { pad.style.transform = `scale(${settings.btnScale})`; pad.style.transformOrigin = 'bottom right'; pad.style.opacity = settings.btnAlpha; }
}
function startGame() {
  settings.name = (nameInput.value || 'Oyuncu').trim().slice(0, 14) || 'Oyuncu';
  saveSettings();
  menuEl.classList.add('hidden'); hudEl.classList.remove('hidden'); touchEl.classList.remove('hidden');
  isPlaying = true; applyButtonStyle(); updateAmmoUI(); refreshBag();
}
function pauseGame() {
  isPlaying = false; isFiring = false;
  hudEl.classList.add('hidden'); touchEl.classList.add('hidden'); phoneScreen.classList.add('hidden'); menuEl.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
function bind(el, fn) {
  if (!el) return;
  el.addEventListener('click', fn);
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(e); }, { passive: false });
}
bind(startBtn, startGame);
bind(document.getElementById('pause-btn'), pauseGame);
bind(document.getElementById('open-settings-btn'), () => { menuEl.classList.add('hidden'); settingsEl.classList.remove('hidden'); });
bind(document.getElementById('back-from-settings'), () => { saveSettings(); settingsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); });
bind(document.getElementById('open-controls-btn'), () => { menuEl.classList.add('hidden'); controlsEl.classList.remove('hidden'); });
bind(document.getElementById('back-from-controls'), () => { saveSettings(); controlsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); applyButtonStyle(); });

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
  soundOffBtn.classList.t
