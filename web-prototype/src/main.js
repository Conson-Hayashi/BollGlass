import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ========== 配置 ==========
const FIELD_RADIUS = 10;
const CENTER_RADIUS = 3;
const MARBLE_RADIUS = 0.5;
const FRICTION = 1.5;
const REST_THRESHOLD = 0.1;
const MAX_SHOT_SPEED = 18;    // 最大发射速度（满力射程约 12）
const START_MARBLES = 10;     // 每方初始 gran 数
const POOL_PER_SIDE = 2;      // 每方贡献到奖池的 gran 数

const COLORS = {
  background: 0xd4b98a,
  field: 0xb08d57,
  rim: 0x8b6f3e,
  centerRing: 0xffca28,
  centerFill: 0x9c7a4a,
  aimLine: 0x5d4037,
};

const OWNER_COLORS = {
  player: [0x4fc3f7, 0x81d4fa, 0xffffff],
  robot: [0xef5350, 0xff8a65, 0xffd54f],
  prize: [0xffd54f, 0x69f0ae, 0xffffff],
};

const MARBLE_STYLES = ['catseye', 'swirl', 'opaque', 'pearl'];

// ========== Three.js 基础 ==========
const app = document.getElementById('app');
const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.background);
scene.fog = new THREE.Fog(COLORS.background, 20, 50);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
let cameraHeight = 18;
let cameraAngle = Math.PI / 3;   // 俯仰角
let cameraAzimuth = 0;           // 环绕角（左右转动）

function updateCamera() {
  const dist = cameraHeight / Math.tan(cameraAngle);
  camera.position.set(
    Math.sin(cameraAzimuth) * dist,
    cameraHeight,
    Math.cos(cameraAzimuth) * dist,
  );
  camera.lookAt(0, 0, 0);
}
updateCamera();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
app.appendChild(renderer.domElement);

const pmremGenerator = new THREE.PMREMGenerator(renderer);
scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;

// ========== 光照 ==========
scene.add(new THREE.AmbientLight(0xffffff, 0.5));
const dirLight = new THREE.DirectionalLight(0xffffff, 1.2);
dirLight.position.set(10, 20, 10);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(1024, 1024);
scene.add(dirLight);

// ========== 场地 ==========
const fieldGeo = new THREE.CylinderGeometry(FIELD_RADIUS, FIELD_RADIUS, 0.5, 64);
const field = new THREE.Mesh(fieldGeo, new THREE.MeshStandardMaterial({ color: COLORS.field, roughness: 0.8 }));
field.position.y = -0.25;
field.receiveShadow = true;
scene.add(field);

const rim = new THREE.Mesh(
  new THREE.TorusGeometry(FIELD_RADIUS, 0.08, 16, 64),
  new THREE.MeshBasicMaterial({ color: COLORS.rim }),
);
rim.rotation.x = Math.PI / 2;
rim.position.y = 0.02;
scene.add(rim);

const centerZone = new THREE.Mesh(
  new THREE.CylinderGeometry(CENTER_RADIUS, CENTER_RADIUS, 0.05, 48),
  new THREE.MeshStandardMaterial({
    color: COLORS.centerFill, emissive: COLORS.centerRing, emissiveIntensity: 0.3, roughness: 0.4,
  }),
);
centerZone.position.y = 0.03;
centerZone.receiveShadow = true;
scene.add(centerZone);

const centerRing = new THREE.Mesh(
  new THREE.TorusGeometry(CENTER_RADIUS, 0.06, 16, 48),
  new THREE.MeshBasicMaterial({ color: COLORS.centerRing }),
);
centerRing.rotation.x = Math.PI / 2;
centerRing.position.y = 0.06;
scene.add(centerRing);

// ========== 弹珠系统（多种款式） ==========
const marbleGeo = new THREE.SphereGeometry(MARBLE_RADIUS, 32, 32);
const vaneGeo = new THREE.TorusGeometry(MARBLE_RADIUS * 0.5, MARBLE_RADIUS * 0.14, 10, 28);

const marbles = new Map();            // id -> { owner, style, pos, vel, isStatic }
const marbleGroups = new Map();       // id -> THREE.Group
const marbleColorTargets = new Map(); // id -> [{ mat, index }]
let marbleSeq = 0;

class SpiralCurve extends THREE.Curve {
  getPoint(t, target = new THREE.Vector3()) {
    const angle = t * Math.PI * 4;
    const r = MARBLE_RADIUS * 0.55 * (1 - t * 0.4);
    return target.set(Math.cos(angle) * r, (t - 0.5) * MARBLE_RADIUS * 1.1, Math.sin(angle) * r);
  }
}
const spiralGeo = new THREE.TubeGeometry(new SpiralCurve(), 64, MARBLE_RADIUS * 0.1, 8, false);

function randomStyle() {
  return MARBLE_STYLES[Math.floor(Math.random() * MARBLE_STYLES.length)];
}

function createMarbleGroup(owner, style) {
  const group = new THREE.Group();
  const palette = OWNER_COLORS[owner];
  const colorTargets = [];

  if (style === 'opaque' || style === 'pearl') {
    const mat = new THREE.MeshPhysicalMaterial({
      color: palette[0],
      roughness: style === 'pearl' ? 0.15 : 0.25,
      metalness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
      iridescence: style === 'pearl' ? 1.0 : 0.0,
      iridescenceIOR: 1.3,
    });
    const sphere = new THREE.Mesh(marbleGeo, mat);
    sphere.castShadow = true;
    group.add(sphere);
    colorTargets.push({ mat, index: 0 });
  } else {
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff, metalness: 0, roughness: 0.05,
      transmission: 1.0, thickness: 0.5, ior: 1.5,
      clearcoat: 1.0, clearcoatRoughness: 0.1,
    });
    const shell = new THREE.Mesh(marbleGeo, shellMat);
    shell.castShadow = true;
    group.add(shell);

    if (style === 'catseye') {
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshStandardMaterial({ color: palette[i], roughness: 0.25, metalness: 0.1 });
        const vane = new THREE.Mesh(vaneGeo, mat);
        vane.rotation.set((Math.PI / 2) * (i % 2), (i * Math.PI) / 3, (i * Math.PI) / 4);
        group.add(vane);
        colorTargets.push({ mat, index: i });
      }
    } else if (style === 'swirl') {
      for (let i = 0; i < 2; i++) {
        const mat = new THREE.MeshStandardMaterial({ color: palette[i], roughness: 0.25 });
        const tube = new THREE.Mesh(spiralGeo, mat);
        tube.rotation.y = i * Math.PI;
        group.add(tube);
        colorTargets.push({ mat, index: i });
      }
    }
  }
  return { group, colorTargets };
}

function setMarbleOwnerVisual(id, owner) {
  const targets = marbleColorTargets.get(id);
  if (!targets) return;
  const palette = OWNER_COLORS[owner];
  for (const { mat, index } of targets) mat.color.setHex(palette[index % palette.length]);
}

function addMarble(owner, x, z, style = randomStyle()) {
  const id = `m-${marbleSeq++}`;
  const { group, colorTargets } = createMarbleGroup(owner, style);
  group.position.set(x, MARBLE_RADIUS, z);
  scene.add(group);
  marbleGroups.set(id, group);
  marbleColorTargets.set(id, colorTargets);
  marbles.set(id, {
    owner, style,
    pos: new THREE.Vector2(x, z),
    vel: new THREE.Vector2(0, 0),
    isStatic: true,
  });
  return id;
}

function removeMarble(id) {
  const group = marbleGroups.get(id);
  if (group) {
    scene.remove(group);
    group.traverse((obj) => { if (obj.material) obj.material.dispose(); });
    marbleGroups.delete(id);
  }
  marbleColorTargets.delete(id);
  marbles.delete(id);
}

// ========== 游戏状态 ==========
let playerMarbles = START_MARBLES; // 玩家 gran 池（可发射资源）
let robotMarbles = START_MARBLES;
let turn = 'player';
let phase = 'aim'; // 'aim' | 'rolling' | 'gameover'
let poolSnapshot = new Set(); // 回合开始时奖池（圈内）gran 快照
let playerWon = 0;
let robotWon = 0;

// 奖池判定：落入圆圈内即属奖池，**投影压线也算入圈**（容差为 gran 半径）
const inPool = (m) => m.pos.length() <= CENTER_RADIUS + MARBLE_RADIUS;
const outOfPool = (m) => m.pos.length() > CENTER_RADIUS + MARBLE_RADIUS;

function poolMarbles() {
  return Array.from(marbles.entries()).filter(([, m]) => inPool(m));
}

function initPool() {
  const total = POOL_PER_SIDE * 2;
  for (let i = 0; i < total; i++) {
    const angle = (i / total) * Math.PI * 2;
    const r = CENTER_RADIUS * 0.5;
    addMarble('prize', Math.cos(angle) * r, Math.sin(angle) * r);
  }
}
initPool();

function anyMoving() {
  for (const m of marbles.values()) if (!m.isStatic) return true;
  return false;
}

// 每轮开始清场：只收回**圆圈外**的 gran，圈内（含压线）gran 留在奖池
function clearField() {
  for (const [id, m] of Array.from(marbles.entries())) {
    if (outOfPool(m)) removeMarble(id);
  }
}

// ========== 物理 ==========
function stepPhysics(dt) {
  const list = Array.from(marbles.entries());

  for (const [, m] of list) {
    if (m.isStatic) continue;
    if (m.vel.length() < REST_THRESHOLD) {
      m.vel.set(0, 0);
      m.isStatic = true;
      continue;
    }
    m.vel.multiplyScalar(Math.max(0, 1 - FRICTION * dt));
    m.pos.addScaledVector(m.vel, dt);

    const dist = m.pos.length();
    const maxDist = FIELD_RADIUS - MARBLE_RADIUS;
    if (dist > maxDist) {
      const normal = m.pos.clone().normalize();
      m.pos.copy(normal).multiplyScalar(maxDist);
      const dot = m.vel.dot(normal);
      m.vel.addScaledVector(normal, -2 * dot).multiplyScalar(0.8);
    }
  }

  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [, a] = list[i];
      const [, b] = list[j];
      const delta = b.pos.clone().sub(a.pos);
      const dist = delta.length();
      const minDist = MARBLE_RADIUS * 2;
      if (dist >= minDist || dist < 1e-6) continue;
      const normal = delta.normalize();
      const overlap = minDist - dist;
      a.pos.addScaledVector(normal, -overlap / 2);
      b.pos.addScaledVector(normal, overlap / 2);
      const relVel = b.vel.clone().sub(a.vel);
      const velAlongNormal = relVel.dot(normal);
      if (velAlongNormal > 0) continue;
      a.vel.addScaledVector(normal, velAlongNormal);
      b.vel.addScaledVector(normal, -velAlongNormal);
      a.isStatic = false;
      b.isStatic = false;
    }
  }
}

// ========== 回合流程 ==========
function startTurn() {
  clearField();
  poolSnapshot = new Set(poolMarbles().map(([id]) => id)); // 回合开始奖池快照
  phase = 'aim';
  resetAimPosition();
  updateHUD();
  if (turn === 'robot') scheduleRobotShot();
}

function resolveTurn() {
  // 原奖池 gran 完全出圈 → 归击打方（收入 gran 池，移出场上）
  // 压线未出圈的 gran 留在奖池，不清场
  for (const id of poolSnapshot) {
    const m = marbles.get(id);
    if (!m) continue;
    if (outOfPool(m)) {
      if (turn === 'player') { playerMarbles++; playerWon++; }
      else { robotMarbles++; robotWon++; }
      removeMarble(id);
    }
  }

  if (checkGameOver()) return;
  turn = turn === 'player' ? 'robot' : 'player';
  startTurn();
}

function checkGameOver() {
  const poolCount = poolMarbles().length;
  if (poolCount > 0 && playerMarbles > 0 && robotMarbles > 0) return false;
  phase = 'gameover';
  let result;
  if (playerMarbles > robotMarbles) result = '玩家获胜！';
  else if (robotMarbles > playerMarbles) result = '机器人获胜！';
  else result = '平局！';
  showStatus(`${result}\n奖池剩余 ${poolCount}颗\n玩家 ${playerMarbles} 颗 · 机器人 ${robotMarbles} 颗`);
  updateHUD();
  return true;
}

function showStatus(text) {
  const el = document.getElementById('status');
  el.textContent = text;
  el.style.display = 'block';
  el.style.whiteSpace = 'pre-line';
}

function updateHUD() {
  document.getElementById('player-info').textContent = `gran ${playerMarbles} · 获得 ${playerWon}`;
  document.getElementById('robot-info').textContent = `gran ${robotMarbles} · 获得 ${robotWon}`;
  const turnText = document.getElementById('turn-text');
  if (phase === 'gameover') turnText.textContent = '游戏结束';
  else turnText.textContent = turn === 'player' ? '玩家回合' : '机器人回合';
}
updateHUD();

function syncMeshes() {
  for (const [id, m] of marbles) {
    const group = marbleGroups.get(id);
    if (group) group.position.set(m.pos.x, MARBLE_RADIUS, m.pos.y);
  }
}

// ========== 瞄准与 Preview gran ==========
// 屏幕坐标 → 场地坐标（射线投影到 y=0 平面）
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
function screenToField(clientX, clientY) {
  const ndc = new THREE.Vector2(
    (clientX / window.innerWidth) * 2 - 1,
    -(clientY / window.innerHeight) * 2 + 1,
  );
  raycaster.setFromCamera(ndc, camera);
  const point = new THREE.Vector3();
  raycaster.ray.intersectPlane(groundPlane, point);
  return new THREE.Vector2(point.x, point.z);
}

// 屏幕滑动增量 → 场地平面方向（基于当前相机视角，环绕后仍正确）
function screenDeltaToField(dx, dy) {
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  forward.y = 0;
  if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
  forward.normalize();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  // 屏幕 dx 沿 right，屏幕向上滑（dy<0）沿 forward
  const dir = new THREE.Vector3()
    .addScaledVector(right, dx)
    .addScaledVector(forward, -dy);
  if (dir.lengthSq() < 1e-6) return new THREE.Vector2(0, -1);
  return new THREE.Vector2(dir.x, dir.z).normalize();
}

const DEFAULT_AIM_POS = new THREE.Vector2(0, FIELD_RADIUS - 2);
let aimPos = DEFAULT_AIM_POS.clone();  // gran 放置位置（场地坐标）
let aimDir = new THREE.Vector2(0, -1); // 瞄准方向
let aimPower = 0;                      // 力度 0~1

let previewGroup = null;
function ensurePreview() {
  if (!previewGroup) {
    const { group } = createMarbleGroup('player', 'catseye');
    previewGroup = group;
    scene.add(previewGroup);
  }
  return previewGroup;
}

function canPlayerAct() {
  return phase === 'aim' && turn === 'player' && playerMarbles > 0;
}

function resetAimPosition() {
  aimPos.copy(DEFAULT_AIM_POS);
  aimDir.set(0, -1);
  aimPower = 0;
}

// 限制放置位置：场地内，且不能进入奖池区
function clampAimPosition(p) {
  const dist = p.length();
  const maxR = FIELD_RADIUS - MARBLE_RADIUS;
  const minR = CENTER_RADIUS + MARBLE_RADIUS + 0.2;
  const r = Math.min(Math.max(dist, minR), maxR);
  if (dist < 1e-6) return new THREE.Vector2(0, minR);
  return p.clone().normalize().multiplyScalar(r);
}

//Auxiliary line 从 preview gran 中心出发
const aimLineGeo = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 0.1, 0),
  new THREE.Vector3(0, 0.1, 1),
]);
const aimLineMat = new THREE.LineDashedMaterial({
  color: COLORS.aimLine, dashSize: 0.4, gapSize: 0.25, linewidth: 2,
});
const aimLine = new THREE.Line(aimLineGeo, aimLineMat);
scene.add(aimLine);

function updateAimVisuals() {
  const visible = canPlayerAct();
  const preview = ensurePreview();
  preview.visible = visible;
  if (visible) preview.position.set(aimPos.x, MARBLE_RADIUS, aimPos.y);

  const showLine = visible && aimPower > 0.02;
  aimLine.visible = showLine;
  if (showLine) {
    const length = 2 + aimPower * 6;
    const start = new THREE.Vector3(aimPos.x, 0.1, aimPos.y);
    const end = new THREE.Vector3(
      aimPos.x + aimDir.x * length, 0.1, aimPos.y + aimDir.y * length,
    );
    aimLine.geometry.setFromPoints([start, end]);
    aimLine.computeLineDistances();
  }
}

// ========== 发射 ==========
function shootCurrent(owner, from, dir, speed) {
  if (owner === 'player') playerMarbles--;
  else robotMarbles--;
  const id = addMarble(owner, from.x, from.y);
  const m = marbles.get(id);
  m.vel.copy(dir.clone().normalize().multiplyScalar(speed));
  m.isStatic = false;
  phase = 'rolling';
  updateHUD();
}

function playerShoot() {
  if (!canPlayerAct() || aimPower < 0.05) return;
  shootCurrent('player', aimPos, aimDir, aimPower * MAX_SHOT_SPEED);
  aimPower = 0;
}

// ========== 控制器 ==========
// 左侧拖动：移动 gran 放置位置
const zoneLeft = document.getElementById('zone-left');
let leftActive = false;

zoneLeft.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!canPlayerAct()) return;
  leftActive = true;
  aimPos.copy(clampAimPosition(screenToField(e.clientX, e.clientY)));
});
zoneLeft.addEventListener('pointermove', (e) => {
  e.preventDefault();
  if (!leftActive) return;
  aimPos.copy(clampAimPosition(screenToField(e.clientX, e.clientY)));
});
function endLeft() { leftActive = false; }
zoneLeft.addEventListener('pointerup', endLeft);
zoneLeft.addEventListener('pointercancel', endLeft);
zoneLeft.addEventListener('pointerleave', endLeft);

// 右侧圆形摇杆：偏移方向定瞄准方向，偏移距离定力度，松开即发射
const zoneRight = document.getElementById('zone-right');
const powerBar = document.getElementById('power-bar');
const powerFill = document.getElementById('power-fill');
const powerJoystick = document.getElementById('power-joystick');
const pjStick = powerJoystick.querySelector('.pj-stick');
const PJ_RADIUS = 55; // 摇杆最大偏移像素
let rightActive = false;
let rightCenter = { x: 0, y: 0 };

zoneRight.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!canPlayerAct()) return;
  rightActive = true;
  rightCenter = { x: e.clientX, y: e.clientY };
  powerJoystick.style.display = 'block';
  powerJoystick.style.left = `${e.clientX - 65}px`;
  powerJoystick.style.top = `${e.clientY - 65}px`;
  pjStick.style.transform = 'translate(-50%,-50%)';
  powerBar.style.display = 'block';
});
zoneRight.addEventListener('pointermove', (e) => {
  e.preventDefault();
  if (!rightActive) return;
  let dx = e.clientX - rightCenter.x;
  let dy = e.clientY - rightCenter.y;
  const dist = Math.hypot(dx, dy);
  if (dist > PJ_RADIUS) {
    dx = (dx / dist) * PJ_RADIUS;
    dy = (dy / dist) * PJ_RADIUS;
  }
  pjStick.style.transform =
    `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  aimPower = Math.min(1, Math.hypot(dx, dy) / PJ_RADIUS);
  powerFill.style.height = `${aimPower * 100}%`;
  if (Math.hypot(dx, dy) > 8) aimDir.copy(screenDeltaToField(dx, dy));
});
function endRight() {
  if (!rightActive) return;
  rightActive = false;
  powerJoystick.style.display = 'none';
  powerBar.style.display = 'none';
  playerShoot();
  aimPower = 0;
  powerFill.style.height = '0%';
}
zoneRight.addEventListener('pointerup', endRight);
zoneRight.addEventListener('pointercancel', () => {
  rightActive = false;
  powerJoystick.style.display = 'none';
  powerBar.style.display = 'none';
  aimPower = 0;
  powerFill.style.height = '0%';
});

// 视角按钮（四方向：上下俯仰 + 左右环绕）
document.getElementById('view-up').addEventListener('click', () => {
  cameraAngle = Math.min(Math.PI / 2.2, cameraAngle + 0.1);
  updateCamera();
});
document.getElementById('view-down').addEventListener('click', () => {
  cameraAngle = Math.max(0.3, cameraAngle - 0.1);
  updateCamera();
});
document.getElementById('view-left').addEventListener('click', () => {
  cameraAzimuth += 0.15;
  updateCamera();
});
document.getElementById('view-right').addEventListener('click', () => {
  cameraAzimuth -= 0.15;
  updateCamera();
});

// ========== 机器人 AI ==========
const ROBOT_SHOOT_POS = new THREE.Vector2(0, -FIELD_RADIUS + 2);
let robotTimer = null;
function scheduleRobotShot() {
  if (robotTimer) clearTimeout(robotTimer);
  robotTimer = setTimeout(robotShoot, 1500);
}

function robotShoot() {
  if (phase !== 'aim' || turn !== 'robot') return;
  if (robotMarbles <= 0) { turn = 'player'; startTurn(); return; }
  const targets = poolMarbles().map(([, m]) => m);
  let dir;
  if (targets.length > 0) {
    const target = targets[Math.floor(Math.random() * targets.length)];
    dir = target.pos.clone().sub(ROBOT_SHOOT_POS).normalize();
  } else {
    dir = new THREE.Vector2(0, 1);
  }
  dir.rotateAround(new THREE.Vector2(0, 0), (Math.random() - 0.5) * 0.25);
  shootCurrent('robot', ROBOT_SHOOT_POS, dir, 10 + Math.random() * 6);
}

// ========== 主循环 ==========
let lastTime = performance.now();
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min((now - lastTime) / 1000, 0.05);
  lastTime = now;
  stepPhysics(dt);
  if (phase === 'rolling' && !anyMoving()) resolveTurn();
  syncMeshes();
  updateAimVisuals();
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// 调试接口
window.__debug = () => ({
  phase, turn, playerMarbles, robotMarbles, poolSize: poolMarbles().length,
  aimPos: [+aimPos.x.toFixed(2), +aimPos.y.toFixed(2)],
  marbles: Array.from(marbles.entries()).map(([id, m]) => ({
    id, owner: m.owner, style: m.style, static: m.isStatic,
    pos: [+m.pos.x.toFixed(2), +m.pos.y.toFixed(2)],
  })),
});

console.log('BollGlass 已启动（清场回合制 · 可放置 gran · 多款弹珠）');
