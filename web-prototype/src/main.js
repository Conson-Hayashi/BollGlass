import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

// ========== 配置 ==========
const FIELD_RADIUS = 10;      // 场地半径
const CENTER_RADIUS = 3;      // 中心奖池区半径
const MARBLE_RADIUS = 0.5;    // 弹珠半径
const FRICTION = 0.5;         // 摩擦系数
const REST_THRESHOLD = 0.1;   // 静止速度阈值
const MAX_SHOT_SPEED = 15;    // 最大发射速度
const DT = 1 / 60;            // 物理步长

const COLORS = {
  background: 0xd4b98a,   // 黄土地背景
  field: 0xb08d57,        // 黄土桌面
  rim: 0x8b6f3e,          // 场地边缘（深土色）
  centerRing: 0xffca28,   // 中心圆圈（金色发光）
  centerFill: 0x9c7a4a,   // 中心奖池区填充
  player: 0x4fc3f7,       // 玩家弹珠（蓝色玻璃）
  robot: 0xef5350,        // 机器人弹珠（红色玻璃）
  prize: 0xffd54f,        // 奖池弹珠（金色玻璃）
  aimLine: 0x5d4037,      // 瞄准虚线（深 brown，在黄土地上可见）
};

// 猫眼弹珠内部漩涡配色（参考真实玻璃弹珠：透明外壳 + 内部彩色玻璃丝）
const VANE_PALETTES = {
  player: [0x4fc3f7, 0x81d4fa, 0xffffff], // 玩家：蓝白
  robot: [0xef5350, 0xff8a65, 0xffd54f],  // 机器人：红橙金
  prize: [0xffd54f, 0x69f0ae, 0xffffff],  // 奖池：金绿白（经典猫眼）
};

// ========== Three.js 基础 ==========
const app = document.getElementById('app');
const scene = new THREE.Scene();
scene.background = new THREE.Color(COLORS.background);
scene.fog = new THREE.Fog(COLORS.background, 20, 50);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 100);
let cameraHeight = 18;
let cameraAngle = Math.PI / 3; // 俯仰角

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
// 桌面
const fieldGeo = new THREE.CylinderGeometry(FIELD_RADIUS, FIELD_RADIUS, 0.5, 64);
const fieldMat = new THREE.MeshStandardMaterial({ color: COLORS.field, roughness: 0.8 });
const field = new THREE.Mesh(fieldGeo, fieldMat);
field.position.y = -0.25;
field.receiveShadow = true;
scene.add(field);

// 场地边缘发光环
const rimGeo = new THREE.TorusGeometry(FIELD_RADIUS, 0.08, 16, 64);
const rimMat = new THREE.MeshBasicMaterial({ color: COLORS.rim });
const rim = new THREE.Mesh(rimGeo, rimMat);
rim.rotation.x = Math.PI / 2;
rim.position.y = 0.02;
scene.add(rim);

// 中心奖池区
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

// 中心圆圈边缘
const centerRingGeo = new THREE.TorusGeometry(CENTER_RADIUS, 0.06, 16, 48);
const centerRingMat = new THREE.MeshBasicMaterial({ color: COLORS.centerRing });
const centerRing = new THREE.Mesh(centerRingGeo, centerRingMat);
centerRing.rotation.x = Math.PI / 2;
centerRing.position.y = 0.06;
scene.add(centerRing);

// ========== 弹珠 ==========
// 猫眼玻璃弹珠：透明玻璃外壳 + 内部彩色漩涡（vane）
// 参考真实玻璃弹珠：crystal-clear 玻璃球体，内部彩色玻璃丝旋转拉伸成猫眼纹
const marbleGeo = new THREE.SphereGeometry(MARBLE_RADIUS, 32, 32);
const vaneGeo = new THREE.TorusGeometry(MARBLE_RADIUS * 0.5, MARBLE_RADIUS * 0.14, 10, 28);
const marbleMeshes = new Map(); // id -> THREE.Group
const marbleVanes = new Map();  // id -> vane materials数组
const marbles = new Map();      // id -> { owner, pos: THREE.Vector2, vel: THREE.Vector2, isStatic }
let marbleSeq = 0;

function createMarbleGroup(owner) {
  const group = new THREE.Group();

  // 外壳：无色透明玻璃（transmission 折射 + clearcoat 高光）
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

  // 内部猫眼漩涡：3 个交错的彩色扭曲环
  const palette = VANE_PALETTES[owner] || VANE_PALETTES.prize;
  const vaneMats = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshStandardMaterial({ color: palette[i], roughness: 0.25, metalness: 0.1 });
    const vane = new THREE.Mesh(vaneGeo, mat);
    vane.rotation.set(Math.PI / 2 * (i % 2), (i * Math.PI) / 3, (i * Math.PI) / 4);
    group.add(vane);
    vaneMats.push(mat);
  }

  return { group, vaneMats };
}

function setMarbleOwnerVisual(id, owner) {
  const mats = marbleVanes.get(id);
  if (!mats) return;
  const palette = VANE_PALETTES[owner] || VANE_PALETTES.prize;
  mats.forEach((mat, i) => mat.color.setHex(palette[i]));
}

function addMarble(owner, x, z) {
  const id = `m-${marbleSeq++}`;
  const { group, vaneMats } = createMarbleGroup(owner);
  group.position.set(x, MARBLE_RADIUS, z);
  scene.add(group);
  marbleMeshes.set(id, group);
  marbleVanes.set(id, vaneMats);
  marbles.set(id, {
    owner,
    pos: new THREE.Vector2(x, z),
    vel: new THREE.Vector2(0, 0),
    isStatic: true,
  });
  // 初始在圆圈内自动成为奖池
  if (Math.hypot(x, z) <= CENTER_RADIUS) {
    marbles.get(id).owner = 'prize';
    setMarbleOwnerVisual(id, 'prize');
  }
  return id;
}

function removeMarble(id) {
  const group = marbleMeshes.get(id);
  if (group) {
    scene.remove(group);
    group.traverse((obj) => {
      if (obj.material) obj.material.dispose();
    });
    marbleMeshes.delete(id);
  }
  marbleVanes.delete(id);
  marbles.delete(id);
}

// 初始化奖池弹珠（中心一圈）
const PRIZE_COUNT = 8;
for (let i = 0; i < PRIZE_COUNT; i++) {
  const angle = (i / PRIZE_COUNT) * Math.PI * 2;
  const r = CENTER_RADIUS * 0.5;
  addMarble('prize', Math.cos(angle) * r, Math.sin(angle) * r);
}

// ========== 物理 ==========
function stepPhysics() {
  const list = Array.from(marbles.entries());

  // 积分 + 摩擦 + 边界
  for (const [id, m] of list) {
    if (m.isStatic) continue;
    const speed = m.vel.length();
    if (speed < REST_THRESHOLD) {
      m.vel.set(0, 0);
      m.isStatic = true;
      continue;
    }
    m.vel.multiplyScalar(Math.max(0, 1 - FRICTION * DT));
    m.pos.addScaledVector(m.vel, DT);

    // 圆形场地边界反弹
    const dist = m.pos.length();
    const maxDist = FIELD_RADIUS - MARBLE_RADIUS;
    if (dist > maxDist) {
      const normal = m.pos.clone().normalize(); // 单位法线
      m.pos.copy(normal).multiplyScalar(maxDist); // 位置限制到边界
      // 速度反弹：v' = v - 2(v·n)n，再衰减（Vector2 无 reflect，手动计算）
      const dot = m.vel.dot(normal);
      m.vel.addScaledVector(normal, -2 * dot).multiplyScalar(0.8);
    }
  }

  // 两两碰撞
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const [idA, a] = list[i];
      const [idB, b] = list[j];
      const delta = b.pos.clone().sub(a.pos);
      const dist = delta.length();
      const minDist = MARBLE_RADIUS * 2;
      if (dist >= minDist || dist < 1e-6) continue;

      const normal = delta.normalize();
      const overlap = minDist - dist;
      // 分离
      a.pos.addScaledVector(normal, -overlap / 2);
      b.pos.addScaledVector(normal, overlap / 2);
      // 弹性碰撞（等质量交换法向速度）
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

// ========== 规则判定 ==========
let playerScore = 0;
let robotScore = 0;
const centerSet = new Set(); // 在圆圈内的弹珠 id

function judgeRules() {
  // 先收集击打事件，遍历结束统一应用，避免边遍历边修改 marbles
  const hits = [];
  for (const [id, m] of marbles) {
    if (m.isStatic) continue;
    if (m.owner === 'prize') continue;
    for (const [otherId, other] of marbles) {
      if (otherId === id) continue;
      if (!centerSet.has(otherId)) continue;
      if (m.pos.distanceTo(other.pos) <= MARBLE_RADIUS * 2) {
        hits.push({ shooter: m, targetId: otherId, target: other });
        break; // 每颗弹珠本帧只处理一次撞击
      }
    }
  }

  // 被本帧击打的弹珠跳过「进入圆圈」判定，避免立即被收回奖池导致连锁得分
  const justHitIds = new Set();

  // 应用击打：被撞弹珠被击飞、脱离奖池、归击打者——不直接删除
  for (const { shooter, targetId, target } of hits) {
    if (!marbles.has(targetId)) continue;
    if (shooter.owner === 'player') playerScore++;
    else if (shooter.owner === 'robot') robotScore++;

    // 沿 shooter->target 方向给予冲量，击飞出圆圈
    const dir = target.pos.clone().sub(shooter.pos);
    if (dir.lengthSq() < 1e-6) dir.set(0, 1);
    target.vel.copy(dir.normalize().multiplyScalar(6));
    target.isStatic = false;

    // 脱离奖池并归击打者（获得奖品）
    centerSet.delete(targetId);
    target.owner = shooter.owner;
    setMarbleOwnerVisual(targetId, shooter.owner);
    justHitIds.add(targetId);
    updateHUD();
  }

  // 后判定进入圆圈：成为奖池一部分（变中立）
  for (const [id, m] of marbles) {
    if (m.isStatic || centerSet.has(id) || justHitIds.has(id)) continue;
    if (m.pos.length() <= CENTER_RADIUS) {
      centerSet.add(id);
      if (m.owner !== 'prize') {
        m.owner = 'prize';
        setMarbleOwnerVisual(id, 'prize');
      }
    }
  }
}

function updateHUD() {
  document.getElementById('player-score').textContent = playerScore;
  document.getElementById('robot-score').textContent = robotScore;
}

// 同步 mesh 位置
function syncMeshes() {
  for (const [id, m] of marbles) {
    const mesh = marbleMeshes.get(id);
    if (mesh) mesh.position.set(m.pos.x, MARBLE_RADIUS, m.pos.y);
  }
}

// ========== 控制器 ==========
// 状态
const control = {
  aimAngle: -Math.PI / 2, // 瞄准方向（默认朝上/远离玩家）
  power: 0,               // 力度 0~1
  shooting: false,
  joystickActive: false,
  joystickCenter: { x: 0, y: 0 },
  powerActive: false,
  powerStartY: 0,
};

// 发射点（玩家位置，场地边缘下方）
const SHOOT_POS = new THREE.Vector2(0, FIELD_RADIUS - 1.5);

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
  const dir = new THREE.Vector2(Math.cos(control.aimAngle), Math.sin(control.aimAngle));
  const length = 3 + control.power * 5;
  const start = new THREE.Vector3(SHOOT_POS.x, 0.1, SHOOT_POS.y);
  const end = new THREE.Vector3(
    SHOOT_POS.x + dir.x * length,
    0.1,
    SHOOT_POS.y + dir.y * length,
  );
  aimLine.geometry.setFromPoints([start, end]);
  aimLine.computeLineDistances(); // 虚线必须重新计算距离
  aimLine.visible = control.joystickActive || control.powerActive;
}

function shoot() {
  if (control.power < 0.05) return;
  const dir = new THREE.Vector2(Math.cos(control.aimAngle), Math.sin(control.aimAngle));
  const speed = control.power * MAX_SHOT_SPEED;
  const id = addMarble('player', SHOOT_POS.x, SHOOT_POS.y);
  const m = marbles.get(id);
  m.vel.copy(dir.multiplyScalar(speed));
  m.isStatic = false;
  control.power = 0;
  document.getElementById('power-fill').style.height = '0%';
}

// --- 左侧摇杆：瞄准方向 ---
const zoneLeft = document.getElementById('zone-left');
const joystick = document.getElementById('joystick');
const stick = joystick.querySelector('.stick');

zoneLeft.addEventListener('pointerdown', (e) => {
  e.preventDefault();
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
  const maxDist = 50;
  const clamped = Math.min(dist, maxDist);
  const angle = Math.atan2(dy, dx);
  control.aimAngle = angle;
  const offsetX = Math.cos(angle) * clamped;
  const offsetY = Math.sin(angle) * clamped;
  stick.style.transform = `translate(calc(-50% + ${offsetX}px), calc(-50% + ${offsetY}px))`;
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
  control.powerActive = true;
  control.powerStartY = e.clientY;
  powerBar.style.display = 'block';
});

zoneRight.addEventListener('pointermove', (e) => {
  e.preventDefault();
  if (!control.powerActive) return;
  const dy = control.powerStartY - e.clientY; // 向上滑为正
  control.power = Math.max(0, Math.min(1, dy / 200));
  powerFill.style.height = `${control.power * 100}%`;
});

function endPower() {
  if (!control.powerActive) return;
  control.powerActive = false;
  powerBar.style.display = 'none';
  shoot();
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

// ========== 主循环 ==========
function animate() {
  requestAnimationFrame(animate);
  stepPhysics();
  judgeRules();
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

// ========== 机器人对手（简单 AI） ==========
let robotTurnTimer = 0;
function robotTurn() {
  // 机器人瞄准随机奖池弹珠发射
  const prizes = Array.from(centerSet)
    .map((id) => marbles.get(id))
    .filter((m) => m && m.owner === 'prize');
  if (prizes.length === 0) return;
  const target = prizes[Math.floor(Math.random() * prizes.length)];
  const from = new THREE.Vector2(0, -FIELD_RADIUS + 1.5);
  const dir = target.pos.clone().sub(from).normalize();
  // 添加随机误差
  const error = (Math.random() - 0.5) * 0.3;
  dir.rotateAround(new THREE.Vector2(0, 0), error);
  const id = addMarble('robot', from.x, from.y);
  const m = marbles.get(id);
  m.vel.copy(dir.multiplyScalar(8 + Math.random() * 4));
  m.isStatic = false;
}

setInterval(() => {
  // 只有场上没有运动中的机器人弹珠时才发射
  const robotMoving = Array.from(marbles.values()).some(
    (m) => m.owner === 'robot' && !m.isStatic,
  );
  if (!robotMoving) robotTurn();
}, 4000);

console.log('BollGlass Web 原型已启动');
