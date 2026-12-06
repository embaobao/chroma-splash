/**
 * 自适应画质调节器。
 *
 * 目标：弱 GPU / 软件渲染下自动降低后处理与像素密度，保住帧率与操作手感；
 * 同时**绝不改变玩法**——只调渲染开销，不动任何玩法参数与降级链。
 *
 * 策略：
 * - 只降不升是危险的（一次后台抖动就会永久降级），所以保留「带锁的缓慢回升」。
 * - 每次切换后有冷却期，避免把切换本身的卡顿（着色器重编译、缓冲区重建）误判成持续低帧。
 * - 超过 250ms 的帧视为标签页挂起，不参与统计。
 */
export interface QualityLevel {
  name: string;
  /** 像素比上限（与 devicePixelRatio 取小）。 */
  pixelRatio: number;
  /** 是否启用 Bloom 后处理链。 */
  bloom: boolean;
  /** 环境 splat 数量。 */
  ambientSplats: number;
  /** 参与照明的动态点光源数量（减少会触发一次着色器重编译）。 */
  movingLights: number;
  /** 涂色纹理上传最小间隔（毫秒）。 */
  uploadIntervalMs: number;
}

export const QUALITY_LEVELS: readonly QualityLevel[] = [
  { name: 'ultra', pixelRatio: 1.75, bloom: true, ambientSplats: 1500, movingLights: 4, uploadIntervalMs: 0 },
  { name: 'high', pixelRatio: 1.25, bloom: true, ambientSplats: 1000, movingLights: 4, uploadIntervalMs: 0 },
  { name: 'medium', pixelRatio: 1.0, bloom: false, ambientSplats: 700, movingLights: 4, uploadIntervalMs: 16 },
  { name: 'low', pixelRatio: 0.85, bloom: false, ambientSplats: 400, movingLights: 2, uploadIntervalMs: 33 },
  { name: 'minimal', pixelRatio: 0.7, bloom: false, ambientSplats: 200, movingLights: 0, uploadIntervalMs: 50 },
];

/** 低于约 48fps 判定为「持续偏慢」。 */
const SLOW_FRAME_MS = 21;
/** 低于约 90fps 才允许回升（只有明显富余才升）。 */
const FAST_FRAME_MS = 11;
/** 连续偏慢多久才降一级。 */
const DEGRADE_AFTER_MS = 1200;
/** 连续富余多久才升一级。 */
const UPGRADE_AFTER_MS = 8000;
/** 每次切换后的冷却时间。 */
const COOLDOWN_MS = 2000;
/** 回升后若很快又降级，则锁定不再回升，避免来回抖动。 */
const UPGRADE_LOCK_WINDOW_MS = 6000;
const SUSPENDED_FRAME_MS = 250;

export class AdaptiveQuality {
  private level: number;
  private ema = 16.7;
  private slowSince = -1;
  private fastSince = -1;
  private cooldownUntil = 0;
  private lastUpgradeAt = -Infinity;
  private upgradeLocked = false;
  private now = 0;

  constructor(
    startLevel: number,
    private readonly floorLevel: number,
    private readonly apply: (level: QualityLevel, index: number) => void,
  ) {
    this.level = clampLevel(startLevel);
    this.apply(QUALITY_LEVELS[this.level], this.level);
  }

  get current(): number {
    return this.level;
  }

  get name(): string {
    return QUALITY_LEVELS[this.level].name;
  }

  /** 每帧调用一次，传入与上一帧的间隔（毫秒）。 */
  sample(frameMs: number): void {
    this.now += frameMs;
    if (frameMs > SUSPENDED_FRAME_MS) {
      // 标签页挂起 / 断点恢复，不计入统计。
      this.slowSince = -1;
      this.fastSince = -1;
      return;
    }
    this.ema = this.ema * 0.9 + frameMs * 0.1;
    if (this.now < this.cooldownUntil) return;

    if (this.ema > SLOW_FRAME_MS) {
      this.fastSince = -1;
      if (this.slowSince < 0) this.slowSince = this.now;
      if (this.now - this.slowSince >= DEGRADE_AFTER_MS && this.level < QUALITY_LEVELS.length - 1) {
        if (this.now - this.lastUpgradeAt < UPGRADE_LOCK_WINDOW_MS) this.upgradeLocked = true;
        this.setLevel(this.level + 1);
      }
      return;
    }

    this.slowSince = -1;
    if (this.ema < FAST_FRAME_MS && !this.upgradeLocked && this.level > this.floorLevel) {
      if (this.fastSince < 0) this.fastSince = this.now;
      if (this.now - this.fastSince >= UPGRADE_AFTER_MS) {
        this.lastUpgradeAt = this.now;
        this.setLevel(this.level - 1);
      }
    } else {
      this.fastSince = -1;
    }
  }

  private setLevel(next: number): void {
    this.level = clampLevel(next);
    this.slowSince = -1;
    this.fastSince = -1;
    this.cooldownUntil = this.now + COOLDOWN_MS;
    this.apply(QUALITY_LEVELS[this.level], this.level);
  }
}

function clampLevel(index: number): number {
  return Math.max(0, Math.min(QUALITY_LEVELS.length - 1, Math.round(index)));
}
