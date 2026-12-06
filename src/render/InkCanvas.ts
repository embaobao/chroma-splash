import * as THREE from 'three';
import { ARENA_SIZE, PALETTE } from '../core/config';
import { perf } from '../core/Perf';

const TEXTURE_SIZE = 1024;
/** 脏矩形面积超过该比例时直接整张重传（多次喷射叠加后局部更新反而不划算）。 */
const PARTIAL_AREA_LIMIT = 0.4;
/** 纹理上传最小间隔：合并同一时间窗内的多次 paint，避免每帧整张 4MB 重传。 */
const DEFAULT_UPLOAD_INTERVAL = 0;
/** 回墨探测的最小采样间隔：结果只影响持续回墨速率，无需每帧读像素。 */
const PROBE_INTERVAL = 50;

/**
 * 把地面涂色维护为一张 CanvasTexture。
 *
 * 性能要点（详见 docs/PERFORMANCE.md）：
 * - `paint()` 只做 2D 绘制并扩大脏矩形，不再直接置 `needsUpdate`；
 *   真正的上传在 `flush()` 里按帧合并。
 * - 脏矩形面积不大时走 `texSubImage2D` 局部更新（实测 1024² 整张上传 ≈4.1ms，
 *   128² 局部更新 ≈0.05ms），面积过大或 GPU 纹理尚未建立时自动回退整张上传。
 * - Canvas 使用 `willReadFrequently`，是 CPU 后端，`getImageData` 不会触发 GPU 读回阻塞。
 */
export class InkCanvas {
  readonly canvas = document.createElement('canvas');
  readonly texture: THREE.CanvasTexture;

  private readonly ctx: CanvasRenderingContext2D;
  private readonly sampleCanvas = document.createElement('canvas');
  private readonly sampleCtx: CanvasRenderingContext2D;
  private coverageCache = 0;
  private coverageDirty = true;

  private renderer: THREE.WebGLRenderer | null = null;
  private partialSupported = true;
  private uploadIntervalMs = DEFAULT_UPLOAD_INTERVAL;
  private lastUploadAt = -Infinity;
  private textureDirty = true;
  private dirtyMinX = TEXTURE_SIZE;
  private dirtyMinY = TEXTURE_SIZE;
  private dirtyMaxX = -1;
  private dirtyMaxY = -1;
  private scratch: Uint8Array | null = null;

  private readonly colorCache = new Map<string, [number, number, number]>();
  private readonly fadeCache = new Map<string, string>();
  private probeAt = -Infinity;
  private probeKey = '';
  private probeResult = false;

  constructor() {
    this.canvas.width = this.canvas.height = TEXTURE_SIZE;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('无法创建 2D Canvas');
    this.ctx = ctx;

    ctx.fillStyle = PALETTE.ground;
    ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

    // 浅色网格与噪点：既提供街机场地质感，又不会被覆盖率统计误判为颜料。
    ctx.strokeStyle = '#dcd9ee';
    ctx.lineWidth = 2;
    const step = TEXTURE_SIZE / 14;
    for (let i = 0; i <= 14; i++) {
      ctx.beginPath();
      ctx.moveTo(i * step, 0);
      ctx.lineTo(i * step, TEXTURE_SIZE);
      ctx.moveTo(0, i * step);
      ctx.lineTo(TEXTURE_SIZE, i * step);
      ctx.stroke();
    }
    let seed = 1337;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = random() > 0.5 ? 'rgba(255,255,255,.55)' : 'rgba(190,185,220,.22)';
      ctx.fillRect(random() * TEXTURE_SIZE, random() * TEXTURE_SIZE, 3, 3);
    }

    // 竞技场地面标识：全部使用浅色，不会被覆盖率统计误判为颜料。
    const center = TEXTURE_SIZE / 2;
    ctx.strokeStyle = '#d3cee8';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(center, center, TEXTURE_SIZE * 0.27, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(center, center, TEXTURE_SIZE * 0.235, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = `900 ${Math.round(TEXTURE_SIZE * 0.075)}px Outfit, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#d8d3ea';
    ctx.fillText('CHROMA', center, center - TEXTURE_SIZE * 0.035);
    ctx.fillText('SPLASH', center, center + TEXTURE_SIZE * 0.05);
    ctx.strokeStyle = '#dad5ec';
    ctx.lineWidth = 3;
    for (const sign of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(center + sign * TEXTURE_SIZE * 0.3, center - TEXTURE_SIZE * 0.06);
      ctx.lineTo(center + sign * TEXTURE_SIZE * 0.36, center);
      ctx.lineTo(center + sign * TEXTURE_SIZE * 0.3, center + TEXTURE_SIZE * 0.06);
      ctx.stroke();
    }

    this.sampleCanvas.width = this.sampleCanvas.height = 96;
    const sampleCtx = this.sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sampleCtx) throw new Error('无法创建采样 Canvas');
    this.sampleCtx = sampleCtx;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
  }

  /** 由渲染层注入 WebGLRenderer，用于局部纹理更新。 */
  attach(renderer: THREE.WebGLRenderer): void {
    this.renderer = renderer;
  }

  /** 上传节流间隔（毫秒）。0 表示每帧最多上传一次。 */
  setUploadInterval(ms: number): void {
    this.uploadIntervalMs = Math.max(0, ms);
  }

  private worldToCanvas(x: number, z: number): [number, number] {
    return [
      TEXTURE_SIZE * (0.5 + x / ARENA_SIZE),
      TEXTURE_SIZE * (0.5 + z / ARENA_SIZE),
    ];
  }

  paint(x: number, z: number, radius: number, color: string): void {
    const [cx, cy] = this.worldToCanvas(x, z);
    const r = (radius / ARENA_SIZE) * TEXTURE_SIZE;
    const ctx = this.ctx;

    // 多圆叠加形成不规则的墨滴边缘，比单一径向渐变更有喷射感。
    const lobes = 5;
    const fade = this.fadeColor(color);
    for (let i = 0; i < lobes; i++) {
      const angle = Math.random() * Math.PI * 2;
      const offset = i === 0 ? 0 : r * (0.18 + Math.random() * 0.34);
      const px = cx + Math.cos(angle) * offset;
      const py = cy + Math.sin(angle) * offset;
      const pr = r * (i === 0 ? 1 : 0.5 + Math.random() * 0.38);
      const gradient = ctx.createRadialGradient(px, py, 0, px, py, pr);
      gradient.addColorStop(0, color);
      gradient.addColorStop(0.72, color);
      gradient.addColorStop(1, fade);
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // 脏矩形按「外接圆 + 渐变羽化余量」扩张，保证边缘柔化带也被更新。
    const reach = r * 1.55 + 2;
    this.markDirty(cx - reach, cy - reach, cx + reach, cy + reach);
    this.coverageDirty = true;
    this.textureDirty = true;
  }

  private markDirty(x0: number, y0: number, x1: number, y1: number): void {
    if (x0 < this.dirtyMinX) this.dirtyMinX = x0;
    if (y0 < this.dirtyMinY) this.dirtyMinY = y0;
    if (x1 > this.dirtyMaxX) this.dirtyMaxX = x1;
    if (y1 > this.dirtyMaxY) this.dirtyMaxY = y1;
  }

  private resetDirty(): void {
    this.dirtyMinX = TEXTURE_SIZE;
    this.dirtyMinY = TEXTURE_SIZE;
    this.dirtyMaxX = -1;
    this.dirtyMaxY = -1;
  }

  private fadeColor(hex: string): string {
    let cached = this.fadeCache.get(hex);
    if (!cached) {
      const [r, g, b] = this.rgb(hex);
      cached = `rgba(${r},${g},${b},0)`;
      this.fadeCache.set(hex, cached);
    }
    return cached;
  }

  private rgb(hex: string): [number, number, number] {
    let cached = this.colorCache.get(hex);
    if (!cached) {
      const value = parseInt(hex.replace('#', ''), 16);
      cached = [(value >> 16) & 255, (value >> 8) & 255, value & 255];
      this.colorCache.set(hex, cached);
    }
    return cached;
  }

  /**
   * 每帧渲染前调用：把本帧累积的涂色合并成一次纹理上传。
   * 返回是否真的发生了上传（调试/测量用）。
   */
  flush(): boolean {
    if (!this.textureDirty) return false;
    const now = performance.now();
    if (now - this.lastUploadAt < this.uploadIntervalMs) return false;
    this.lastUploadAt = now;
    this.textureDirty = false;
    perf.countUpload();

    if (this.dirtyMaxX < 0) return false;
    if (this.uploadDirtyRect()) {
      this.resetDirty();
      return true;
    }
    this.texture.needsUpdate = true;
    this.resetDirty();
    return true;
  }

  /** 局部更新：只把脏矩形上传到已有 GPU 纹理。失败时永久回退整张上传。 */
  private uploadDirtyRect(): boolean {
    const renderer = this.renderer;
    if (!renderer || !this.partialSupported) return false;
    const properties = renderer.properties.get(this.texture) as { __webglTexture?: WebGLTexture };
    const glTexture = properties.__webglTexture;
    // 首次上传前 GPU 纹理还不存在，必须走 three 的整张上传路径。
    if (!glTexture) return false;

    const minX = Math.max(0, Math.floor(this.dirtyMinX));
    const minY = Math.max(0, Math.floor(this.dirtyMinY));
    const maxX = Math.min(TEXTURE_SIZE - 1, Math.ceil(this.dirtyMaxX));
    const maxY = Math.min(TEXTURE_SIZE - 1, Math.ceil(this.dirtyMaxY));
    const width = maxX - minX + 1;
    const height = maxY - minY + 1;
    if (width <= 0 || height <= 0) return false;
    if (width * height > TEXTURE_SIZE * TEXTURE_SIZE * PARTIAL_AREA_LIMIT) return false;

    try {
      const source = this.ctx.getImageData(minX, minY, width, height).data;
      perf.countReadback();
      const rowBytes = width * 4;
      if (!this.scratch || this.scratch.length < source.length) {
        this.scratch = new Uint8Array(source.length);
      }
      const scratch = this.scratch;
      // CanvasTexture 使用 flipY=true：GL 行序与 canvas 行序相反，这里手工翻转。
      for (let row = 0; row < height; row++) {
        const from = (height - 1 - row) * rowBytes;
        scratch.set(source.subarray(from, from + rowBytes), row * rowBytes);
      }

      const gl = renderer.getContext();
      renderer.state.bindTexture(gl.TEXTURE_2D, glTexture);
      renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        minX,
        TEXTURE_SIZE - (minY + height),
        width,
        height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        scratch.subarray(0, source.length),
      );
      return true;
    } catch (error) {
      console.warn('[Chroma Splash] 局部纹理更新失败，回退整张上传：', error);
      this.partialSupported = false;
      return false;
    }
  }

  /** 判断世界坐标处是否涂有指定颜色（用于站在自己颜料上回墨）。 */
  isPaintedWith(x: number, z: number, hex: string, tolerance = 58): boolean {
    // 结果只驱动持续回墨，50ms 内的重复探测直接复用，避免每帧读像素。
    const now = performance.now();
    const key = `${hex}|${x.toFixed(2)}|${z.toFixed(2)}`;
    if (key === this.probeKey && now - this.probeAt < PROBE_INTERVAL) return this.probeResult;
    this.probeAt = now;
    this.probeKey = key;

    const [cx, cy] = this.worldToCanvas(x, z);
    const px = Math.max(0, Math.min(TEXTURE_SIZE - 1, Math.floor(cx)));
    const py = Math.max(0, Math.min(TEXTURE_SIZE - 1, Math.floor(cy)));
    const data = this.ctx.getImageData(px, py, 1, 1).data;
    perf.countReadback();
    const target = this.rgb(hex);
    this.probeResult =
      Math.abs(data[0] - target[0]) + Math.abs(data[1] - target[1]) + Math.abs(data[2] - target[2]) <
      tolerance;
    return this.probeResult;
  }

  /** 降采样统计：每帧调用成本过高，Game 中每 0.5 秒调用一次即可。 */
  coverage(): number {
    if (!this.coverageDirty) return this.coverageCache;
    this.sampleCtx.clearRect(0, 0, 96, 96);
    this.sampleCtx.drawImage(this.canvas, 0, 0, 96, 96);
    const data = this.sampleCtx.getImageData(0, 0, 96, 96).data;
    perf.countReadback();
    let painted = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (!(r > 198 && g > 198 && b > 198)) painted++;
    }
    this.coverageCache = painted / (96 * 96);
    this.coverageDirty = false;
    return this.coverageCache;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
