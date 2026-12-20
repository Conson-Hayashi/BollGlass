/**
 * BollGlass —.core 类型定义
 * 引擎无关，可直接在 Cocos Creator / 微信小游戏中复用
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export enum MarbleOwner {
  Player = 'player',
  Robot = 'robot',
  Prize = 'prize', // 奖池中的中立弹珠
}

export interface Marble {
  id: string;
  owner: MarbleOwner;
  /** 二维场地坐标（俯视视角，单位：场地长度） */
  pos: Vec2;
  /** 速度 */
  vel: Vec2;
  /** 半径 */
  radius: number;
  /** 是否静止 */
  isStatic: boolean;
}

export interface FieldConfig {
  /** 场地宽度 */
  width: number;
  /** 场地高度 */
  height: number;
  /** 中心圆圈半径（奖池区） */
  centerRadius: number;
  /** 中心点坐标 */
  center: Vec2;
  /** 弹珠摩擦系数（每帧速度衰减） */
  friction: number;
  /** 弹珠休息速度阈值 */
  restThreshold: number;
}

export interface ShotParams {
  /** 发射方向（单位向量） */
  direction: Vec2;
  /** 初始速度大小 */
  speed: number;
  /** 发射位置 */
  from: Vec2;
}

export interface ScoreEvent {
  type: 'enter_center' | 'hit_prize' | 'sink';
  marbleId: string;
  targetId?: string;
  owner: MarbleOwner;
  timestamp: number;
}

export interface GameState {
  marbles: Map<string, Marble>;
  centerMarbles: Set<string>; // 进入圆圈的弹珠 ID
  playerScore: number;
  robotScore: number;
  events: ScoreEvent[];
  tick: number;
}
