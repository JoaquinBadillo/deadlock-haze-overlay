import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const STORAGE_KEY = 'haze_vtuber_overlay_v1';

const CURATED_ANIMS = [
  { label: 'Stand Idle', name: 'primary_stand_idle' },
  { label: 'Hero Select', name: 'models/heroes_staging/haze/clips/ui_hero_select' },
  { label: 'Hero Emote', name: 'models/heroes_staging/haze/clips/ui_hero_emote_01' },
  { label: 'Hideout Idle', name: 'models/heroes_staging/haze/clips/idle_hideout' },
  { label: 'UI Shop', name: 'models/heroes_staging/haze/clips/ui_shop' },
  { label: 'Sleep Idle', name: 'models/heroes_staging/haze/clips/sleep_idle' },
  { label: 'Invis Idle', name: 'invis_stand_idle' },
  { label: 'Sleep Dagger', name: 'ability_sleep_dagger' },
];

// In-game keyboard ability bindings -> returns to idle after playing
const ABILITY_HOTKEYS = {
  '1': { name: 'ability_sleep_dagger', loop: false },
  '2': { name: 'invis_stand_idle', loop: true, durationMs: 2600 },
  '4': { name: 'ability_bullet_flurry', loop: false },
  'f': { name: 'models/heroes_staging/haze/clips/parry', loop: false },
};

const DEFAULT_SETTINGS = {
  anim: 'primary_stand_idle',
  preset: 'bust',
  showGuns: false,
  fps: 30,
  rimColor: '#9b5de5',
  rimIntensity: 2.8,
  customCamera: null,
};

function loadSettings() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    saved = {};
  }

  const params = new URLSearchParams(window.location.search);
  const settings = { ...DEFAULT_SETTINGS, ...saved };

  if (params.has('anim')) settings.anim = params.get('anim');
  if (params.has('preset')) settings.preset = params.get('preset');
  if (params.has('guns')) settings.showGuns = params.get('guns') === '1';
  if (params.has('fps')) settings.fps = Number(params.get('fps')) || 30;
  if (params.has('rim')) settings.rimColor = '#' + params.get('rim').replace('#', '');
  if (params.has('rimInt')) settings.rimIntensity = Number(params.get('rimInt'));

  return settings;
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors in restricted environments
  }
}

const settings = loadSettings();
const urlParams = new URLSearchParams(window.location.search);
const hideUI = urlParams.get('ui') === '0';

// DOM Elements
const canvas = document.getElementById('overlay-canvas');
const loadingBadge = document.getElementById('loading-badge');
const loadingText = document.getElementById('loading-text');
const togglePanelBtn = document.getElementById('toggle-panel-btn');
const closePanelBtn = document.getElementById('close-panel-btn');
const controlPanel = document.getElementById('control-panel');
const animPresetSelect = document.getElementById('anim-preset');
const animAllSelect = document.getElementById('anim-all');
const resetCamBtn = document.getElementById('reset-cam-btn');
const presetChips = document.querySelectorAll('.chip[data-preset]');
const toggleGunsCheckbox = document.getElementById('toggle-guns');
const hotkeyButtons = document.querySelectorAll('.hotkey-btn[data-key]');
const fpsLimitSelect = document.getElementById('fps-limit');
const rimColorInput = document.getElementById('rim-color');
const rimIntensityInput = document.getElementById('rim-intensity');
const copyUrlBtn = document.getElementById('copy-url-btn');
const statusMsg = document.getElementById('status-msg');

if (hideUI) {
  togglePanelBtn.classList.add('hidden-ui');
}

// Renderer (lightweight for streaming: DPR=1, no shadow maps, transparent background)
const renderer = new THREE.WebGLRenderer({
  canvas,
  alpha: true,
  antialias: true,
  powerPreference: 'default',
});
renderer.setPixelRatio(1);
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.setClearColor(0x000000, 0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

// Scene & Camera
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, window.innerWidth / window.innerHeight, 0.05, 100);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.addEventListener('end', () => {
  settings.customCamera = {
    pos: camera.position.toArray(),
    target: controls.target.toArray(),
  };
  saveSettings(settings);
});

// Lightweight 3-point + hemisphere lighting
const hemiLight = new THREE.HemisphereLight(0xd8d0f0, 0x241e33, 1.35);
scene.add(hemiLight);

const keyLight = new THREE.DirectionalLight(0xfff4e8, 2.2);
keyLight.position.set(1.5, 2.5, 2.5);
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x7ec8e3, 0.9);
fillLight.position.set(-2.2, 1.4, 1.2);
scene.add(fillLight);

const rimLight = new THREE.DirectionalLight(settings.rimColor, settings.rimIntensity);
rimLight.position.set(-1.0, 2.2, -2.5);
scene.add(rimLight);

// State
let modelRoot = null;
let modelBounds = null;
let mixer = null;
let currentAction = null;
let allClips = [];
const clipMap = new Map();
const gunNodes = [];
const bones = { head: null, neck: null };

let activeAbilityKey = null;
let abilityReturnTimer = null;

function setStatus(msg) {
  statusMsg.textContent = msg;
  setTimeout(() => {
    if (statusMsg.textContent === msg) statusMsg.textContent = '';
  }, 2200);
}

function applyCameraPreset(presetName, clearCustom = true) {
  if (!modelBounds) return;
  const { center, size, min } = modelBounds;
  const h = size.y || 1.8;

  let targetY = min.y + h * 0.80;
  let dist = h * 0.68;

  if (presetName === 'waist') {
    targetY = min.y + h * 0.62;
    dist = h * 1.15;
  } else if (presetName === 'full') {
    targetY = center.y;
    dist = h * 2.05;
  }

  controls.target.set(center.x, targetY, center.z);
  camera.position.set(center.x + dist * 0.14, targetY + h * 0.03, center.z + dist);
  controls.update();

  settings.preset = presetName;
  if (clearCustom) settings.customCamera = null;
  saveSettings(settings);

  presetChips.forEach((chip) => {
    chip.classList.toggle('active', chip.dataset.preset === presetName);
  });
}

function updateGunsVisibility() {
  for (const node of gunNodes) {
    node.visible = settings.showGuns;
  }
}

function setActiveHotkeyHighlight(key) {
  activeAbilityKey = key;
  hotkeyButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.key === key);
  });
}

function clearAbilityTimer() {
  if (abilityReturnTimer !== null) {
    clearTimeout(abilityReturnTimer);
    abilityReturnTimer = null;
  }
}

function playIdleAnimation(name = settings.anim, persist = true) {
  if (!mixer || !clipMap.has(name)) return;
  clearAbilityTimer();
  setActiveHotkeyHighlight(null);

  const clip = clipMap.get(name);
  const nextAction = mixer.clipAction(clip);
  nextAction.setLoop(THREE.LoopRepeat, Infinity);
  nextAction.clampWhenFinished = false;

  if (currentAction !== nextAction) {
    if (currentAction) currentAction.fadeOut(0.22);
    nextAction.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.22).play();
    currentAction = nextAction;
  }

  if (persist) {
    settings.anim = name;
    saveSettings(settings);
    syncAnimSelects();
  }
}

function triggerAbility(key) {
  const binding = ABILITY_HOTKEYS[key];
  if (!binding || !mixer || !clipMap.has(binding.name)) return;

  clearAbilityTimer();
  setActiveHotkeyHighlight(key);

  const clip = clipMap.get(binding.name);
  const action = mixer.clipAction(clip);

  if (currentAction && currentAction !== action) {
    currentAction.fadeOut(0.14);
  }

  if (binding.loop) {
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.14).play();
    currentAction = action;
    abilityReturnTimer = setTimeout(() => {
      playIdleAnimation(settings.anim, false);
    }, binding.durationMs || 2500);
  } else {
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.12).play();
    currentAction = action;
  }
}

function syncAnimSelects() {
  const isCurated = CURATED_ANIMS.some((a) => a.name === settings.anim);
  animPresetSelect.value = isCurated ? settings.anim : '';
  if (clipMap.has(settings.anim)) {
    animAllSelect.value = settings.anim;
  }
}

function populateAnimSelects() {
  animPresetSelect.innerHTML = '';
  const customOpt = document.createElement('option');
  customOpt.value = '';
  customOpt.textContent = '— Custom / All —';
  animPresetSelect.appendChild(customOpt);

  for (const item of CURATED_ANIMS) {
    if (!clipMap.has(item.name)) continue;
    const opt = document.createElement('option');
    opt.value = item.name;
    opt.textContent = item.label;
    animPresetSelect.appendChild(opt);
  }

  animAllSelect.innerHTML = '';
  const sorted = [...allClips].sort((a, b) => a.name.localeCompare(b.name));
  for (const clip of sorted) {
    const opt = document.createElement('option');
    opt.value = clip.name;
    opt.textContent = clip.name.replace('models/heroes_staging/haze/clips/', '');
    animAllSelect.appendChild(opt);
  }

  syncAnimSelects();
}

// Load Haze GLTF
const loader = new GLTFLoader();
loader.load(
  './haze/haze.gltf',
  (gltf) => {
    modelRoot = gltf.scene;
    scene.add(modelRoot);

    modelRoot.traverse((obj) => {
      if (obj.name === 'haze.haze_gun_l' || obj.name === 'haze.haze_gun_r') {
        gunNodes.push(obj);
      }
      if (obj.isBone) {
        if (obj.name === 'head') bones.head = obj;
        else if (obj.name === 'neck_0') bones.neck = obj;
      }
      if (obj.isMesh && obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const mat of mats) {
          if (mat.name === 'hazev2_headsmoke') {
            mat.alphaTest = 0.25;
            mat.side = THREE.DoubleSide;
          }
        }
      }
    });

    const box = new THREE.Box3().setFromObject(modelRoot);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    modelBounds = { min: box.min.clone(), max: box.max.clone(), size, center };

    updateGunsVisibility();

    if (settings.customCamera) {
      camera.position.fromArray(settings.customCamera.pos);
      controls.target.fromArray(settings.customCamera.target);
      controls.update();
      presetChips.forEach((chip) => chip.classList.toggle('active', chip.dataset.preset === settings.preset));
    } else {
      applyCameraPreset(settings.preset, false);
    }

    mixer = new THREE.AnimationMixer(modelRoot);
    mixer.addEventListener('finished', (e) => {
      if (activeAbilityKey && e.action === currentAction) {
        playIdleAnimation(settings.anim, false);
      }
    });

    allClips = gltf.animations || [];
    for (const clip of allClips) {
      clipMap.set(clip.name, clip);
    }

    populateAnimSelects();

    const startAnim = clipMap.has(settings.anim)
      ? settings.anim
      : clipMap.has('primary_stand_idle')
        ? 'primary_stand_idle'
        : allClips[0]?.name;

    if (startAnim) playIdleAnimation(startAnim, true);

    loadingBadge.classList.add('hidden');
  },
  (xhr) => {
    if (xhr.total > 0) {
      const pct = Math.min(100, Math.round((xhr.loaded / xhr.total) * 100));
      loadingText.textContent = `Loading Haze... ${pct}%`;
    }
  },
  (err) => {
    console.error('Failed to load haze.gltf:', err);
    loadingText.textContent = 'Failed to load haze.gltf (serve via HTTP or OBS Local File)';
  }
);

// UI Bindings
function togglePanel(force) {
  const show = force !== undefined ? force : controlPanel.classList.contains('hidden');
  controlPanel.classList.toggle('hidden', !show);
}

togglePanelBtn.addEventListener('click', () => togglePanel(true));
closePanelBtn.addEventListener('click', () => togglePanel(false));

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const key = e.key.toLowerCase();

  if (key === 'h') {
    togglePanel();
    return;
  }

  if (ABILITY_HOTKEYS[key]) {
    triggerAbility(key);
  }
});

// Global hotkey listener via serve.ps1 (/key-poll) so keys work while Deadlock is focused
async function startGlobalKeyPoll() {
  if (!window.location.protocol.startsWith('http')) return;
  let lastSeq = 0;

  // Sync initial sequence number without triggering an old keypress
  try {
    const initRes = await fetch('/key-poll?since=-1', { cache: 'no-store' });
    if (!initRes.ok) return;
    const initData = await initRes.json();
    lastSeq = initData.seq || 0;
  } catch {
    return;
  }

  while (true) {
    try {
      const res = await fetch(`/key-poll?since=${lastSeq}`, { cache: 'no-store' });
      if (!res.ok) {
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }
      const data = await res.json();
      if (data.seq > lastSeq) {
        lastSeq = data.seq;
        if (data.key && ABILITY_HOTKEYS[data.key]) {
          triggerAbility(data.key);
        }
      }
    } catch {
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

startGlobalKeyPoll();

hotkeyButtons.forEach((btn) => {
  btn.addEventListener('click', () => triggerAbility(btn.dataset.key));
});

animPresetSelect.addEventListener('change', (e) => {
  if (e.target.value) playIdleAnimation(e.target.value, true);
});

animAllSelect.addEventListener('change', (e) => {
  if (e.target.value) playIdleAnimation(e.target.value, true);
});

presetChips.forEach((chip) => {
  chip.addEventListener('click', () => applyCameraPreset(chip.dataset.preset, true));
});

resetCamBtn.addEventListener('click', () => applyCameraPreset(settings.preset, true));

toggleGunsCheckbox.checked = settings.showGuns;
toggleGunsCheckbox.addEventListener('change', (e) => {
  settings.showGuns = e.target.checked;
  saveSettings(settings);
  updateGunsVisibility();
});

fpsLimitSelect.value = String(settings.fps);
fpsLimitSelect.addEventListener('change', (e) => {
  settings.fps = Number(e.target.value);
  saveSettings(settings);
});

rimColorInput.value = settings.rimColor;
rimColorInput.addEventListener('input', (e) => {
  settings.rimColor = e.target.value;
  rimLight.color.set(settings.rimColor);
  saveSettings(settings);
});

rimIntensityInput.value = settings.rimIntensity;
rimIntensityInput.addEventListener('input', (e) => {
  settings.rimIntensity = Number(e.target.value);
  rimLight.intensity = settings.rimIntensity;
  saveSettings(settings);
});

copyUrlBtn.addEventListener('click', async () => {
  const url = new URL(window.location.href);
  url.searchParams.set('anim', settings.anim);
  url.searchParams.set('preset', settings.preset);
  url.searchParams.set('guns', settings.showGuns ? '1' : '0');
  url.searchParams.set('fps', String(settings.fps));
  url.searchParams.set('rim', settings.rimColor.replace('#', ''));
  url.searchParams.set('rimInt', String(settings.rimIntensity));
  url.searchParams.set('ui', '0');

  try {
    await navigator.clipboard.writeText(url.toString());
    setStatus('OBS URL copied!');
  } catch {
    setStatus('Copy failed');
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
});

// FPS-capped render loop
let lastFrameTime = performance.now();
let elapsedTime = 0;

function animate(now) {
  requestAnimationFrame(animate);

  const frameInterval = 1000 / Math.max(10, settings.fps);
  const rawDeltaMs = now - lastFrameTime;
  if (rawDeltaMs < frameInterval) return;

  const dt = Math.min(rawDeltaMs / 1000, 0.1);
  lastFrameTime = now - (rawDeltaMs % frameInterval);
  elapsedTime += dt;

  if (mixer) {
    mixer.update(dt);
  }

  // Subtle idle breathing layered over animation
  if (modelRoot && !activeAbilityKey) {
    const breath = Math.sin(elapsedTime * 1.9) * 0.012;
    if (bones.head) bones.head.rotation.x += breath;
    if (bones.neck) bones.neck.rotation.x += breath * 0.45;
  }

  controls.update();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
