import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================
// AYARLAR
// ============================================================
const DEFAULT_SETTINGS = {
  mode: 'fps',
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
  try { localStorage.setItem('rio3d_settings', JSON.stringify(settings)); } catch {}
}

const settings = loadSettings();

// ============================================================
// SAHNE
// ============================================================
const scene = new THREE.Scene();
scene.background = new THREE.Color('#60a5fa');
scene.fog = new THREE.Fog('#93c5fd', 80, 340);

const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.05, 600);
scene.add(camera);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight(0xe0f2fe, 0x334155, 1.45));
const sun = new THREE.DirectionalLight(0xfffbeb, 1.5);
sun.position.set(60, 110, 45);
scene.add(sun);

// ============================================================
// OYUNCU RIG
// ============================================================
const player = new THREE.Group();
player.position.set(0, 0, 0); // Merkez plaj başlangıcı
scene.add(player);

const tpsRig = new THREE.Group();
player.add(tpsRig);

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

// ============================================================
// YÜKLEME SİSTEMİ (SAĞLAM)
// ============================================================
const loadingText = document.getElementById('loading-text');
const loadingFill = document.getElementById('loading-fill');
const startBtn = document.getElementById('start-btn');

const TOTAL_FILES = 6;
const failedFiles = [];
let gameReady = false;

function setLoadingText(t) { if (loadingText) loadingText.textContent = t; }
function setLoadingProgress(p) { if (loadingFill) loadingFill.style.width = Math.max(0, Math.min(100, p)) + '%'; }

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

manager.onStart = () => {
  setLoadingText('Modeller yükleniyor... (0/' + TOTAL_FILES + ')');
};

manager.onProgress = (url, loaded, total) => {
  const totalSafe = total || TOTAL_FILES;
  const pct = Math.round((loaded / totalSafe) * 100);
  setLoadingProgress(pct);
  const name = (url || '').split('/').pop() || '';
  setLoadingText(`Yükleniyor: ${name} (${loaded}/${totalSafe})`);
};

manager.onError = (url) => {
  const name = (url || '').split('/').pop() || url;
  failedFiles.push(name);
  console.warn('GLB yüklenemedi:', url);
};

manager.onLoad = () => {
  finishLoading();
};

// 10 saniye içinde bitmezse yine de başlatmayı aç (takılı kalmasın)
setTimeout(() => {
  if (!gameReady) {
    console.warn('Yükleme zaman aşımına uğradı, oyun yine de açılıyor.');
    finishLoading();
  }
}, 10000);

const loader = new GLTFLoader(manager);

// ============================================================
// ŞEHİR + ZEMİN HİZALAMA
// ============================================================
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

    city.position.x -= center.x;
    city.position.z -= center.z;
    city.position.y = 0;

    scene.add(city);
    city.updateMatrixWorld(true);

    // Başlangıç noktasından aşağı ışın atıp zemini y=0'a getir
    const rayOrigin = new THREE.Vector3(player.position.x, 500, player.position.z);
    const rayDir = new THREE.Vector3(0, -1, 0);
    const ray = new THREE.Raycaster(rayOrigin, rayDir, 0, 1000);
    const hits = ray.intersectObject(city, true);

    if (hits.length > 0) {
      city.position.y -= hits[0].point.y;
    } else {
      city.position.y -= scaledBox.min.y + 1.35;
    }

    city.updateMatrixWorld(true);
    player.position.y = 0;
    cityReady = true;
  },
  undefined,
  (err) => {
    console.warn('city.glb yüklenemedi:', err);
  }
);

// ============================================================
// TPS KARAKTER MODELLERİ
// ============================================================
const charModels = {};
const charMixers = {};
let currentAnimState = 'idle';
let lastStateChange = 0;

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
      obj.rotation.y = Math.PI;
      obj.visible = key === currentAnimState;

      tpsRig.add(obj);
      charModels[key] = obj;

      if (gltf.animations && gltf.animations.length > 0) {
        const mixer = new THREE.AnimationMixer(obj);
        const action = mixer.clipAction(gltf.animations[0]);
        action.setLoop(THREE.LoopRepeat);
        action.play();
        charMixers[key] = mixer;
      }
    },
    undefined,
    (err) => {
      console.warn(file + ' yüklenemedi:', err);
    }
  );
}

loadCharModel('idle', './idle.glb');
loadCharModel('walk', './walk.glb');
loadCharModel('run', './run.glb');
loadCharModel('jump', './jump.glb');

function setCharState(state) {
  if (currentAnimState === state) return;
  const now = performance.now();
  if (state !== 'jump' && now - lastStateChange < 100) return;

  currentAnimState = state;
  lastStateChange = now;

  Object.keys(charModels).forEach((k) => {
    if (charModels[k]) charModels[k].visible = k === state;
  });
}

// ============================================================
// SİLAH NORMALİZASYONU + PROSEDÜREL KOL
// ============================================================
let fpsGunPivot = null;
let fpsGunModel = null;
let tpsGunPivot = null;
let gunMixer = null;
let gunAction = null;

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
  const size = new THREE.Vector3();
  box.getSize(size);

  // Uzun eksen X ise Z'ye çevir (namlu -Z'ye baksın)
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

  // Kabza kameraya yakın (+Z) olsun
  if (minYNegZ < minYPosZ - 0.001) {
    orient.rotation.y += Math.PI;
    pts = samplePoints();
    box.setFromPoints(pts);
    box.getSize(size);
  }

  const maxLen = Math.max(size.x, size.y, size.z, 0.001);
  const s = 0.36 / maxLen;
  orient.scale.setScalar(s);

  pts = samplePoints();
  box.setFromPoints(pts);
  const center2 = new THREE.Vector3();
  box.getCenter(center2);
  orient.position.sub(center2);

  return finalGroup;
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

loader.load(
  './gun.glb',
  (gltf) => {
    fpsGunPivot = new THREE.Group();
    fpsGunModel = buildNormalizedGun(gltf.scene);
    attachProceduralArms(fpsGunModel);
    fpsGunPivot.add(fpsGunModel);
    fpsGunPivot.position.set(0.23, -0.21, -0.48);
    fpsRig.add(fpsGunPivot);

    if (gltf.animations && gltf.animations.length > 0) {
      gunMixer = new THREE.AnimationMixer(fpsGunModel);
      gunAction = gunMixer.clipAction(gltf.animations[0]);
      gunAction.setLoop(THREE.LoopOnce);
      gunAction.clampWhenFinished = false;
    }

    tpsGunPivot = new THREE.Group();
    const tpsGun = buildNormalizedGun(gltf.scene);
    tpsGunPivot.add(tpsGun);
    tpsGunPivot.position.set(0.34, 1.06, -0.22);
    tpsRig.add(tpsGunPivot);

    applyGunOrientation();
  },
  undefined,
  (err) => {
    console.warn('gun.glb yüklenemedi:', err);
  }
);

function applyGunOrientation() {
  if (!fpsGunPivot) return;
  fpsGunPivot.rotation.y = settings.gunFlip ? Math.PI : 0;
  fpsGunPivot.position.x = settings.gunFlip ? -0.23 : 0.23;
}

// ============================================================
// HEDEFLER
// ============================================================
const targets = [];
const TARGET_COUNT = 12;
let score = 0;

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
    core, ring, barFill, barBg,
    hp: 3, maxHp: 3,
    alive: true,
    respawnTimer: 0,
    baseY: 2.5,
    phase: Math.random() * Math.PI * 2,
    hitFlash: 0
  };

  return group;
}

function randomTargetSpawnPosition() {
  const angle = (Math.random() - 0.5) * Math.PI * 1.3;
  const dist = 16 + Math.random() * 34;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);

  const x = player.position.x + fx * dist + rx * Math.sin(angle) * 14;
  const z = player.position.z + fz * dist + rz * Math.sin(angle) * 14;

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
// EFEKTLER
// ============================================================
const tracers = [];
const tracerGeo = new THREE.CylinderGeometry(0.015, 0.015, 1, 5);
tracerGeo.rotateX(Math.PI / 2);
const tracerMatBase = new THREE.MeshBasicMaterial({
  color: 0xfef08a, transparent: true, opacity: 0.9, depthWrite: false
});

const particles = [];
const particleGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);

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
      maxLife: 0.7
    });
  }
}

// ============================================================
// SES
// ============================================================
let audioCtx = null;

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function playGunshotSound() {
  if (!settings.sound || !audioCtx) return;
  const now = audioCtx.currentTime;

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
// DURUM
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

// Geri tepme & kamera sarsıntısı
let recoilZ = 0;
let recoilPitch = 0;
let recoilRoll = 0;
let camShake = 0;
let tpsKick = 0;
let bobTimer = 0;

const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();
const tmpCamOffset = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const screenCenter = new THREE.Vector2(0, 0);

// ============================================================
// UI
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

startBtn.onclick = () => {
  initAudio();
  menuEl.classList.add('hidden');
  hudEl.classList.remove('hidden');
  touchEl.classList.remove('hidden');
  isPlaying = true;
  applyCameraMode();
  applyButtonStyle();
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

const modeFpsBtn = document.getElementById('mode-fps');
const modeTpsBtn = document.getElementById('mode-tps');
const autoOnBtn = document.getElementById('auto-on');
const autoOffBtn = document.getElementById('auto-off');
const gunNormalBtn = document.getElementById('gun-rot-normal');
const gunFlipBtn = document.getElementById('gun-rot-flip');
const soundOnBtn = document.getElementById('sound-on');
const soundOffBtn = document.getElementById('sound-off');

modeFpsBtn.onclick = () => { settings.mode = 'fps'; syncSettingsUI(); applyCameraMode(); };
modeTpsBtn.onclick = () => { settings.mode = 'tps'; syncSettingsUI(); applyCameraMode(); };
autoOnBtn.onclick = () => { settings.autoFire = true; syncSettingsUI(); };
autoOffBtn.onclick = () => { settings.autoFire = false; syncSettingsUI(); };
gunNormalBtn.onclick = () => { settings.gunFlip = false; syncSettingsUI(); applyGunOrientation(); };
gunFlipBtn.onclick = () => { settings.gunFlip = true; syncSettingsUI(); applyGunOrientation(); };
soundOnBtn.onclick = () => { settings.sound = true; syncSettingsUI(); };
soundOffBtn.onclick = () => { settings.sound = false; syncSettingsUI(); };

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
// JOYSTICK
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

// ============================================================
// KAMERA DÖNDÜRME
// ============================================================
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
// BUTONLAR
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

btnJump.addEventListener('touchstart', (e) => {
  e.preventDefault();
  btnJump.classList.add('active');
  doJump();
}, { passive: false });
btnJump.addEventListener('touchend', () => btnJump.classList.remove('active'));
btnJump.addEventListener('mousedown', doJump);

function toggleRun(forceState) {
  isRunning = forceState !== undefined ? forceState : !isRunning;
  btnRun.classList.toggle('active', isRunning);
}

btnRun.addEventListener('touchstart', (e) => {
  e.preventDefault();
  toggleRun();
}, { passive: false });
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

btnFire.addEventListener('touchstart', (e) => {
  e.preventDefault();
  startFire();
}, { passive: false });
btnFire.addEventListener('touchend', stopFire);
btnFire.addEventListener('touchcancel', stopFire);
btnFire.addEventListener('mousedown', startFire);
addEventListener('mouseup', () => { if (isFiring) stopFire(); });

addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if (e.code === 'Space') { e.preventDefault(); doJump(); }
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
// ATEŞ (GERİ TEPMELİ)
// ============================================================
function fireGun() {
  if (!isPlaying || fireCooldown > 0) return;

  fireCooldown = 0.13;

  // Geri tepme değerleri
  recoilZ = 0.13;
  recoilPitch = 0.035;
  recoilRoll = (Math.random() - 0.5) * 0.03;
  camShake = 0.015;
  tpsKick = 0.07;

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
  if (settings.mode === 'fps' && fpsGunPivot) {
    fpsGunPivot.getWorldPosition(muzzlePos);
    muzzlePos.y += 0.06;
  } else {
    muzzlePos.copy(player.position).add(new THREE.Vector3(0.35, 1.15, -0.3));
  }

  const endPoint = hitPoint
    ? hitPoint
    : raycaster.ray.origin.clone().add(raycaster.ray.direction.clone().multiplyScalar(110));

  spawnTracer(muzzlePos, endPoint);

  if (hitTarget) {
    damageTarget(hitTarget, hitPoint);
  } else if (endPoint.y < 6) {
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

  score += 100;
  scorePill.textContent = `SKOR: ${score}`;

  spawnParticles(target.position, 0xf97316, 14, 6);
  spawnParticles(target.position, 0xfef08a, 10, 4.5);
  playExplosionSound();
  showToast('HEDEF İMHA EDİLDİ! +100');
}

// ============================================================
// DÖNGÜ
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

    t.position.y = u.baseY + Math.sin(time * 1.8 + u.phase) * 0.35;
    u.ring.rotation.z += dt * 1.4;
    u.core.rotation.y += dt * 1.8;

    if (u.hitFlash > 0) {
      u.hitFlash -= dt;
      if (u.hitFlash <= 0) u.core.material = coreMat;
    }

    u.barBg.lookAt(camera.position);
    u.barFill.lookAt(camera.position);
  }
}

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

  const activeMixer = charMixers[currentAnimState];
  if (activeMixer) activeMixer.update(dt);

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

    const speed = (isRunning ? 15.5 : 7.8) * dt;

    tmpForward.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));

    tmpMove.set(0, 0, 0);
    tmpMove.addScaledVector(tmpForward, -moveZ * speed);
    tmpMove.addScaledVector(tmpRight, moveX * speed);
    player.position.add(tmpMove);

    const maxRadius = 135;
    const distFromCenter = Math.hypot(player.position.x, player.position.z);
    if (distFromCenter > maxRadius) {
      const k = maxRadius / distFromCenter;
      player.position.x *= k;
      player.position.z *= k;
    }

    player.rotation.y = yaw;

    velY += GRAVITY * dt;
    player.position.y += velY * dt;

    const groundY = 0;
    if (player.position.y <= groundY) {
      player.position.y = groundY;
      velY = 0;
      onGround = true;
    }

    if (!onGround) setCharState('jump');
    else if (moving && isRunning) setCharState('run');
    else if (moving) setCharState('walk');
    else setCharState('idle');

    // Geri tepme sönümü
    recoilZ = THREE.MathUtils.lerp(recoilZ, 0, Math.min(1, dt * 16));
    recoilPitch = THREE.MathUtils.lerp(recoilPitch, 0, Math.min(1, dt * 12));
    recoilRoll = THREE.MathUtils.lerp(recoilRoll, 0, Math.min(1, dt * 12));
    camShake = THREE.MathUtils.lerp(camShake, 0, Math.min(1, dt * 22));
    tpsKick = THREE.MathUtils.lerp(tpsKick, 0, Math.min(1, dt * 14));

    if (settings.mode === 'fps') {
      bobTimer += dt * (moving ? (isRunning ? 14 : 9) : 2.5);
      const bobY = moving ? Math.sin(bobTimer) * 0.035 : 0;

      camera.position.set(player.position.x, player.position.y + 1.62 + bobY, player.position.z);
      camera.rotation.order = 'YXZ';
      camera.rotation.y = yaw;
      camera.rotation.x = pitch + recoilPitch;
      camera.rotation.z = recoilRoll + (Math.random() - 0.5) * camShake;

      const targetFov = isRunning && moving ? 74 : 68;
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 8);
      camera.updateProjectionMatrix();
    } else {
      const camDist = 4.9;
      const camHeight = 2.15 + Math.sin(pitch) * 2.2;
      tmpCamOffset.set(0.65, camHeight, camDist);
      tmpCamOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);

      camera.position.copy(player.position).add(tmpCamOffset);
      camera.position.y = Math.max(0.45, camera.position.y);

      camera.lookAt(player.position.x, player.position.y + 1.45, player.position.z);
      camera.rotation.z = recoilRoll * 0.6;
    }

    if (fireCooldown > 0) fireCooldown -= dt;
    if (isFiring && settings.autoFire) fireGun();

    muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 55);
    flashMat.opacity = Math.max(0, flashMat.opacity - dt * 14);

    if (fpsGunPivot) {
      const swayX = moving ? Math.cos(bobTimer * 0.5) * 0.01 : 0;
      const swayY = moving ? Math.sin(bobTimer) * 0.012 : Math.sin(performance.now() * 0.002) * 0.004;
      const baseX = settings.gunFlip ? -0.23 : 0.23;

      // Silah geriye kayar (+Z) ve namlu yukarı kalkar (+rotation.x)
      fpsGunPivot.position.set(
        baseX + swayX,
        -0.21 + swayY + recoilZ * 0.12,
        -0.48 + recoilZ
      );
      fpsGunPivot.rotation.x = recoilZ * 1.8;
    }

    if (tpsGunPivot) {
      tpsGunPivot.position.set(0.34, 1.06 + tpsKick * 0.15, -0.22 + tpsKick);
      tpsGunPivot.rotation.x = tpsKick * 1.6;
    }

    updateTargets(dt);
  }

  updateEffects(dt);
  renderer.render(scene, camera);
}

initTargets();
syncSettingsUI();
applyCameraMode();
applyButtonStyle();
animate();
