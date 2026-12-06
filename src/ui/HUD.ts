import type { GestureKind, InputFrame, InputSourceKind } from '../core/types';

const GESTURE_INFO: Record<GestureKind, { icon: string; name: string; hint: string }> = {
  none: { icon: '✋', name: '未检测到手', hint: '把手放进摄像头画面' },
  open: { icon: '✋', name: '张开手掌 · 移动', hint: '左右倾斜手掌即可转向' },
  fist: { icon: '✊', name: '握拳 · 刹车', hint: '松开手掌继续前进' },
  point: { icon: '☝', name: '食指指天 · 喷射', hint: '持续指向即可连续喷射' },
  thumbUp: { icon: '👍', name: '竖大拇指 · 跳跃', hint: '收起再竖起可再次跳跃' },
  victory: { icon: '✌', name: '剪刀手 · 换色', hint: '切换霓虹颜料配色' },
  rock: { icon: '🤟', name: '摇滚手势 · 特殊技', hint: '旋转喷射大范围涂色' },
  unknown: { icon: '🤔', name: '手势未识别', hint: '尝试更清晰地张开或收拢手指' },
};

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少 HUD 元素 #${id}`);
  return node as T;
}

export interface ResultData {
  coverage: number;
  hits: number;
  maxCombo: number;
  victory: boolean;
  rank: string;
  reward: string;
}

export type GameMode = 'turf' | 'target';

export class HUD {
  private readonly hud = el<HTMLDivElement>('hud');
  private readonly time = el<HTMLElement>('stat-time');
  private readonly coverage = el<HTMLElement>('stat-coverage');
  private readonly coverageFill = el<HTMLDivElement>('coverage-fill');
  private readonly goalStatus = el<HTMLElement>('goal-status');
  private readonly goalText = el<HTMLElement>('goal-text');
  private readonly score = el<HTMLElement>('stat-score');
  private readonly combo = el<HTMLDivElement>('combo');
  private readonly comboCount = el<HTMLElement>('combo-count');
  private readonly gestureIcon = el<HTMLElement>('gesture-icon');
  private readonly gestureName = el<HTMLElement>('gesture-name');
  private readonly gestureHint = el<HTMLElement>('gesture-hint');
  private readonly gestureConfidence = el<HTMLDivElement>('gesture-confidence');
  private readonly fps = el<HTMLElement>('fps');
  private readonly inputMode = el<HTMLElement>('input-mode');
  private readonly cameraStatus = el<HTMLElement>('camera-status');
  private readonly inkValue = el<HTMLElement>('ink-value');
  private readonly inkFill = el<HTMLDivElement>('ink-fill');
  private readonly chargeValue = el<HTMLElement>('charge-value');
  private readonly chargeFill = el<HTMLDivElement>('charge-fill');
  private readonly specialReady = el<HTMLDivElement>('special-ready');
  private readonly crosshair = el<HTMLDivElement>('crosshair');
  private readonly countdown = el<HTMLDivElement>('countdown');
  private readonly countdownNum = el<HTMLElement>('countdown-num');
  private readonly floatTexts = el<HTMLDivElement>('float-texts');
  private readonly toastEl = el<HTMLDivElement>('toast');
  private readonly controlKeys = el<HTMLElement>('control-keys');
  private readonly result = el<HTMLDivElement>('result-overlay');

  private toastTimer = 0;
  private lastCountdown: number | null = null;
  private tutorialTip: HTMLDivElement | null = null;
  /** 上一次写入 DOM 的值：HUD 每帧都会被调用，值没变就不碰 DOM，避免无谓的样式重算。 */
  private lastGestureKey = '';
  private lastConfidence = -1;
  private lastInk = -1;
  private lastCharge = -1;
  private lastCrosshair: boolean | null = null;
  private lastSpecialReady: boolean | null = null;

  show(): void {
    this.hud.classList.remove('hidden');
  }

  setGoal(mode: GameMode): void {
    this.goalText.textContent = mode === 'turf' ? '目标 60%' : '目标 20 命中';
  }

  showTutorialTip(text: string): void {
    if (!this.tutorialTip) {
      this.tutorialTip = document.createElement('div');
      this.tutorialTip.className = 'tutorial-tip';
      this.hud.appendChild(this.tutorialTip);
    }
    this.tutorialTip.textContent = text;
    this.tutorialTip.classList.remove('hidden');
  }

  hideTutorialTip(): void {
    this.tutorialTip?.classList.add('hidden');
  }

  setInputMode(mode: InputSourceKind): void {
    this.inputMode.textContent = mode === 'hand' ? 'HAND' : 'KEYBOARD';
    this.controlKeys.textContent =
      mode === 'hand'
        ? '✋ 移动/转向 · ☝ 喷射 · 👍 跳 · ✌ 换色 · 🤟 特殊技'
        : 'WASD 移动 · J 喷射 · 空格 跳跃 · K 换色 · L 特殊技';
  }

  setGesture(frame: InputFrame): void {
    const key =
      frame.source === 'keyboard' && frame.gesture === 'none'
        ? 'keyboard'
        : `${frame.gesture}|${frame.handCount}`;
    if (key !== this.lastGestureKey) {
      this.lastGestureKey = key;
      if (key === 'keyboard') {
        this.gestureIcon.textContent = '⌨';
        this.gestureName.textContent = '键盘输入';
        this.gestureHint.textContent = 'WASD 移动 · J 喷射 · 空格跳';
      } else {
        const info = GESTURE_INFO[frame.gesture] ?? GESTURE_INFO.unknown;
        this.gestureIcon.textContent = info.icon;
        this.gestureName.textContent = info.name;
        this.gestureHint.textContent =
          frame.handCount > 1 ? `${info.hint} · ${frame.handCount} 只手` : info.hint;
      }
    }
    const confidence = Math.round(frame.source === 'hand' ? frame.confidence * 100 : 100);
    if (confidence !== this.lastConfidence) {
      this.lastConfidence = confidence;
      this.gestureConfidence.style.width = `${confidence}%`;
    }
  }

  setStats(timeLeft: number, coverage: number, hits: number, combo: number, reachedGoal: boolean): void {
    this.time.textContent = String(Math.max(0, Math.ceil(timeLeft)));
    const percent = Math.round(coverage * 100);
    this.coverage.textContent = `${percent}%`;
    this.coverageFill.style.width = `${percent}%`;
    this.goalStatus.textContent = reachedGoal ? '目标达成 ✓' : '进行中';
    this.goalStatus.style.color = reachedGoal ? 'var(--cyan)' : '';
    this.score.textContent = String(hits);
    if (combo >= 2) {
      this.combo.classList.remove('hidden');
      this.comboCount.textContent = String(combo);
    } else {
      this.combo.classList.add('hidden');
    }
  }

  setResources(ink: number, charge: number): void {
    const inkPercent = Math.round(ink * 100);
    if (inkPercent !== this.lastInk) {
      this.lastInk = inkPercent;
      this.inkValue.textContent = `${inkPercent}%`;
      this.inkFill.style.width = `${inkPercent}%`;
    }
    const chargePercent = Math.round(charge * 100);
    if (chargePercent !== this.lastCharge) {
      this.lastCharge = chargePercent;
      this.chargeValue.textContent = `${chargePercent}%`;
      this.chargeFill.style.width = `${chargePercent}%`;
    }
    const ready = charge >= 1;
    if (ready !== this.lastSpecialReady) {
      this.lastSpecialReady = ready;
      this.specialReady.classList.toggle('hidden', !ready);
    }
  }

  setCrosshair(firing: boolean): void {
    if (firing === this.lastCrosshair) return;
    this.lastCrosshair = firing;
    this.crosshair.classList.toggle('firing', firing);
  }

  setCountdown(value: number | null): void {
    if (value === this.lastCountdown) return;
    this.lastCountdown = value;
    if (value === null || value <= 0) {
      this.countdown.classList.add('hidden');
      return;
    }
    this.countdownNum.textContent = String(value);
    this.countdown.classList.remove('hidden');
    // 重播弹出动画
    this.countdown.style.animation = 'none';
    void this.countdown.offsetHeight;
    this.countdown.style.animation = '';
  }

  setFps(value: number): void {
    this.fps.textContent = `${value} FPS`;
  }

  setCameraStatus(message: string): void {
    this.cameraStatus.textContent = message;
  }

  floatText(text: string, x: number, y: number, color = '#ffe45e'): void {
    const node = document.createElement('div');
    node.className = 'float-text';
    node.textContent = text;
    node.style.left = `${x}px`;
    node.style.top = `${y}px`;
    node.style.color = color;
    this.floatTexts.appendChild(node);
    window.setTimeout(() => node.remove(), 1150);
  }

  toast(message: string, duration = 2600): void {
    this.toastEl.textContent = message;
    this.toastEl.style.opacity = '1';
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toastEl.style.opacity = '0';
    }, duration);
  }

  showResult(data: ResultData): void {
    el<HTMLElement>('result-coverage').textContent = `${Math.round(data.coverage * 100)}%`;
    el<HTMLElement>('result-hits').textContent = String(data.hits);
    el<HTMLElement>('result-combo').textContent = String(data.maxCombo);
    el<HTMLElement>('result-title').textContent = data.victory ? 'VICTORY' : 'TIME UP';
    el<HTMLElement>('result-title').style.color = data.victory ? 'var(--cyan)' : 'var(--pink)';
    el<HTMLElement>('result-rank').textContent = data.rank;
    el<HTMLElement>('result-reward').textContent = data.reward;
    this.result.classList.remove('hidden');
  }

  hideResult(): void {
    this.result.classList.add('hidden');
  }
}
