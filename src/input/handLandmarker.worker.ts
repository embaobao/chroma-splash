/// <reference lib="webworker" />
import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

/**
 * 手部关键点推理 Worker。
 *
 * 背景：MediaPipe 的 `detectForVideo()` 是同步调用，放在主线程会与 rAF 渲染串行抢占
 * 帧预算（实测 GPU delegate 在高端独显上 7.5ms/次，CPU delegate 或核显会到 20~60ms）。
 * 把推理搬进 Worker 后，主线程每帧只剩 `createImageBitmap()` 的调度成本，
 * 渲染帧节奏不再被推理卡住。
 *
 * 注意：module worker 里没有可用的 `importScripts`（调用会抛 TypeError），
 * MediaPipe 的加载器会自动回退到动态 `import()`，因此必须使用 `useModule: true`
 * 的 wasm 变体（vision_wasm_module_internal.js）。
 *
 * 另一个坑：Vite 的 import 分析会把 MediaPipe 内部的 `import(url)` 改写成
 * `import(__vite__injectQuery(url, 'import'))`，给 URL 加上 `?import`，
 * 于是 `/public` 下的 wasm loader 被当成源码模块加载并抛 ERR_LOAD_PUBLIC_URL
 * （「This file is in /public ... should not be imported from source code」）。
 * MediaPipe 在回退动态 import 之前会先看 `self.import`，所以下面用带
 * `@vite-ignore` 的垫片接管，让浏览器直接向 public 静态目录请求原始文件。
 */

/**
 * 接管 MediaPipe 的 wasm loader 动态导入，避免被 Vite 的 import 分析改写。
 * 只在 module worker 里需要；主线程走 `<script>` 标签，不受影响。
 *
 * 这里刻意用 `new Function` 构造原生 `import()`：即使在 import 参数里写了
 * `@vite-ignore` 注释，Vite 8 仍会把 `import(url)` 改写成
 * `import(__vite__injectQuery(url, 'import'))`，加了 `?import` 之后 public 下的文件
 * 就会加载失败。字符串里的 import 分析器看不到，因此能原样交给浏览器，
 * 向 public 静态目录请求原始文件。
 */
const nativeImport = new Function('url', 'return import(url)') as (url: string) => Promise<unknown>;
// 无条件覆盖：Vite 的 worker 客户端可能已经注入了一个会追加 `?import` 的 self.import，
// 那正是导致 public 资源加载失败的版本。
(self as unknown as { import?: unknown }).import = nativeImport;

export interface WorkerInitMessage {
  type: 'init';
  wasm: string;
  model: string;
}

export interface WorkerFrameMessage {
  type: 'frame';
  id: number;
  bitmap: ImageBitmap;
  timestamp: number;
}

export interface WorkerCloseMessage {
  type: 'close';
}

/**
 * 预热消息：用一张空白位图跑一次完整推理，让 GPU delegate 的着色器编译
 * 发生在「加载模型」阶段，而不是玩家第一次做手势时卡一下（实测首次推理可达 2s）。
 */
export interface WorkerWarmupMessage {
  type: 'warmup';
  bitmap: ImageBitmap;
  timestamp: number;
}

export type WorkerInbound =
  | WorkerInitMessage
  | WorkerFrameMessage
  | WorkerCloseMessage
  | WorkerWarmupMessage;

export type WorkerOutbound =
  | { type: 'ready'; delegate: 'GPU' | 'CPU' }
  | { type: 'warmed' }
  | { type: 'error'; message: string }
  | {
      type: 'result';
      id: number;
      landmarks: Array<Array<{ x: number; y: number; z: number }>>;
      handedness: Array<Array<{ categoryName: string; score: number }>>;
      ms: number;
    };

let landmarker: HandLandmarker | null = null;
let lastTimestamp = 0;

async function createLandmarker(wasm: string, model: string): Promise<HandLandmarker> {
  let lastError: unknown = new Error('无法加载 Hand Landmarker');
  for (const delegate of ['GPU', 'CPU'] as const) {
    try {
      const fileset = await FilesetResolver.forVisionTasks(wasm, true);
      const created = await HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: model, delegate },
        runningMode: 'VIDEO',
        numHands: 2,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
      });
      (self as unknown as { __delegate?: string }).__delegate = delegate;
      return created;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

self.onmessage = async (event: MessageEvent<WorkerInbound>): Promise<void> => {
  const message = event.data;

  if (message.type === 'init') {
    try {
      landmarker = await createLandmarker(message.wasm, message.model);
      const outbound: WorkerOutbound = {
        type: 'ready',
        delegate: (self as unknown as { __delegate?: 'GPU' | 'CPU' }).__delegate ?? 'CPU',
      };
      self.postMessage(outbound);
    } catch (error) {
      const outbound: WorkerOutbound = {
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      };
      self.postMessage(outbound);
    }
    return;
  }

  if (message.type === 'close') {
    landmarker?.close();
    landmarker = null;
    return;
  }

  if (message.type === 'warmup') {
    const { bitmap } = message;
    try {
      if (landmarker) {
        const timestamp = Math.max(message.timestamp, lastTimestamp + 1);
        lastTimestamp = timestamp;
        landmarker.detectForVideo(bitmap, timestamp);
      }
      self.postMessage({ type: 'warmed' } satisfies WorkerOutbound);
    } catch (error) {
      self.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      } satisfies WorkerOutbound);
    } finally {
      bitmap.close();
    }
    return;
  }

  if (message.type === 'frame') {
    const { bitmap } = message;
    if (!landmarker) {
      bitmap.close();
      self.postMessage({ type: 'error', message: 'landmarker 未初始化' } satisfies WorkerOutbound);
      return;
    }
    try {
      // MediaPipe 要求时间戳严格递增，否则会抛异常。
      const timestamp = Math.max(message.timestamp, lastTimestamp + 1);
      lastTimestamp = timestamp;
      const started = performance.now();
      const raw = landmarker.detectForVideo(bitmap, timestamp);
      const outbound: WorkerOutbound = {
        type: 'result',
        id: message.id,
        landmarks: raw.landmarks ?? [],
        handedness: raw.handedness ?? [],
        ms: performance.now() - started,
      };
      self.postMessage(outbound);
    } catch (error) {
      self.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
      } satisfies WorkerOutbound);
    } finally {
      bitmap.close();
    }
  }
};
