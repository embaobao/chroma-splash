import * as THREE from 'three';
import { ARENA_SIZE, OBSTACLES } from '../core/config';

/** 供游戏逻辑做命中/碰撞判定的轻量目标句柄（不再暴露渲染对象）。 */
export interface EnemyTarget {
  position: THREE.Vector3;
  visible: boolean;
}

interface Enemy extends EnemyTarget {
  homeX: number;
  homeZ: number;
  phase: number;
  alive: boolean;
  respawnIn: number;
  hitFlash: number;
  rotationY: number;
  rotationZ: number;
  scale: number;
}

const ENEMY_COUNT = 8;
/** 隐藏实例用的零缩放矩阵。 */
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

/**
 * 原创「墨泡无人机」靶子：被喷中后炸成颜料并在别处重生。
 *
 * 渲染上把 8 个敌人 × 4 个部件（本体 / 光环 / 眼白 / 瞳孔）合并成 4 个 InstancedMesh，
 * draw call 从 32 降到 4；逻辑侧只暴露 `targets` 数组，避免每帧分配临时数组。
 */
export class EnemyManager {
  readonly group = new THREE.Group();
  /** 稳定的数组引用：游戏逻辑每帧遍历，不再产生临时数组。 */
  readonly targets: EnemyTarget[] = [];

  private readonly enemies: Enemy[] = [];
  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private readonly ringMaterial: THREE.MeshBasicMaterial;
  private readonly eyeMaterial: THREE.MeshBasicMaterial;
  private readonly dotMaterial: THREE.MeshBasicMaterial;
  private readonly parts: THREE.InstancedMesh[] = [];
  private readonly partLocals: THREE.Matrix4[] = [];
  private readonly groupMatrix = new THREE.Matrix4();
  private readonly partMatrix = new THREE.Matrix4();
  private readonly quaternion = new THREE.Quaternion();
  private readonly euler = new THREE.Euler();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();

  constructor() {
    this.bodyMaterial = new THREE.MeshStandardMaterial({
      color: 0x4d3a95,
      emissive: 0x7a4dff,
      emissiveIntensity: 0.35,
      roughness: 0.45,
      flatShading: true,
    });
    this.ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffe45e });
    this.eyeMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.dotMaterial = new THREE.MeshBasicMaterial({ color: 0x180b30 });

    this.addPart(new THREE.IcosahedronGeometry(0.58, 0), this.bodyMaterial, new THREE.Matrix4());
    this.addPart(
      new THREE.TorusGeometry(0.75, 0.045, 6, 24),
      this.ringMaterial,
      new THREE.Matrix4().makeRotationX(Math.PI / 2),
    );
    this.addPart(
      new THREE.SphereGeometry(0.17, 12, 10),
      this.eyeMaterial,
      new THREE.Matrix4().makeTranslation(0, 0.05, -0.52),
    );
    this.addPart(
      new THREE.SphereGeometry(0.08, 8, 8),
      this.dotMaterial,
      new THREE.Matrix4().makeTranslation(0, 0.05, -0.66),
    );

    for (let i = 0; i < ENEMY_COUNT; i++) {
      const enemy = this.createEnemy(i);
      this.enemies.push(enemy);
      this.targets.push(enemy);
    }
    this.writeInstances();
  }

  private addPart(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    local: THREE.Matrix4,
  ): void {
    const mesh = new THREE.InstancedMesh(geometry, material, ENEMY_COUNT);
    // 敌人散布全场地且持续移动，关闭视锥剔除避免包围球过期导致误剔除。
    mesh.frustumCulled = false;
    this.parts.push(mesh);
    this.partLocals.push(local);
    this.group.add(mesh);
  }

  private createEnemy(index: number): Enemy {
    let homeX = 0;
    let homeZ = 0;
    for (let attempt = 0; attempt < 24; attempt++) {
      homeX = (Math.random() - 0.5) * (ARENA_SIZE - 8);
      homeZ = (Math.random() - 0.5) * (ARENA_SIZE - 8);
      const clear = OBSTACLES.every((o) => Math.hypot(o.x - homeX, o.z - homeZ) > o.radius + 2.5);
      if (clear && Math.hypot(homeX, homeZ) > 5) break;
    }

    return {
      position: new THREE.Vector3(homeX, 1.4, homeZ),
      visible: true,
      homeX,
      homeZ,
      phase: index * 0.83,
      alive: true,
      respawnIn: 0,
      hitFlash: 0,
      rotationY: 0,
      rotationZ: 0,
      scale: 1,
    };
  }

  update(dt: number, elapsed: number): void {
    for (const enemy of this.enemies) {
      if (!enemy.alive) {
        enemy.respawnIn -= dt;
        if (enemy.respawnIn <= 0) {
          const spot = this.randomSpot();
          enemy.homeX = spot.x;
          enemy.homeZ = spot.z;
          enemy.alive = true;
          enemy.visible = true;
          enemy.scale = 1;
        }
        continue;
      }
      enemy.position.x = enemy.homeX + Math.sin(elapsed * 0.8 + enemy.phase) * 1.8;
      enemy.position.z = enemy.homeZ + Math.cos(elapsed * 0.65 + enemy.phase * 1.4) * 1.8;
      enemy.position.y = 1.35 + Math.sin(elapsed * 2.4 + enemy.phase) * 0.28;
      enemy.rotationY += dt * 1.1;
      enemy.rotationZ = Math.sin(elapsed * 1.7 + enemy.phase) * 0.12;

      if (enemy.hitFlash > 0) {
        enemy.hitFlash -= dt;
        enemy.scale = 1 + Math.max(0, enemy.hitFlash) * 1.8;
      } else {
        enemy.scale = 1;
      }
    }
    this.writeInstances();
  }

  private writeInstances(): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const enemy = this.enemies[i];
      if (!enemy.visible) {
        for (const part of this.parts) part.setMatrixAt(i, HIDDEN);
        continue;
      }
      this.euler.set(0, enemy.rotationY, enemy.rotationZ);
      this.quaternion.setFromEuler(this.euler);
      this.groupMatrix.compose(
        this.position.copy(enemy.position),
        this.quaternion,
        this.scale.setScalar(enemy.scale),
      );
      for (let p = 0; p < this.parts.length; p++) {
        this.partMatrix.multiplyMatrices(this.groupMatrix, this.partLocals[p]);
        this.parts[p].setMatrixAt(i, this.partMatrix);
      }
    }
    for (const part of this.parts) part.instanceMatrix.needsUpdate = true;
  }

  private randomSpot(): { x: number; z: number } {
    for (let i = 0; i < 30; i++) {
      const x = (Math.random() - 0.5) * (ARENA_SIZE - 8);
      const z = (Math.random() - 0.5) * (ARENA_SIZE - 8);
      if (OBSTACLES.every((o) => Math.hypot(o.x - x, o.z - z) > o.radius + 2.5)) return { x, z };
    }
    return { x: 0, z: 0 };
  }

  /** 击毁指定目标。 */
  kill(target: EnemyTarget): void {
    const enemy = target as Enemy;
    if (!this.enemies.includes(enemy) || !enemy.alive) return;
    enemy.alive = false;
    enemy.visible = false;
    enemy.respawnIn = 1.2 + Math.random() * 1.6;
  }

  /** 返回被命中的敌人；命中后进入短暂消失状态。 */
  hit(position: THREE.Vector3, radius: number): Enemy | null {
    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      if (enemy.position.distanceTo(position) < radius + 0.85) {
        enemy.alive = false;
        enemy.visible = false;
        enemy.respawnIn = 1.2 + Math.random() * 1.6;
        enemy.hitFlash = 0.35;
        return enemy;
      }
    }
    return null;
  }

  reset(): void {
    this.enemies.forEach((enemy, index) => {
      const spot = this.randomSpot();
      enemy.homeX = spot.x;
      enemy.homeZ = spot.z;
      enemy.phase = index * 0.83;
      enemy.alive = true;
      enemy.visible = true;
      enemy.scale = 1;
    });
    this.writeInstances();
  }
}
