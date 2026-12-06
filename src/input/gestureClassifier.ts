import type { GestureKind } from '../core/types';

export interface Landmark {
  x: number;
  y: number;
  z: number;
}

const planarDistance = (a: Landmark, b: Landmark): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

/** 非拇指：指尖到手腕的距离应显著大于指根关节到手腕的距离。 */
function fingerExtended(lm: Landmark[], tip: number, pip: number): boolean {
  return planarDistance(lm[tip], lm[0]) > planarDistance(lm[pip], lm[0]) * 1.12;
}

/** 拇指：用指尖/指节到小指根部的距离比较，避免手掌朝向影响判断。 */
function thumbExtended(lm: Landmark[]): boolean {
  return planarDistance(lm[4], lm[17]) > planarDistance(lm[3], lm[17]) * 1.06;
}

/**
 * 纯几何手势分类器。相比 Gesture Recognizer 模型：
 * - 不需要额外下载 .task 模型；
 * - 手势定义完全透明，便于 agent 调参与扩展；
 * - 21 个关键点已经足够覆盖 MVP 需要的 6 类离散手势。
 */
export function classifyGesture(lm: Landmark[]): GestureKind {
  if (!lm || lm.length < 21) return 'none';

  const thumb = thumbExtended(lm);
  const index = fingerExtended(lm, 8, 6);
  const middle = fingerExtended(lm, 12, 10);
  const ring = fingerExtended(lm, 16, 14);
  const pinky = fingerExtended(lm, 20, 18);

  if (index && middle && ring && pinky) return 'open';

  if (!index && !middle && !ring && !pinky) {
    return thumb ? 'thumbUp' : 'fist';
  }

  if (thumb && index && !middle && !ring && pinky) return 'rock';
  if (index && !middle && !ring && !pinky) return 'point';
  if (index && middle && !ring && !pinky) return 'victory';

  return 'unknown';
}

/**
 * 转向角：由食指根(5)→小指根(17)的掌宽向量相对水平线的滚转角得到。
 * 正值表示掌宽向量顺时针倾斜。左右手符号相反，故按 handedness 取反。
 */
export function palmRoll(lm: Landmark[], handedness: 'Left' | 'Right'): number {
  if (!lm || lm.length < 21) return 0;
  const a = lm[5];
  const b = lm[17];
  let roll = Math.atan2(b.y - a.y, b.x - a.x);
  // 归一到 [-PI, PI]
  if (roll > Math.PI) roll -= Math.PI * 2;
  if (roll < -Math.PI) roll += Math.PI * 2;
  return handedness === 'Left' ? -roll : roll;
}

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export const HAND_CONNECTIONS: ReadonlyArray<readonly [number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20], [0, 17],
];
