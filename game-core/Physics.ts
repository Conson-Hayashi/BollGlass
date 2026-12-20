/**
 * BollGlass — 核心物理：矢量运算、碰撞检测、积分步进
 * 引擎无关纯函数，方便测试
 */

import { Vec2, Marble, FieldConfig } from './Types';

export const Vec2 = {
  add(a: Vec2, b: Vec2): Vec2 {
    return { x: a.x + b.x, y: a.y + b.y };
  },
  sub(a: Vec2, b: Vec2): Vec2 {
    return { x: a.x - b.x, y: a.y - b.y };
  },
  scale(a: Vec2, s: number): Vec2 {
    return { x: a.x * s, y: a.y * s };
  },
  dot(a: Vec2, b: Vec2): number {
    return a.x * b.x + a.y * b.y;
  },
  length(a: Vec2): number {
    return Math.sqrt(a.x * a.x + a.y * a.y);
  },
  normalize(a: Vec2): Vec2 {
    const len = Vec2.length(a);
    if (len < 1e-6) return { x: 0, y: 0 };
    return { x: a.x / len, y: a.y / len };
  },
  distance(a: Vec2, b: Vec2): number {
    return Vec2.length(Vec2.sub(a, b));
  },
};

/**
 * 圆与圆碰撞检测
 * 返回碰撞法线（从 a 指向 b）和重叠深度，无碰撞返回 null
 */
export function circleCollide(
  a: { pos: Vec2; radius: number },
  b: { pos: Vec2; radius: number },
): { normal: Vec2; overlap: number } | null {
  const delta = Vec2.sub(b.pos, a.pos);
  const dist = Vec2.length(delta);
  const minDist = a.radius + b.radius;
  if (dist >= minDist || dist < 1e-6) return null;
  return {
    normal: Vec2.scale(delta, 1 / dist),
    overlap: minDist - dist,
  };
}

/**
 * 弹性碰撞响应（等质量简化）
 * 交换沿法线方向的速度分量
 */
export function resolveElasticCollision(a: Marble, b: Marble): void {
  const hit = circleCollide(a, b);
  if (!hit) return;

  // 分离重叠
  const correction = Vec2.scale(hit.normal, hit.overlap / 2);
  a.pos = Vec2.sub(a.pos, correction);
  b.pos = Vec2.add(b.pos, correction);

  // 相对速度沿法线的分量
  const relativeVel = Vec2.sub(b.vel, a.vel);
  const velAlongNormal = Vec2.dot(relativeVel, hit.normal);
  if (velAlongNormal > 0) return; // 已经分离

  // 等质量弹性碰撞：交换法向速度分量
  const impulse = velAlongNormal;
  a.vel = Vec2.add(a.vel, Vec2.scale(hit.normal, impulse));
  b.vel = Vec2.sub(b.vel, Vec2.scale(hit.normal, impulse));
}

/**
 * 单步积分：施加摩擦、更新位置、判断静止
 */
export function stepMarble(m: Marble, dt: number, config: FieldConfig): void {
  if (m.isStatic) return;

  // 摩擦衰减
  const speed = Vec2.length(m.vel);
  if (speed < config.restThreshold) {
    m.vel = { x: 0, y: 0 };
    m.isStatic = true;
    return;
  }
  const decay = Math.max(0, 1 - config.friction * dt);
  m.vel = Vec2.scale(m.vel, decay);

  // 位置积分
  m.pos = Vec2.add(m.pos, Vec2.scale(m.vel, dt));

  // 边界反弹（简化：全部反弹）
  const halfW = config.width / 2;
  const halfH = config.height / 2;
  if (m.pos.x < -halfW + m.radius) {
    m.pos.x = -halfW + m.radius;
    m.vel.x = Math.abs(m.vel.x) * 0.8;
  }
  if (m.pos.x > halfW - m.radius) {
    m.pos.x = halfW - m.radius;
    m.vel.x = -Math.abs(m.vel.x) * 0.8;
  }
  if (m.pos.y < -halfH + m.radius) {
    m.pos.y = -halfH + m.radius;
    m.vel.y = Math.abs(m.vel.y) * 0.8;
  }
  if (m.pos.y > halfH - m.radius) {
    m.pos.y = halfH - m.radius;
    m.vel.y = -Math.abs(m.vel.y) * 0.8;
  }
}

/**
 * 判断点是否在中心圆圈内
 */
export function inCenterCircle(pos: Vec2, config: FieldConfig): boolean {
  return Vec2.distance(pos, config.center) <= config.centerRadius;
}

/**
 * 执行一帧物理仿真：积分 + 两两碰撞
 */
export function stepPhysics(
  marbles: Marble[],
  dt: number,
  config: FieldConfig,
): void {
  for (const m of marbles) {
    stepMarble(m, dt, config);
  }
  // 两两碰撞（简化 O(n²)，原型阶段够用）
  for (let i = 0; i < marbles.length; i++) {
    for (let j = i + 1; j < marbles.length; j++) {
      resolveElasticCollision(marbles[i], marbles[j]);
    }
  }
}
