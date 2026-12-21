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
player.position.set(0, 0, 0);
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
// YÜKLEME SİSTEMİ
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

setTimeout(() => {
  if (!gameReady) {
    console.warn('Yükleme zaman aşımına uğradı, oyun yine de açılıyor.');
    finishLoading();
  }
}, 10000);

const loader = new GLTFLoader(manager);

// ============================================================
// ÇARPIŞMA SİSTEMİ (ŞEHİR)
// ============================================================
const cityColliders = []; // { box: THREE.Box3, center: THREE.Vector3, radius: number }
let cityRef = null;

function buildCityColliders(city) {
  cityColliders.length = 0;
  city.updateMatrixWorld(true);

  city.traverse((child) => {
    if (!child.isMesh || !child.geometry) return;

    const box = new THREE.Box3().setFromObject(child);
    const size = new THREE.Vector3();
    box.getSize(size);

    // Zemin / arazi / gökyüzü filtresi
    if (size.y < 1.2) return;                       // çok alçak = zemin
    if (size.y > 80) return;                        // çok yüksek = dağ
    if (Math.max(size.x, size.z) > 60) return;      // çok geniş = arazi
    if (Math.max(size.x, size.z) < 0.3) return;     // çok küçük = dekor

    const center = new THREE.Vector3();
    box.getCenter(center);
    const radius = Math.hypot(size.x, size.z) * 0.5 + 1;

    cityColliders.push({ box, center, radius });
  });

  console.log(`[Collision] ${cityColliders.length} bina çarpışma kutusu oluşturuldu.`);
}

function checkCollision(pos) {
  const playerRadius = 0.45;
  const playerBottom = pos.y;
  const playerTop = pos.y + 1.7;

  for (let i = 0; i < cityColliders.length; i++) {
    const c = cityColliders[i];

    // Hızlı yükseklik reddi
    if (c.box.max.y < playerBottom + 0.15) continue;
    if (c.box.min.y > playerTop) continue;

    // Hızlı XZ reddi
    if (pos.x + playerRadius < c.box.min.x) continue;
    if (pos.x - playerRadius > c.box.max.x) continue;
    if (pos.z + playerRadius < c.box.min.z) continue;
    if (pos.z - playerRadius > c.box.max.z) continue;

    return true;
  }
  return false;
}

function isPointInBuilding(x, y, z) {
  for (let i = 0; i < cityColliders.length; i++) {
    const b = cityColliders[i].box;
    if (x > b.min.x && x < b.max.x &&
        y > b.min.y && y < b.max.y &&
        z > b.min.z && z < b.max.z) {
      return true;
    }
  }
  return false;
}

function findClearSpawn() {
  if (!checkCollision({ x: 0, y: 0, z: 0 })) return;

  for (let radius = 2; radius < 60; radius += 2) {
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) {
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;
      if (!checkCollision({ x, y: 0, z })) {
        player.position.set(x, 0, z);
        console.log(`[Spawn] Güvenli nokta bulundu: (${x.toFixed(1)}, 0, ${z.toFixed(1)})`);
        return;
      }
    }
  }
}

// ============================================================
// ŞEHİR YÜKLEME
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

    // Zemin hizalama — ışın atıp zemini y=0'a getir
    const rayOrigin = new THREE.Vector3(player.position.x, 500, player.position.z);
    const rayDir = new THREE.Vector3(0, -1, 0);
    const ray = new THREE.Raycaster(rayOrigin, rayDir, 0, 1000);
    const hits = ray.intersectObject(city, true);

    if (hits.length > 0) {
      const hitY = hits[0].point.y;
      const groundY = scaledBox.min.y;

      // Işın bir binanın çatısına mı çarptı? (zeminin çok üstündeyse)
      if (Math.abs(hitY - groundY) < 8) {
        city.position.y -= hitY;
      } else {
        city.position.y -= groundY;
      }
    } else {
      city.position.y -= scaledBox.min.y;
    }

    city.updateMatrixWorld(true);
    player.position.y = 0;

    // Çarpışma kutularını oluştur (tüm transformlar bittikten sonra)
    buildCityColliders(city);
    findClearSpawn();

    cityRef = city;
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
    // FPS silah
    fpsGunPivot = new THREE.Group();
    fpsGunModel = buildNormalizedGun(gltf.scene);
    attachProceduralArms(fpsGunModel);
    fpsGunPivot.add(fpsGunModel);
    fpsGunPivot.position.set(0.23, -0.21, -0.48);
    fpsRig.add(fpsGunPivot);

    // TPS silah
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
  if (!fpsGunModel || !fpsGunPivot) return;
  // Flip'i modelin kendisine uygula, pivot'a değil (recoil ile çakışmasın)
  fpsGunModel.rotation.y = settings.gunFlip ? Math.PI : 0;
  fpsGunPivot.position.x = settings.gunFlip ? -0.23 : 0.23;
}

// ============================================================
// HEDEFLER
// ============================================================
const targets = [];
const TARGET_COUNT = 12;
let score = 0;
let combo = 0;
let comboTimer = 0;

const coreGeo = new THREE.OctahedronGeometry(0.55, 0);
const ringGeo = new THREE.TorusGeometry(0.75, 0.08, 6, 14);
const coreMatBase = new THREE.MeshStandardMaterial({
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

  // Her hedefin kendi materyali (paylaşım hatasını önler)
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
    core, ring, barFill, barBg,
    coreMaterial,   // <-- hedefe özel orijinal materyal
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
  for (let attempt = 0; attempt < 12; attempt++) {
    const angle = (Math.random() - 0.5) * Math.PI * 1.3;
    const dist = 16 + Math.random() * 34;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);

    const x = player.position.x + fx * dist + rx * Math.sin(angle) * 14;
    const z = player.position.z + fz * dist + rz * Math.sin(angle) * 14;
    const y = 2.2 + Math.random() * 3.2;

    const px = THREE.MathUtils.clamp(x, -95, 95);
    const pz = THREE.MathUtils.clamp(z, -85, 95);

    // Bina içine spawn etme
    if (!isPointInBuilding(px, y, pz)) {
      return { x: px, y, z: pz };
    }
  }
  // Fallback: oyuncunun önü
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

// ============================================================
// SES — glockses.mp3 + sentez fallback
// ============================================================
let audioCtx = null;
let glockSoundBuffer = null;
let soundLoading = false;

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
}

async function loadGlockSound() {
  if (!audioCtx || glockSoundBuffer || soundLoading) return;
  soundLoading = true;
  try {
    const response = await fetch('./glockses.mp3');
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const arrayBuffer = await response.arrayBuffer();
    glockSoundBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    console.log('[Ses] glockses.mp3 yüklendi.');
  } catch (e) {
    console.warn('[Ses] glockses.mp3 yüklenemedi, sentez kullanılacak:', e);
  } finally {
    soundLoading = false;
  }
}

// Mobilde ilk dokunuşta audio context'i aç
document.addEventListener('touchstart', () => {
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}, { passive: true });

function playGunshotSound() {
  if (!settings.sound || !audioCtx) return;

  if (glockSoundBuffer) {
    const source = audioCtx.createBufferSource();
    source.buffer = glockSoundBuffer;
    // Hafif pitch varyasyonu — her atış biraz farklı duyulsun
    source.playbackRate.value = 0.96 + Math.random() * 0.08;

    const gain = audioCtx.createGain();
    gain.gain.value = 0.55;

    source.connect(gain);
    gain.connect(audioCtx.destination);
    source.start();
  } else {
    playSynthGunshot();
  }
}

function playSynthGunshot() {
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
let wasOnGround = true;
const GRAVITY = -24;
const JUMP_SPEED = 8.6;

const keys = {};
let joyVec = { x: 0, y: 0 };
let isRunning = false;
let isFiring = false;
let fireCooldown = 0;

// ---- GERİ TEPME SİSTEMİ (her atışta garantili) ----
let recoilKick = 0;        // silah geri kayma (0..1.3)
let recoilPitchKick = 0;   // kamera yukarı bakma (rad)
let cameraShake = 0;       // rastgele roll shake
let gunSwayX = 0;
let gunSwayY = 0;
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

// Combo pill'i JS ile oluştur (HTML değişikliği gerekmez)
const comboPill = document.createElement('div');
comboPill.id = 'combo-pill';
comboPill.className = 'hud-pill';
comboPill.style.cssText = 'display:none;border-color:rgba(244,114,182,0.5);color:#f472b6;background:rgba(244,114,182,0.12);';
const hudLeft = document.querySelector('.hud-left');
if (hudLeft) hudLeft.appendChild(comboPill);

function updateComboUI() {
  if (!comboPill) return;
  if (combo >= 2) {
    comboPill.style.display = '';
    comboPill.textContent = `COMBO x${combo}`;
  } else {
    comboPill.style.display = 'none';
  }
}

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
  loadGlockSound(); // async — beklemeden başlar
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
// ATEŞ — her atışta güçlü geri tepme
// ============================================================
function fireGun() {
  if (!isPlaying || fireCooldown > 0) return;

  fireCooldown = 0.13;

  // ---- GERİ TEPME İMPULSU (her atışta!) ----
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

  // Combo güncelle
  combo++;
  comboTimer = 3.5;
  updateComboUI();

  const points = 100 + Math.min(combo - 1, 10) * 20;
  score += points;
  scorePill.textContent = `SKOR: ${score}`;

  spawnParticles(target.position, 0xf97316, 14, 6);
  spawnParticles(target.position, 0xfef08a, 10, 4.5);
  playExplosionSound();

  if (combo >= 2) {
    showToast(`HEDEF İMHA! +${points}  (COMBO x${combo})`);
  } else {
    showToast(`HEDEF İMHA EDİLDİ! +${points}`);
  }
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
        u.core.material = u.coreMaterial; // hedefe özel orijinal materyal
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

// ---- Çarpışmalı hareket (sliding collision) ----
function moveWithCollision(dx, dz) {
  if (cityColliders.length === 0) {
    player.position.x += dx;
    player.position.z += dz;
    return;
  }

  const nextPos = { x: player.position.x + dx, y: player.position.y, z: player.position.z + dz };
  if (!checkCollision(nextPos)) {
    player.position.x = nextPos.x;
    player.position.z = nextPos.z;
    return;
  }

  // X ekseni boyunca kay
  const tryX = { x: player.position.x + dx, y: player.position.y, z: player.position.z };
  if (!checkCollision(tryX)) {
    player.position.x = tryX.x;
  }

  // Z ekseni boyunca kay
  const tryZ = { x: player.position.x, y: player.position.y, z: player.position.z + dz };
  if (!checkCollision(tryZ)) {
    player.position.z = tryZ.z;
  }
}

// ---- TPS kamera duvar kesme önleme ----
const tpsHeadPos = new THREE.Vector3();
const tpsCamDir = new THREE.Vector3();
const tpsRay = new THREE.Ray();
const tpsHitPoint = new THREE.Vector3();

function clampTpsCameraAgainstWalls() {
  if (cityColliders.length === 0) return;

  tpsHeadPos.set(player.position.x, player.position.y + 1.45, player.position.z);
  tpsCamDir.copy(camera.position).sub(tpsHeadPos);
  const maxDist = tpsCamDir.length();
  if (maxDist < 0.01) return;

  tpsCamDir.normalize();
  tpsRay.set(tpsHeadPos, tpsCamDir);

  let closest = maxDist;
  for (let i = 0; i < cityColliders.length; i++) {
    const hit = tpsRay.intersectBox(cityColliders[i].box, tpsHitPoint);
    if (hit) {
      const d = tpsHeadPos.distanceTo(hit);
      if (d < closest) closest = d;
    }
  }

  if (closest < maxDist) {
    const safeDist = Math.max(0.6, closest - 0.35);
    camera.position.copy(tpsHeadPos).addScaledVector(tpsCamDir, safeDist);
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

  // Karakter animasyonları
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

    // Çarpışmalı hareket
    moveWithCollision(tmpMove.x, tmpMove.z);

    // Harita dışına çıkmayı engelle
    const maxRadius = 135;
    const distFromCenter = Math.hypot(player.position.x, player.position.z);
    if (distFromCenter > maxRadius) {
      const k = maxRadius / distFromCenter;
      player.position.x *= k;
      player.position.z *= k;
    }

    player.rotation.y = yaw;

    // Zıplama / yerçekimi
    velY += GRAVITY * dt;
    player.position.y += velY * dt;

    const groundY = 0;
    if (player.position.y <= groundY) {
      player.position.y = groundY;
      velY = 0;
      if (!onGround) {
        // Yeni yere indi — toz efekti
        spawnParticles(
          new THREE.Vector3(player.position.x, player.position.y + 0.1, player.position.z),
          0xcbd5e1, 6, 2
        );
      }
      onGround = true;
    } else {
      onGround = false;
    }

    if (!onGround) setCharState('jump');
    else if (moving && isRunning) setCharState('run');
    else if (moving) setCharState('walk');
    else setCharState('idle');

    // ---- GERİ TEPME SÖNÜMÜ ----
    recoilKick = Math.max(0, recoilKick - dt * 7);
    recoilPitchKick = Math.max(0, recoilPitchKick - dt * 5.5);
    cameraShake = Math.max(0, cameraShake - dt * 0.35);

    // Combo zamanlayıcı
    if (comboTimer > 0) {
      comboTimer -= dt;
      if (comboTimer <= 0) {
        combo = 0;
        updateComboUI();
      }
    }

    // ---- KAMERA ----
    if (settings.mode === 'fps') {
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
    } else {
      const camDist = 4.9;
      const camHeight = 2.15 + Math.sin(pitch) * 2.2;

      const camTarget = new THREE.Vector3(
        player.position.x,
        player.position.y + 1.45,
        player.position.z
      );

      tmpCamOffset.set(0.65, camHeight, camDist);
      tmpCamOffset.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);

      camera.position.copy(player.position).add(tmpCamOffset);
      camera.position.y = Math.max(0.45, camera.position.y);

      camera.lookAt(camTarget);
      // Duvar kesme önleme
      clampTpsCameraAgainstWalls();
      // Recoil roll
      camera.rotateZ((Math.random() - 0.5) * cameraShake);
    }

    // Ateş
    if (fireCooldown > 0) fireCooldown -= dt;
    if (isFiring && settings.autoFire) fireGun();

    // Muzzle flash sönümü
    muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 55);
    flashMat.opacity = Math.max(0, flashMat.opacity - dt * 14);

    // ---- FPS SİLAH POZİSYONU (her atışta geri tepme) ----
    if (fpsGunPivot) {
      const swayX = moving ? Math.cos(bobTimer * 0.5) * 0.01 : 0;
      const swayY = moving ? Math.sin(bobTimer) * 0.012 : Math.sin(performance.now() * 0.002) * 0.004;
      const baseX = settings.gunFlip ? -0.23 : 0.23;

      // Geri tepme: +Z (kameraya doğru), +Y (hafif yukarı), +rot.x (namlu yukarı)
      fpsGunPivot.position.set(
        baseX + swayX,
        -0.21 + swayY + recoilKick * 0.045,
        -0.48 + recoilKick * 0.18
      );
      fpsGunPivot.rotation.x = recoilKick * 0.38;
    }

    // ---- TPS SİLAH POZİSYONU ----
    if (tpsGunPivot) {
      tpsGunPivot.position.set(
        0.34,
        1.06 + recoilKick * 0.035,
        -0.22 + recoilKick * 0.12
      );
      tpsGunPivot.rotation.x = recoilKick * 0.28;
    }

    updateTargets(dt);
  }

  updateEffects(dt);
  renderer.render(scene, camera);
}

// ============================================================
// BAŞLAT
// ============================================================
initTargets();
syncSettingsUI();
applyCameraMode();
applyButtonStyle();
animate();
