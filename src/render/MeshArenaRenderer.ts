import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ARENA_SIZE, INK_COLORS, OBSTACLES, PALETTE } from '../core/config';
import type { ArenaRenderer } from '../core/types';
import { AdaptiveQuality, QUALITY_LEVELS, type QualityLevel } from './AdaptiveQuality';
import { InkCanvas } from './InkCanvas';
import { createAmbientSplats, SplatParticles } from './SplatField';

export type RenderQuality = 'high' | 'low';

/** 菜单「画质」到自适应档位的映射：低画质从 medium 起步且不允许回升到 high 以上。 */
const QUALITY_START: Record<RenderQuality, number> = { high: 0, low: 2 };
const QUALITY_FLOOR: Record<RenderQuality, number> = { high: 0, low: 2 };

function makeSkyTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createLinearGradient(0, 0, 0, 512);
  gradient.addColorStop(0, '#1b0f45');
  gradient.addColorStop(0.42, '#2d175e');
  gradient.addColorStop(0.72, '#160e38');
  gradient.addColorStop(1, '#08061c');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 512);
  // 稀疏星点
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(255,255,255,${0.12 + Math.random() * 0.5})`;
    ctx.fillRect(Math.random() * 64, Math.random() * 260, 1, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function makeBillboardTexture(text: string, accent: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1a1040';
  ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 512, 8);
  ctx.fillRect(0, 120, 512, 8);
  ctx.font = '900 62px Outfit, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, 256, 68);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

interface InstanceState {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
}

/**
 * 一组共享几何体与材质的实例。
 * 观众席、灯带、底座光环、装饰环等重复物体全部走这里，
 * 把原先 ~96 个独立 Mesh 压成 5 个 draw call。
 */
class InstanceGroup {
  readonly mesh: THREE.InstancedMesh;
  private readonly states: InstanceState[] = [];
  private readonly matrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly scratchScale = new THREE.Vector3();
  private readonly scratchPosition = new THREE.Vector3();

  constructor(
    scene: THREE.Scene,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    // 实例散布在整个场地且部分带动画，静态包围球不可靠，直接关闭视锥剔除。
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  add(position: THREE.Vector3, rotation: THREE.Euler, scale: THREE.Vector3, color?: THREE.Color): void {
    const index = this.states.length;
    this.states.push({ position, rotation, scale });
    if (color) this.mesh.setColorAt(index, color);
    this.write(index);
  }

  get count(): number {
    return this.states.length;
  }

  private write(index: number): void {
    const state = this.states[index];
    this.quaternion.setFromEuler(state.rotation);
    this.matrix.compose(this.scratchPosition.copy(state.position), this.quaternion, this.scratchScale.copy(state.scale));
    this.mesh.setMatrixAt(index, this.matrix);
  }

  /** 提交一次性的静态矩阵。 */
  commit(): void {
    this.mesh.count = this.states.length;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  /** 复刻原先 decorations 的自转动画：绕 z 与 y 轴缓慢旋转。 */
  spin(dt: number): void {
    for (let i = 0; i < this.states.length; i++) {
      const state = this.states[i];
      state.rotation.z += dt * (0.12 + (i % 5) * 0.04);
      state.rotation.y += dt * 0.1;
      this.write(i);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** 默认渲染层：程序化精细场景 + splat 视觉，可独立运行。 */
export class MeshArenaRenderer implements ArenaRenderer {
  readonly kind: 'proxy' | '3dgs' = 'proxy';
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  protected readonly inkCanvas = new InkCanvas();
  protected readonly particles = new SplatParticles();
  private readonly ambientMaterial: THREE.ShaderMaterial;
  private readonly ambientPoints: THREE.Points;
  private readonly composer: EffectComposer | null = null;
  private readonly cameraBase = new THREE.Vector3();
  private readonly cameraTarget = new THREE.Vector3();
  private readonly lookTarget = new THREE.Vector3();
  private readonly lookCurrent = new THREE.Vector3(0, 0.9, -1.6);
  private readonly skyTexture: THREE.CanvasTexture;
  private readonly animatedGroups: InstanceGroup[] = [];
  private readonly movingLights: THREE.PointLight[] = [];
  private readonly billboards: THREE.Mesh[] = [];
  private readonly quality: AdaptiveQuality;
  private useComposer = false;
  private width = 1;
  private height = 1;
  private lastRenderAt = 0;
  private shakeAmount = 0;
  private introBlend = 0;

  constructor(container: HTMLElement, quality: RenderQuality = 'high') {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, QUALITY_LEVELS[QUALITY_START[quality]].pixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);
    this.inkCanvas.attach(this.renderer);

    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 240);
    this.camera.position.set(0, 21, 26);
    this.camera.lookAt(0, 0.9, -1.6);

    this.skyTexture = makeSkyTexture();
    this.scene.background = this.skyTexture;
    this.scene.fog = new THREE.FogExp2(new THREE.Color(0x160e38), 0.009);

    this.addLights();
    this.addGround();
    this.addWalls();
    this.addObstacles();
    this.addDecorations();

    const ambient = createAmbientSplats();
    this.ambientMaterial = ambient.material;
    this.ambientPoints = ambient.points;
    this.scene.add(ambient.points);
    this.scene.add(this.particles.points);

    if (quality === 'high') {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.composer.addPass(
        new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.28, 0.95),
      );
      // EffectComposer 链路必须用 OutputPass 收尾，负责色调映射与 sRGB 转换。
      this.composer.addPass(new OutputPass());
    }

    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;
    this.resize(this.width, this.height);

    this.quality = new AdaptiveQuality(QUALITY_START[quality], QUALITY_FLOOR[quality], (level) =>
      this.applyQuality(level),
    );
    this.lastRenderAt = performance.now();
  }

  /** 当前自适应画质档位下标（调试/测量用）。 */
  get qualityLevel(): number {
    return this.quality.current;
  }

  get qualityName(): string {
    return this.quality.name;
  }

  private applyQuality(level: QualityLevel): void {
    const ratio = Math.min(window.devicePixelRatio || 1, level.pixelRatio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer?.setSize(this.width, this.height);
    // 关掉 Bloom 时整条 composer 链一起旁路，省掉额外的全屏 pass 与渲染目标。
    this.useComposer = level.bloom && this.composer !== null;
    const total = this.ambientPoints.geometry.getAttribute('position').count;
    this.ambientPoints.geometry.setDrawRange(0, Math.min(level.ambientSplats, total));
    this.ambientMaterial.uniforms.uPixelRatio.value = ratio;
    this.particles.setPixelRatio(ratio);
    this.movingLights.forEach((light, index) => {
      light.visible = index < level.movingLights;
    });
    this.inkCanvas.setUploadInterval(level.uploadIntervalMs);
  }

  private addLights(): void {
    this.scene.add(new THREE.HemisphereLight(0xc9bdff, 0x2a1647, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(-12, 24, 14);
    this.scene.add(key);

    const colors = [0xff3ea5, 0x25e7d6, 0xffe45e, 0x9d6bff];
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(colors[i], 65, 42, 2);
      light.position.set(0, 8, 0);
      this.movingLights.push(light);
      this.scene.add(light);
    }
  }

  private addGround(): void {
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_SIZE, ARENA_SIZE),
      new THREE.MeshStandardMaterial({ map: this.inkCanvas.texture, roughness: 0.85, metalness: 0.03 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    this.scene.add(ground);

    const base = new THREE.Mesh(
      new THREE.PlaneGeometry(ARENA_SIZE * 3, ARENA_SIZE * 3),
      new THREE.MeshBasicMaterial({ color: 0x0e0824 }),
    );
    base.rotation.x = -Math.PI / 2;
    base.position.y = -0.14;
    this.scene.add(base);

    // 场地外侧发光边线
    const edge = new THREE.Mesh(
      new THREE.RingGeometry(ARENA_SIZE * 0.72, ARENA_SIZE * 0.735, 64),
      new THREE.MeshBasicMaterial({ color: 0x7a4dff, transparent: true, opacity: 0.35, side: THREE.DoubleSide }),
    );
    edge.rotation.x = -Math.PI / 2;
    edge.position.y = -0.1;
    this.scene.add(edge);
  }

  private addWalls(): void {
    const half = ARENA_SIZE / 2;
    const wallMaterial = new THREE.MeshStandardMaterial({
      color: PALETTE.wall,
      emissive: PALETTE.wallGlow,
      emissiveIntensity: 0.22,
      roughness: 0.6,
    });
    const stripColors = [0xff3ea5, 0x25e7d6, 0xffe45e, 0x9d6bff];
    const layouts: Array<[number, number, number, number]> = [
      [0, -half - 0.45, ARENA_SIZE + 2, 0],
      [0, half + 0.45, ARENA_SIZE + 2, 0],
      [-half - 0.45, 0, ARENA_SIZE + 2, Math.PI / 2],
      [half + 0.45, 0, ARENA_SIZE + 2, Math.PI / 2],
    ];

    const walls = new InstanceGroup(
      this.scene,
      new THREE.BoxGeometry(1, 3.2, 0.9),
      wallMaterial,
      layouts.length,
    );
    const strips = new InstanceGroup(
      this.scene,
      new THREE.BoxGeometry(1, 0.18, 1.0),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      layouts.length,
    );
    const seatColors = INK_COLORS.map((c) => new THREE.Color(c.value));
    const seats = new InstanceGroup(
      this.scene,
      new THREE.BoxGeometry(0.55, 0.55, 0.3),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      layouts.length * 2 * 9,
    );

    layouts.forEach(([x, z, width, rotation], index) => {
      walls.add(new THREE.Vector3(x, 1.6, z), new THREE.Euler(0, rotation, 0), new THREE.Vector3(width, 1, 1));
      strips.add(
        new THREE.Vector3(x, 3.3, z),
        new THREE.Euler(0, rotation, 0),
        new THREE.Vector3(width, 1, 1),
        new THREE.Color(stripColors[index]),
      );

      // 霓虹广告牌
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(7.2, 1.8),
        new THREE.MeshBasicMaterial({
          map: makeBillboardTexture(['CHROMA', 'SPLASH', 'INK ZONE', 'GO!'][index], ['#ff3ea5', '#25e7d6', '#ffe45e', '#9d6bff'][index]),
          side: THREE.DoubleSide,
        }),
      );
      board.position.set(x, 2.05, z + (index === 0 ? 0.5 : index === 1 ? -0.5 : 0));
      if (index >= 2) board.rotation.y = Math.PI / 2;
      this.scene.add(board);
      this.billboards.push(board);

      // 观众席色块：两排发光小方块（72 个实例合并为 1 个 draw call）
      for (let row = 0; row < 2; row++) {
        for (let seat = 0; seat < 9; seat++) {
          const along = -14 + seat * 3.5;
          const position =
            index < 2
              ? new THREE.Vector3(along, 4.1 + row * 0.75, z)
              : new THREE.Vector3(x, 4.1 + row * 0.75, along);
          seats.add(
            position,
            new THREE.Euler(0, 0, 0),
            new THREE.Vector3(1, 1, 1),
            seatColors[(seat + row + index) % seatColors.length],
          );
        }
      }
    });

    walls.commit();
    strips.commit();
    seats.commit();
    this.animatedGroups.push(seats);
  }

  private addObstacles(): void {
    const caps = new InstanceGroup(
      this.scene,
      new THREE.CylinderGeometry(1, 1, 0.14, 10),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.35 }),
      OBSTACLES.length,
    );
    const rings = new InstanceGroup(
      this.scene,
      new THREE.RingGeometry(1.12, 1.2, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45, side: THREE.DoubleSide }),
      OBSTACLES.length,
    );

    OBSTACLES.forEach((obstacle, index) => {
      const color = INK_COLORS[index % INK_COLORS.length].value;
      let mesh: THREE.Mesh;
      if (index % 3 === 1) {
        mesh = new THREE.Mesh(
          new RoundedBoxGeometry(obstacle.radius * 1.7, obstacle.height, obstacle.radius * 1.7, 2, 0.18),
          new THREE.MeshStandardMaterial({ color: 0x3a2a7a, roughness: 0.6, metalness: 0.12 }),
        );
        mesh.rotation.y = Math.PI / 4;
      } else if (index % 3 === 2) {
        mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(obstacle.radius * 0.4, obstacle.radius, obstacle.height, 6),
          new THREE.MeshStandardMaterial({ color: 0x3a2a7a, roughness: 0.55, flatShading: true }),
        );
      } else {
        mesh = new THREE.Mesh(
          new THREE.CylinderGeometry(obstacle.radius, obstacle.radius * 1.08, obstacle.height, 10),
          new THREE.MeshStandardMaterial({ color: 0x3a2a7a, roughness: 0.6, metalness: 0.15 }),
        );
      }
      mesh.position.set(obstacle.x, obstacle.height / 2, obstacle.z);
      this.scene.add(mesh);

      const tint = new THREE.Color(color);
      caps.add(
        new THREE.Vector3(obstacle.x, obstacle.height + 0.06, obstacle.z),
        new THREE.Euler(0, 0, 0),
        new THREE.Vector3(obstacle.radius * 0.94, 1, obstacle.radius * 0.94),
        tint,
      );

      // 底座光环
      rings.add(
        new THREE.Vector3(obstacle.x, 0.02, obstacle.z),
        new THREE.Euler(-Math.PI / 2, 0, 0),
        new THREE.Vector3(obstacle.radius, obstacle.radius, 1),
        tint,
      );
    });

    caps.commit();
    rings.commit();
    this.animatedGroups.push(rings);
  }

  private addDecorations(): void {
    const rings = new InstanceGroup(
      this.scene,
      new THREE.TorusGeometry(1.3, 0.06, 6, 28),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      8,
    );
    for (let i = 0; i < 8; i++) {
      const scale = 1 + Math.random() * 1.15;
      rings.add(
        new THREE.Vector3((Math.random() - 0.5) * 30, 5.5 + Math.random() * 5, (Math.random() - 0.5) * 30),
        new THREE.Euler(Math.random() * Math.PI, 0, 0),
        new THREE.Vector3(scale, scale, scale),
        new THREE.Color(INK_COLORS[i % INK_COLORS.length].value),
      );
    }
    rings.commit();
    this.animatedGroups.push(rings);
  }

  shake(amount: number): void {
    this.shakeAmount = Math.min(1.2, this.shakeAmount + amount);
  }

  /** 开局镜头从高处俯冲到跟随位置，营造过场感。 */
  playIntro(): void {
    this.introBlend = 1;
  }

  updateVisual(dt: number, elapsed: number, playerPosition: THREE.Vector3): void {
    this.ambientMaterial.uniforms.uTime.value = elapsed;
    this.particles.update(dt, elapsed);

    for (let i = 0; i < this.animatedGroups.length; i++) this.animatedGroups[i].spin(dt);

    this.movingLights.forEach((light, i) => {
      if (!light.visible) return;
      const angle = elapsed * (0.35 + i * 0.08) + (i * Math.PI) / 2;
      light.position.set(Math.cos(angle) * 15, 7 + Math.sin(angle * 1.7) * 2, Math.sin(angle) * 15);
    });
    this.billboards.forEach((board, i) => {
      (board.material as THREE.MeshBasicMaterial).color.setScalar(0.85 + Math.sin(elapsed * 3 + i) * 0.15);
    });

    this.cameraTarget.set(playerPosition.x * 0.72 + 4.2, 12.5, playerPosition.z * 0.72 + 15.5);
    this.introBlend = Math.max(0, this.introBlend - dt * 0.7);
    const introHeight = this.introBlend * 10;
    this.cameraTarget.y += introHeight;
    this.cameraBase.lerp(this.cameraTarget, 1 - Math.exp(-dt * 3.4));

    this.shakeAmount *= Math.exp(-dt * 7);
    const jitter = this.shakeAmount * 0.5;
    this.camera.position.set(
      this.cameraBase.x + (Math.random() - 0.5) * jitter,
      this.cameraBase.y + (Math.random() - 0.5) * jitter,
      this.cameraBase.z + (Math.random() - 0.5) * jitter,
    );
    this.lookTarget.set(playerPosition.x * 0.86, 0.9, playerPosition.z * 0.86 - 1.6);
    this.lookCurrent.lerp(this.lookTarget, 1 - Math.exp(-dt * 4));
    this.camera.lookAt(this.lookCurrent);
  }

  render(): void {
    const now = performance.now();
    this.quality.sample(now - this.lastRenderAt);
    this.lastRenderAt = now;

    // 合并本帧累积的涂色：局部上传优先，脏区过大才整张重传。
    this.inkCanvas.flush();
    if (this.useComposer) this.composer!.render();
    else this.renderer.render(this.scene, this.camera);
  }

  resize(width: number, height: number): void {
    const w = Math.max(1, width);
    const h = Math.max(1, height);
    this.width = w;
    this.height = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
  }

  paintAt(x: number, z: number, radius: number, color: string): void {
    this.inkCanvas.paint(x, z, radius, color);
  }

  isPaintedWith(x: number, z: number, color: string): boolean {
    return this.inkCanvas.isPaintedWith(x, z, color);
  }

  coverage(): number {
    return this.inkCanvas.coverage();
  }

  burst(x: number, y: number, z: number, color: string, count: number, power = 1): void {
    this.particles.emit(x, y, z, color, count, power);
  }

  dispose(): void {
    this.particles.dispose();
    this.inkCanvas.dispose();
    this.skyTexture.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach((material) => material.dispose());
      }
    });
    this.composer?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
