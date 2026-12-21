import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================
// AYARLAR
// ============================================================
const DEFAULT_SETTINGS = { name:'Oyuncu', sensitivity:1, autoFire:true, gunFlip:false, sound:true, btnScale:1, btnAlpha:0.85 };
let settings = { ...DEFAULT_SETTINGS };
try { const raw = localStorage.getItem('rio_pvp_settings'); if (raw) settings = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) }; } catch {}
const saveSettings = () => { try { localStorage.setItem('rio_pvp_settings', JSON.stringify(settings)); } catch {} };

const GUNS = {
  glock:{ name:'Glock 19', damage:24, fireRate:0.13, magSize:17, spread:0.015, recoil:1.0 },
  smg:{ name:'SMG', damage:16, fireRate:0.08, magSize:30, spread:0.025, recoil:0.7 },
  rifle:{ name:'Tüfek', damage:34, fireRate:0.19, magSize:20, spread:0.01, recoil:1.4 }
};

// ============================================================
// SAHNE
// ============================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color('#60a5fa');
scene.fog = new THREE.Fog('#93c5fd', 80, 340);

const camera = new THREE.PerspectiveCamera(68, innerWidth/innerHeight, 0.05, 800);
camera.position.set(0, 2.0, 0);
camera.rotation.set(-0.05, 0, 0);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ antialias:true, powerPreference:'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.45));
const sun = new THREE.DirectionalLight(0xfffbeb, 1.5);
sun.position.set(60, 110, 45);
scene.add(sun);

// Yedek zemin
const fallbackGround = new THREE.Mesh(
  new THREE.PlaneGeometry(400,400),
  new THREE.MeshStandardMaterial({ color:0x3f6212, roughness:1 })
);
fallbackGround.rotation.x = -Math.PI/2;
fallbackGround.position.y = 0;
scene.add(fallbackGround);

// ============================================================
// OYUNCU
// ============================================================
const player = new THREE.Group();
player.position.set(0, 0, 0);
scene.add(player);

const fpsRig = new THREE.Group();
camera.add(fpsRig);

const muzzleLight = new THREE.PointLight(0xffb703, 0, 10);
muzzleLight.position.set(0.24, -0.16, -0.75);
fpsRig.add(muzzleLight);

const flashMat = new THREE.MeshBasicMaterial({ color:0xffd166, transparent:true, opacity:0, side:THREE.DoubleSide, depthWrite:false });
const muzzleFlash = new THREE.Mesh(new THREE.PlaneGeometry(0.22,0.22), flashMat);
muzzleFlash.position.set(0.24, -0.14, -0.72);
fpsRig.add(muzzleFlash);

// ============================================================
// UI
// ============================================================
const $ = (id) => document.getElementById(id);
const loadingText = $('loading-text');
const menuEl = $('menu-screen'), settingsEl = $('settings-screen'), controlsEl = $('controls-screen');
const hudEl = $('hud'), touchEl = $('touch-controls'), phoneScreen = $('phone-screen');
const scorePill = $('score-pill'), ammoPill = $('ammo-pill');
const crosshairEl = $('crosshair'), hitmarkerEl = $('hitmarker'), toastContainer = $('toast-container');
const nameInput = $('name-input'); nameInput.value = settings.name;

const setLoading = (t) => { if (loadingText) loadingText.textContent = t; };
function showToast(text) {
  if (!toastContainer) return;
  const el = document.createElement('div'); el.className = 'toast'; el.textContent = text;
  toastContainer.appendChild(el); setTimeout(() => el.remove(), 1500);
}

// ============================================================
// SES (glockses.mp3)
// ============================================================
const gunAudioPool = [];
for (let i = 0; i < 4; i++) { const a = new Audio('./glockses.mp3'); a.preload = 'auto'; gunAudioPool.push(a); }
let gunAudioIdx = 0;
function playGunSound() {
  if (!settings.sound) return;
  const a = gunAudioPool[gunAudioIdx++ % gunAudioPool.length];
  try { a.currentTime = 0; a.volume = 0.6; a.play().catch(()=>{}); } catch {}
}

// ============================================================
// ŞEHİR
// ============================================================
const gltfLoader = new GLTFLoader();
gltfLoader.load(
  './city.glb',
  (gltf) => {
    try {
      const city = gltf.scene;
      city.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(city);
      const size = new THREE.Vector3(); box.getSize(size);
      const scale = 220 / Math.max(size.x, size.z, 1);
      city.scale.setScalar(scale);
      const center = new THREE.Vector3(); box.getCenter(center);
      city.position.set(-center.x * scale, -box.min.y * scale - 1.5, -center.z * scale);
      scene.add(city);
      fallbackGround.visible = false;
      setLoading('Şehir hazır!');
    } catch (e) {
      setLoading('Harita işlenemedi, düz zemin.');
    }
  },
  undefined,
  () => { fallbackGround.visible = true; setLoading('city.glb yüklenemedi, düz zemin.'); }
);

// ============================================================
// SİLAH (OTOMATİK YÖN + KOL)
// ============================================================
let fpsGunPivot = null, gunMixer = null, gunAction = null;
let currentGunKey = 'glock', currentAmmo = GUNS.glock.magSize, burstShots = 0;
const gunModelCache = {};

function createLimb(start, end, r1, r2, mat) {
  const dir = new THREE.Vector3().subVectors(end, start);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r2, r1, len, 6);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(start).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), dir.clone().normalize());
  return mesh;
}
function attachArms(g) {
  const glove = new THREE.MeshStandardMaterial({ color:0x1e293b, roughness:0.7 });
  const sleeve = new THREE.MeshStandardMaterial({ color:0x111827, roughness:0.9 });
  const rh = new THREE.Mesh(new THREE.BoxGeometry(0.075,0.085,0.095), glove);
  rh.position.set(0.02,-0.085,0.11); rh.rotation.x = -0.2; g.add(rh);
  g.add(createLimb(new THREE.Vector3(0.03,-0.1,0.14), new THREE.Vector3(0.16,-0.32,0.42), 0.038,0.055, sleeve));
  const lh = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.08,0.085), glove);
  lh.position.set(-0.025,-0.075,-0.06); lh.rotation.x = 0.15; g.add(lh);
  g.add(createLimb(new THREE.Vector3(-0.03,-0.09,-0.03), new THREE.Vector3(-0.15,-0.3,0.2), 0.036,0.052, sleeve));
}
function buildFallbackGun() {
  const g = new THREE.Group();
  const bm = new THREE.MeshStandardMaterial({ color:0x1f2937, roughness:0.5 });
  const gm = new THREE.MeshStandardMaterial({ color:0x3f3f46, roughness:0.8 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.08,0.1,0.32), bm); body.position.z = -0.08; g.add(body);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.022,0.022,0.2,8), bm); barrel.rotation.x = Math.PI/2; barrel.position.set(0,0.02,-0.28); g.add(barrel);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07,0.16,0.09), gm); grip.position.set(0,-0.11,0.04); grip.rotation.x = -0.18; g.add(grip);
  return g;
}

// Modelin uzun eksenini ve kabza yönünü otomatik algılayıp düzeltir
function buildNormalizedGun(gltfScene) {
  const finalGroup = new THREE.Group();
  const orient = new THREE.Group();
  const raw = gltfScene.clone(true);
  orient.add(raw);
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
  const size = new THREE.Vector3(); box.getSize(size);

  // Uzun eksen X ise Z'ye çevir
  if (size.x > size.z * 1.05) {
    orient.rotation.y = -Math.PI / 2;
    pts = samplePoints();
    box.setFromPoints(pts);
    box.getSize(size);
  }

  // Kabza aşağı uzanır. +Z tarafında daha aşağı iniyorsa orası kabzadır.
  const center = new THREE.Vector3(); box.getCenter(center);
  let minYPosZ = Infinity, minYNegZ = Infinity;
  for (const p of pts) {
    if (p.z > center.z) minYPosZ = Math.min(minYPosZ, p.y);
    else minYNegZ = Math.min(minYNegZ, p.y);
  }
  // Kabza +Z'de olsun (kameraya yakın). Değilse 180° çevir.
  if (minYNegZ < minYPosZ - 0.001) {
    orient.rotation.y += Math.PI;
    pts = samplePoints();
    box.setFromPoints(pts);
    box.getSize(size);
  }

  // Ölçekle
  const maxLen = Math.max(size.x, size.y, size.z, 0.001);
  orient.scale.setScalar(0.36 / maxLen);

  // Merkeze hizala
  pts = samplePoints();
  box.setFromPoints(pts);
  const center2 = new THREE.Vector3(); box.getCenter(center2);
  orient.position.sub(center2);

  return finalGroup;
}

function setupGun(model, animations) {
  if (fpsGunPivot) { fpsRig.remove(fpsGunPivot); fpsGunPivot = null; }
  fpsGunPivot = new THREE.Group();
  fpsGunPivot.add(model);
  fpsGunPivot.position.set(0.23, -0.21, -0.48);
  fpsRig.add(fpsGunPivot);
  gunMixer = null; gunAction = null;
  if (animations && animations.length > 0) {
    gunMixer = new THREE.AnimationMixer(model);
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
  if (!model) { model = buildFallbackGun(); attachArms(model); }
  else model = model.clone(true);
  setupGun(model, null);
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
      const finalGroup = buildNormalizedGun(gltf.scene);
      attachArms(finalGroup);
      gunModelCache.glock = finalGroup;
      gunModelCache.smg = finalGroup.clone(true);
      gunModelCache.rifle = finalGroup.clone(true);
      setupGun(finalGroup, gltf.animations);
    } catch (e) {
      const f = buildFallbackGun(); attachArms(f);
      gunModelCache.glock = f; gunModelCache.smg = f.clone(true); gunModelCache.rifle = f.clone(true);
      setupGun(f, null);
    }
  },
  undefined,
  () => {
    const f = buildFallbackGun(); attachArms(f);
    gunModelCache.glock = f; gunModelCache.smg = f.clone(true); gunModelCache.rifle = f.clone(true);
    setupGun(f, null);
  }
);

// ============================================================
// DÜŞMANLAR
// ============================================================
const enemies = [];
const ENEMY_COUNT = 8;
const enemyMatBody = new THREE.MeshStandardMaterial({ color:0xdc2626, roughness:0.7 });
const enemyMatHead = new THREE.MeshStandardMaterial({ color:0xfde68a, roughness:0.6 });
const enemyMatGun = new THREE.MeshStandardMaterial({ color:0x111827, roughness:0.5 });

function createEnemy() {
  const g = new THREE.Group();
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42,0.7,0.24), enemyMatBody.clone());
  torso.position.y = 1.15; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22,10,8), enemyMatHead);
  head.position.y = 1.72; g.add(head);
  const legGeo = new THREE.BoxGeometry(0.15,0.75,0.15);
  const legL = new THREE.Mesh(legGeo, enemyMatBody); legL.position.set(-0.12,0.42,0);
  const legR = new THREE.Mesh(legGeo, enemyMatBody); legR.position.set(0.12,0.42,0);
  g.add(legL, legR);
  const armGeo = new THREE.BoxGeometry(0.12,0.65,0.12);
  const armL = new THREE.Mesh(armGeo, enemyMatBody); armL.position.set(-0.3,1.15,-0.1); armL.rotation.x = -1.2;
  const armR = new THREE.Mesh(armGeo, enemyMatBody); armR.position.set(0.3,1.15,-0.1); armR.rotation.x = -1.2;
  g.add(armL, armR);
  const gun = new THREE.Mesh(new THREE.BoxGeometry(0.08,0.1,0.35), enemyMatGun);
  gun.position.set(0.3,1.22,-0.35); g.add(gun);
  const barBg = new THREE.Mesh(new THREE.PlaneGeometry(0.8,0.09), new THREE.MeshBasicMaterial({ color:0x0f172a, side:THREE.DoubleSide, depthWrite:false }));
  barBg.position.y = 2.05;
  const barFill = new THREE.Mesh(new THREE.PlaneGeometry(0.76,0.06), new THREE.MeshBasicMaterial({ color:0x22c55e, side:THREE.DoubleSide, depthWrite:false }));
  barFill.position.set(0,2.05,0.005);
  g.add(barBg, barFill);
  g.userData = { hp:100, maxHp:100, alive:true, respawn:0, barBg, barFill, torso, legL, legR, walkPhase:Math.random()*Math.PI*2, shootCooldown:1.5+Math.random()*2, hitFlash:0 };
  return g;
}
function randomSpawn() { return new THREE.Vector3((Math.random()-0.5)*100, 0, (Math.random()-0.5)*100); }
function initEnemies() { for (let i=0;i<ENEMY_COUNT;i++){ const e=createEnemy(); e.position.copy(randomSpawn()); scene.add(e); enemies.push(e); } }

// ============================================================
// EFEKTLER
// ============================================================
const bloodParticles = [];
const bloodGeo = new THREE.BoxGeometry(0.08,0.08,0.08);
const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.012,0.012,1,5); tracerGeo.rotateX(Math.PI/2);
const tracerMatBase = new THREE.MeshBasicMaterial({ color:0xfef08a, transparent:true, opacity:0.9, depthWrite:false });

function spawnBlood(pos, count=8) {
  const mat = new THREE.MeshBasicMaterial({ color:0xb91c1c });
  for (let i=0;i<count;i++){
    const p = new THREE.Mesh(bloodGeo, mat); p.position.copy(pos);
    const dir = new THREE.Vector3((Math.random()-0.5)*2, Math.random()*1.4+0.2, (Math.random()-0.5)*2).normalize();
    scene.add(p);
    bloodParticles.push({ mesh:p, vel:dir.multiplyScalar(2+Math.random()*4), life:0.5+Math.random()*0.3, maxLife:0.8 });
  }
}
function spawnTracer(startVec, endVec) {
  const dist = startVec.distanceTo(endVec); if (dist < 0.3) return;
  const mesh = new THREE.Mesh(tracerGeo, tracerMatBase.clone());
  mesh.position.copy(startVec).lerp(endVec, 0.5);
  mesh.lookAt(endVec); mesh.scale.set(1,1,dist);
  scene.add(mesh); tracers.push({ mesh, life:0.07, maxLife:0.07 });
}

// ============================================================
// TELEFON
// ============================================================
const phoneBtn = $('phone-btn'), phoneClose = $('phone-close');
const tabShop = $('tab-shop'), tabBag = $('tab-bag');
const panelShop = $('panel-shop'), panelBag = $('panel-bag');
const bagList = $('bag-list');
function openPhone(){ phoneScreen.classList.remove('hidden'); refreshBag(); }
function closePhone(){ phoneScreen.classList.add('hidden'); }
phoneBtn.onclick = openPhone; phoneClose.onclick = closePhone;
tabShop.onclick = () => { tabShop.classList.add('active'); tabBag.classList.remove('active'); panelShop.classList.remove('hidden'); panelBag.classList.add('hidden'); };
tabBag.onclick = () => { tabBag.classList.add('active'); tabShop.classList.remove('active'); panelBag.classList.remove('hidden'); panelShop.classList.add('hidden'); refreshBag(); };
document.querySelectorAll('.shop-item').forEach(btn => { btn.onclick = () => { selectGun(btn.dataset.gun); closePhone(); }; });
function refreshBag() {
  if (!bagList) return;
  const g = GUNS[currentGunKey];
  bagList.innerHTML = `<div><b>Aktif Silah:</b> ${g.name}</div><div><b>Mermi:</b> ${currentAmmo} / ${g.magSize}</div><div><b>Hasar:</b> ${g.damage}</div><div><b>Ateş Hızı:</b> ${(1/g.fireRate).toFixed(1)} / sn</div><div style="margin-top:8px;"><b>Silahlar:</b> Glock 19, SMG, Tüfek</div>`;
}

// ============================================================
// DURUM
// ============================================================
let yaw = 0, pitch = -0.05, isPlaying = false, velY = 0, onGround = true;
const GRAVITY = -24, JUMP_SPEED = 8.6;
const keys = {};
let joyVec = { x:0, y:0 };
let isRunning = false, isFiring = false, fireCooldown = 0;
let firePointerActive = false;
let recoilZ = 0, recoilPitch = 0, recoilRoll = 0, camShake = 0, bobTimer = 0;

const tmpForward = new THREE.Vector3(), tmpRight = new THREE.Vector3(), tmpMove = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0,0);

function applyButtonStyle() {
  const joy = $('joy-base'), pad = $('action-pad');
  if (joy) { joy.style.transform = `scale(${settings.btnScale})`; joy.style.transformOrigin = 'bottom left'; joy.style.opacity = settings.btnAlpha; }
  if (pad) { pad.style.transform = `scale(${settings.btnScale})`; pad.style.transformOrigin = 'bottom right'; pad.style.opacity = settings.btnAlpha; }
}
function startGame() {
  settings.name = (nameInput.value || 'Oyuncu').trim().slice(0,14) || 'Oyuncu';
  saveSettings();
  menuEl.classList.add('hidden'); hudEl.classList.remove('hidden'); touchEl.classList.remove('hidden');
  isPlaying = true; applyButtonStyle(); updateAmmoUI(); refreshBag();
}
function pauseGame() {
  isPlaying = false; isFiring = false;
  hudEl.classList.add('hidden'); touchEl.classList.add('hidden'); phoneScreen.classList.add('hidden');
  menuEl.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
}
function bind(el, fn) {
  if (!el) return;
  el.addEventListener('click', fn);
  el.addEventListener('touchstart', (e) => { e.preventDefault(); fn(e); }, { passive:false });
}
bind($('start-btn'), startGame);
bind($('pause-btn'), pauseGame);
bind($('open-settings-btn'), () => { menuEl.classList.add('hidden'); settingsEl.classList.remove('hidden'); });
bind($('back-from-settings'), () => { saveSettings(); settingsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); });
bind($('open-controls-btn'), () => { menuEl.classList.add('hidden'); controlsEl.classList.remove('hidden'); });
bind($('back-from-controls'), () => { saveSettings(); controlsEl.classList.add('hidden'); menuEl.classList.remove('hidden'); applyButtonStyle(); });

const autoOn = $('auto-on'), autoOff = $('auto-off'), gNorm = $('gun-rot-normal'), gFlip = $('gun-rot-flip'), sOn = $('sound-on'), sOff = $('sound-off');
bind(autoOn, () => { settings.autoFire = true; syncUI(); });
bind(autoOff, () => { settings.autoFire = false; syncUI(); });
bind(gNorm, () => { settings.gunFlip = false; syncUI(); applyGunOrientation(); });
bind(gFlip, () => { settings.gunFlip = true; syncUI(); applyGunOrientation(); });
bind(sOn, () => { settings.sound = true; syncUI(); });
bind(sOff, () => { settings.sound = false; syncUI(); });
function syncUI() {
  autoOn.classList.toggle('active', settings.autoFire);
  autoOff.classList.toggle('active', !settings.autoFire);
  gNorm.classList.toggle('active', !settings.gunFlip);
  gFlip.classList.toggle('active', settings.gunFlip);
  sOn.classList.toggle('active', settings.sound);
  sOff.classList.toggle('active', !settings.sound);
}

const sensSlider = $('sens-slider'), sensVal = $('sens-val');
sensSlider.value = settings.sensitivity; sensVal.textContent = settings.sensitivity.toFixed(1);
sensSlider.oninput = (e) => { settings.sensitivity = parseFloat(e.target.value); sensVal.textContent = settings.sensitivity.toFixed(1); };

const bScale = $('btn-scale-slider'), bScaleVal = $('btn-scale-val');
bScale.value = settings.btnScale; bScaleVal.textContent = Math.round(settings.btnScale*100)+'%';
bScale.oninput = (e) => { settings.btnScale = parseFloat(e.target.value); bScaleVal.textContent = Math.round(settings.btnScale*100)+'%'; applyButtonStyle(); };

const bAlpha = $('btn-alpha-slider'), bAlphaVal = $('btn-alpha-val');
bAlpha.value = settings.btnAlpha; bAlphaVal.textContent = Math.round(settings.btnAlpha*100)+'%';
bAlpha.oninput = (e) => { settings.btnAlpha = parseFloat(e.target.value); bAlphaVal.textContent = Math.round(settings.btnAlpha*100)+'%'; applyButtonStyle(); };

// ============================================================
// JOYSTICK
// ============================================================
const joyBase = $('joy-base'), joyStick = $('joy-stick');
let joyId = null, joyCenter = { x:0, y:0 };
function updateJoy(cx, cy) {
  const dx = cx - joyCenter.x, dy = cy - joyCenter.y;
  const max = 42, dist = Math.hypot(dx,dy), clamped = Math.min(dist,max), angle = Math.atan2(dy,dx);
  const ox = Math.cos(angle)*clamped, oy = Math.sin(angle)*clamped;
  joyStick.style.transform = `translate(${ox}px,${oy}px)`;
  joyVec.x = ox/max; joyVec.y = oy/max;
}
joyBase.addEventListener('touchstart', (e) => {
  e.preventDefault(); const t = e.changedTouches[0]; joyId = t.identifier;
  const r = joyBase.getBoundingClientRect(); joyCenter = { x:r.left+r.width/2, y:r.top+r.height/2 };
  updateJoy(t.clientX, t.clientY);
}, { passive:false });
joyBase.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) if (t.identifier === joyId) updateJoy(t.clientX, t.clientY);
}, { passive:false });
function resetJoy(e) { for (const t of e.changedTouches) if (t.identifier === joyId) { joyId = null; joyVec.x = 0; joyVec.y = 0; joyStick.style.transform = 'translate(0,0)'; } }
joyBase.addEventListener('touchend', resetJoy); joyBase.addEventListener('touchcancel', resetJoy);

// ============================================================
// KAMERA
// ============================================================
const lookZone = $('look-zone');
let lookId = null, lastLook = { x:0, y:0 };
lookZone.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; lookId = t.identifier; lastLook.x = t.clientX; lastLook.y = t.clientY; }, { passive:true });
lookZone.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of e.changedTouches) if (t.identifier === lookId) {
    const dx = t.clientX - lastLook.x, dy = t.clientY - lastLook.y;
    yaw -= dx * 0.0052 * settings.sensitivity;
    pitch = THREE.MathUtils.clamp(pitch - dy * 0.0042 * settings.sensitivity, -1.05, 1.05);
    lastLook.x = t.clientX; lastLook.y = t.clientY;
  }
}, { passive:false });
function resetLook(e) { for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null; }
lookZone.addEventListener('touchend', resetLook); lookZone.addEventListener('touchcancel', resetLook);

renderer.domElement.addEventListener('click', () => {
  if (!isPlaying) return;
  if (!('ontouchstart' in window) && document.pointerLockElement !== renderer.domElement) renderer.domElement.requestPointerLock?.();
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === renderer.domElement && isPlaying) {
    yaw -= e.movementX * 0.0022 * settings.sensitivity;
    pitch = THREE.MathUtils.clamp(pitch - e.movementY * 0.0022 * settings.sensitivity, -1.05, 1.05);
  }
});

// ============================================================
// BUTONLAR (TEK TETİKLEME)
// ============================================================
const btnJump = $('btn-jump'), btnRun = $('btn-run'), btnFire = $('btn-fire');
function doJump() { if (isPlaying && onGround) { velY = JUMP_SPEED; onGround = false; } }
function setupHoldButton(el, onDown, onUp) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch {} }
    el.classList.add('active');
    onDown();
  });
  const up = (e) => {
    el.classList.remove('active');
    if (onUp) onUp();
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
}
setupHoldButton(btnJump, doJump);
setupHoldButton(btnRun, () => { isRunning = !isRunning; btnRun.classList.toggle('active', isRunning); }, null);

// ATEŞ: pointerdown ile tek sefer başlar, pointerup ile biter. mousedown/touchstart tekrarı YOK.
btnFire.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (firePointerActive) return;
  firePointerActive = true;
  if (btnFire.setPointerCapture) { try { btnFire.setPointerCapture(e.pointerId); } catch {} }
  btnFire.classList.add('active');
  isFiring = true;
  fireGun(); // tek mermi hemen
});
const endFire = () => {
  if (!firePointerActive) return;
  firePointerActive = false;
  isFiring = false;
  btnFire.classList.remove('active');
};
btnFire.addEventListener('pointerup', endFire);
btnFire.addEventListener('pointercancel', endFire);
btnFire.addEventListener('lostpointercapture', endFire);

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); doJump(); }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = true;
});
addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = false;
});
addEventListener('resize', () => {
  camera.aspect = innerWidth/innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight);
});

// ============================================================
// ATEŞ (TEK MERMİ + 10'DA BİR TOPLU TEPME)
// ============================================================
function fireGun() {
  if (!isPlaying || fireCooldown > 0) return;
  const gun = GUNS[currentGunKey]; fireCooldown = gun.fireRate;

  if (currentAmmo <= 0) {
    currentAmmo = gun.magSize; updateAmmoUI();
    showToast('Şarjör değiştirildi');
    return;
  }
  currentAmmo--; updateAmmoUI(); burstShots++;

  let rf = gun.recoil;
  if (burstShots >= 10) { burstShots = 0; rf *= 2.2; camShake = 0.03; } else camShake = 0.01;

  recoilZ = 0.13 * rf;
  recoilPitch = 0.035 * rf;
  recoilRoll = (Math.random()-0.5) * 0.03 * rf;

  crosshairEl.classList.add('firing'); setTimeout(() => crosshairEl.classList.remove('firing'), 80);
  muzzleLight.intensity = 6; flashMat.opacity = 1; muzzleFlash.rotation.z = Math.random()*Math.PI;
  if (gunAction) { gunAction.reset(); gunAction.play(); }
  playGunSound();

  raycaster.setFromCamera(screenCenter, camera); raycaster.far = 220;
  const spread = gun.spread;
  if (spread > 0) {
    raycaster.ray.direction.x += (Math.random()-0.5)*spread;
    raycaster.ray.direction.y += (Math.random()-0.5)*spread;
    raycaster.ray.direction.z += (Math.random()-0.5)*spread;
    raycaster.ray.direction.normalize();
  }

  let hitEnemy = null, hitPoint = null;
  for (const e of enemies) {
    if (!e.userData.alive) continue;
    const hits = raycaster.intersectObject(e, true);
    if (hits.length > 0) { hitEnemy = e; hitPoint = hits[0].point.clone(); break; }
  }

  const muzzlePos = new THREE.Vector3();
  if (fpsGunPivot) { fpsGunPivot.getWorldPosition(muzzlePos); muzzlePos.y += 0.06; }
  else muzzlePos.copy(player.position).add(new THREE.Vector3(0.3,1.3,-0.3));

  const endPoint = hitPoint ? hitPoint : raycaster.ray.origin.clone().add(raycaster.ray.direction.clone().multiplyScalar(120));
  spawnTracer(muzzlePos, endPoint);
  if (hitEnemy) damageEnemy(hitEnemy, gun.damage, hitPoint);
}

function damageEnemy(enemy, dmg, hitPoint) {
  const u = enemy.userData; if (!u.alive) return;
  u.hp -= dmg; u.hitFlash = 0.12;
  spawnBlood(hitPoint, 10);
  hitmarkerEl.classList.add('show'); setTimeout(() => hitmarkerEl.classList.remove('show'), 110);
  const ratio = Math.max(0, u.hp/u.maxHp);
  u.barFill.scale.x = ratio; u.barFill.position.x = -(1-ratio)*0.38;
  u.barFill.material.color.setHex(ratio > 0.5 ? 0x22c55e : ratio > 0.2 ? 0xfacc15 : 0xef4444);
  if (u.hp <= 0) killEnemy(enemy);
}

let score = 0;
function killEnemy(enemy) {
  const u = enemy.userData; u.alive = false; u.respawn = 4;
  score += 100; scorePill.textContent = `SKOR: ${score}`;
  showToast('Düşman indirildi! +100');
  enemy.visible = false;
  spawnBlood(enemy.position.clone().setY(1.2), 20);
}

function updateEnemies(dt) {
  for (const e of enemies) {
    const u = e.userData;
    if (!u.alive) {
      u.respawn -= dt;
      if (u.respawn <= 0) {
        e.position.copy(randomSpawn());
        u.hp = u.maxHp; u.alive = true; e.visible = true;
        u.barFill.scale.x = 1; u.barFill.position.x = 0;
        u.barFill.material.color.setHex(0x22c55e);
      }
      continue;
    }
    const dir = new THREE.Vector3().subVectors(player.position, e.position); dir.y = 0;
    const dist = dir.length(); if (dist > 0.001) dir.normalize();
    if (dist > 7) e.position.addScaledVector(dir, (1.5 + Math.random()*0.5) * dt);
    e.rotation.y = Math.atan2(-dir.x, -dir.z);

    u.walkPhase += dt*6;
    const swing = Math.sin(u.walkPhase)*0.5;
    u.legL.rotation.x = swing; u.legR.rotation.x = -swing;

    if (u.hitFlash > 0) { u.hitFlash -= dt; u.torso.material = enemyMatBody; }
    u.barBg.lookAt(camera.position); u.barFill.lookAt(camera.position);

    u.shootCooldown -= dt;
    if (u.shootCooldown <= 0 && dist < 45 && dist > 4) {
      u.shootCooldown = 1.8 + Math.random()*2.2;
      playGunSound();
    }
  }
}

function updateEffects(dt) {
  for (let i = tracers.length-1; i >= 0; i--) {
    const tr = tracers[i]; tr.life -= dt;
    tr.mesh.material.opacity = Math.max(0, tr.life/tr.maxLife);
    if (tr.life <= 0) { scene.remove(tr.mesh); tr.mesh.material.dispose(); tracers.splice(i,1); }
  }
  for (let i = bloodParticles.length-1; i >= 0; i--) {
    const p = bloodParticles[i]; p.life -= dt;
    p.vel.y += GRAVITY*0.4*dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += dt*8; p.mesh.rotation.y += dt*6;
    const s = Math.max(0.01, p.life/p.maxLife);
    p.mesh.scale.setScalar(s);
    if (p.life <= 0) { scene.remove(p.mesh); bloodParticles.splice(i,1); }
  }
}

// ============================================================
// DÖNGÜ
// ============================================================
const clock = new THREE.Clock();
const fpsEl = $('fps-counter');
let frameCount = 0, fpsTimer = 0;

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);

  frameCount++; fpsTimer += dt;
  if (fpsTimer >= 0.5) { fpsEl.textContent = `FPS: ${Math.round(frameCount/fpsTimer)}`; frameCount = 0; fpsTimer = 0; }

  if (gunMixer) gunMixer.update(dt);

  if (isPlaying) {
    let moveX = joyVec.x, moveZ = joyVec.y;
    if (keys['KeyW'] || keys['ArrowUp']) moveZ -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) moveZ += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;

    const inputMag = Math.hypot(moveX, moveZ);
    const moving = inputMag > 0.18;
    if (moving) { moveX /= Math.max(1, inputMag); moveZ /= Math.max(1, inputMag); }

    const speed = (isRunning ? 15.5 : 7.8) * dt;
    tmpForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
    tmpMove.set(0,0,0);
    tmpMove.addScaledVector(tmpForward, -moveZ * speed);
    tmpMove.addScaledVector(tmpRight, moveX * speed);
    player.position.add(tmpMove);
    player.position.x = THREE.MathUtils.clamp(player.position.x, -110, 110);
    player.position.z = THREE.MathUtils.clamp(player.position.z, -110, 110);

    velY += GRAVITY * dt;
    player.position.y += velY * dt;
    if (player.position.y <= 0) { player.position.y = 0; velY = 0; onGround = true; }

    player.rotation.y = yaw;

    bobTimer += dt * (moving ? (isRunning ? 14 : 9) : 2.5);
    const bobY = moving ? Math.sin(bobTimer) * 0.035 : 0;

    camera.position.set(player.position.x, player.position.y + 1.6 + bobY, player.position.z);
    camera.rotation.order = 'YXZ';
    camera.rotation.y = yaw;
    camera.rotation.x = pitch + recoilPitch;
    camera.rotation.z = recoilRoll + (Math.random()-0.5) * camShake;

    const targetFov = isRunning && moving ? 74 : 68;
    camera.fov += (targetFov - camera.fov) * Math.min(1, dt*8);
    camera.updateProjectionMatrix();

    recoilZ = THREE.MathUtils.lerp(recoilZ, 0, Math.min(1, dt*16));
    recoilPitch = THREE.MathUtils.lerp(recoilPitch, 0, Math.min(1, dt*12));
    recoilRoll = THREE.MathUtils.lerp(recoilRoll, 0, Math.min(1, dt*12));
    camShake = THREE.MathUtils.lerp(camShake, 0, Math.min(1, dt*22));

    if (fireCooldown > 0) fireCooldown -= dt;
    // OTO ATEŞ: basılı tutunca tek tek ateş (fireCooldown sayesinde 5-6 mermi aynı anda çıkmaz)
    if (isFiring && settings.autoFire) fireGun();

    muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt*55);
    flashMat.opacity = Math.max(0, flashMat.opacity - dt*14);

    if (fpsGunPivot) {
      const swayX = moving ? Math.cos(bobTimer*0.5)*0.01 : 0;
      const swayY = moving ? Math.sin(bobTimer)*0.012 : Math.sin(performance.now()*0.002)*0.004;
      const baseX = settings.gunFlip ? -0.23 : 0.23;
      fpsGunPivot.position.set(baseX + swayX, -0.21 + swayY + recoilZ*0.12, -0.48 + recoilZ);
      fpsGunPivot.rotation.x = recoilZ * 1.8;
    }

    updateEnemies(dt);
  }

  updateEffects(dt);
  renderer.render(scene, camera);
}

initEnemies();
syncUI();
applyButtonStyle();
updateAmmoUI();
animate();
