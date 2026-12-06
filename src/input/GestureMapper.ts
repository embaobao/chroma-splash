import type { GestureKind, InputFrame } from '../core/types';
import { classifyGesture, clamp, palmRoll, type Landmark } from './gestureClassifier';

export interface DetectedHand {
  landmarks: Landmark[];
  handedness: 'Left' | 'Right';
  score: number;
}

/**
 * 把 MediaPipe 的原始手部检测结果翻译成 InputFrame。
 * 采用「主手移动 + 任意手动作」的组合：
 * - 主手优先取右手（无右手时取第一只手）：张开手掌前进并倾斜转向，握拳刹车；
 * - 任意手的食指指天=喷射，竖大拇指=跳，剪刀手=换色，摇滚手势=特殊技；
 * 这样单手可完成全部操作，双手时 natural 地形成「右手走位 + 左手射击」。
 */
export class GestureMapper {
  private prevJump = false;
  private prevSwap = false;
  private turnInvert = false;

  constructor(invertTurn = false) {
    this.turnInvert = invertTurn;
  }

  setTurnInvert(value: boolean): void {
    this.turnInvert = value;
  }

  map(hands: DetectedHand[]): InputFrame {
    if (hands.length === 0) {
      this.prevJump = false;
      this.prevSwap = false;
      return this.frame(0, 0, false, false, false, false, 'none', 0, 0);
    }

    const gestures = hands.map((h) => classifyGesture(h.landmarks));
    const primaryIndex = hands.findIndex((h) => h.handedness === 'Right');
    const primary = hands[primaryIndex >= 0 ? primaryIndex : 0];
    const primaryGesture = gestures[primaryIndex >= 0 ? primaryIndex : 0];

    const move = primaryGesture === 'open' ? 1 : 0;
    let turn = 0;
    if (primaryGesture === 'open') {
      const roll = palmRoll(primary.landmarks, primary.handedness);
      turn = clamp(roll / 0.62, -1, 1) * (this.turnInvert ? -1 : 1);
      // 小角度抖动过滤
      if (Math.abs(turn) < 0.12) turn = 0;
    }

    const firing = gestures.some((g) => g === 'point');
    const special = gestures.some((g) => g === 'rock');
    const jumpNow = gestures.some((g) => g === 'thumbUp');
    const swapNow = gestures.some((g) => g === 'victory');

    const jump = jumpNow && !this.prevJump;
    const swap = swapNow && !this.prevSwap;
    this.prevJump = jumpNow;
    this.prevSwap = swapNow;

    const confidence = hands.reduce((sum, h) => sum + h.score, 0) / hands.length;
    return this.frame(move, turn, firing, jump, swap, special, primaryGesture, confidence, hands.length);
  }

  private frame(
    move: number,
    turn: number,
    firing: boolean,
    jump: boolean,
    switchColor: boolean,
    special: boolean,
    gesture: GestureKind,
    confidence: number,
    handCount: number,
  ): InputFrame {
    return { move, turn, firing, jump, switchColor, special, gesture, confidence, handCount, source: 'hand' };
  }
}
