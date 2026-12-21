import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================
// AYARLAR (LocalStorage destekli)
// ============================================================
const DEFAULT_SETTINGS = {
  mode: 'fps',          // 'fps' | 'tps'
  sensitivity: 1.0,
  autoFire: true,
  gunFlip: false,
  sound: true,
  btnScale: 1.0,
  btnAlpha: 0.85
};

function loadSettings() {
  try {
    const raw = localStorage.getItem('rio3d_settings');
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings() {
  try {
    localStorage.setItem('rio3d_settings', JSON.stringify(settings));
  } catch {}
}

const settings = loadSettings();

// ============================================================
// SAHNE, KAMERA, RENDERER
// ============================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color('#60a5fa');
scene.fog = new THREE.Fog('#93c5fd', 80, 340);

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 600);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

// Işıklar
scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.45));
const sun = new THREE.DirectionalLight(0xfffbeb, 1.5);
sun.position.set(60, 110, 45);
scene.add(sun);

// ============================================================
// OYUNCU RIG'LERİ
// ============================================================
const player = new THREE.Group();
player.position.set(0, 0, 48); // Plaj / şehir önü başlangıç
scene.add(player);

const tpsRig = new THREE.Group();
player.add(tpsRig);

const fpsRig = new THREE.Group();
camera.add(fpsRig);

// Namlu ışığı
const muzzleLight = new THREE.PointLight(0xffb703, 0, 10);
muzzleLight.position.set(0.24, -0.16, -0.75);
fpsRig.add(muzzleLight);

// Namlu alevi (basit plane)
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

// ============================================================
// GLB YÜKLEME (Repoda 6 dosya var, fps.glb yok!)
// ============================================================
const loader = new GLTFLoader();
const loadingText = document.getElementById('loading-text');
const loadingFill = document.getElementById('loading-fill');
const startBtn = document.getElementById('start-btn');

let loadedCount = 0;
const TOTAL_FILES = 6;

function updateLoadingUI(label, success = true) {
  loadedCount++;
  const pct = Math.min(100, Math.round((loadedCount / TOTAL_FILES) * 100));
  if (loadingFill) loadingFill.style.width = pct + '%';

  if (loadedCount >= TOTAL_FILES) {
    loadingText.textContent = 'Hazır! Oyuna başlayabilirsin.';
    startBtn.disabled = false;
  } else {
    loadingText.textContent = `Yükleniyor: ${label} (${loadedCount}/${TOTAL_FILES})`;
  }
}

// 1) ŞEHİR
let cityReady = false;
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

    // Zemin/plaj seviyesi oyuncunun ayağıyla hizalansın
    city.position.x -= center.x;
    city.position.z -= center.z;
    city.position.y -= scaledBox.min.y + 1.35;

    scene.add(city);
    cityReady = true;
    updateLoadingUI('city.glb');
  },
  undefined,
  (err) => {
    console.warn('city.glb yüklenemedi:', err);
    updateLoadingUI('city.glb', false);
  }
);

// 2) TPS KARAKTER MODELLERİ
const charModels = {};
const charMixers = {};
let currentAnimState = 'idle';

function loadCharModel(key, file) {
  loader.load(
    file,
    (gltf) => {
      const obj = gltf.scene;
      obj.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(obj);
      const size = new THREE.Vector3();
      box.getSize(size);

      const targetHeight = 1.8;
      const scale = targetHeight / Math.max(size.y, 0.001);
      obj.scale.setScalar(scale);

      const scaledBox = new THREE.Box3().setFromObject(obj);
      obj.position.y -= scaledBox.min.y;
      obj.rotation.y = Math.PI; // Modellerin sırtı kameraya dönük olacak şekilde
      obj.visible = key === 'idle';

      tpsRig.add(obj);
      charModels[key] = obj;

      if (gltf.animations && gltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(obj);
        const action = mixer.clipAction(gltf.animations[0]);
        action.setLoop(THREE.LoopRepeat);
        action.play();
        charMixers[key] = mixer;
      }

      updateLoadingUI(file);
    },
    undefined,
    (err) => {
      console.warn(file + ' yüklenemedi:', err);
      updateLoadingUI(file, false);
    }
  );
}

loadCharModel('idle', './idle.glb');
loadCharModel('walk', './walk.glb');
loadCharModel('run', './run.glb');
loadCharModel('jump', './jump.glb');

function setCharState(state) {
  if (currentAnimState === state) return;
  currentAnimState = state;
  Object.keys(charModels).forEach((k) => {
    if (charModels[k]) charModels[k].visible = k === state;
  });
}

// ============================================================
// SİLAH MODELİ (Glock 19) + PROSEDÜREL KOL/ELLER
// ============================================================
let fpsGunPivot = null;
let fpsGunModel = null;
let tpsGunPivot = null;
let gunMixer = null;
let gunAction = null;

/**
 * Poly Pizza Glock 19 modelini her eksene göre otomatik hizalar.
 * Model yan (X ekseni) geliyorsa namlusunu -Z yönüne çevirir.
 */
function buildNormalizedGun(gltfScene) {
  const raw = gltfScene.clone(true);
  raw.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(raw);
  const size = new THREE.Vector3();
  box.getSize(size);

  // Uzun eksen X ise Y ekseninde -90° döndür -> namlu -Z'ye baksın
  if (size.x > size.z * 1.1) {
    raw.rotation.y = -Math.PI / 2;
  } else {
    raw.rotation.y = 0;
  }

  raw.updateMatrixWorld(true);
  const boxRot = new THREE.Box3().setFromObject(raw);
  const sizeRot = new THREE.Vector3();
  boxRot.getSize(sizeRot);

  const maxLen = Math.max(sizeRot.x, sizeRot.y, sizeRot.z, 0.001);
  const targetLen = 0.36; // 36 cm FPS silah boyu
  const s = targetLen / maxLen;
  raw.scale.setScalar(s);

  // Merkeze hizala
  const center = new THREE.Vector3();
  boxRot.getCenter(center);
  raw.position.sub(center.multiplyScalar(s));

  const wrapper = new THREE.Group();
  wrapper.add(raw);

  // Gölge/parlaklık ayarı
  raw.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
    }
  });

  return wrapper;
}

/** FPS görünümü için basit low-poly eldiven/kollar ekler */
function attachProceduralArms(gunGroup) {
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xb07a55, roughness: 0.85 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });

  // Sağ el (tetiği tutan)
  const rightHand = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.085), gloveMat);
  rightHand.position.set(0.015, -0.045, 0.085);
  rightHand.rotation.x = -0.25;
  gunGroup.add(rightHand);

  // Sağ ön kol
  const rightArm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.28, 6), sleeveMat);
  rightArm.position.set(0.09, -0.15, 0.22);
  rightArm.rotation.set(-0.75, 0.18, -0.35);
  gunGroup.add(rightArm);

  // Sol destek eli (şarjör önü)
  const leftHand = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.075, 0.08), gloveMat);
  leftHand.position.set(-0.02, -0.055, -0.075);
  leftHand.rotation.x = 0.2;
  gunGroup.add(leftHand);

  // Sol ön kol
  const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.055, 0.3, 6), sleeveMat);
  leftArm.position.set(-0.11, -0.16, 0.04);
  leftArm.rotation.set(-0.72, -0.25, 0.42);
  gunGroup.add(leftArm);
}

loader.load(
  './gun.glb',
  (gltf) => {
    // FPS silahı
    fpsGunPivot = new THREE.Group();
    fpsGunModel = buildNormalizedGun(gltf.scene);
    attachProceduralArms(fpsGunModel);
    fpsGunPivot.add(fpsGunModel);

    // Varsayılan sağ alt görünüm
    fpsGunPivot.position.set(0.23, -0.21, -0.48);
    fpsRig.add(fpsGunPivot);

    // Animasyon (varsa)
    if (gltf.animations && gltf.animations.length > 0) {
      gunMixer = new THREE.AnimationMixer(fpsGunModel);
      gunAction = gunMixer.clipAction(gltf.animations[0]);
      gunAction.setLoop(THREE.LoopOnce);
      gunAction.clampWhenFinished = false;
    }

    // TPS silahı (karakterin sağ eli hizasında)
    tpsGunPivot = new THREE.Group();
    const tpsGun = buildNormalizedGun(gltf.scene);
    tpsGun.scale.setScalar(1.0);
    tpsGunPivot.add(tpsGun);
    tpsGunPivot.position.set(0.34, 1.06, -0.22);
    tpsGunPivot.rotation.set(0, 0, 0);
    tpsRig.add(tpsGunPivot);

    applyGunOrientation();
    updateLoadingUI('gun.glb');
  },
  undefined,
  (err) => {
    console.warn('gun.glb yüklenemedi:', err);
    updateLoadingUI('gun.glb', false);
  }
);

function applyGunOrientation() {
  if (!fpsGunPivot) return;
  if (settings.gunFlip) {
    fpsGunPivot.rotation.y = Math.PI;
    fpsGunPivot.position.x = -0.23;
  } else {
    fpsGunPivot.rotation.y = 0;
    fpsGunPivot.position.x = 0.23;
  }
}

// ============================================================
// HEDEF DRONE'LAR (Vurulabilir Aksiyon Hedefleri)
// ============================================================
const targets = [];
const TARGET_COUNT = 12;
let score = 0;
let destroyedCount = 0;

const coreGeo = new THREE.OctahedronGeometry(0.55, 0);
const ringGeo = new THREE.TorusGeometry(0.75, 0.08, 6, 14);
const coreMat = new THREE.MeshStandardMaterial({
  color: 0xf97316,
  emissive: 0xea580c,
  emissiveIntensity: 1.2,
  roughness: 0.3
});
const coreMatHit = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  emissive: 0xffffff,
  emissiveIntensity: 2.0
});
const ringMat = new THREE.MeshStandardMaterial({
  color: 0x1e293b,
  roughness: 0.5,
  metalness: 0.6
});

function createTargetMesh() {
  const group = new THREE.Group();

  const core = new THREE.Mesh(coreGeo, coreMat.clone());
  core.userData.isTargetCore = true;
  group.add(core);

  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 2;
  group.add(ring);

  // Sağlık barı (basit 3D bar)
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
    core,
    ring,
    barFill,
    barBg,
    hp: 3,
    maxHp: 3,
    alive: true,
    respawnTimer: 0,
    baseY: 2.5,
    phase: Math.random() * Math.PI * 2,
    hitFlash: 0
  };

  return group;
}

function randomTargetSpawnPosition() {
  // Oyuncunun önü ve çevresinde halka şeklinde konum
  const angle = (Math.random() - 0.5) * Math.PI * 1.3;
  const dist = 16 + Math.random() * 34;
  const forwardX = -Math.sin(yaw);
  const forwardZ = -Math.cos(yaw);
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);

  const x = player.position.x + forwardX * dist + rightX * Math.sin(angle) * 14;
  const z = player.position.z + forwardZ * dist + rightZ * Math.sin(angle) * 14;

  return {
    x: THREE.MathUtils.clamp(x, -95, 95),
    y: 2.2 + Math.random() * 3.2,
    z: THREE.MathUtils.clamp(z, -85, 95)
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

// ============================================================
// PARÇACIK & İZ SİSTEMİ (Mermi Tracer + Patlama)
// ============================================================
const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1, 5);
tracerGeo.rotateX(Math.PI / 2);
const tracerMatBase = new THREE.MeshBasicMaterial({
  color: 0xfef08a,
  transparent: true,
  opacity: 0.9,
  depthWrite: false
});

const particles = [];
const particleGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);

function spawnTracer(startVec, endVec) {
  const dist = startVec.distanceTo(endVec);
  if (dist < 0.3) return;

  const mat = tracerMatBase.clone();
  const mesh = new THREE.Mesh(tracerGeo, mat);
  mesh.position.copy(startVec).lerp(endVec, 0.5);

  const dir = new THREE.Vector3().subVectors(endVec, startVec).normalize();
  mesh.lookAt(endVec);
  mesh.scale.set(1, 1, dist);

  scene.add(mesh);
  tracers.push({
    mesh,
    life: 0.08,
    maxLife: 0.08
  });
}

function spawnParticles(pos, colorHex, count = 8, speed = 4) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex });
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
      maxLife: 0.7,
      mat
    });
  }
}

// ============================================================
// SES SİSTEMİ (WebAudio ile sentezlenmiş sesler)
// ============================================================
let audioCtx = null;

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

function playGunshotSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;

  // Gürültü patlaması
  const bufferSize = audioCtx.sampleRate * 0.12;
  const buffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
  }

  const noise = audioCtx.createBufferSource();
  noise.buffer = buffer;

  const filter = audioCtx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(1800, now);
  filter.frequency.exponentialRampToValueAtTime(300, now + 0.1);

  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(0.35, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

  noise.connect(filter);
  filter.connect(gain);
  gain.connect(audioCtx.destination);
  noise.start(now);

  // Tok vuruş
  const osc = audioCtx.createOscillator();
  const oscGain = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(160, now);
  osc.frequency.exponentialRampToValueAtTime(45, now + 0.08);

  oscGain.gain.setValueAtTime(0.3, now);
  oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);

  osc.connect(oscGain);
  oscGain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.1);
}

function playHitSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(980, now);
  osc.frequency.exponentialRampToValueAtTime(1400, now + 0.04);

  gain.gain.setValueAtTime(0.16, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.08);
}

function playExplosionSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(120, now);
  osc.frequency.exponentialRampToValueAtTime(32, now + 0.25);

  gain.gain.setValueAtTime(0.28, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.3);
}

// ============================================================
// OYUN DURUMU & KONTROLLER
// ============================================================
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

// Kamera / silah sallanma
let recoilZ = 0;
let recoilPitch = 0;
let bobTimer = 0;

// Yeniden kullanılabilir vektörler (GC dostu)
const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();
const tmpCamOffset = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);

// ============================================================
// UI ELEMANLARI & MENÜ OLAYLARI
// ============================================================
const menuEl = document.getElementById('menu-screen');
const settingsEl = document.getElementById('settings-screen');
const controlsEl = document.getElementById('controls-screen');
const hudEl = document.getElementById('hud');
const touchEl = document.getElementById('touch-controls');
const scorePill = document.getElementById('score-pill');
const modeToggleHud = document.getElementById('mode-toggle-hud');
const crosshairEl = document.getElementById('crosshair');
const hitmarkerEl = document.getElementById('hitmarker');
const toastContainer = document.getElementById('toast-container');

function applyCameraMode() {
  const isFps = settings.mode === 'fps';
  fpsRig.visible = isFps;
  tpsRig.visible = !isFps;
  if (modeToggleHud) modeToggleHud.textContent = isFps ? 'FPS' : 'TPS';
  applyGunOrientation();
}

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

function showToast(text) {
  if (!toastContainer) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

// Başlat / Duraklat
startBtn.onclick = () => {
  initAudio();
  menuEl.classList.add('hidden');
  hudEl.classList.remove('hidden');
  touchEl.classList.remove('hidden');
  isPlaying = true;
  applyCameraMode();
  applyButtonStyle();
  resetPlayerIfNeeded();
};

document.getElementById('pause-btn').onclick = () => {
  isPlaying = false;
  isFiring = false;
  hudEl.classList.add('hidden');
  touchEl.classList.add('hidden');
  menuEl.classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
};

document.getElementById('open-settings-btn').onclick = () => {
  menuEl.classList.add('hidden');
  settingsEl.classList.remove('hidden');
};

document.getElementById('back-from-settings').onclick = () => {
  saveSettings();
  settingsEl.classList.add('hidden');
  menuEl.classList.remove('hidden');
  applyCameraMode();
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

modeToggleHud.onclick = () => {
  settings.mode = settings.mode === 'fps' ? 'tps' : 'fps';
  applyCameraMode();
  syncSettingsUI();
  saveSettings();
};

// Ayar butonları
const modeFpsBtn = document.getElementById('mode-fps');
const modeTpsBtn = document.getElementById('mode-tps');
const autoOnBtn = document.getElementById('auto-on');
const autoOffBtn = document.getElementById('auto-off');
const gunNormalBtn = document.getElementById('gun-rot-normal');
const gunFlipBtn = document.getElementById('gun-rot-flip');
const soundOnBtn = document.getElementById('sound-on');
const soundOffBtn = document.getElementById('sound-off');

modeFpsBtn.onclick = () => {
  settings.mode = 'fps';
  syncSettingsUI();
  applyCameraMode();
};
modeTpsBtn.onclick = () => {
  settings.mode = 'tps';
  syncSettingsUI();
  applyCameraMode();
};
autoOnBtn.onclick = () => {
  settings.autoFire = true;
  syncSettingsUI();
};
autoOffBtn.onclick = () => {
  settings.autoFire = false;
  syncSettingsUI();
};
gunNormalBtn.onclick = () => {
  settings.gunFlip = false;
  syncSettingsUI();
  applyGunOrientation();
};
gunFlipBtn.onclick = () => {
  settings.gunFlip = true;
  syncSettingsUI();
  applyGunOrientation();
};
soundOnBtn.onclick = () => {
  settings.sound = true;
  syncSettingsUI();
};
soundOffBtn.onclick = () => {
  settings.sound = false;
  syncSettingsUI();
};

function syncSettingsUI() {
  modeFpsBtn.classList.toggle('active', settings.mode === 'fps');
  modeTpsBtn.classList.toggle('active', settings.mode === 'tps');
  autoOnBtn.classList.toggle('active', settings.autoFire);
  autoOffBtn.classList.toggle('active', !settings.autoFire);
  gunNormalBtn.classList.toggle('active', !settings.gunFlip);
  gunFlipBtn.classList.toggle('active', settings.gunFlip);
  soundOnBtn.classList.toggle('active', settings.sound);
  soundOffBtn.classList.toggle('active', !settings.sound);
}

// Sliderlar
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

// ============================================================
// DOKUNMATİK JOYSTICK
// ============================================================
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

joyBase.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    joyId = t.identifier;
    const r = joyBase.getBoundingClientRect();
    joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    updateJoy(t.clientX, t.clientY);
  },
  { passive: false }
);

joyBase.addEventListener(
  'touchmove',
  (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) updateJoy(t.clientX, t.clientY);
    }
  },
  { passive: false }
);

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

// PC için joystick (fare ile test)
let joyMouseDown = false;
joyBase.addEventListener('mousedown', (e) => {
  joyMouseDown = true;
  const r = joyBase.getBoundingClientRect();
  joyCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  updateJoy(e.clientX, e.clientY);
});
addEventListener('mousemove', (e) => {
  if (joyMouseDown) updateJoy(e.clientX, e.clientY);
});
addEventListener('mouseup', () => {
  if (joyMouseDown) {
    joyMouseDown = false;
    joyVec.x = 0;
    joyVec.y = 0;
    joyStick.style.transform = 'translate(0, 0)';
  }
});

// ============================================================
// KAMERA DÖNDÜRME (Dokunmatik Look Zone + PC PointerLock)
// ============================================================
const lookZone = document.getElementById('look-zone');
let lookId = null;
let lastLook = { x: 0, y: 0 };

lookZone.addEventListener(
  'touchstart',
  (e) => {
    const t = e.changedTouches[0];
    lookId = t.identifier;
    lastLook.x = t.clientX;
    lastLook.y = t.clientY;
  },
  { passive: true }
);

lookZone.addEventListener(
  'touchmove',
  (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === lookId) {
        const dx = t.clientX - lastLook.x;
        const dy = t.clientY - lastLook.y;
        yaw -= dx * 0.0052 * settings.sensitivity;
        pitch = THREE.MathUtils.clamp(
          pitch - dy * 0.0042 * settings.sensitivity,
          -1.05,
          1.05
        );
        lastLook.x = t.clientX;
        lastLook.y = t.clientY;
      }
    }
  },
  { passive: false }
);

function resetLook(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === lookId) lookId = null;
  }
}
lookZone.addEventListener('touchend', resetLook);
lookZone.addEventListener('touchcancel', resetLook);

// PC PointerLock
renderer.domElement.addEventListener('click', () => {
  if (!isPlaying) return;
  if (!('ontouchstart' in window) && document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock?.();
  }
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === renderer.domElement && isPlaying) {
    yaw -= e.movementX * 0.0022 * settings.sensitivity;
    pitch = THREE.MathUtils.clamp(
      pitch - e.movementY * 0.0022 * settings.sensitivity,
      -1.05,
      1.05
    );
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
  if (onGround) {
    velY = JUMP_SPEED;
    onGround = false;
  }
}

btnJump.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    btnJump.classList.add('active');
    doJump();
  },
  { passive: false }
);
btnJump.addEventListener('touchend', () => btnJump.classList.remove('active'));
btnJump.addEventListener('mousedown', doJump);

function toggleRun(forceState) {
  isRunning = forceState !== undefined ? forceState : !isRunning;
  btnRun.classList.toggle('active', isRunning);
}

btnRun.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    toggleRun();
  },
  { passive: false }
);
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

btnFire.addEventListener(
  'touchstart',
  (e) => {
    e.preventDefault();
    startFire();
  },
  { passive: false }
);
btnFire.addEventListener('touchend', stopFire);
btnFire.addEventListener('touchcancel', stopFire);
btnFire.addEventListener('mousedown', startFire);
addEventListener('mouseup', () => {
  if (isFiring) stopFire();
});

// Klavye
addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') {
    e.preventDefault();
    doJump();
  }
  if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') isRunning = true;
  if (e.code === 'KeyR' && isPlaying) {
    settings.mode = settings.mode === 'fps' ? 'tps' : 'fps';
    applyCameraMode();
    syncSettingsUI();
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
// ATEŞ ETME & ÇARPIŞMA (RAYCAST)
// ============================================================
function fireGun() {
  if (!isPlaying || fireCooldown > 0) return;

  fireCooldown = 0.13;
  recoilZ = 0.09;
  recoilPitch = 0.022;

  // Görsel tepki
  crosshairEl.classList.add('firing');
  setTimeout(() => crosshairEl.classList.remove('firing'), 80);

  muzzleLight.intensity = 6;
  flashMat.opacity = 1;
  muzzleFlash.rotation.z = Math.random() * Math.PI;

  if (gunAction) {
    gunAction.reset();
    gunAction.play();
  }

  playGunshotSound();

  // Kamera merkezinden ışın
  raycaster.setFromCamera(screenCenter, camera);
  raycaster.far = 220;

  // Hedeflerle çarpışma testi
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

  // Mermi başlangıç noktası
  const muzzlePos = new THREE.Vector3();
  if (settings.mode === 'fps' && fpsGunPivot) {
    fpsGunPivot.getWorldPosition(muzzlePos);
    muzzlePos.y += 0.06;
  } else {
    // TPS'de karakterin sağ el/silah hizası
    muzzlePos.copy(player.position).add(new THREE.Vector3(0.35, 1.15, -0.3));
  }

  // Mermi bitiş noktası
  const endPoint = hitPoint
    ? hitPoint
    : raycaster.ray.origin.clone().add(raycaster.ray.direction.clone().multiplyScalar(110));

  spawnTracer(muzzlePos, endPoint);

  if (hitTarget) {
    damageTarget(hitTarget, hitPoint);
  } else {
    // Rastgele dünya isabet kıvılcımı (uç nokta havadaysa yere düşür)
    if (endPoint.y < 6) {
      spawnParticles(endPoint, 0xfef08a, 5, 2.5);
    }
  }
}

function damageTarget(target, hitPoint) {
  const u = target.userData;
  if (!u.alive) return;

  u.hp--;
  u.hitFlash = 0.12;
  u.core.material = coreMatHit;

  // Sağlık barı güncelle
  const ratio = Math.max(0, u.hp / u.maxHp);
  u.barFill.scale.x = ratio;
  u.barFill.position.x = -(1 - ratio) * 0.45;
  u.barFill.material.color.setHex(ratio > 0.5 ? 0x22c55e : ratio > 0.2 ? 0xfacc15 : 0xef4444);

  // Hitmarker
  hitmarkerEl.classList.add('show');
  setTimeout(() => hitmarkerEl.classList.remove('show'), 110);
  playHitSound();

  spawnParticles(hitPoint, 0xf97316, 6, 3);

  if (u.hp <= 0) {
    destroyTarget(target);
  }
}

function destroyTarget(target) {
  const u = target.userData;
  u.alive = false;
  u.core.visible = false;
  u.ring.visible = false;
  u.barBg.visible = false;
  u.barFill.visible = false;
  u.respawnTimer = 3.2;

  score += 100;
  destroyedCount++;
  scorePill.textContent = `SKOR: ${score}`;

  spawnParticles(target.position, 0xf97316, 14, 6);
  spawnParticles(target.position, 0xfef08a, 10, 4.5);
  playExplosionSound();
  showToast('HEDEF İMHA EDİLDİ! +100');
}

// ============================================================
// OYUNCU SIFIRLAMA & GÜNCELLEME
// ============================================================
function resetPlayerIfNeeded() {
  if (!cityReady) return;
  if (player.position.y < -5) {
    player.position.set(0, 0, 48);
    velY = 0;
    onGround = true;
  }
}

// ============================================================
// ANA DÖNGÜ
// ============================================================
const clock = new THREE.Clock();
const fpsEl = document.getElementById('fps-counter');
let frameCount = 0;
let fpsTimer = 0;

function updateTargets(dt) {
  for (const t of targets) {
    const u = t.userData;
    const time = performance.now() * 0.001;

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
        u.core.material = coreMat;
      }
      continue;
    }

    // Süzülme & dönme
    t.position.y = u.baseY + Math.sin(time * 1.8 + u.phase) * 0.35;
    u.ring.rotation.z += dt * 1.4;
    u.core.rotation.y += dt * 1.8;

    // Vuruş parlaması sönümü
    if (u.hitFlash > 0) {
      u.hitFlash -= dt;
      if (u.hitFlash <= 0) {
        u.core.material = coreMat;
      }
    }

    // Sağlık barı kameraya dönsün
    u.barBg.lookAt(camera.position);
    u.barFill.lookAt(camera.position);
  }
}

function updateEffects(dt) {
  // Tracerlar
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

  // Parçacıklar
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

function animate() {
  requestAnimationFrame(animate);

  const dt = Math.min(clock.getDelta(), 0.05);

  // FPS sayacı
  frameCount++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    fpsEl.textContent = `FPS: ${Math.round(frameCount / fpsTimer)}`;
    frameCount = 0;
    fpsTimer = 0;
  }

  if (gunMixer) gunMixer.update(dt);
  Object.values(charMixers).forEach((m) => m.update(dt));

  if (isPlaying) {
    // --- Hareket Girdisi ---
    let moveX = joyVec.x;
    let moveZ = joyVec.y;

    if (keys['KeyW'] || keys['ArrowUp']) moveZ -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) moveZ += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;

    const inputMag = Math.hypot(moveX, moveZ);
    const moving = inputMag > 0.08;

    if (moving) {
      moveX /= Math.max(1, inputMag);
      moveZ /= Math.max(1, inputMag);
    }

    const speed = (isRunning ? 15.5 : 7.8) * dt;

    tmpForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));

    // Joystick yukarı = -1 (ileri)
    tmpMove.set(0, 0, 0);
    tmpMove.addScaledVector(tmpForward, -moveZ * speed);
    tmpMove.addScaledVector(tmpRight, moveX * speed);

    player.position.add(tmpMove);

    // Harita sınırları içinde tut
    const maxRadius = 135;
    const distFromCenter = Math.hypot(player.position.x, player.position.z);
    if (distFromCenter > maxRadius) {
      const k = maxRadius / distFromCenter;
      player.position.x *= k;
      player.position.z *= k;
    }

    player.rotation.y = yaw;

    // --- Zıplama & Yerçekimi (dt bağımsız) ---
    velY += GRAVITY * dt;
    player.position.y += velY * dt;

    const groundY = 0;
    if (player.position.y <= groundY) {
      player.position.y = groundY;
      velY = 0;
      onGround = true;
    }

    // --- Animasyon Durumu ---
    if (!onGround) setCharState('jump');
    else if (moving && isRunning) setCharState('run');
    else if (moving) setCharState('walk');
    else setCharState('idle');

    // --- Kamera Konumu ---
    if (settings.mode === 'fps') {
      bobTimer += dt * (moving ? (isRunning ? 14 : 9) : 2.5);
      const bobY = moving ? Math.sin(bobTimer) * 0.035 : 0;

      camera.position.set(
        player.position.x,
        player.position.y + 1.62 + bobY,
        player.position.z
      );

      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch + recoilPitch;
      camera.rotation.z = 0;

      // FOV koşu hissi
      const targetFov = isRunning && moving ? 74 : 68;
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
    } else {
      // TPS omuz üstü kamera
      const camDist = 4.9;
      const camHeight = 2.15 + Math.sin(pitch) * 2.2;
      tmpCamOffset.set(0.65, camHeight, camDist);

      // Yaw'a göre döndür
      tmpCamOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);

      camera.position.copy(player.position).add(tmpCamOffset);
      camera.position.y = Math.max(0.45, camera.position.y);

      const lookTarget = new THREE.Vector3(
        player.position.x,
        player.position.y + 1.45,
        player.position.z
      );
      camera.lookAt(lookTarget);
      camera.rotation.z = 0;
    }

    // --- Ateş & Geri Tepme ---
    if (fireCooldown > 0) fireCooldown -= dt;
    if (isFiring && settings.autoFire) fireGun();

    muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 55);
    flashMat.opacity = Math.max(0, flashMat.opacity - dt * 14);

    recoilZ = THREE.MathUtils.lerp(recoilZ, 0, Math.min(1, dt * 18));
    recoilPitch = THREE.MathUtils.lerp(recoilPitch, 0, Math.min(1, dt * 14));

    if (fpsGunPivot) {
      const swayX = moving ? Math.cos(bobTimer * 0.5) * 0.01 : 0;
      const swayY = moving ? Math.sin(bobTimer) * 0.012 : Math.sin(performance.now() * 0.002) * 0.004;

      const baseX = settings.gunFlip ? -0.23 : 0.23;
      fpsGunPivot.position.set(
        baseX + swayX,
        -0.21 + swayY,
        -0.48 + recoilZ
      );
      fpsGunPivot.rotation.x = recoilZ * 0.9;
    }

    updateTargets(dt);
  }

  updateEffects(dt);
  renderer.render(scene, camera);
}

// ============================================================
// BAŞLANGIÇ
// ============================================================
initTargets();
syncSettingsUI();
applyCameraMode();
applyButtonStyle();
animate();
