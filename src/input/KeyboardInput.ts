import type { InputFrame, InputSource } from '../core/types';

/**
 * 完整的键盘降级输入。没有摄像头、模型加载失败或只想快速试玩时，
 * 用同一套 InputFrame 驱动游戏，保证 MVP 永远可运行。
 */
export class KeyboardInput implements InputSource {
  readonly source = 'keyboard' as const;
  readonly label = 'Keyboard fallback';

  private pressed = new Set<string>();
  private prevJump = false;
  private prevSwap = false;
  private frame: InputFrame;

  constructor(private readonly target: HTMLElement | Window = window) {
    this.frame = this.build(false, false);
    target.addEventListener('keydown', this.onKeyDown as EventListener);
    target.addEventListener('keyup', this.onKeyUp as EventListener);
    window.addEventListener('blur', this.onBlur);
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) event.preventDefault();
    this.pressed.add(key);
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.pressed.delete(event.key.toLowerCase());
  };

  private onBlur = (): void => {
    this.pressed.clear();
  };

  async start(): Promise<void> {
    this.frame = this.build(false, false);
  }

  poll(): InputFrame {
    const jumpNow = this.pressed.has(' ');
    const swapNow = this.pressed.has('k');
    this.frame = this.build(jumpNow && !this.prevJump, swapNow && !this.prevSwap);
    this.prevJump = jumpNow;
    this.prevSwap = swapNow;
    return this.frame;
  }

  private build(jump: boolean, switchColor: boolean): InputFrame {
    const forward = this.pressed.has('w') || this.pressed.has('arrowup');
    const backward = this.pressed.has('s') || this.pressed.has('arrowdown');
    const left = this.pressed.has('a') || this.pressed.has('arrowleft');
    const right = this.pressed.has('d') || this.pressed.has('arrowright');
    return {
      move: forward ? 1 : backward ? -0.55 : 0,
      turn: (right ? 1 : 0) - (left ? 1 : 0),
      firing: this.pressed.has('j'),
      jump,
      switchColor,
      special: this.pressed.has('l'),
      gesture: forward ? 'open' : this.pressed.has('j') ? 'point' : 'none',
      confidence: 1,
      handCount: 0,
      source: 'keyboard',
    };
  }

  stop(): void {
    this.target.removeEventListener('keydown', this.onKeyDown as EventListener);
    this.target.removeEventListener('keyup', this.onKeyUp as EventListener);
    window.removeEventListener('blur', this.onBlur);
    this.pressed.clear();
  }
}
