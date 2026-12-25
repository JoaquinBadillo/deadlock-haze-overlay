import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  ANIMATION_SEQUENCES,
  IDLE_RETURN_CLIPS,
  SUPPORTED_ANIMATIONS,
  isValidAnimation,
  type AnimationName,
  type AnimationStep,
} from './animations';

const STORAGE_KEY = 'haze_obs_overlay_v2';
const DEFAULT_API_URL = (import.meta.env.VITE_API_URL || 'https://redpanda.local/deadlock').replace(/\/+$/, '');

interface OverlaySettings {
  apiUrl: string;
  preset: 'bust' | 'waist' | 'full';
  showGuns: boolean;
  fps: number;
  rimColor: string;
  rimIntensity: number;
  micEnabled: boolean;
  micThreshold: number;
  customCamera: { pos: number[]; target: number[] } | null;
}

const DEFAULT_SETTINGS: OverlaySettings = {
  apiUrl: DEFAULT_API_URL,
  preset: 'bust',
  showGuns: false,
  fps: 30,
  rimColor: '#9b5de5',
  rimIntensity: 2.8,
  micEnabled: true,
  micThreshold: 0.03,
  customCamera: null,
};

function loadSettings(): OverlaySettings {
  let saved: Partial<OverlaySettings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    saved = {};
  }

  const params = new URLSearchParams(window.location.search);
  const settings: OverlaySettings = { ...DEFAULT_SETTINGS, ...saved };

  const preset = params.get('preset');
  if (preset === 'bust' || preset === 'waist' || preset === 'full') settings.preset = preset;
  const api = params.get('api');
  if (api) settings.apiUrl = api.trim().replace(/\/+$/, '');
  if (params.has('guns')) settings.showGuns = params.get('guns') === '1';
  if (params.has('fps')) settings.fps = Number(params.get('fps')) || 30;
  if (params.has('rim')) settings.rimColor = '#' + (params.get('rim') || '').replace('#', '');
  if (params.has('rimInt')) settings.rimIntensity = Number(params.get('rimInt'));

  return settings;
}

function saveSettings(settings: OverlaySettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage errors
  }
}

const settings = loadSettings();
const urlParams = new URLSearchParams(window.location.search);
const hideUI = urlParams.get('ui') === '0';

// DOM Elements
const canvas = document.getElementById('overlay-canvas') as HTMLCanvasElement;
const loadingBadge = document.getElementById('loading-badge') as HTMLDivElement;
const loadingText = document.getElementById('loading-text') as HTMLSpanElement;
const togglePanelBtn = document.getElementById('toggle-panel-btn') as HTMLButtonElement;
const closePanelBtn = document.getElementById('close-panel-btn') as HTMLButtonElement;
const controlPanel = document.getElementById('control-panel') as HTMLElement;
const resetCamBtn = document.getElementById('reset-cam-btn') as HTMLButtonElement;
const presetChips = document.querySelectorAll<HTMLButtonElement>('.chip[data-preset]');
const toggleGunsCheckbox = document.getElementById('toggle-guns') as HTMLInputElement;
const animGridEl = document.getElementById('anim-grid') as HTMLDivElement;
for (const anim of SUPPORTED_ANIMATIONS) {
  const btn = document.createElement('button');
  btn.className = 'anim-btn';
  btn.dataset.anim = anim;
  btn.textContent = anim;
  animGridEl.appendChild(btn);
}
const animTestButtons = document.querySelectorAll<HTMLButtonElement>('.anim-btn[data-anim]');
const apiUrlInput = document.getElementById('api-url-input') as HTMLInputElement;
const saveApiBtn = document.getElementById('save-api-btn') as HTMLButtonElement;
const queueStatusEl = document.getElementById('queue-status') as HTMLSpanElement;
const sseStatusEl = document.getElementById('sse-status') as HTMLSpanElement;
const micStatusEl = document.getElementById('mic-status') as HTMLSpanElement;
const toggleMicCheckbox = document.getElementById('toggle-mic') as HTMLInputElement;
const micThresholdInput = document.getElementById('mic-threshold') as HTMLInputElement;
const yapBubbleEl = document.getElementById('yap-bubble') as HTMLDivElement;
const fpsLimitSelect = document.getElementById('fps-limit') as HTMLSelectElement;
const rimColorInput = document.getElementById('rim-color') as HTMLInputElement;
const rimIntensityInput = document.getElementById('rim-intensity') as HTMLInputElement;
const copyUrlBtn = document.getElementById('copy-url-btn') as HTMLButtonElement;
const statusMsg = document.getElementById('status-msg') as HTMLSpanElement;

if (hideUI) {
  togglePanelBtn.classList.add('hidden-ui');
}

// Renderer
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

// Lighting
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

// Model & Animation State
let modelRoot: THREE.Object3D | null = null;
let modelBounds: { min: THREE.Vector3; max: THREE.Vector3; size: THREE.Vector3; center: THREE.Vector3 } | null = null;
let mixer: THREE.AnimationMixer | null = null;
let currentAction: THREE.AnimationAction | null = null;
const clipMap = new Map<string, THREE.AnimationClip>();
const gunNodes: THREE.Object3D[] = [];
const bones: { head: THREE.Object3D | null; neck: THREE.Object3D | null } = { head: null, neck: null };

const animationQueue: AnimationName[] = [];
let activeAnimation: AnimationName | null = null;
let isProcessingQueue = false;
let isSpeaking = false;
let currentRestingMode: 'idle' | 'default' | null = null;
let currentMicRms = 0;
let smoothedRms = 0;
let talkBlend = 0;

const TALK_TURN_RAD = (80 * Math.PI) / 180;
const YAP_PHRASES = ['yap', 'yap yap', 'yap yap yap'];
const headWorldPos = new THREE.Vector3();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setStatus(msg: string) {
  statusMsg.textContent = msg;
  setTimeout(() => {
    if (statusMsg.textContent === msg) statusMsg.textContent = '';
  }, 2200);
}

function updateQueueUI() {
  if (!activeAnimation && animationQueue.length === 0) {
    if (isSpeaking) {
      queueStatusEl.textContent = 'Talking (respawn_countdown_idle)';
    } else {
      queueStatusEl.textContent = 'Resting (ui_main_menu)';
    }
  } else {
    const queuedText = animationQueue.length > 0 ? ` · Queued: ${animationQueue.join(', ')}` : '';
    queueStatusEl.textContent = `Playing: ${activeAnimation ?? 'transition'}${queuedText}`;
  }

  animTestButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.anim === activeAnimation);
  });
}

function applyCameraPreset(presetName: 'bust' | 'waist' | 'full', clearCustom = true) {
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

function findClip(name: string): THREE.AnimationClip | undefined {
  return clipMap.get(name);
}

function playRestingAnimation(force = false) {
  if (!mixer) return;
  const targetMode: 'idle' | 'default' = isSpeaking ? 'idle' : 'default';
  if (!force && currentRestingMode === targetMode && currentAction) {
    return;
  }

  const clipName = targetMode === 'idle' ? IDLE_RETURN_CLIPS.idle : IDLE_RETURN_CLIPS.default;
  const clip = findClip(clipName);
  if (!clip) {
    console.warn(`Missing resting clip: ${clipName}`);
    return;
  }

  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopRepeat, Infinity);
  action.clampWhenFinished = false;

  const fade = targetMode === 'default' ? 0.35 : 0.25;
  if (currentAction && currentAction !== action) {
    currentAction.fadeOut(fade);
  }
  action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(fade).play();
  currentAction = action;
  currentRestingMode = targetMode;
}

function playClipOnceAndWait(clipName: string, fadeIn = 0.12): Promise<void> {
  return new Promise((resolve) => {
    if (!mixer) return resolve();
    const clip = findClip(clipName);
    if (!clip) {
      console.warn(`Missing clip: ${clipName}`);
      return resolve();
    }

    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;

    if (currentAction && currentAction !== action) {
      currentAction.fadeOut(fadeIn);
    }

    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      mixer?.removeEventListener('finished', onFinished);
      clearTimeout(safetyTimer);
      resolve();
    };

    const onFinished = (e: { action: THREE.AnimationAction }) => {
      if (e.action === action) finish();
    };

    mixer.addEventListener('finished', onFinished);
    const safetyMs = Math.max(150, Math.ceil(clip.duration * 1000) + 250);
    const safetyTimer = setTimeout(finish, safetyMs);

    action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(fadeIn).play();
    currentAction = action;
  });
}

async function runStep(step: AnimationStep): Promise<void> {
  if (!mixer) return;

  if (step.mode === 'once') {
    await playClipOnceAndWait(step.clip, 0.12);
    return;
  }

  if (step.mode === 'once_hold') {
    await playClipOnceAndWait(step.clip, 0.12);
    await sleep(step.durationMs ?? 3000);
    return;
  }

  if (step.mode === 'loop_duration') {
    const clip = findClip(step.clip);
    if (!clip) {
      console.warn(`Missing clip: ${step.clip}`);
      return;
    }
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.clampWhenFinished = false;
    if (currentAction && currentAction !== action) {
      currentAction.fadeOut(0.12);
    }
    action.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.12).play();
    currentAction = action;
    await sleep(step.durationMs ?? 3000);
  }
}

async function processQueue() {
  if (isProcessingQueue || !mixer) return;
  isProcessingQueue = true;

  try {
    while (animationQueue.length > 0) {
      const nextName = animationQueue.shift()!;
      activeAnimation = nextName;
      currentRestingMode = null;
      updateQueueUI();

      const steps = ANIMATION_SEQUENCES[nextName];
      for (const step of steps) {
        await runStep(step);
      }

      // Transition through bindpose after each sequence ends
      await playClipOnceAndWait(IDLE_RETURN_CLIPS.bindpose, 0.12);
    }

    activeAnimation = null;
    playRestingAnimation(true);
    updateQueueUI();
  } finally {
    isProcessingQueue = false;
  }
}

function enqueueAnimation(name: AnimationName) {
  animationQueue.push(name);
  updateQueueUI();
  if (mixer && !isProcessingQueue) {
    void processQueue();
  }
}

// Load Haze GLB from local client
const loader = new GLTFLoader();
loader.load(
  '/haze/haze.glb',
  (gltf) => {
    modelRoot = gltf.scene;
    scene.add(modelRoot);

    modelRoot.traverse((obj) => {
      if (obj.name === 'haze.haze_gun_l' || obj.name === 'haze.haze_gun_r') {
        gunNodes.push(obj);
      }
      if ((obj as THREE.Bone).isBone) {
        if (obj.name === 'head') bones.head = obj;
        else if (obj.name === 'neck_0') bones.neck = obj;
      }
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.material) {
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (mat.name === 'hazev2_headsmoke') {
            (mat as THREE.MeshStandardMaterial).alphaTest = 0.25;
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
    for (const clip of gltf.animations || []) {
      clipMap.set(clip.name, clip);
    }

    loadingBadge.classList.add('hidden');

    if (animationQueue.length > 0) {
      void processQueue();
    } else {
      playRestingAnimation(true);
      updateQueueUI();
    }
  },
  (xhr) => {
    if (xhr.total > 0) {
      const pct = Math.min(100, Math.round((xhr.loaded / xhr.total) * 100));
      loadingText.textContent = `Loading Haze... ${pct}%`;
    }
  },
  (err) => {
    console.error('Failed to load /haze/haze.glb:', err);
    loadingText.textContent = 'Failed to load /haze/haze.glb';
  }
);

// SSE subscription to remote server animation queue
let activeEventSource: EventSource | null = null;

function connectSSE() {
  if (activeEventSource) {
    activeEventSource.close();
  }
  sseStatusEl.textContent = 'Connecting...';
  sseStatusEl.classList.remove('online');

  const es = new EventSource(`${settings.apiUrl}/api/events`);
  activeEventSource = es;

  es.addEventListener('connected', () => {
    sseStatusEl.textContent = 'Connected';
    sseStatusEl.classList.add('online');
  });

  es.addEventListener('animate', (e: MessageEvent) => {
    try {
      const payload = JSON.parse(e.data) as { animation?: string };
      if (payload.animation && isValidAnimation(payload.animation)) {
        enqueueAnimation(payload.animation);
      }
    } catch {
      // Ignore malformed event
    }
  });

  es.onerror = () => {
    sseStatusEl.textContent = 'Reconnecting...';
    sseStatusEl.classList.remove('online');
  };
}

connectSSE();

// UI Bindings
function togglePanel(force?: boolean) {
  const show = force !== undefined ? force : controlPanel.classList.contains('hidden');
  controlPanel.classList.toggle('hidden', !show);
}

togglePanelBtn.addEventListener('click', () => togglePanel(true));
closePanelBtn.addEventListener('click', () => togglePanel(false));

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.key.toLowerCase() === 'h') {
    togglePanel();
  }
});

animTestButtons.forEach((btn) => {
  btn.addEventListener('click', async () => {
    const anim = btn.dataset.anim;
    if (!anim || !isValidAnimation(anim)) return;
    try {
      await fetch(`${settings.apiUrl}/api/animate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ animation: anim }),
      });
    } catch {
      enqueueAnimation(anim);
    }
  });
});

presetChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    const p = chip.dataset.preset;
    if (p === 'bust' || p === 'waist' || p === 'full') {
      applyCameraPreset(p, true);
    }
  });
});

apiUrlInput.value = settings.apiUrl;
saveApiBtn.addEventListener('click', () => {
  const nextUrl = apiUrlInput.value.trim().replace(/\/+$/, '');
  if (!nextUrl) return;
  settings.apiUrl = nextUrl;
  saveSettings(settings);
  connectSSE();
  setStatus('API URL saved!');
});

resetCamBtn.addEventListener('click', () => applyCameraPreset(settings.preset, true));

toggleGunsCheckbox.checked = settings.showGuns;
toggleGunsCheckbox.addEventListener('change', (e) => {
  settings.showGuns = (e.target as HTMLInputElement).checked;
  saveSettings(settings);
  updateGunsVisibility();
});

fpsLimitSelect.value = String(settings.fps);
fpsLimitSelect.addEventListener('change', (e) => {
  settings.fps = Number((e.target as HTMLSelectElement).value);
  saveSettings(settings);
});

rimColorInput.value = settings.rimColor;
rimColorInput.addEventListener('input', (e) => {
  settings.rimColor = (e.target as HTMLInputElement).value;
  rimLight.color.set(settings.rimColor);
  saveSettings(settings);
});

rimIntensityInput.value = String(settings.rimIntensity);
rimIntensityInput.addEventListener('input', (e) => {
  settings.rimIntensity = Number((e.target as HTMLInputElement).value);
  rimLight.intensity = settings.rimIntensity;
  saveSettings(settings);
});

copyUrlBtn.addEventListener('click', async () => {
  const url = new URL(window.location.href);
  url.searchParams.set('api', settings.apiUrl);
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

function animate(now: number) {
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

  const talkActive = Boolean(modelRoot && !activeAnimation && isSpeaking);
  const blendStep = 1 - Math.exp(-10 * dt);
  talkBlend = THREE.MathUtils.lerp(talkBlend, talkActive ? 1 : 0, blendStep);
  smoothedRms = THREE.MathUtils.lerp(smoothedRms, currentMicRms, 1 - Math.exp(-14 * dt));

  if (modelRoot) {
    // Rotate +80° around the vertical up axis (right-hand rule) when talking.
    const targetYaw = talkActive ? TALK_TURN_RAD : 0;
    modelRoot.rotation.y = THREE.MathUtils.lerp(modelRoot.rotation.y, targetYaw, blendStep);

    // Subtle breathing in resting states + upward tilt & voice-reactive nodding while talking.
    if (!activeAnimation) {
      const breath = Math.sin(elapsedTime * 1.9) * 0.012;
      const voiceEnergy = Math.min(1, smoothedRms / Math.max(settings.micThreshold * 3, 0.08));
      const nod = Math.sin(elapsedTime * 11) * (0.025 + voiceEnergy * 0.075);
      const sway = Math.sin(elapsedTime * 4.3) * (0.015 + voiceEnergy * 0.03);

      if (bones.head) {
        bones.head.rotation.x += breath + talkBlend * (-0.06 + nod);
        bones.head.rotation.z += talkBlend * sway;
      }
      if (bones.neck) {
        bones.neck.rotation.x += breath * 0.45 + talkBlend * (-0.03 + nod * 0.4);
      }
    }
  }

  controls.update();

  // Position and toggle the "yap yap yap" speech bubble next to Haze's head.
  if (talkActive && bones.head) {
    bones.head.getWorldPosition(headWorldPos);
    headWorldPos.project(camera);
    const x = Math.min(window.innerWidth - 110, Math.max(16, (headWorldPos.x * 0.5 + 0.5) * window.innerWidth + 18));
    const y = Math.min(window.innerHeight - 24, Math.max(48, (-headWorldPos.y * 0.5 + 0.5) * window.innerHeight - 12));
    yapBubbleEl.style.left = `${x.toFixed(1)}px`;
    yapBubbleEl.style.top = `${y.toFixed(1)}px`;
    const phraseIdx = Math.floor(elapsedTime * 2.2) % YAP_PHRASES.length;
    yapBubbleEl.textContent = YAP_PHRASES[phraseIdx];
    yapBubbleEl.classList.add('visible');
  } else {
    yapBubbleEl.classList.remove('visible');
  }

  renderer.render(scene, camera);
}

// Microphone voice-activity detection
const MIC_HANGOVER_MS = 650;
let micStream: MediaStream | null = null;
let micAudioCtx: AudioContext | null = null;
let micPollTimer: number | null = null;
let lastSpeechAt = 0;

function setSpeakingState(nextSpeaking: boolean) {
  if (isSpeaking === nextSpeaking) return;
  isSpeaking = nextSpeaking;
  micStatusEl.textContent = nextSpeaking ? 'Speaking' : 'Listening';
  micStatusEl.classList.toggle('online', nextSpeaking);

  if (!isProcessingQueue && !activeAnimation) {
    playRestingAnimation();
    updateQueueUI();
  }
}

function stopMicMonitor() {
  if (micPollTimer !== null) {
    window.clearInterval(micPollTimer);
    micPollTimer = null;
  }
  if (micStream) {
    for (const track of micStream.getTracks()) track.stop();
    micStream = null;
  }
  if (micAudioCtx) {
    void micAudioCtx.close();
    micAudioCtx = null;
  }
  micStatusEl.textContent = 'Off';
  micStatusEl.classList.remove('online');
  currentMicRms = 0;
  setSpeakingState(false);
}

async function startMicMonitor() {
  stopMicMonitor();
  if (!settings.micEnabled) return;

  if (!navigator.mediaDevices?.getUserMedia) {
    micStatusEl.textContent = 'Unavailable';
    return;
  }

  micStatusEl.textContent = 'Requesting...';
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
  } catch (err) {
    console.warn('Microphone access denied or unavailable:', err);
    micStatusEl.textContent = 'Denied';
    micStatusEl.classList.remove('online');
    return;
  }

  micAudioCtx = new AudioContext();
  const source = micAudioCtx.createMediaStreamSource(micStream);
  const analyser = micAudioCtx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);

  const samples = new Float32Array(analyser.fftSize);
  micStatusEl.textContent = 'Listening';

  micPollTimer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    let sumSq = 0;
    for (let i = 0; i < samples.length; i++) {
      sumSq += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSq / samples.length);
    currentMicRms = rms;
    const now = performance.now();

    if (rms >= settings.micThreshold) {
      lastSpeechAt = now;
      setSpeakingState(true);
    } else if (isSpeaking && now - lastSpeechAt >= MIC_HANGOVER_MS) {
      setSpeakingState(false);
    }
  }, 50);
}

toggleMicCheckbox.checked = settings.micEnabled;
toggleMicCheckbox.addEventListener('change', (e) => {
  settings.micEnabled = (e.target as HTMLInputElement).checked;
  saveSettings(settings);
  if (settings.micEnabled) {
    void startMicMonitor();
  } else {
    stopMicMonitor();
  }
});

micThresholdInput.value = String(settings.micThreshold);
micThresholdInput.addEventListener('input', (e) => {
  settings.micThreshold = Number((e.target as HTMLInputElement).value);
  saveSettings(settings);
});

if (settings.micEnabled) {
  void startMicMonitor();
}

requestAnimationFrame(animate);
