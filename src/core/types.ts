export type GestureKind =
  | 'none'
  | 'open'
  | 'fist'
  | 'point'
  | 'thumbUp'
  | 'victory'
  | 'rock'
  | 'unknown';

export type InputSourceKind = 'hand' | 'keyboard' | 'idle';

/**
 * 唯一的输入契约。所有输入源（MediaPipe / 键盘 / 未来的 XR 或手柄）
 * 都必须把原始信号归一化成这个结构，游戏逻辑不关心信号来自哪里。
 */
export interface InputFrame {
  /** 前进意图 0..1 */
  move: number;
  /** 转向 -1..1（左负右正） */
  turn: number;
  /** 喷射是否持续按住 */
  firing: boolean;
  /** 跳跃：上升沿触发 */
  jump: boolean;
  /** 切换颜色：上升沿触发 */
  switchColor: boolean;
  /** 特殊技：持续按住 */
  special: boolean;
  /** 当前识别到的手势，用于 HUD 展示 */
  gesture: GestureKind;
  /** 手势置信度 0..1 */
  confidence: number;
  /** 检测到的手数量 */
  handCount: number;
  source: InputSourceKind;
}

export interface InputSource {
  readonly source: InputSourceKind;
  readonly label: string;
  start(): Promise<void>;
  poll(now: number): InputFrame;
  stop(): void;
}

export const EMPTY_FRAME: InputFrame = {
  move: 0,
  turn: 0,
  firing: false,
  jump: false,
  switchColor: false,
  special: false,
  gesture: 'none',
  confidence: 0,
  handCount: 0,
  source: 'idle',
};

export interface ArenaRenderer {
  readonly kind: 'proxy' | '3dgs';
  readonly scene: import('three').Scene;
  readonly camera: import('three').PerspectiveCamera;
  readonly renderer: import('three').WebGLRenderer;
  /** 每帧更新相机跟随、splat 动画等纯视觉状态 */
  updateVisual(dt: number, elapsed: number, playerPosition: import('three').Vector3): void;
  render(): void;
  resize(width: number, height: number): void;
  /** 在世界坐标 (x,z) 处喷涂一块颜料 */
  paintAt(x: number, z: number, radius: number, color: string): void;
  /** 当前涂色覆盖率 0..1 */
  coverage(): number;
  /** 指定位置是否涂有该颜色（站上己方颜料回墨） */
  isPaintedWith(x: number, z: number, color: string): boolean;
  /** 镜头震动 */
  shake(amount: number): void;
  /** 开局俯冲镜头 */
  playIntro(): void;
  /** 生成一小团粒子爆炸（溅墨） */
  burst(x: number, y: number, z: number, color: string, count: number, power?: number): void;
  dispose(): void;
}
