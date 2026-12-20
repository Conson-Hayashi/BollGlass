import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ========== 配置 ==========
const FIELD_RADIUS = 10;      // 场地半径
const CENTER_RADIUS = 3;      // 中心奖池区半径
const MARBLE_RADIUS = 0.5;    // 弹珠半径
const FRICTION = 1.5;         // 摩擦系数
const REST_THRESHOLD = 0.1;   // 静止速度阈值
const MAX_SHOT_SPEED = 15;    // 最大发射速度

const START_INVENTORY = 10;   // 每方初始弹珠数
const POOL_PER_SIDE = 2;      // 每方贡献到奖池的弹珠数

const COLORS = {
  background: 0xd4b98a,   // 黄土地背景
  field: 0xb08d57,        // 黄土桌面
  rim: 0x8b6f3e,          // 场地边缘（深土色）
  centerRing: 0xffca28,   // 中心圆圈（金色发光）
  centerFill: 0x9c7a4a,   // 中心奖池区填充
  aimLine: 0x5d4037,      // 瞄准虚线（深 brown）
};

// 阵营色板（参考真实玻璃弹珠色彩）
const OWNER_COLORS = {
  player: [0x4fc3f7, 0x81d4fa, 0xffffff], // 玩家：蓝白
  robot: [0xef5350, 0xff8a65, 0xffd54f],  // 机器人：红橙金
  prize: [0xffd54f, 0x69f0ae, 0xffffff],  // 奖池：金绿白（经典猫眼）
};

// 弹珠款式（依据 Wikipedia「Marble (toy)」类型）
const MARBLE_STYLES = ['catseye', 'swirl', 'opaque', 'pearl'];

// ========== Three.js 基础 ==========
const app = document.getElementById('app');
const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.background);
scene.fog = new THREE.Fog(COLORS.background, 20, 50);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
let cameraHeight = 18;
let cameraAngle = Math.PI / 3;

function updateCamera() {
  const dist = cameraHeight / Math.tan(cameraAngle);
  camera.position.set(0, cameraHeight, dist);
  camera.lookAt(0, 0, 0);
}
updateCamera();

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
app.appendChild(renderer.domElement);

// 环境贴图：玻璃材质(transmission)必须依赖 environment 才能正确折射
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
const fieldMat = new THREE.MeshStandardMaterial({ color: COLORS.field, roughness: 0.8 });
const field = new THREE.Mesh(fieldGeo, fieldMat);
field.position.y = -0.25;
field.receiveShadow = true;
scene.add(field);

const rimGeo = new THREE.TorusGeometry(FIELD_RADIUS, 0.08, 16, 64);
const rimMat = new THREE.MeshBasicMaterial({ color: COLORS.rim });
const rim = new THREE.Mesh(rimGeo, rimMat);
rim.rotation.x = Math.PI / 2;
rim.position.y = 0.02;
scene.add(rim);

const centerGeo = new THREE.CylinderGeometry(CENTER_RADIUS, CENTER_RADIUS, 0.05, 48);
const centerMat = new THREE.MeshStandardMaterial({
  color: COLORS.centerFill,
  emissive: COLORS.centerRing,
  emissiveIntensity: 0.3,
  roughness: 0.4,
});
const centerZone = new THREE.Mesh(centerGeo, centerMat);
centerZone.position.y = 0.03;
centerZone.receiveShadow = true;
scene.add(centerZone);

const centerRingGeo = new THREE.TorusGeometry(CENTER_RADIUS, 0.06, 16, 48);
const centerRingMat = new THREE.MeshBasicMaterial({ color: COLORS.centerRing });
const centerRing = new THREE.Mesh(centerRingGeo, centerRingMat);
centerRing.rotation.x = Math.PI / 2;
centerRing.position.y = 0.06;
scene.add(centerRing);

// ========== 弹珠系统（多种款式） ==========
const marbleGeo = new THREE.SphereGeometry(MARBLE_RADIUS, 32, 32);
const vaneGeo = new THREE.TorusGeometry(MARBLE_RADIUS * 0.5, MARBLE_RADIUS * 0.14, 10, 28);

const marbles = new Map();        // id -> { owner, style, pos, vel, isStatic }
const marbleGroups = new Map();   // id -> THREE.Group
const marbleColorTargets = new Map(); // id -> [{ mat, index }] 跟随阵营变色的材质
let marbleSeq = 0;

// 内部螺旋曲线（swirl 款式）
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
    // 不透明款式：单色亮面（pearl 带彩虹珍珠光泽 iridescence）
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
    // 透明玻璃外壳（catseye / swirl 共用）
    const shellMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      metalness: 0,
      roughness: 0.05,
      transmission: 1.0,
      thickness: 0.5,
      ior: 1.5,
      clearcoat: 1.0,
      clearcoatRoughness: 0.1,
    });
    const shell = new THREE.Mesh(marbleGeo, shellMat);
    shell.castShadow = true;
    group.add(shell);

    if (style === 'catseye') {
      // 猫眼：内部 3 个交错彩色扭曲环
      for (let i = 0; i < 3; i++) {
        const mat = new THREE.MeshStandardMaterial({ color: palette[i], roughness: 0.25, metalness: 0.1 });
        const vane = new THREE.Mesh(vaneGeo, mat);
        vane.rotation.set((Math.PI / 2) * (i % 2), (i * Math.PI) / 3, (i * Math.PI) / 4);
        group.add(vane);
        colorTargets.push({ mat, index: i });
      }
    } else if (style === 'swirl') {
      // 漩涡：内部 2 条彩色螺旋管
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
  for (const { mat, index } of targets) {
    mat.color.setHex(palette[index % palette.length]);
  }
}

function addMarble(owner, x, z, style = randomStyle()) {
  const id = `m-${marbleSeq++}`;
  const { group, colorTargets } = createMarbleGroup(owner, style);
  group.position.set(x, MARBLE_RADIUS, z);
  scene.add(group);
  marbleGroups.set(id, group);
  marbleColorTargets.set(id, colorTargets);
  marbles.set(id, {
    owner,
    style,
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

// ========== 游戏状态（回合制 + 库存） ==========
let playerInventory = START_INVENTORY;
let robotInventory = START_INVENTORY;
let turn = 'player';          // 当前回合方
let phase = 'aim';            // 'aim' | 'rolling' | 'gameover'
let poolIds = new Set();      // 奖池弹珠 id（初始中心 4 颗）
let poolSnapshot = new Set(); // 回合开始时奖池快照
let playerWonPool = 0;        // 玩家获得的奖池弹珠数
let robotWonPool = 0;         // 机器人获得的奖池弹珠数

// 初始化奖池：玩家贡献 2 颗 + 机器人贡献 2 颗（均为中立奖池弹珠）
function initPool() {
  const total = POOL_PER_SIDE * 2;
  for (let i = 0; i < total; i++) {
    const angle = (i / total) * Math.PI * 2;
    const r = CENTER_RADIUS * 0.5;
    const id = addMarble('prize', Math.cos(angle) * r, Math.sin(angle) * r);
    poolIds.add(id);
  }
}
initPool();

function countFieldMarbles(owner) {
  let n = 0;
  for (const m of marbles.values()) if (m.owner === owner) n++;
  return n;
}

function anyMoving() {
  for (const m of marbles.values()) if (!m.isStatic) return true;
  return false;
}

// ========== 物理 ==========
function stepPhysics(dt) {
  const list = Array.from(marbles.entries());

  for (const [id, m] of list) {
    if (m.isStatic) continue;
    const speed = m.vel.length();
    if (speed < REST_THRESHOLD) {
      m.vel.set(0, 0);
      m.isStatic = true;
      continue;
    }
    m.vel.multiplyScalar(Math.max(0, 1 - FRICTION * dt));
    m.pos.addScaledVector(m.vel, dt);

    // 圆形场地边界反弹（Vector2 无 reflect，手动计算 v' = v - 2(v·n)n）
    const dist = m.pos.length();
    const maxDist = FIELD_RADIUS - MARBLE_RADIUS;
    if (dist > maxDist) {
      const normal = m.pos.clone().normalize();
      m.pos.copy(normal).multiplyScalar(maxDist);
      const dot = m.vel.dot(normal);
      m.vel.addScaledVector(normal, -2 * dot).multiplyScalar(0.8);
    }
  }

  // 两两弹性碰撞（等质量交换法向速度）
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

// ========== 回合判定 ==========
function resolveTurn() {
  // 判定本回合被打出圈的奖池弹珠：归当前回合方
  for (const id of poolSnapshot) {
    const m = marbles.get(id);
    if (!m) continue;
    if (m.pos.length() > CENTER_RADIUS && poolIds.has(id)) {
      poolIds.delete(id);
      m.owner = turn;
      setMarbleOwnerVisual(id, turn);
      if (turn === 'player') playerWonPool++;
      else robotWonPool++;
    }
  }

  if (checkGameOver()) return;

  // 切换回合（库存为 0 的一方自动跳过）
  turn = turn === 'player' ? 'robot' : 'player';
  if (turn === 'player' && playerInventory === 0 && robotInventory > 0) turn = 'robot';
  if (turn === 'robot' && robotInventory === 0 && playerInventory > 0) turn = 'player';
  phase = 'aim';
  updateHUD();
  if (turn === 'robot') scheduleRobotShot();
}

function checkGameOver() {
  const playerTotal = playerInventory + countFieldMarbles('player');
  const robotTotal = robotInventory + countFieldMarbles('robot');
  const poolEmpty = poolIds.size === 0;
  const noMarblesLeft = playerTotal === 0 || robotTotal === 0;
  const bothEmpty = playerInventory === 0 && robotInventory === 0;

  if (!poolEmpty && !noMarblesLeft && !bothEmpty) return false;

  phase = 'gameover';
  let result;
  if (playerTotal > robotTotal) result = '玩家获胜！';
  else if (robotTotal > playerTotal) result = '机器人获胜！';
  else result = '平局！';
  showStatus(`${result}\n奖池已空 / 弹珠耗尽\n玩家 ${playerTotal} 颗 · 机器人 ${robotTotal} 颗`);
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
  document.getElementById('player-info').textContent =
    `库存 ${playerInventory} · 场上 ${countFieldMarbles('player')} · 获得 ${playerWonPool}`;
  document.getElementById('robot-info').textContent =
    `库存 ${robotInventory} · 场上 ${countFieldMarbles('robot')} · 获得 ${robotWonPool}`;
  const turnText = document.getElementById('turn-text');
  if (phase === 'gameover') turnText.textContent = '游戏结束';
  else turnText.textContent = turn === 'player' ? '玩家回合' : '机器人回合';
}
updateHUD();

// 同步 group 位置
function syncMeshes() {
  for (const [id, m] of marbles) {
    const group = marbleGroups.get(id);
    if (group) group.position.set(m.pos.x, MARBLE_RADIUS, m.pos.y);
  }
}

// ========== 控制器 ==========
const control = {
  aimAngle: -Math.PI / 2,
  power: 0,
  joystickActive: false,
  joystickCenter: { x: 0, y: 0 },
  powerActive: false,
  powerStartY: 0,
};

const SHOOT_POS = new THREE.Vector2(0, FIELD_RADIUS - 1.5);
const ROBOT_SHOOT_POS = new THREE.Vector2(0, -FIELD_RADIUS + 1.5);

// 辅助瞄准线（虚线）
const aimLineGeo = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 0.1, 0),
  new THREE.Vector3(0, 0.1, 1),
]);
const aimLineMat = new THREE.LineDashedMaterial({
  color: COLORS.aimLine,
  dashSize: 0.4,
  gapSize: 0.25,
  linewidth: 2,
});
const aimLine = new THREE.Line(aimLineGeo, aimLineMat);
scene.add(aimLine);

function updateAimLine() {
  const canAim = phase === 'aim' && turn === 'player' && playerInventory > 0;
  const active = canAim && (control.joystickActive || control.powerActive);
  if (!active) { aimLine.visible = false; return; }
  const dir = new THREE.Vector2(Math.cos(control.aimAngle), Math.sin(control.aimAngle));
  const length = 3 + control.power * 5;
  const start = new THREE.Vector3(SHOOT_POS.x, 0.1, SHOOT_POS.y);
  const end = new THREE.Vector3(
    SHOOT_POS.x + dir.x * length, 0.1, SHOOT_POS.y + dir.y * length,
  );
  aimLine.geometry.setFromPoints([start, end]);
  aimLine.computeLineDistances();
  aimLine.visible = true;
}

function canPlayerShoot() {
  return phase === 'aim' && turn === 'player' && playerInventory > 0;
}

function shoot(owner, from, dir, speed) {
  const id = addMarble(owner, from.x, from.y);
  const m = marbles.get(id);
  m.vel.copy(dir.clone().normalize().multiplyScalar(speed));
  m.isStatic = false;
  if (owner === 'player') playerInventory--;
  else robotInventory--;
  phase = 'rolling';
  poolSnapshot = new Set(poolIds); // 发射前快照奖池
  updateHUD();
}

function playerShoot() {
  if (!canPlayerShoot() || control.power < 0.05) return;
  const dir = new THREE.Vector2(Math.cos(control.aimAngle), Math.sin(control.aimAngle));
  shoot('player', SHOOT_POS, dir, control.power * MAX_SHOT_SPEED);
  control.power = 0;
  document.getElementById('power-fill').style.height = '0%';
}

// --- 左侧摇杆：瞄准方向 ---
const zoneLeft = document.getElementById('zone-left');
const joystick = document.getElementById('joystick');
const stick = joystick.querySelector('.stick');

zoneLeft.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!canPlayerShoot()) return;
  control.joystickActive = true;
  control.joystickCenter = { x: e.clientX, y: e.clientY };
  joystick.style.display = 'block';
  joystick.style.left = `${e.clientX - 60}px`;
  joystick.style.top = `${e.clientY - 60}px`;
  stick.style.transform = 'translate(-50%,-50%)';
});

zoneLeft.addEventListener('pointermove', (e) => {
  e.preventDefault();
  if (!control.joystickActive) return;
  const dx = e.clientX - control.joystickCenter.x;
  const dy = e.clientY - control.joystickCenter.y;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(dist, 50);
  const angle = Math.atan2(dy, dx);
  control.aimAngle = angle;
  stick.style.transform =
    `translate(calc(-50% + ${Math.cos(angle) * clamped}px), calc(-50% + ${Math.sin(angle) * clamped}px))`;
});

function endJoystick() {
  control.joystickActive = false;
  joystick.style.display = 'none';
}
zoneLeft.addEventListener('pointerup', endJoystick);
zoneLeft.addEventListener('pointercancel', endJoystick);
zoneLeft.addEventListener('pointerleave', endJoystick);

// --- 右侧滑动：蓄力 ---
const zoneRight = document.getElementById('zone-right');
const powerBar = document.getElementById('power-bar');
const powerFill = document.getElementById('power-fill');

zoneRight.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (!canPlayerShoot()) return;
  control.powerActive = true;
  control.powerStartY = e.clientY;
  powerBar.style.display = 'block';
});

zoneRight.addEventListener('pointermove', (e) => {
  e.preventDefault();
  if (!control.powerActive) return;
  const dy = control.powerStartY - e.clientY;
  control.power = Math.max(0, Math.min(1, dy / 200));
  powerFill.style.height = `${control.power * 100}%`;
});

function endPower() {
  if (!control.powerActive) return;
  control.powerActive = false;
  powerBar.style.display = 'none';
  playerShoot();
}
zoneRight.addEventListener('pointerup', endPower);
zoneRight.addEventListener('pointercancel', () => {
  control.powerActive = false;
  powerBar.style.display = 'none';
});

// --- 视角按钮 ---
document.getElementById('view-up').addEventListener('click', () => {
  cameraAngle = Math.min(Math.PI / 2.2, cameraAngle + 0.1);
  updateCamera();
});
document.getElementById('view-down').addEventListener('click', () => {
  cameraAngle = Math.max(0.3, cameraAngle - 0.1);
  updateCamera();
});

// ========== 机器人 AI ==========
let robotTimer = null;
function scheduleRobotShot() {
  if (robotTimer) clearTimeout(robotTimer);
  robotTimer = setTimeout(robotShoot, 1500);
}

function robotShoot() {
  if (phase !== 'aim' || turn !== 'robot' || robotInventory <= 0) {
    // 库存为 0 跳过回合
    if (phase === 'aim' && turn === 'robot') {
      turn = 'player';
      updateHUD();
    }
    return;
  }
  // 瞄准随机奖池弹珠
  const targets = Array.from(poolIds).map((id) => marbles.get(id)).filter(Boolean);
  let dir;
  if (targets.length > 0) {
    const target = targets[Math.floor(Math.random() * targets.length)];
    dir = target.pos.clone().sub(ROBOT_SHOOT_POS).normalize();
  } else {
    dir = new THREE.Vector2(0, 1);
  }
  // 随机误差
  dir.rotateAround(new THREE.Vector2(0, 0), (Math.random() - 0.5) * 0.25);
  shoot('robot', ROBOT_SHOOT_POS, dir, 8 + Math.random() * 5);
}

// ========== 主循环 ==========
let lastTime = performance.now();
function animate() {
  requestAnimationFrame(animate);
  const now = performance.now();
  const dt = Math.min((now - lastTime) / 1000, 0.05); // 实际帧时间，clamp 防止大跳
  lastTime = now;
  stepPhysics(dt);
  if (phase === 'rolling' && !anyMoving()) {
    resolveTurn();
  }
  syncMeshes();
  updateAimLine();
  renderer.render(scene, camera);
}
animate();

// ========== 自适应 ==========
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

console.log('BollGlass Web 原型已启动（回合制 · 多款弹珠）');

// 调试接口（开发用）
window.__debug = () => ({
  phase, turn, playerInventory, robotInventory,
  poolSize: poolIds.size,
  marbles: Array.from(marbles.entries()).map(([id, m]) => ({
    id, owner: m.owner, style: m.style, static: m.isStatic,
    speed: +m.vel.length().toFixed(3),
    pos: [+m.pos.x.toFixed(2), +m.pos.y.toFixed(2)],
  })),
});
