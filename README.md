# BollGlass

微信 3D 小游戏 · 弹珠规则原型

复刻童年弹珠游戏的 3D 微信小游戏。玩家通过两个触点控制发射弹珠，打入中心圆圈争夺奖池。

## 核心玩法

- **场地**：3D 游戏桌面，中心有圆圈区域（奖池区）
- **弹珠**：物理实体，包含玩家弹珠、机器人弹珠、奖池弹珠
- **玩家**：控制发射方向和力度

### 规则

1. 场地中心圆圈内初始放一圈"奖品"弹珠（中立）
2. 玩家/机器人发射自己的弹珠
3. **进入圆圈**：己方弹珠进入中心圆圈 → 成为奖池一部分（变中立）
4. **撞击得分**：己方弹珠撞到圆圈内的奖池弹珠 → 获得该弹珠（得分+1，被撞弹珠移除）
5. 判定顺序：先判定撞击得分，再判定进入圆圈

### 控制方案（设计中）

- 左侧虚拟摇杆：旋转瞄准方向
- 右侧滑动手势：滑动速度/距离控制投掷力度
- 辅助线：显示瞄准方向和预期轨迹
- 视角高低：摄像机俯仰角可调

## 项目结构

```
game-core/          # 引擎无关的核心规则逻辑（纯 TypeScript）
  Types.ts          # 类型定义（Vec2, Marble, FieldConfig, GameState...）
  Physics.ts        # 物理：矢量运算、碰撞检测、积分步进
  Rules.ts          # 规则：得分判定、奖池管理（GameRule 类）
  Rules.test.ts     # 规则测试
```

`game-core` 不依赖任何游戏引擎，可直接在 Cocos Creator / 微信小游戏中复用。

## 在 Cocos Creator 中使用

1. 创建新的 Cocos Creator 3D 项目
2. 将 `game-core/` 目录复制到项目的 `assets/` 下
3. 在场景脚本中引入：
   ```ts
   import { GameRule } from './game-core/Rules';
   import { stepPhysics } from './game-core/Physics';
   import { FieldConfig, MarbleOwner } from './game-core/Types';

   const config: FieldConfig = { /* 场地配置 */ };
   const game = new GameRule(config);

   // 每帧更新：
   // 1. stepPhysics(弹珠数组, dt, config) — 物理步进
   // 2. game.tick() — 规则判定，返回得分事件
   ```

## 运行测试

```bash
npm install
npm test
```

或在支持 TypeScript 的环境中直接运行 `game-core/Rules.test.ts`。

## 技术栈

- Cocos Creator 3D（目标平台：微信小游戏）
- TypeScript
- 引擎无关核心逻辑，可复用
