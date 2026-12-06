import type { DropInViewer } from '@mkkellogg/gaussian-splats-3d';
import type { ArenaRenderer } from '../core/types';
import { MeshArenaRenderer, type RenderQuality } from './MeshArenaRenderer';

export const DEFAULT_SPLAT_ASSET = '/assets/splat/arena.ksplat';

/**
 * 真实 3D Gaussian Splatting 替换层。
 * 复用 MeshArenaRenderer 的玩法场景，只把背景/装饰换成可加载 .ksplat / .ply 的 DropInViewer。
 * 无任何资产时 createArenaRenderer 会自动降级回程序化 splat 代理层。
 */
export class SplatArenaRenderer extends MeshArenaRenderer {
  override readonly kind: '3dgs' = '3dgs';
  private viewer: DropInViewer | null = null;

  async loadSplat(path: string = DEFAULT_SPLAT_ASSET): Promise<void> {
    const module = await import('@mkkellogg/gaussian-splats-3d');
    const viewer = new module.DropInViewer({
      // 关闭 SharedArrayBuffer / GPU 排序，避免要求 COOP/COEP 响应头。
      gpuAcceleratedSort: false,
      sharedMemoryForWorkers: false,
      enableSIMDInSort: false,
      integerBasedSort: true,
      showLoadingUI: false,
    });
    await viewer.addSplatScene(path, {
      splatAlphaRemovalThreshold: 12,
      showLoadingUI: false,
      position: [0, 0, 0],
      rotation: [0, 0, 0, 1],
      scale: [1, 1, 1],
    });
    this.scene.add(viewer);
    this.viewer = viewer;
  }

  override dispose(): void {
    if (this.viewer) this.scene.remove(this.viewer);
    this.viewer = null;
    super.dispose();
  }
}

export interface RendererFactoryOptions {
  prefer3dgs: boolean;
  quality?: RenderQuality;
  onNotice?: (message: string) => void;
}

/** 唯一的渲染层入口：优先 3DGS，失败即降级，游戏逻辑完全不感知。 */
export async function createArenaRenderer(
  container: HTMLElement,
  options: RendererFactoryOptions,
): Promise<ArenaRenderer> {
  if (options.prefer3dgs) {
    let candidate: SplatArenaRenderer | null = null;
    try {
      candidate = new SplatArenaRenderer(container, options.quality ?? 'high');
      await candidate.loadSplat();
      options.onNotice?.('真实 3DGS 场景已加载');
      return candidate;
    } catch (error) {
      options.onNotice?.('3DGS 资产不可用，已降级为程序化 Splat 代理层');
      console.warn('[Chroma Splash] 3DGS 加载失败，使用降级渲染层：', error);
      candidate?.dispose();
    }
  }
  return new MeshArenaRenderer(container, options.quality ?? 'high');
}
