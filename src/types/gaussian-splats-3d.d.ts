declare module '@mkkellogg/gaussian-splats-3d' {
  import type { Object3D } from 'three';

  export class DropInViewer extends Object3D {
    constructor(options?: Record<string, unknown>);
    addSplatScene(path: string, options?: Record<string, unknown>): Promise<void>;
    addSplatScenes(scenes: Array<Record<string, unknown>>): Promise<void>;
  }
}
