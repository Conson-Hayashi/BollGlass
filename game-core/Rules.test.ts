/**
 * BollGlass — 规则原型测试
 * 运行方式：在支持 TS 的环境中执行，或用 run_typescript 内联运行
 */

import { GameRule } from './Rules';
import { FieldConfig, MarbleOwner } from './Types';

const config: FieldConfig = {
  width: 20,
  height: 20,
  centerRadius: 3,
  center: { x: 0, y: 0 },
  friction: 0.5,
  restThreshold: 0.1,
};

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
  console.log(`  ✓ ${message}`);
}

export function runTests() {
  console.log('\n=== BollGlass 规则原型测试 ===\n');

  console.log('测试 1: 初始化');
  const game = new GameRule(config);
  const state = game.getState();
  assert(state.playerScore === 0, '玩家初始得分为 0');
  assert(state.robotScore === 0, '机器人初始得分为 0');
  assert(state.marbles.size === 0, '初始无弹珠');

  console.log('\n测试 2: 添加奖池弹珠（初始在圆圈内）');
  game.addMarble(MarbleOwner.Prize, { x: 1, y: 0 });
  game.addMarble(MarbleOwner.Prize, { x: -1, y: 0 });
  assert(state.marbles.size === 2, '添加了 2 颗奖池弹珠');
  assert(state.centerMarbles.size === 2, '两颗奖池弹珠都在 centerMarbles 中');

  console.log('\n测试 3: 发射玩家弹珠');
  const pid = game.shoot(MarbleOwner.Player, {
    direction: { x: 1, y: 0 },
    speed: 5,
    from: { x: -8, y: 0 },
  });
  assert(state.marbles.size === 3, '发射后共有 3 颗弹珠');
  const pm = state.marbles.get(pid)!;
  assert(pm.owner === MarbleOwner.Player, '弹珠归属为玩家');
  assert(!pm.isStatic, '发射的弹珠处于运动状态');

  console.log('\n测试 4: 进入圆圈判定');
  pm.pos = { x: 0.5, y: 0 };
  pm.vel = { x: 0, y: 0 };
  pm.isStatic = false;
  const evts = game.judgeRules();
  assert(evts.some((e) => e.type === 'enter_center'), '触发了 enter_center 事件');
  assert(state.centerMarbles.has(pid), '玩家弹珠被加入奖池');
  assert(pm.owner === MarbleOwner.Prize, '进入圆圈后变为中立弹珠');

  console.log('\n测试 5: 撞击奖池得分（先撞击后进入）');
  const sid = game.shoot(MarbleOwner.Player, {
    direction: { x: 1, y: 0 },
    speed: 5,
    from: { x: -8, y: 2 },
  });
  const shooter = state.marbles.get(sid)!;
  shooter.pos = { x: 1.5, y: 0 };
  shooter.vel = { x: 1, y: 0 };
  shooter.isStatic = false;
  const before = state.playerScore;
  const hitEvts = game.judgeRules();
  assert(hitEvts.some((e) => e.type === 'hit_prize'), '触发了 hit_prize 事件');
  assert(state.playerScore === before + 1, '玩家得分 +1');
  assert(
    hitEvts.some((e) => e.type === 'enter_center' && e.marbleId === sid),
    '撞击后射手也进入了圆圈',
  );

  console.log('\n测试 6: 重置');
  game.reset();
  assert(state.marbles.size === 0, '重置后无弹珠');
  assert(state.playerScore === 0, '重置后得分为 0');
  assert(state.centerMarbles.size === 0, '重置后 centerMarbles 为空');

  console.log('\n=== 所有测试通过 ===\n');
}

runTests();
