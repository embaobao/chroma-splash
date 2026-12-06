import * as THREE from 'three';
import { ARENA_SIZE } from '../core/config';

const VERTEX_SHADER = /* glsl */ `
  attribute vec3 aColor;
  attribute float aScale;
  attribute float aSeed;
  attribute float aAlpha;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uDrift;
  varying vec3 vColor;
  varying float vSeed;
  varying float vAlpha;

  void main() {
    vColor = aColor;
    vSeed = aSeed;
    vAlpha = aAlpha;
    vec3 p = position;
    p.x += sin(uTime * 0.55 + aSeed * 6.283) * 0.28 * uDrift;
    p.y += sin(uTime * 0.78 + aSeed * 12.0) * 0.18 * uDrift;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(aScale * uPixelRatio * (300.0 / max(1.0, -mv.z)), 1.0, 48.0);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vColor;
  varying float vSeed;
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord - 0.5;
    float d = length(uv);
    if (d > 0.5) discard;
    // 高斯核：这是「splat 代理」视觉的核心——每个点是一个带软边的彩色椭圆。
    float core = exp(-d * d * 13.0);
    float flicker = 0.86 + 0.14 * sin(vSeed * 31.0);
    gl_FragColor = vec4(vColor, core * flicker * vAlpha);
    #include <colorspace_fragment>
  }
`;

function createMaterial(drift: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uDrift: { value: drift },
    },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
}

const AMBIENT_PALETTE = ['#ff3ea5', '#25e7d6', '#9d6bff', '#ffe45e', '#ff7ac6'];

/**
 * 环境 splat 云：零外部资产、零加载时间的「高斯泼溅风格」代理层。
 * 它不替代真正 3DGS 的重建质量，但能给出软边彩色椭球的视觉语言，
 * 并且在任何 WebGL 环境都能稳定运行。
 */
export function createAmbientSplats(count = 1500): { points: THREE.Points; material: THREE.ShaderMaterial } {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const scales = new Float32Array(count);
  const seeds = new Float32Array(count);
  const alphas = new Float32Array(count);
  const color = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = (Math.random() - 0.5) * ARENA_SIZE * 1.05;
    const z = (Math.random() - 0.5) * ARENA_SIZE * 1.05;
    // 以悬浮彩雾为主：贴近地面的少量 splat 只做点缀，不能盖住涂色读数。
    const y = Math.pow(Math.random(), 1.15) * 7.5 + 0.65;
    positions.set([x, y, z], i * 3);
    color.set(AMBIENT_PALETTE[Math.floor(Math.random() * AMBIENT_PALETTE.length)]);
    colors.set([color.r, color.g, color.b], i * 3);
    scales[i] = 0.5 + Math.random() * 1.5;
    seeds[i] = Math.random();
    alphas[i] = 0.06 + Math.random() * 0.16;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

  const material = createMaterial(1);
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, material };
}

/** 喷射/爆开时使用的动态 splat 粒子池。 */
export class SplatParticles {
  readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private readonly max: number;
  private count = 0;
  private readonly positions: Float32Array;
  private readonly colors: Float32Array;
  private readonly scales: Float32Array;
  private readonly seeds: Float32Array;
  private readonly alphas: Float32Array;
  private readonly velocities: Float32Array;
  private readonly life: Float32Array;
  private readonly geometry: THREE.BufferGeometry;

  constructor(max = 900) {
    this.max = max;
    this.positions = new Float32Array(max * 3);
    this.colors = new Float32Array(max * 3);
    this.scales = new Float32Array(max);
    this.seeds = new Float32Array(max);
    this.alphas = new Float32Array(max);
    this.velocities = new Float32Array(max * 3);
    this.life = new Float32Array(max);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aColor', new THREE.BufferAttribute(this.colors, 3));
    this.geometry.setAttribute('aScale', new THREE.BufferAttribute(this.scales, 1));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(this.seeds, 1));
    this.geometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    this.geometry.setDrawRange(0, 0);

    this.material = createMaterial(0);
    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
  }

  emit(x: number, y: number, z: number, colorHex: string, count: number, power = 1): void {
    const color = new THREE.Color(colorHex);
    for (let i = 0; i < count && this.count < this.max; i++) {
      const index = this.count++;
      this.positions.set([x, y, z], index * 3);
      this.colors.set([color.r, color.g, color.b], index * 3);
      const theta = Math.random() * Math.PI * 2;
      const speed = (1.2 + Math.random() * 3.4) * power;
      this.velocities.set(
        [Math.cos(theta) * speed, 1.5 + Math.random() * 3.2 * power, Math.sin(theta) * speed],
        index * 3,
      );
      this.scales[index] = 0.7 + Math.random() * 1.8;
      this.seeds[index] = Math.random();
      this.alphas[index] = 0.85;
      this.life[index] = 0.45 + Math.random() * 0.5;
    }
  }

  update(dt: number, time: number): void {
    this.material.uniforms.uTime.value = time;
    const previousCount = this.count;
    for (let i = 0; i < this.count; i++) {
      this.life[i] -= dt;
      if (this.life[i] <= 0 || this.positions[i * 3 + 1] < -0.5) {
        // 与末尾粒子交换，实现 O(1) 回收
        const last = --this.count;
        if (i !== last) {
          this.positions.copyWithin(i * 3, last * 3, last * 3 + 3);
          this.colors.copyWithin(i * 3, last * 3, last * 3 + 3);
          this.velocities.copyWithin(i * 3, last * 3, last * 3 + 3);
          this.scales[i] = this.scales[last];
          this.seeds[i] = this.seeds[last];
          this.alphas[i] = this.alphas[last];
          this.life[i] = this.life[last];
        }
        i--;
        continue;
      }
      const p = i * 3;
      this.velocities[p + 1] -= 15 * dt;
      this.positions[p] += this.velocities[p] * dt;
      this.positions[p + 1] += this.velocities[p + 1] * dt;
      this.positions[p + 2] += this.velocities[p + 2] * dt;
      this.alphas[i] = Math.min(0.9, this.life[i] * 1.8);
    }
    this.geometry.setDrawRange(0, this.count);
    // 没有活跃粒子时不重传缓冲区：5 个属性各一次 bufferSubData 是纯浪费。
    if (this.count === 0 && previousCount === 0) return;
    for (const name of ['position', 'aColor', 'aScale', 'aSeed', 'aAlpha']) {
      this.geometry.getAttribute(name).needsUpdate = true;
    }
  }

  /** 像素比变化时同步点精灵尺寸。 */
  setPixelRatio(ratio: number): void {
    this.material.uniforms.uPixelRatio.value = ratio;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
