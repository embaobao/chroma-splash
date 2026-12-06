import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';
import { perf } from '../core/Perf';
import type { InputFrame, InputSource } from '../core/types';
import { GestureMapper, type DetectedHand } from './GestureMapper';
import { HAND_CONNECTIONS, type Landmark } from './gestureClassifier';
import type { WorkerOutbound } from './handLandmarker.worker';

const LOCAL_MODEL = '/models/hand_landmarker.task';
const LOCAL_WASM = '/wasm';
const CDN_WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.3.0/wasm';
const CDN_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

/** Worker 初始化超时：超时即回退主线程推理，不阻塞玩家进入游戏。 */
const WORKER_INIT_TIMEOUT = 25_000;
/**
 * 推理时间预算占比：目标是不让推理占用超过约 30% 的时间。
 * 例：单次推理 7.5ms → 最小间隔 25ms（40Hz）；单次 30ms → 100ms（10Hz）。
 */
const INFERENCE_BUDGET_RATIO = 0.3;
const MIN_INTERVAL_FLOOR = 16;
const MIN_INTERVAL_CEIL = 120;
/**
 * 何时把推理搬到 Worker：主线程单次推理的滑动均值超过该值。
 *
 * 实测在独显上主线程 GPU delegate 约 9ms，帧预算内完全够用；而 Worker 方案要额外
 * 走 `createImageBitmap(video)`，会让游戏开局头 2 秒出现数次 400~600ms 的卡顿。
 * 因此默认先用主线程推理，只有真的撑不住帧预算时才升级到 Worker。
 */
const WORKER_SWITCH_MS = 10;
/** 需要连续这么多帧都超标才升级，避免偶发抖动触发。 */
const WORKER_SWITCH_SAMPLES = 30;

interface MpResult {
  landmarks: Landmark[][];
  handedness: Array<Array<{ categoryName: string; score: number }>>;
}

interface Assets {
  wasm: string;
  model: string;
}

export interface HandInputOptions {
  video: HTMLVideoElement;
  overlay: HTMLCanvasElement;
  onStatus?: (message: string) => void;
  invertTurn?: boolean;
  /** 推理后端：默认先试 GPU 再回退 CPU；可用 ?delegate=CPU 强制 CPU 做问题定位。 */
  delegate?: 'GPU' | 'CPU';
  /** 强制使用主线程推理（调试用）。默认先主线程，超预算再自动升级到 Worker。 */
  disableWorker?: boolean;
  /** 从一开始就使用 Worker 推理（调试用）。 */
  forceWorker?: boolean;
}

export type HandInputFailurePhase = 'camera' | 'model' | 'unknown';

/** 让上层能明确区分「摄像头不可用」与「模型加载失败」，并展示根因。 */
export class HandInputError extends Error {
  constructor(
    readonly phase: HandInputFailurePhase,
    message: string,
  ) {
    super(message);
    this.name = 'HandInputError';
  }
}

/**
 * MediaPipe Hand Landmarker 输入源。
 *
 * 性能要点（详见 docs/PERFORMANCE.md）：
 * 1. 推理默认跑在 Worker 里，主线程只负责 `createImageBitmap()` 调度与结果映射；
 *    Worker 不可用时自动回退主线程同步推理，再失败才抛错给上层降级到键盘。
 * 2. 用 `requestVideoFrameCallback` 判断「摄像头是否真的来了新帧」，
 *    避免原先 `video.currentTime` 几乎每帧都变化导致的 60Hz 过量推理。
 * 3. 自适应节流：按实测单次推理耗时反推最小推理间隔，慢机自动降频而不是卡帧。
 * 4. 上升沿动作（跳跃 / 换色）做锁存，保证 Worker 异步结果不会丢边沿。
 */
export class HandGestureInput implements InputSource {
  readonly source = 'hand' as const;
  readonly label = 'MediaPipe Hand Landmarker';

  private landmarker: HandLandmarker | null = null;
  private worker: Worker | null = null;
  private stream: MediaStream | null = null;
  private mapper: GestureMapper;
  private lastFrame: InputFrame;
  /** poll() 实际返回的帧对象，复用以避免每帧分配。 */
  private readonly outputFrame: InputFrame;
  private lastVideoTime = -1;
  private lastTimestamp = 0;
  private lastHands: DetectedHand[] = [];
  private hadHands = false;

  // —— 调度状态 ——
  private newVideoFrame = true;
  private videoFrameHandle = 0;
  private hasVideoFrameCallback = false;
  private workerBusy = false;
  private lastInferenceAt = -Infinity;
  private minIntervalMs = 0;
  private inferenceEma = 8;
  private latchedJump = false;
  private latchedSwitch = false;
  private disposed = false;
  private workerRequested = false;
  private slowSamples = 0;

  constructor(private readonly options: HandInputOptions) {
    this.mapper = new GestureMapper(options.invertTurn ?? false);
    this.lastFrame = this.mapper.map([]);
    this.outputFrame = { ...this.lastFrame };
  }

  setTurnInvert(value: boolean): void {
    this.mapper.setTurnInvert(value);
  }

  async start(): Promise<void> {
    this.disposed = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new HandInputError(
        'camera',
        '当前页面环境不提供摄像头接口（需要 HTTPS 或 localhost，且页面不能处于受限 iframe 中）',
      );
    }

    this.options.onStatus?.('请求摄像头权限…');
    const mediaPromise = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
    });
    let timeoutId = 0;
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = window.setTimeout(() => reject(new Error('TIMEOUT')), 12000);
    });
    try {
      this.stream = await Promise.race([mediaPromise, timeout]);
      window.clearTimeout(timeoutId);
    } catch (error) {
      window.clearTimeout(timeoutId);
      if (error instanceof Error && error.message === 'TIMEOUT') {
        // 超时后权限可能又被允许，关掉迟到的流，避免后台占用摄像头。
        void mediaPromise.then((stream) => stream.getTracks().forEach((track) => track.stop())).catch(() => {});
        throw new HandInputError(
          'camera',
          '摄像头权限请求超时，请检查浏览器地址栏权限提示或系统隐私设置',
        );
      }
      const name = error instanceof DOMException ? error.name : '';
      const detail =
        name === 'NotAllowedError'
          ? '权限被拒绝，请在地址栏允许摄像头'
          : name === 'NotFoundError'
            ? '未检测到摄像头设备'
            : name === 'NotReadableError'
              ? '摄像头被其他程序占用'
              : name === 'OverconstrainedError'
                ? '摄像头不支持请求的分辨率'
                : String(error);
      throw new HandInputError('camera', `摄像头不可用：${detail}`);
    }

    const { video } = this.options;
    video.srcObject = this.stream;
    try {
      await video.play();
    } catch (error) {
      throw new HandInputError('camera', `视频播放失败：${String(error)}`);
    }
    this.armVideoFrameCallback();

    this.options.onStatus?.('加载手部关键点模型…');
    const assets = await this.resolveAssets();
    let modelError: unknown = null;
    if (this.options.forceWorker && !this.options.disableWorker) {
      try {
        await this.startWorker(assets);
      } catch (error) {
        console.warn('[Chroma Splash] 推理 Worker 不可用，回退主线程推理：', error);
        this.teardownWorker();
      }
    }
    if (!this.worker) {
      try {
        this.landmarker = await this.createLandmarker(assets);
        this.warmUpInline();
      } catch (error) {
        modelError = error;
      }
    }
    if (!this.worker && !this.landmarker) {
      // 模型失败时释放摄像头，避免后台占用设备。
      this.stop();
      throw new HandInputError(
        'model',
        `模型加载失败：${modelError instanceof Error ? modelError.message : String(modelError)}`,
      );
    }
    this.options.onStatus?.('手势追踪已就绪 · 张开手掌开始移动');
  }

  private async resolveAssets(): Promise<Assets[]> {
    const candidates: Assets[] = [];
    try {
      const response = await fetch(LOCAL_MODEL, { method: 'HEAD', cache: 'no-store' });
      const type = response.headers.get('content-type') ?? '';
      const length = Number(response.headers.get('content-length') ?? 0);
      if (response.ok && !type.includes('text/html') && length > 100_000) {
        candidates.push({ wasm: LOCAL_WASM, model: LOCAL_MODEL });
      }
    } catch {
      // 本地资产不存在，走 CDN
    }
    candidates.push({ wasm: CDN_WASM, model: CDN_MODEL });
    return candidates;
  }

  private delegates(): ReadonlyArray<'GPU' | 'CPU'> {
    return this.options.delegate ? [this.options.delegate] : ['GPU', 'CPU'];
  }

  private async createLandmarker(assets: Assets[]): Promise<HandLandmarker> {
    let lastError: unknown = new Error('无法加载 Hand Landmarker');

    for (const candidate of assets) {
      for (const delegate of this.delegates()) {
        try {
          const fileset = await FilesetResolver.forVisionTasks(candidate.wasm);
          return await HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: candidate.model, delegate },
            runningMode: 'VIDEO',
            numHands: 2,
            minHandDetectionConfidence: 0.55,
            minHandPresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
        } catch (error) {
          lastError = error;
        }
      }
    }
    throw lastError;
  }

  /** 在 Worker 中创建推理器；任何失败都抛给调用方，由其回退主线程。 */
  private async startWorker(assets: Assets[]): Promise<void> {
    if (typeof Worker === 'undefined' || typeof createImageBitmap !== 'function') {
      throw new Error('当前环境不支持 Worker / createImageBitmap');
    }
    let lastError: unknown = new Error('Worker 初始化失败');
    for (const candidate of assets) {
      const worker = new Worker(new URL('./handLandmarker.worker.ts', import.meta.url), {
        type: 'module',
      });
      try {
        await new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => reject(new Error('Worker 初始化超时')), WORKER_INIT_TIMEOUT);
          const onMessage = (event: MessageEvent<WorkerOutbound>): void => {
            const message = event.data;
            if (message.type === 'ready') {
              window.clearTimeout(timer);
              worker.removeEventListener('message', onMessage);
              worker.removeEventListener('error', onError);
              resolve();
            } else if (message.type === 'error') {
              window.clearTimeout(timer);
              worker.removeEventListener('message', onMessage);
              worker.removeEventListener('error', onError);
              reject(new Error(message.message));
            }
          };
          const onError = (event: ErrorEvent): void => {
            window.clearTimeout(timer);
            worker.removeEventListener('message', onMessage);
            worker.removeEventListener('error', onError);
            reject(new Error(event.message || 'Worker 脚本加载失败'));
          };
          worker.addEventListener('message', onMessage);
          worker.addEventListener('error', onError);
          worker.postMessage({
            type: 'init',
            wasm: candidate.wasm,
            model: candidate.model,
            delegate: this.options.delegate ?? null,
          });
        });
        worker.addEventListener('message', this.onWorkerMessage);
        this.worker = worker;
        await this.warmUpWorker(worker);
        return;
      } catch (error) {
        lastError = error;
        console.warn(
          `[Chroma Splash] 推理 Worker 资产不可用（wasm=${candidate.wasm}）：`,
          error instanceof Error ? error.message : String(error),
        );
        worker.terminate();
      }
    }
    throw lastError;
  }

  /**
   * 预热：用空白位图跑一次推理，把 GPU delegate 的着色器编译（实测首次可达 2s）
   * 挡在「加载模型」阶段，避免玩家第一次做手势时掉帧。
   */
  private async warmUpWorker(worker: Worker): Promise<void> {
    // 优先用真实视频帧预热：createImageBitmap(video) 首次调用会建立 GPU 读回通道，
    // 用空白 canvas 预热覆盖不到这段一次性开销。
    const { video } = this.options;
    let bitmap: ImageBitmap;
    try {
      bitmap = video.readyState >= 2 ? await createImageBitmap(video) : await createImageBitmap(this.blankCanvas());
    } catch {
      bitmap = await createImageBitmap(this.blankCanvas());
    }
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        worker.removeEventListener('message', onMessage);
        resolve();
      }, 10_000);
      const onMessage = (event: MessageEvent<WorkerOutbound>): void => {
        if (event.data.type !== 'warmed' && event.data.type !== 'error') return;
        window.clearTimeout(timer);
        worker.removeEventListener('message', onMessage);
        resolve();
      };
      worker.addEventListener('message', onMessage);
      worker.postMessage({ type: 'warmup', bitmap, timestamp: performance.now() }, [bitmap]);
    });
  }

  private blankCanvas(): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    return canvas;
  }

  private readonly onWorkerMessage = (event: MessageEvent<WorkerOutbound>): void => {
    const message = event.data;
    if (message.type === 'result') {
      this.workerBusy = false;
      perf.recordInference(message.ms);
      this.adaptInterval(message.ms);
      this.applyResult(message.landmarks, message.handedness);
    } else if (message.type === 'error') {
      this.workerBusy = false;
      console.warn('[Chroma Splash] 推理 Worker 报错：', message.message);
    }
  };

  private teardownWorker(): void {
    if (!this.worker) return;
    this.worker.removeEventListener('message', this.onWorkerMessage);
    this.worker.postMessage({ type: 'close' });
    this.worker.terminate();
    this.worker = null;
    this.workerBusy = false;
  }

  /** 用 requestVideoFrameCallback 精确判断「摄像头来了新帧」；不支持时退化为时间戳比较。 */
  private armVideoFrameCallback(): void {
    const video = this.options.video as HTMLVideoElement & {
      requestVideoFrameCallback?: (callback: () => void) => number;
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    if (typeof video.requestVideoFrameCallback !== 'function') return;
    this.hasVideoFrameCallback = true;
    const onFrame = (): void => {
      if (this.disposed) return;
      this.newVideoFrame = true;
      this.videoFrameHandle = video.requestVideoFrameCallback!(onFrame);
    };
    this.videoFrameHandle = video.requestVideoFrameCallback(onFrame);
  }

  /** 按实测推理耗时反推最小推理间隔，让慢机自动降频而不是每帧卡顿。 */
  private adaptInterval(ms: number): void {
    this.inferenceEma = this.inferenceEma * 0.8 + ms * 0.2;
    this.minIntervalMs = Math.min(
      MIN_INTERVAL_CEIL,
      Math.max(MIN_INTERVAL_FLOOR, this.inferenceEma / INFERENCE_BUDGET_RATIO),
    );
  }

  /** 主线程推理持续超出帧预算时，异步升级到 Worker（不阻塞当前帧）。 */
  private considerWorkerUpgrade(gapMs: number): void {
    if (this.worker || this.workerRequested || this.options.disableWorker) return;
    // 背靠背连续推理（无头测试的确定性步进、标签页恢复后的追帧）会抬高单次耗时，
    // 但那不代表真实帧预算不够，所以只统计「按节流节奏正常间隔」的样本。
    if (gapMs < MIN_INTERVAL_FLOOR * 1.5) return;
    if (this.inferenceEma <= WORKER_SWITCH_MS) {
      this.slowSamples = 0;
      return;
    }
    if (++this.slowSamples < WORKER_SWITCH_SAMPLES) return;
    this.workerRequested = true;
    void this.upgradeToWorker();
  }

  private async upgradeToWorker(): Promise<void> {
    try {
      const assets = await this.resolveAssets();
      await this.startWorker(assets);
      // Worker 就绪后释放主线程推理器，避免两套 GPU 资源同时占用。
      this.landmarker?.close();
      this.landmarker = null;
      this.slowSamples = 0;
      console.info('[Chroma Splash] 推理耗时超出帧预算，已切换到 Worker 推理');
    } catch (error) {
      console.warn('[Chroma Splash] 升级到 Worker 推理失败，继续使用主线程推理：', error);
      this.teardownWorker();
    }
  }

  private applyResult(
    landmarks: Landmark[][],
    handedness: Array<Array<{ categoryName: string; score: number }>>,
  ): void {
    this.lastHands = (landmarks ?? []).map((hand, index): DetectedHand => {
      const info = handedness?.[index]?.[0];
      return {
        landmarks: hand,
        handedness: info?.categoryName === 'Left' ? 'Left' : 'Right',
        score: info?.score ?? 1,
      };
    });
    const mapped = this.mapper.map(this.lastHands);
    // 上升沿动作锁存：Worker 结果可能在两次 poll() 之间连续到达，不能丢边沿。
    this.latchedJump ||= mapped.jump;
    this.latchedSwitch ||= mapped.switchColor;
    this.lastFrame = mapped;
    if (this.lastHands.length > 0 || this.hadHands) this.drawOverlay();
    this.hadHands = this.lastHands.length > 0;
  }

  poll(_now: number): InputFrame {
    const { video } = this.options;
    if (!this.hasVideoFrameCallback && video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = video.currentTime;
      this.newVideoFrame = true;
    }

    if (this.newVideoFrame && performance.now() - this.lastInferenceAt >= this.minIntervalMs) {
      if (this.worker) {
        if (!this.workerBusy) this.requestWorkerFrame(video);
      } else if (this.landmarker && video.readyState >= 2) {
        this.runInlineInference(video);
      }
    }

    const output = this.outputFrame;
    output.move = this.lastFrame.move;
    output.turn = this.lastFrame.turn;
    output.firing = this.lastFrame.firing;
    output.special = this.lastFrame.special;
    output.gesture = this.lastFrame.gesture;
    output.confidence = this.lastFrame.confidence;
    output.handCount = this.lastFrame.handCount;
    output.source = this.lastFrame.source;
    output.jump = this.latchedJump;
    output.switchColor = this.latchedSwitch;
    this.latchedJump = false;
    this.latchedSwitch = false;
    return output;
  }

  private requestWorkerFrame(video: HTMLVideoElement): void {
    this.newVideoFrame = false;
    this.workerBusy = true;
    this.lastInferenceAt = performance.now();
    const worker = this.worker;
    if (!worker) {
      this.workerBusy = false;
      return;
    }
    createImageBitmap(video)
      .then((bitmap) => {
        if (this.worker !== worker || this.disposed) {
          bitmap.close();
          this.workerBusy = false;
          return;
        }
        worker.postMessage({ type: 'frame', id: 0, bitmap, timestamp: performance.now() }, [bitmap]);
      })
      .catch((error) => {
        this.workerBusy = false;
        console.warn('[Chroma Splash] 取帧失败：', error);
      });
  }

  /** 主线程推理路径的预热：先跑一次，吸收着色器编译开销。 */
  private warmUpInline(): void {
    const { video } = this.options;
    if (!this.landmarker || video.readyState < 2) return;
    try {
      this.landmarker.detectForVideo(video, 1);
      this.lastTimestamp = 1;
    } catch (error) {
      console.warn('[Chroma Splash] 推理预热失败：', error);
    }
  }

  private runInlineInference(video: HTMLVideoElement): void {
    this.newVideoFrame = false;
    const now = performance.now();
    const gap = now - this.lastInferenceAt;
    this.lastInferenceAt = now;
    const timestamp = Math.max(now, this.lastTimestamp + 1);
    this.lastTimestamp = timestamp;
    const started = performance.now();
    const raw = this.landmarker!.detectForVideo(video, timestamp) as unknown as MpResult;
    const ms = performance.now() - started;
    perf.recordInference(ms);
    this.adaptInterval(ms);
    this.considerWorkerUpgrade(gap);
    this.applyResult(raw.landmarks ?? [], raw.handedness ?? []);
  }

  private drawOverlay(): void {
    const canvas = this.options.overlay;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    for (const hand of this.lastHands) {
      const color = hand.handedness === 'Left' ? '#ffe45e' : '#25e7d6';
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.9;
      for (const [start, end] of HAND_CONNECTIONS) {
        const a = hand.landmarks[start];
        const b = hand.landmarks[end];
        if (!a || !b) continue;
        ctx.beginPath();
        ctx.moveTo(a.x * width, a.y * height);
        ctx.lineTo(b.x * width, b.y * height);
        ctx.stroke();
      }
      ctx.fillStyle = '#ff3ea5';
      for (const point of hand.landmarks) {
        ctx.beginPath();
        ctx.arc(point.x * width, point.y * height, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  stop(): void {
    this.disposed = true;
    const video = this.options.video as HTMLVideoElement & {
      cancelVideoFrameCallback?: (handle: number) => void;
    };
    if (this.hasVideoFrameCallback && typeof video.cancelVideoFrameCallback === 'function') {
      video.cancelVideoFrameCallback(this.videoFrameHandle);
    }
    this.teardownWorker();
    this.landmarker?.close();
    this.landmarker = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.options.video.srcObject = null;
  }
}
