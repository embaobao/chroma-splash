/**
 * 轻量级性能探针：固定容量环形缓冲 + 零分配写入，用于回答
 * 「主线程时间到底花在推理、逻辑还是渲染上」这个问题。
 *
 * 设计约束：
 * - 热路径只写 Float32Array，不分配对象、不触发 GC。
 * - `snapshot()` 只在调试/测量时调用，允许分配。
 * - 计数器（纹理上传、像素读回）是累计值，配合 reset() 做前后对比。
 */
const CAPACITY = 240;

export interface PerfStats {
  avg: number;
  p95: number;
  max: number;
}

export interface PerfSnapshot {
  frames: number;
  frame: PerfStats;
  input: PerfStats;
  update: PerfStats;
  render: PerfStats;
  inference: { count: number; avgMs: number; maxMs: number };
  textureUploads: number;
  readbacks: number;
  drawCalls: number;
  triangles: number;
}

class Ring {
  private readonly data = new Float32Array(CAPACITY);
  private head = 0;
  private filled = 0;

  push(value: number): void {
    this.data[this.head] = value;
    this.head = (this.head + 1) % CAPACITY;
    if (this.filled < CAPACITY) this.filled++;
  }

  clear(): void {
    this.head = 0;
    this.filled = 0;
  }

  stats(): PerfStats {
    if (this.filled === 0) return { avg: 0, p95: 0, max: 0 };
    const values = Array.from(this.data.subarray(0, this.filled)).sort((a, b) => a - b);
    let sum = 0;
    for (const value of values) sum += value;
    return {
      avg: round(sum / values.length),
      p95: round(values[Math.min(values.length - 1, Math.floor(values.length * 0.95))]),
      max: round(values[values.length - 1]),
    };
  }
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

class PerfProbe {
  private readonly frame = new Ring();
  private readonly input = new Ring();
  private readonly update = new Ring();
  private readonly render = new Ring();
  private readonly inference = new Ring();
  private frameCount = 0;
  private inferenceCount = 0;
  private uploads = 0;
  private readbacks = 0;
  private drawCalls = 0;
  private triangles = 0;

  recordFrame(totalMs: number, inputMs: number, updateMs: number, renderMs: number): void {
    this.frame.push(totalMs);
    this.input.push(inputMs);
    this.update.push(updateMs);
    this.render.push(renderMs);
    this.frameCount++;
  }

  recordInference(ms: number): void {
    this.inference.push(ms);
    this.inferenceCount++;
  }

  countUpload(): void {
    this.uploads++;
  }

  countReadback(): void {
    this.readbacks++;
  }

  recordRenderInfo(calls: number, triangles: number): void {
    this.drawCalls = calls;
    this.triangles = triangles;
  }

  reset(): void {
    this.frame.clear();
    this.input.clear();
    this.update.clear();
    this.render.clear();
    this.inference.clear();
    this.frameCount = 0;
    this.inferenceCount = 0;
    this.uploads = 0;
    this.readbacks = 0;
  }

  snapshot(): PerfSnapshot {
    const inference = this.inference.stats();
    return {
      frames: this.frameCount,
      frame: this.frame.stats(),
      input: this.input.stats(),
      update: this.update.stats(),
      render: this.render.stats(),
      inference: { count: this.inferenceCount, avgMs: inference.avg, maxMs: inference.max },
      textureUploads: this.uploads,
      readbacks: this.readbacks,
      drawCalls: this.drawCalls,
      triangles: this.triangles,
    };
  }
}

/** 全局单例：输入层、渲染层、主循环都往这里写。 */
export const perf = new PerfProbe();
