import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as CANNON from 'cannon-es';

/* -----------------------------------------------------------
 * Pywebview API bridge
 * --------------------------------------------------------- */

function waitForPywebview() {
  return new Promise((resolve) => {
    if (window.pywebview && window.pywebview.api) return resolve(window.pywebview.api);
    window.addEventListener('pywebviewready', () => resolve(window.pywebview.api), { once: true });
  });
}

/* -----------------------------------------------------------
 * Sound (WebAudio, procedural — no external assets)
 * --------------------------------------------------------- */

class SoundKit {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastClack = 0;
  }
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }
  setMuted(m) { this.muted = !!m; }
  clack(intensity = 1) {
    if (this.muted) return;
    const ctx = this.ensure(); if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastClack < 0.03) return;
    this.lastClack = now;
    // Short noise burst, band-pass, quick decay — sounds like wood/ivory clack.
    const len = 0.14;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * len), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1);
    const src = ctx.createBufferSource(); src.buffer = buffer;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = 1600 + Math.random() * 1800;
    bp.Q.value = 6;
    const g = ctx.createGain();
    const vol = Math.min(0.7, 0.15 + intensity * 0.22);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + len);
    src.connect(bp).connect(g).connect(ctx.destination);
    src.start(now); src.stop(now + len);
  }
  thud() {
    if (this.muted) return;
    const ctx = this.ensure(); if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(90, now);
    osc.frequency.exponentialRampToValueAtTime(40, now + 0.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.6, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g).connect(ctx.destination);
    osc.start(now); osc.stop(now + 0.3);
  }
  tone(freqs, dur = 0.4, volume = 0.22, type = 'triangle') {
    if (this.muted) return;
    const ctx = this.ensure(); if (!ctx) return;
    const now = ctx.currentTime;
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator(); osc.type = type;
      osc.frequency.setValueAtTime(f, now + i * 0.08);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + i * 0.08);
      g.gain.exponentialRampToValueAtTime(volume, now + i * 0.08 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + dur);
      osc.connect(g).connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + dur + 0.02);
    });
  }
  chime() { this.tone([660, 990], 0.35, 0.18, 'triangle'); }
  bank() { this.tone([523.25, 659.25, 783.99], 0.55, 0.2, 'triangle'); }
  bust() { this.tone([220, 180, 140], 0.6, 0.22, 'sawtooth'); }
  hot() { this.tone([880, 1175, 1568], 0.45, 0.18, 'triangle'); }
  win() { this.tone([523.25, 659.25, 783.99, 1046.5], 0.9, 0.23, 'triangle'); }
}

const sound = new SoundKit();

/* -----------------------------------------------------------
 * Dice appearance — rounded, white, with black pips
 * --------------------------------------------------------- */

// Material order used by BoxGeometry and RoundedBoxGeometry groups:
// [+x, -x, +y, -y, +z, -z]
const FACE_VALUES = [3, 4, 1, 6, 2, 5];
const FACE_NORMAL_FOR_VALUE = {
  1: new THREE.Vector3(0, 1, 0),
  6: new THREE.Vector3(0, -1, 0),
  3: new THREE.Vector3(1, 0, 0),
  4: new THREE.Vector3(-1, 0, 0),
  2: new THREE.Vector3(0, 0, 1),
  5: new THREE.Vector3(0, 0, -1),
};

const PIP_LAYOUT = {
  1: [[0.5, 0.5]],
  2: [[0.27, 0.27], [0.73, 0.73]],
  3: [[0.27, 0.27], [0.5, 0.5], [0.73, 0.73]],
  4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]],
  5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]],
  6: [[0.27, 0.22], [0.73, 0.22], [0.27, 0.5], [0.73, 0.5], [0.27, 0.78], [0.73, 0.78]],
};

function makePipTexture(value) {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');

  // Ivory-white face with subtle radial shading
  const grad = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.7);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#ece7d8');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Inset border for depth
  ctx.strokeStyle = 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, size - 10, size - 10);

  // Pips — black, slightly shadowed
  const r = size * 0.085;
  for (const [x, y] of PIP_LAYOUT[value]) {
    const cx = x * size;
    const cy = y * size;
    ctx.fillStyle = 'rgba(0,0,0,0.15)';
    ctx.beginPath(); ctx.arc(cx + 1, cy + 2, r, 0, Math.PI * 2); ctx.fill();
    const pg = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
    pg.addColorStop(0, '#3a3a3a');
    pg.addColorStop(1, '#050505');
    ctx.fillStyle = pg;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeDieMaterials() {
  return FACE_VALUES.map((v) => new THREE.MeshPhysicalMaterial({
    map: makePipTexture(v),
    roughness: 0.42,
    metalness: 0.0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.6,
    envMapIntensity: 0.9,
  }));
}

function makeDieMesh(size = 0.6) {
  const geo = new RoundedBoxGeometry(size, size, size, 5, size * 0.12);
  const mats = makeDieMaterials();
  const mesh = new THREE.Mesh(geo, mats);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* -----------------------------------------------------------
 * Face-up helpers
 * --------------------------------------------------------- */

function topFaceValue(quaternion) {
  let bestVal = 1;
  let bestY = -Infinity;
  for (const [val, normal] of Object.entries(FACE_NORMAL_FOR_VALUE)) {
    const n = normal.clone().applyQuaternion(quaternion);
    if (n.y > bestY) { bestY = n.y; bestVal = parseInt(val, 10); }
  }
  return bestVal;
}

function targetQuatForValue(value, currentQuat) {
  const faceLocal = FACE_NORMAL_FOR_VALUE[value];
  const up = new THREE.Vector3(0, 1, 0);
  const qFace = new THREE.Quaternion().setFromUnitVectors(faceLocal, up);
  const yaw = new THREE.Euler().setFromQuaternion(currentQuat, 'YXZ').y;
  const qYaw = new THREE.Quaternion().setFromAxisAngle(up, yaw);
  return qYaw.multiply(qFace);
}

/* -----------------------------------------------------------
 * Scene / renderer / physics world
 * --------------------------------------------------------- */

const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x12141d);
scene.fog = new THREE.Fog(0x12141d, 9, 22);

const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 60);
camera.position.set(0, 5.2, 6.2);
camera.lookAt(0, 0, 0);

const hemi = new THREE.HemisphereLight(0xffffff, 0x202434, 0.55);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff2d9, 1.1);
key.position.set(4, 8, 5);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -6;
key.shadow.camera.right = 6;
key.shadow.camera.top = 6;
key.shadow.camera.bottom = -6;
key.shadow.camera.near = 1;
key.shadow.camera.far = 20;
scene.add(key);
const rim = new THREE.DirectionalLight(0x6ea7ff, 0.4);
rim.position.set(-4, 4, -3);
scene.add(rim);

// Table (felt)
const TABLE_SIZE = 8.4;
const TABLE_THICKNESS = 0.4;
const tableTop = new THREE.Mesh(
  new THREE.BoxGeometry(TABLE_SIZE, TABLE_THICKNESS, TABLE_SIZE),
  new THREE.MeshStandardMaterial({ color: 0x1f3a2a, roughness: 0.95, metalness: 0.0 })
);
tableTop.position.y = -TABLE_THICKNESS / 2;
tableTop.receiveShadow = true;
scene.add(tableTop);

// Rail (visible, also collides)
function makeRail(w, h, d, x, z) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color: 0x3b2a1a, roughness: 0.5 })
  );
  m.position.set(x, h / 2, z);
  m.receiveShadow = true;
  m.castShadow = true;
  scene.add(m);
  return m;
}
const RAIL_HEIGHT = 0.55;
const RAIL_THICK = 0.3;
makeRail(TABLE_SIZE, RAIL_HEIGHT, RAIL_THICK, 0, TABLE_SIZE / 2);
makeRail(TABLE_SIZE, RAIL_HEIGHT, RAIL_THICK, 0, -TABLE_SIZE / 2);
makeRail(RAIL_THICK, RAIL_HEIGHT, TABLE_SIZE, TABLE_SIZE / 2, 0);
makeRail(RAIL_THICK, RAIL_HEIGHT, TABLE_SIZE, -TABLE_SIZE / 2, 0);

// Cannon-es world
const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -22, 0) });
world.broadphase = new CANNON.SAPBroadphase(world);
world.allowSleep = true;
world.defaultContactMaterial.restitution = 0.35;
world.defaultContactMaterial.friction = 0.25;

const diceMat = new CANNON.Material('dice');
const tableMat = new CANNON.Material('table');
world.addContactMaterial(new CANNON.ContactMaterial(diceMat, diceMat, { restitution: 0.25, friction: 0.1 }));
world.addContactMaterial(new CANNON.ContactMaterial(diceMat, tableMat, { restitution: 0.35, friction: 0.35 }));

// Physics floor + walls
function addFloorBody() {
  const body = new CANNON.Body({ mass: 0, material: tableMat, shape: new CANNON.Plane() });
  body.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  world.addBody(body);
}
addFloorBody();

function addWall(size, pos, rotY = 0) {
  const body = new CANNON.Body({
    mass: 0,
    material: tableMat,
    shape: new CANNON.Box(new CANNON.Vec3(size.x / 2, size.y / 2, size.z / 2)),
  });
  body.position.set(pos.x, pos.y, pos.z);
  body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), rotY);
  world.addBody(body);
}
const wallThick = RAIL_THICK;
const wallHeight = 2;
const half = TABLE_SIZE / 2 + wallThick / 2;
addWall({ x: TABLE_SIZE + 2, y: wallHeight, z: wallThick }, { x: 0, y: wallHeight / 2, z: half });
addWall({ x: TABLE_SIZE + 2, y: wallHeight, z: wallThick }, { x: 0, y: wallHeight / 2, z: -half });
addWall({ x: wallThick, y: wallHeight, z: TABLE_SIZE + 2 }, { x: half, y: wallHeight / 2, z: 0 });
addWall({ x: wallThick, y: wallHeight, z: TABLE_SIZE + 2 }, { x: -half, y: wallHeight / 2, z: 0 });

/* -----------------------------------------------------------
 * Dice objects (mesh + body pairing)
 * --------------------------------------------------------- */

const DIE_SIZE = 0.62;

class Die {
  constructor() {
    this.mesh = makeDieMesh(DIE_SIZE);
    const half = DIE_SIZE / 2;
    this.body = new CANNON.Body({
      mass: 0.35,
      shape: new CANNON.Box(new CANNON.Vec3(half, half, half)),
      material: diceMat,
      allowSleep: true,
      linearDamping: 0.1,
      angularDamping: 0.1,
    });
    this.body.sleepSpeedLimit = 0.12;
    this.body.sleepTimeLimit = 0.4;
    this.selected = false;
    this.kept = false;
    this.value = 1;
    this.baseEmissive = new THREE.Color(0x000000);

    this.body.addEventListener('collide', (e) => {
      if (!this.inWorld) return;
      const v = e.contact.getImpactVelocityAlongNormal();
      if (v > 0.8) sound.clack(Math.min(3, v / 2.5));
    });
  }
  addToWorld() {
    if (!this.inWorld) {
      scene.add(this.mesh);
      world.addBody(this.body);
      this.inWorld = true;
    }
  }
  removeFromWorld() {
    if (this.inWorld) {
      scene.remove(this.mesh);
      world.removeBody(this.body);
      this.inWorld = false;
    }
  }
  syncMeshFromBody() {
    this.mesh.position.copy(this.body.position);
    this.mesh.quaternion.copy(this.body.quaternion);
  }
  setSelected(on) {
    this.selected = !!on;
    const em = on ? new THREE.Color(0x3a7cff) : this.baseEmissive;
    this.mesh.material.forEach((m) => {
      m.emissive = em.clone();
      m.emissiveIntensity = on ? 0.55 : 0.0;
      m.needsUpdate = false;
    });
  }
  markInvalidFlash() {
    const flash = new THREE.Color(0xff5544);
    this.mesh.material.forEach((m) => { m.emissive = flash.clone(); m.emissiveIntensity = 0.7; });
    setTimeout(() => this.setSelected(this.selected), 220);
  }
}

const dicePool = [];
for (let i = 0; i < 6; i++) dicePool.push(new Die());

// Where each die sits when kept this turn (top rail shelf)
function keptSlot(index) {
  const spacing = DIE_SIZE * 1.15;
  const total = (6 - 1) * spacing;
  return new THREE.Vector3(
    -total / 2 + index * spacing,
    DIE_SIZE / 2,
    -TABLE_SIZE / 2 + DIE_SIZE,
  );
}

/* -----------------------------------------------------------
 * Resize + render loop
 * --------------------------------------------------------- */

function resize() {
  const stage = document.getElementById('stage');
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const fixedStep = 1 / 60;
let lastTime = performance.now();

const tweens = [];
function addTween(t) { tweens.push(t); }
function runTweens(now) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const t = tweens[i];
    const u = Math.min(1, (now - t.start) / t.duration);
    const eased = t.ease ? t.ease(u) : u;
    t.update(eased);
    if (u >= 1) {
      if (t.onDone) t.onDone();
      tweens.splice(i, 1);
    }
  }
}
const easeOutCubic = (u) => 1 - Math.pow(1 - u, 3);

function animate() {
  const now = performance.now();
  const dt = Math.min(1 / 30, (now - lastTime) / 1000);
  lastTime = now;
  world.step(fixedStep, dt, 3);
  for (const d of dicePool) if (d.inWorld && !d.kinematic) d.syncMeshFromBody();
  runTweens(now);
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);

/* -----------------------------------------------------------
 * Rolling + settling
 * --------------------------------------------------------- */

function prepareDiceForRoll(values) {
  for (const d of dicePool) {
    if (d.inWorld && !d.kept) d.removeFromWorld();
  }
  const available = dicePool.filter((d) => !d.inWorld);
  const dice = [];
  for (let i = 0; i < values.length; i++) {
    const d = available[i];
    if (!d) break;
    d.kinematic = false;
    d.body.type = CANNON.Body.DYNAMIC;
    d.kept = false;
    d.value = values[i];
    d.setSelected(false);
    d.addToWorld();
    // Launch position: above table, random spread
    const launchX = (Math.random() - 0.5) * 2.4;
    const launchZ = -1.8 + (Math.random() - 0.5) * 0.8;
    const launchY = 3.3 + Math.random() * 0.8;
    d.body.wakeUp();
    d.body.position.set(launchX, launchY, launchZ);
    d.body.velocity.set(
      (Math.random() - 0.5) * 4.5,
      -2 - Math.random() * 2,
      2.6 + Math.random() * 2.8,
    );
    d.body.angularVelocity.set(
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14,
      (Math.random() - 0.5) * 14,
    );
    const randQ = new THREE.Quaternion(
      Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5,
    ).normalize();
    d.body.quaternion.set(randQ.x, randQ.y, randQ.z, randQ.w);
    dice.push(d);
  }
  return dice;
}

function diceAllSettled(dice) {
  for (const d of dice) {
    if (d.body.sleepState !== CANNON.Body.SLEEPING) {
      if (d.body.velocity.length() > 0.15 || d.body.angularVelocity.length() > 0.25) return false;
    }
  }
  return true;
}

function waitForSettle(dice, timeoutMs = 2800) {
  return new Promise((resolve) => {
    const t0 = performance.now();
    let stableSince = 0;
    function poll() {
      const now = performance.now();
      if (diceAllSettled(dice)) {
        if (!stableSince) stableSince = now;
        if (now - stableSince > 220) return resolve();
      } else {
        stableSince = 0;
      }
      if (now - t0 > timeoutMs) return resolve();
      requestAnimationFrame(poll);
    }
    poll();
  });
}

function slerpDieToValue(die, targetValue) {
  return new Promise((resolve) => {
    die.kinematic = true;
    die.body.type = CANNON.Body.KINEMATIC;
    die.body.velocity.set(0, 0, 0);
    die.body.angularVelocity.set(0, 0, 0);

    const startQ = die.mesh.quaternion.clone();
    const endQ = targetQuatForValue(targetValue, startQ);
    const startP = die.mesh.position.clone();
    const endP = new THREE.Vector3(startP.x, DIE_SIZE / 2, Math.max(-TABLE_SIZE / 2 + DIE_SIZE * 0.8, Math.min(TABLE_SIZE / 2 - DIE_SIZE * 0.8, startP.z)));

    addTween({
      start: performance.now(),
      duration: 260,
      ease: easeOutCubic,
      update: (u) => {
        die.mesh.quaternion.copy(startQ).slerp(endQ, u);
        die.mesh.position.lerpVectors(startP, endP, u);
        die.body.position.copy(die.mesh.position);
        die.body.quaternion.copy(die.mesh.quaternion);
      },
      onDone: () => resolve(),
    });
  });
}

async function rollDiceAnimation(values) {
  const dice = prepareDiceForRoll(values);
  sound.thud();
  await waitForSettle(dice);
  await Promise.all(dice.map((d) => slerpDieToValue(d, d.value)));
  return dice;
}

/* -----------------------------------------------------------
 * Kept-dice choreography
 * --------------------------------------------------------- */

function countKept() { return dicePool.filter((d) => d.kept).length; }

function moveDieToKeptSlot(die, slotIndex) {
  return new Promise((resolve) => {
    die.kinematic = true;
    die.body.type = CANNON.Body.KINEMATIC;
    die.body.velocity.set(0, 0, 0);
    die.body.angularVelocity.set(0, 0, 0);

    const startP = die.mesh.position.clone();
    const startQ = die.mesh.quaternion.clone();
    const target = keptSlot(slotIndex);
    const endQ = targetQuatForValue(die.value, startQ);

    addTween({
      start: performance.now(),
      duration: 380,
      ease: easeOutCubic,
      update: (u) => {
        die.mesh.position.lerpVectors(startP, target, u);
        die.mesh.quaternion.copy(startQ).slerp(endQ, u);
        die.body.position.copy(die.mesh.position);
        die.body.quaternion.copy(die.mesh.quaternion);
      },
      onDone: () => {
        die.kept = true;
        die.setSelected(false);
        resolve();
      },
    });
  });
}

async function keepSelectedAnimation(indicesIntoDice) {
  const active = dicePool.filter((d) => d.inWorld && !d.kept);
  const startSlot = countKept();
  const toKeep = indicesIntoDice.map((i) => active[i]).filter(Boolean);
  await Promise.all(toKeep.map((d, i) => moveDieToKeptSlot(d, startSlot + i)));
  sound.chime();
}

async function clearTurnDice() {
  const toRemove = dicePool.filter((d) => d.inWorld);
  if (toRemove.length === 0) return;
  // Freeze each die so the tween owns mesh position without the physics loop overwriting it.
  for (const d of toRemove) {
    d.kinematic = true;
    d.body.type = CANNON.Body.KINEMATIC;
    d.body.velocity.set(0, 0, 0);
    d.body.angularVelocity.set(0, 0, 0);
  }
  await new Promise((resolve) => {
    const start = performance.now();
    const dur = 260;
    const startYs = toRemove.map((d) => d.mesh.position.y);
    addTween({
      start,
      duration: dur,
      update: (u) => {
        for (let i = 0; i < toRemove.length; i++) {
          const d = toRemove[i];
          d.mesh.position.y = startYs[i] - u * 1.6;
          d.body.position.y = d.mesh.position.y;
          d.mesh.material.forEach((m) => { m.opacity = 1 - u; m.transparent = true; });
        }
      },
      onDone: () => {
        for (const d of toRemove) {
          d.removeFromWorld();
          d.mesh.material.forEach((m) => { m.opacity = 1; m.transparent = false; });
          d.kept = false;
          d.setSelected(false);
        }
        resolve();
      },
    });
  });
}

/* -----------------------------------------------------------
 * Raycasting — click dice to select
 * --------------------------------------------------------- */

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function pointerNDC(ev) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
}

canvas.addEventListener('click', (ev) => {
  if (!allowSelection) return;
  sound.ensure();
  pointerNDC(ev);
  raycaster.setFromCamera(pointer, camera);
  const selectable = dicePool.filter((d) => d.inWorld && !d.kept).map((d) => d.mesh);
  const hits = raycaster.intersectObjects(selectable, false);
  if (!hits.length) return;
  const hit = hits[0].object;
  const die = dicePool.find((d) => d.mesh === hit);
  if (!die) return;
  die.setSelected(!die.selected);
  updateActionBar();
});

/* -----------------------------------------------------------
 * UI / state machine
 * --------------------------------------------------------- */

const ui = {
  playersList: document.getElementById('players-list'),
  currentPlayer: document.getElementById('current-player'),
  turnTotal: document.getElementById('turn-total'),
  diceLeft: document.getElementById('dice-left'),
  targetScore: document.getElementById('target-score'),
  banner: document.getElementById('status-banner'),
  bar: document.getElementById('action-bar'),
  btnRoll: document.getElementById('btn-roll'),
  btnKeep: document.getElementById('btn-keep'),
  btnBank: document.getElementById('btn-bank'),
  selInfo: document.getElementById('selection-info'),
  intro: document.getElementById('intro'),
  introOpponents: document.getElementById('intro-opponents'),
  introStart: document.getElementById('intro-start'),
  winner: document.getElementById('winner'),
  winnerTitle: document.getElementById('winner-title'),
  winnerDetail: document.getElementById('winner-detail'),
  winnerRestart: document.getElementById('winner-restart'),
  btnNew: document.getElementById('btn-new-game'),
  mute: document.getElementById('mute'),
};

let api = null;
let state = null;
let allowSelection = false;

function setBanner(message, kind = 'info') {
  ui.banner.className = `banner ${kind}`;
  ui.banner.textContent = message;
  ui.banner.classList.remove('hidden');
}
function hideBanner() { ui.banner.classList.add('hidden'); }

function showBar(show) {
  ui.bar.classList.toggle('hidden', !show);
}

function renderSidebar() {
  ui.targetScore.textContent = state.target_score;
  ui.turnTotal.textContent = state.turn_total;
  ui.diceLeft.textContent = state.num_to_roll;
  const current = state.players[state.current];
  ui.currentPlayer.textContent = current ? current.name : '—';
  ui.playersList.innerHTML = '';
  state.players.forEach((p, i) => {
    const li = document.createElement('li');
    if (i === state.current && state.winner === null) li.classList.add('active');
    li.innerHTML = `<span class="name">${p.name}${p.is_human ? '<span class="badge">you</span>' : '<span class="badge">ai</span>'}</span><span class="score">${p.score}</span>`;
    ui.playersList.appendChild(li);
  });
}

function updateActionBar() {
  const activeDice = dicePool.filter((d) => d.inWorld && !d.kept);
  const selected = activeDice.filter((d) => d.selected);
  ui.btnKeep.textContent = `Keep selected (${selected.length})`;
  ui.btnKeep.disabled = selected.length === 0 || !allowSelection;
  ui.btnRoll.disabled = activeDice.length !== 0 || state.winner !== null;
  ui.btnBank.disabled = state.turn_total === 0 || activeDice.length !== 0 || !allowSelection;
  if (selected.length) {
    const indices = selected.map((s) => activeDice.indexOf(s));
    api.validate_keep(indices).then((res) => {
      if (!res) return;
      ui.selInfo.textContent = res.valid
        ? `+${res.points} points`
        : 'Not a valid scoring combo';
      ui.selInfo.style.color = res.valid ? '#6fcf97' : '#eb5757';
    });
  } else {
    ui.selInfo.textContent = activeDice.length > 0 ? 'Click dice to select them' : '';
    ui.selInfo.style.color = '';
  }
}

async function refreshState() {
  state = await api.snapshot();
  renderSidebar();
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/* ----- Turn orchestration ----- */

async function startTurn() {
  await refreshState();
  if (state.winner !== null) return showWinner();
  const player = state.players[state.current];
  hideBanner();
  if (!player.is_human) {
    showBar(false);
    setBanner(`${player.name} is rolling…`, 'info');
    await aiTurn();
  } else {
    allowSelection = true;
    showBar(true);
    setBanner(`${player.name} — click Roll to begin your turn.`, 'info');
    updateActionBar();
  }
}

async function humanRoll() {
  allowSelection = false;
  showBar(true);
  ui.btnRoll.disabled = true; ui.btnKeep.disabled = true; ui.btnBank.disabled = true;
  setBanner('Rolling…', 'info');
  const res = await api.roll();
  await refreshState();
  await rollDiceAnimation(res.dice);
  if (res.bust) {
    sound.bust();
    setBanner('Bust! No scoring dice — you lose this turn\'s points.', 'bad');
    await sleep(1600);
    await api.bust();
    await clearTurnDice();
    await refreshState();
    startTurn();
    return;
  }
  allowSelection = true;
  setBanner('Click dice to keep, then press "Keep selected".', 'info');
  updateActionBar();
}

async function humanKeep() {
  allowSelection = false;
  const activeDice = dicePool.filter((d) => d.inWorld && !d.kept);
  const selected = activeDice.filter((d) => d.selected);
  const indices = selected.map((s) => activeDice.indexOf(s));
  const res = await api.commit_keep(indices);
  if (!res || !res.ok) {
    sound.bust();
    selected.forEach((d) => d.markInvalidFlash());
    setBanner('Those dice do not form a valid scoring combo.', 'bad');
    allowSelection = true;
    updateActionBar();
    return;
  }
  await keepSelectedAnimation(indices);
  await refreshState();
  if (res.hot_dice) {
    sound.hot();
    setBanner(`Hot dice! +${res.points} (turn total ${res.turn_total}). Rolling all 6 again…`, 'hot');
    await sleep(900);
    await clearTurnDice();
    // Hot dice means num_to_roll is 6 (set by API). Auto-continue with Roll.
    await autoRollHuman();
    return;
  }
  setBanner(`Kept +${res.points}. Turn total: ${res.turn_total}. Bank or Roll again?`, 'good');
  allowSelection = true;
  updateActionBar();
  ui.btnRoll.disabled = false;
  ui.btnBank.disabled = false;
}

async function autoRollHuman() {
  // Called after hot dice — roll remaining automatically.
  await sleep(120);
  await humanRoll();
}

async function humanBank() {
  allowSelection = false;
  const res = await api.bank();
  if (!res || !res.ok) return;
  sound.bank();
  setBanner(`Banked ${res.banked}. Total score: ${res.score}.`, 'good');
  await sleep(1100);
  await clearTurnDice();
  if (res.winner !== null && res.winner !== undefined) {
    await refreshState();
    return showWinner();
  }
  await refreshState();
  startTurn();
}

/* ----- AI turn ----- */

async function aiTurn() {
  while (true) {
    const rollRes = await api.roll();
    await refreshState();
    renderSidebar();
    await rollDiceAnimation(rollRes.dice);
    if (rollRes.bust) {
      sound.bust();
      setBanner(`${state.players[state.current].name} busts!`, 'bad');
      await sleep(1400);
      await api.bust();
      await clearTurnDice();
      await refreshState();
      return startTurn();
    }
    const aiName = state.players[state.current].name;
    const decision = await api.ai_decide_keep();
    const active = dicePool.filter((d) => d.inWorld && !d.kept);
    decision.keep.forEach((i) => active[i] && active[i].setSelected(true));
    setBanner(`${aiName} keeps ${decision.keep.length} dice (+${decision.points}).`, 'info');
    await sleep(650);
    const commit = await api.commit_keep(decision.keep);
    await keepSelectedAnimation(decision.keep);
    await refreshState();
    if (decision.action === 'bank') {
      const bankRes = await api.bank();
      sound.bank();
      setBanner(`${aiName} banks ${bankRes.banked}.`, 'good');
      await sleep(1200);
      await clearTurnDice();
      if (bankRes.winner !== null && bankRes.winner !== undefined) {
        await refreshState();
        return showWinner();
      }
      await refreshState();
      return startTurn();
    }
    if (commit.hot_dice) {
      sound.hot();
      setBanner(`${aiName} scored with all dice — rolling again!`, 'hot');
      await sleep(900);
      await clearTurnDice();
    } else {
      setBanner(`${aiName} rolls again with ${commit.num_to_roll} dice…`, 'info');
      await sleep(700);
    }
    await refreshState();
  }
}

/* ----- Winner ----- */

async function showWinner() {
  showBar(false);
  hideBanner();
  const w = state.players[state.winner];
  if (w) {
    ui.winnerTitle.textContent = `${w.name} wins!`;
    ui.winnerDetail.textContent = `Final score: ${w.score} points.`;
    sound.win();
  }
  ui.winner.classList.remove('hidden');
}

/* ----- Buttons ----- */

ui.btnRoll.addEventListener('click', () => { sound.ensure(); humanRoll(); });
ui.btnKeep.addEventListener('click', () => { sound.ensure(); humanKeep(); });
ui.btnBank.addEventListener('click', () => { sound.ensure(); humanBank(); });
ui.btnNew.addEventListener('click', async () => {
  sound.ensure();
  await clearTurnDice();
  ui.intro.classList.remove('hidden');
});
ui.introStart.addEventListener('click', async () => {
  sound.ensure();
  const opp = Math.max(0, Math.min(5, parseInt(ui.introOpponents.value, 10) || 1));
  await api.new_game(opp);
  await refreshState();
  ui.intro.classList.add('hidden');
  ui.winner.classList.add('hidden');
  await clearTurnDice();
  startTurn();
});
ui.winnerRestart.addEventListener('click', async () => {
  sound.ensure();
  ui.winner.classList.add('hidden');
  ui.intro.classList.remove('hidden');
});
ui.mute.addEventListener('change', () => sound.setMuted(ui.mute.checked));

/* -----------------------------------------------------------
 * Bootstrap
 * --------------------------------------------------------- */

(async function boot() {
  api = await waitForPywebview();
  state = await api.snapshot();
  renderSidebar();
  // Title screen — actual game starts when the user clicks "Start game".
})();
