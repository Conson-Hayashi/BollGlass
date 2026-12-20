/**
 * BollGlass — 核心规则：得分判定、奖池管理
 * 引擎无关纯逻辑
 */

import { GameState, Marble, MarbleOwner, ScoreEvent, FieldConfig, ShotParams, Vec2 } from './Types';
import { Vec2 as V, inCenterCircle } from './Physics';

export class GameRule {
  private state: GameState;
  private config: FieldConfig;
  private marbleSeq = 0;

  constructor(config: FieldConfig) {
    this.config = config;
    this.state = {
      marbles: new Map(),
      centerMarbles: new Set(),
      playerScore: 0,
      robotScore: 0,
      events: [],
      tick: 0,
    };
  }

  getState(): GameState {
    return this.state;
  }

  getConfig(): FieldConfig {
    return this.config;
  }

  /**
   * 在场地中添加一颗弹珠。
   * 如果初始位置就在中心圆圈内，自动成为奖池弹珠。
   */
  addMarble(owner: MarbleOwner, pos: Vec2, radius = 0.5): Marble {
    const id = `marble-${this.marbleSeq++}`;
    const marble: Marble = {
      id,
      owner,
      pos: { ...pos },
      vel: { x: 0, y: 0 },
      radius,
      isStatic: true,
    };
    this.state.marbles.set(id, marble);

    // 初始就在圆圈内的弹珠直接成为奖池一部分
    if (inCenterCircle(pos, this.config)) {
      this.state.centerMarbles.add(id);
      if (owner !== MarbleOwner.Prize) {
        marble.owner = MarbleOwner.Prize;
      }
    }
    return marble;
  }

  /** 移除弹珠 */
  removeMarble(id: string): void {
    this.state.marbles.delete(id);
    this.state.centerMarbles.delete(id);
  }

  /**
   * 发射一颗玩家弹珠
   * 返回新弹珠的 id
   */
  shoot(owner: MarbleOwner, params: ShotParams): string {
    const marble = this.addMarble(owner, params.from);
    marble.vel = V.scale(V.normalize(params.direction), params.speed);
    marble.isStatic = false;
    return marble.id;
  }

  /** 推进一个 tick，返回本帧得分事件 */
  tick(): ScoreEvent[] {
    this.state.tick++;
    return this.judgeRules();
  }

  /**
   * 规则判定：在物理步进之后调用
   * 判定顺序（重要的）：
   *  1. 先判定撞击得分 — 移动中的非奖池弹珠撞到奖池弹珠 → 击打者得分，被撞弹珠移除
   *  2. 再判定进入圆圈 — 移动中的弹珠进入中心圆圈 → 成为奖池一部分（变中立）
   */
  judgeRules(): ScoreEvent[] {
    const events: ScoreEvent[] = [];
    const movingMarbles = Array.from(this.state.marbles.values()).filter((m) => !m.isStatic);

    // ---- 规则 2（先判定）：撞击奖池得分 ----
    for (const marble of movingMarbles) {
      if (marble.owner === MarbleOwner.Prize) continue;
      if (!this.state.marbles.has(marble.id)) continue; // 可能已被移除

      for (const other of this.state.marbles.values()) {
        if (other.id === marble.id) continue;
        if (!this.state.centerMarbles.has(other.id)) continue;
        const dist = V.distance(marble.pos, other.pos);
        if (dist <= marble.radius + other.radius) {
          if (marble.owner === MarbleOwner.Player) {
            this.state.playerScore++;
          } else if (marble.owner === MarbleOwner.Robot) {
            this.state.robotScore++;
          }
          events.push({
            type: 'hit_prize',
            marbleId: marble.id,
            targetId: other.id,
            owner: marble.owner,
            timestamp: this.state.tick,
          });
          this.removeMarble(other.id);
          break; // 本帧只处理一次撞击
        }
      }
    }

    // ---- 规则 1（后判定）：进入中心圆圈 ----
    for (const marble of movingMarbles) {
      if (!this.state.marbles.has(marble.id)) continue; // 可能已被移除
      if (this.state.centerMarbles.has(marble.id)) continue;

      if (inCenterCircle(marble.pos, this.config)) {
        this.state.centerMarbles.add(marble.id);
        if (marble.owner !== MarbleOwner.Prize) {
          marble.owner = MarbleOwner.Prize;
        }
        events.push({
          type: 'enter_center',
          marbleId: marble.id,
          owner: marble.owner,
          timestamp: this.state.tick,
        });
      }
    }

    this.state.events.push(...events);
    return events;
  }

  /** 重置游戏 */
  reset(): void {
    this.state.marbles.clear();
    this.state.centerMarbles.clear();
    this.state.playerScore = 0;
    this.state.robotScore = 0;
    this.state.events = [];
    this.state.tick = 0;
    this.marbleSeq = 0;
  }
}
