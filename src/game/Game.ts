import * as THREE from 'three';
import { ArcadeAudio } from '../core/Audio';
import { ARENA_SIZE, COVERAGE_GOAL, INK_COLORS, OBSTACLES, PLAYER, ROUND_SECONDS } from '../core/config';
import type { Profile } from '../core/Profile';
import type { ArenaRenderer, InputFrame } from '../core/types';
import { HUD, type GameMode } from '../ui/HUD';
import { EnemyManager, type EnemyTarget } from './Enemies';
import { PlayerAvatar } from './PlayerAvatar';

interface Projectile {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  color: string;
  radius: number;
}

type Phase = 'ready' | 'playing' | 'finished';

const INK_DRAIN = 0.17;
const INK_REGEN = 0.46;
const CHARGE_PER_HIT = 0.085;
const CHARGE_PER_SHOT = 0.0016;

export class Game {
  private readonly avatar = new PlayerAvatar();
  private readonly enemies = new EnemyManager();
  private readonly projectileGroup = new THREE.Group();
  private readonly projectiles: Projectile[] = [];
  private readonly projectileGeometry = new THREE.SphereGeometry(0.19, 10, 8);
  private readonly projectileMaterials = new Map<string, THREE.MeshBasicMaterial>();

  private readonly position = new THREE.Vector3(0, 0, 8);
  private readonly velocity = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly spawn = new THREE.Vector3();
  private readonly projected = new THREE.Vector3();
  /** 特殊技三向喷射的复用向量，避免每次分配。 */
  private readonly spread = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  private phase: Phase = 'ready';
  private readyTimer = 3.2;
  private yaw = 0;
  private verticalVelocity = 0;
  private colorIndex = 0;
  private fireCooldown = 0;
  private coverageTimer = 0;
  private comboTimer = 0;
  private elapsed = 0;
  private timeLeft = ROUND_SECONDS;
  private hits = 0;
  private combo = 0;
  private maxCombo = 0;
  private coverage = 0;
  private ink = 1;
  private charge = 0;
  private specialTimer = 0;
  private goalReached = false;
  private inkWarningShown = false;
  private enemyPushCooldown = 0;
  private tutorialActive = false;
  private tutorialStep = -1;
  private lastReadyTick = 4;

  constructor(
    private readonly view: ArenaRenderer,
    private readonly hud: HUD,
    private readonly audio: ArcadeAudio,
    private readonly profile: Profile,
    private readonly mode: GameMode,
  ) {
    this.hud.setGoal(mode);
    this.view.scene.add(this.avatar.group);
    this.view.scene.add(this.enemies.group);
    this.view.scene.add(this.projectileGroup);
    this.avatar.setColor(this.currentColor.hex);
    this.hud.setStats(this.timeLeft, 0, 0, 0, false);
    this.hud.setResources(1, 0);
  }

  private get currentColor() {
    return INK_COLORS[this.colorIndex];
  }

  start(): void {
    this.reset();
  }

  restart(): void {
    this.reset();
  }

  private reset(): void {
    this.position.set(0, 0, 8);
    this.velocity.set(0, 0, 0);
    this.verticalVelocity = 0;
    this.yaw = 0;
    this.colorIndex = 0;
    this.timeLeft = ROUND_SECONDS;
    this.hits = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.coverage = 0;
    this.elapsed = 0;
    this.fireCooldown = 0;
    this.comboTimer = 0;
    this.ink = 1;
    this.charge = 0;
    this.specialTimer = 0;
    this.goalReached = false;
    this.inkWarningShown = false;
    this.enemyPushCooldown = 0;
    this.tutorialActive = !this.profile.data.tutorialDone;
    this.tutorialStep = -1;
    this.lastReadyTick = 4;
    this.hud.hideTutorialTip();
    this.phase = 'ready';
    this.readyTimer = 3.2;
    this.avatar.setColor(this.currentColor.hex);
    this.enemies.reset();
    this.clearProjectiles();
    this.hud.hideResult();
    this.hud.setCountdown(3);
    this.hud.setStats(this.timeLeft, 0, 0, 0, false);
    this.hud.setResources(1, 0);
    this.hud.setCrosshair(false);
    this.view.playIntro();
  }

  update(dt: number, input: InputFrame): void {
    if (this.phase === 'finished') {
      this.view.updateVisual(dt, this.elapsed, this.position);
      return;
    }

    if (this.phase === 'ready') {
      this.readyTimer -= dt;
      const tick = Math.ceil(this.readyTimer);
      this.hud.setCountdown(tick);
      if (tick > 0 && tick !== this.lastReadyTick) {
        this.lastReadyTick = tick;
        this.audio.countdown(tick === 1);
      }
      this.view.updateVisual(dt, this.elapsed, this.position);
      if (this.readyTimer <= 0) {
        this.phase = 'playing';
        this.hud.setCountdown(null);
        this.hud.toast('GO! 张开手掌前进，食指指天喷射', 2200);
      }
      return;
    }

    this.elapsed += dt;
    this.timeLeft -= dt;
    this.enemyPushCooldown -= dt;

    this.updatePlayer(dt, input);
    this.updateFiring(dt, input);
    this.updateProjectiles(dt);
    this.enemies.update(dt, this.elapsed);
    this.updateEnemyContact();

    if (this.specialTimer > 0) this.specialTimer -= dt;
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    // 站在己方颜料上回墨，是持续作战的核心循环。
    if (!input.firing && !this.isSpecialActive) {
      if (this.view.isPaintedWith(this.position.x, this.position.z, this.currentColor.hex)) {
        const before = this.ink;
        this.ink = Math.min(1, this.ink + INK_REGEN * dt);
        if (before < 1 && this.ink >= 1) this.hud.toast('墨量已补满', 1200);
      }
    }

    this.coverageTimer -= dt;
    if (this.coverageTimer <= 0) {
      this.coverageTimer = 0.5;
      this.coverage = this.view.coverage();
      this.goalReached = this.mode === 'turf' ? this.coverage >= COVERAGE_GOAL : this.hits >= 20;
      this.hud.setStats(this.timeLeft, this.coverage, this.hits, this.combo, this.goalReached);
    }
    this.hud.setResources(this.ink, this.charge);
    this.hud.setCrosshair(input.firing || this.isSpecialActive);

    if (this.tutorialActive) {
      const step = Math.floor(this.elapsed / 3);
      if (step !== this.tutorialStep) {
        this.tutorialStep = step;
        const tips = [
          '✋ 张开手掌前进 · 左右倾斜转向',
          '☝ 食指指天喷射 · 把地面涂成你的颜色',
          '💧 站上自己的颜料可以回墨',
          '🤟 命中靶子充能 · 满了释放特殊技',
        ];
        if (step < tips.length) {
          this.hud.showTutorialTip(tips[step]);
        } else {
          this.hud.hideTutorialTip();
          this.tutorialActive = false;
          this.profile.markTutorialDone();
        }
      }
    }

    this.avatar.update(
      {
        position: this.position,
        yaw: this.yaw,
        speed: this.velocity.length(),
        firing: input.firing || this.isSpecialActive,
        special: this.isSpecialActive,
        color: this.currentColor.hex,
        inkRatio: this.ink,
        chargeRatio: this.charge,
        airborne: this.position.y > 0.05,
        turnLean: input.turn,
      },
      dt,
      this.elapsed,
    );
    this.view.updateVisual(dt, this.elapsed, this.position);

    const secondary = this.mode === 'turf' ? this.hits >= 8 : this.coverage >= 0.2;
    if (this.goalReached && secondary) {
      this.finish(true);
      return;
    }
    if (this.timeLeft <= 0) this.finish(this.goalReached);
  }

  render(): void {
    this.view.render();
  }

  private get isSpecialActive(): boolean {
    return this.specialTimer > 0;
  }

  private updatePlayer(dt: number, input: InputFrame): void {
    this.yaw += input.turn * PLAYER.turnRate * dt;

    this.forward.set(Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const targetSpeed = input.move * PLAYER.speed;
    const accel = targetSpeed > this.velocity.length() ? PLAYER.acceleration : PLAYER.friction;
    const speed = THREE.MathUtils.damp(this.velocity.length(), targetSpeed, accel, dt);
    this.velocity.copy(this.forward).multiplyScalar(speed);

    if (input.jump && this.position.y <= 0.01) {
      this.verticalVelocity = PLAYER.jumpVelocity;
      this.audio.jump();
      this.view.burst(this.position.x, 0.1, this.position.z, this.currentColor.hex, 10, 0.7);
    }

    if (input.switchColor) {
      this.colorIndex = (this.colorIndex + 1) % INK_COLORS.length;
      this.avatar.setColor(this.currentColor.hex);
      this.audio.swap();
      this.hud.toast(`颜料切换：${this.currentColor.name}`, 1300);
      this.view.burst(this.position.x, 1.0, this.position.z, this.currentColor.hex, 12, 0.8);
    }

    this.verticalVelocity -= PLAYER.gravity * dt;
    this.position.y += this.verticalVelocity * dt;
    if (this.position.y <= 0) {
      if (this.verticalVelocity < -7) this.view.burst(this.position.x, 0.1, this.position.z, '#ffffff', 6, 0.5);
      this.position.y = 0;
      this.verticalVelocity = 0;
    }

    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    const limit = ARENA_SIZE / 2 - PLAYER.radius - 0.6;
    this.position.x = THREE.MathUtils.clamp(this.position.x, -limit, limit);
    this.position.z = THREE.MathUtils.clamp(this.position.z, -limit, limit);

    for (const obstacle of OBSTACLES) {
      if (this.position.y > obstacle.height + 0.3) continue;
      const dx = this.position.x - obstacle.x;
      const dz = this.position.z - obstacle.z;
      const distance = Math.hypot(dx, dz);
      const minimum = obstacle.radius + PLAYER.radius;
      if (distance < minimum) {
        const safe = Math.max(distance, 0.0001);
        this.position.x = obstacle.x + (dx / safe) * minimum;
        this.position.z = obstacle.z + (dz / safe) * minimum;
        this.velocity.multiplyScalar(0.55);
      }
    }

    if (this.velocity.length() > 2 && Math.random() < dt * 20) {
      this.view.paintAt(this.position.x, this.position.z, 0.34, this.currentColor.hex);
    }
  }

  private updateFiring(dt: number, input: InputFrame): void {
    this.fireCooldown -= dt;

    if (input.special && this.charge >= 1 && !this.isSpecialActive) {
      this.charge = 0;
      this.specialTimer = 1.6;
      this.audio.special();
      this.view.shake(0.5);
      this.hud.toast('SPECIAL! 旋转喷射', 1800);
    }

    if (this.isSpecialActive) {
      if (this.fireCooldown > 0) return;
      this.fireCooldown = 0.15;
      for (const offset of [-0.42, 0, 0.42]) {
        const direction = this.spread.copy(this.forward).applyAxisAngle(this.up, offset);
        this.spawnProjectile(direction, this.currentColor.hex, 1.3);
      }
      this.audio.shoot();
      return;
    }

    if (!input.firing || this.fireCooldown > 0) return;
    if (this.ink <= 0.015) {
      if (!this.inkWarningShown) {
        this.inkWarningShown = true;
        this.hud.toast('墨量耗尽！站上自己的颜料回墨', 2200);
      }
      return;
    }
    this.inkWarningShown = false;
    this.fireCooldown = PLAYER.fireInterval;
    this.ink = Math.max(0, this.ink - INK_DRAIN * PLAYER.fireInterval);
    this.charge = Math.min(1, this.charge + CHARGE_PER_SHOT);
    this.spawnProjectile(this.forward, this.currentColor.hex, 1);
    this.audio.shoot();
  }

  private spawnProjectile(direction: THREE.Vector3, color: string, radius: number): void {
    let material = this.projectileMaterials.get(color);
    if (!material) {
      material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color) });
      this.projectileMaterials.set(color, material);
    }
    const mesh = new THREE.Mesh(this.projectileGeometry, material);
    this.right.set(Math.cos(this.yaw), 0, Math.sin(this.yaw));
    this.spawn
      .copy(this.position)
      .addScaledVector(this.forward, 0.95)
      .addScaledVector(this.right, (Math.random() - 0.5) * 0.35);
    this.spawn.y += 0.92;
    mesh.position.copy(this.spawn);
    mesh.scale.setScalar(radius);
    this.projectileGroup.add(mesh);

    const velocity = direction.clone().multiplyScalar(PLAYER.projectileSpeed);
    velocity.y += 1.9 + (Math.random() - 0.5) * 0.5;
    this.projectiles.push({ mesh, velocity, life: 1.7, color, radius });
  }

  private updateProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const projectile = this.projectiles[i];
      projectile.life -= dt;
      projectile.velocity.y -= 20 * dt;
      projectile.mesh.position.addScaledVector(projectile.velocity, dt);
      const position = projectile.mesh.position;

      let hit = false;
      for (const enemy of this.enemies.targets) {
        if (!enemy.visible) continue;
        if (enemy.position.distanceTo(position) < projectile.radius + 0.85) {
          this.registerHit(enemy, projectile.color);
          this.removeProjectile(i);
          hit = true;
          break;
        }
      }
      if (hit) continue;

      if (position.y <= 0.1 || projectile.life <= 0) {
        if (position.y <= 0.1) {
          this.view.paintAt(position.x, position.z, 0.95 * projectile.radius + 0.35, projectile.color);
          this.view.burst(position.x, 0.15, position.z, projectile.color, 5, 0.65);
        }
        this.removeProjectile(i);
      }
    }
  }

  private registerHit(enemy: EnemyTarget, color: string): void {
    const position = enemy.position;
    this.hits++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboTimer = 2.2;
    this.charge = Math.min(1, this.charge + CHARGE_PER_HIT);
    this.view.paintAt(position.x, position.z, 1.9, color);
    this.view.burst(position.x, position.y, position.z, color, 18, 1.2);
    this.view.shake(0.22);
    this.audio.pop();
    this.enemies.kill(enemy);

    this.projected.copy(position).project(this.view.camera);
    const x = (this.projected.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-this.projected.y * 0.5 + 0.5) * window.innerHeight;
    this.hud.floatText(
      this.combo >= 3 ? `${this.combo} COMBO!` : '+1',
      x,
      y,
      this.combo >= 3 ? '#ff3ea5' : '#ffe45e',
    );
  }

  private updateEnemyContact(): void {
    if (this.enemyPushCooldown > 0) return;
    for (const mesh of this.enemies.targets) {
      if (!mesh.visible) continue;
      const dx = this.position.x - mesh.position.x;
      const dz = this.position.z - mesh.position.z;
      if (Math.hypot(dx, dz) < 1.25 && Math.abs(this.position.y - 0.8) < 1.4) {
        this.position.x += dx * 0.5;
        this.position.z += dz * 0.5;
        this.view.shake(0.14);
        this.enemyPushCooldown = 0.6;
        break;
      }
    }
  }

  private removeProjectile(index: number): void {
    const projectile = this.projectiles[index];
    this.projectileGroup.remove(projectile.mesh);
    this.projectiles.splice(index, 1);
  }

  private clearProjectiles(): void {
    while (this.projectiles.length) this.removeProjectile(this.projectiles.length - 1);
  }

  private finish(victory: boolean): void {
    this.phase = 'finished';
    this.coverage = this.view.coverage();
    this.hud.hideTutorialTip();
    if (this.tutorialActive) this.profile.markTutorialDone();
    const score =
      this.mode === 'turf'
        ? this.coverage * 100 + this.hits * 2 + this.maxCombo * 3
        : this.hits * 4 + this.coverage * 50 + this.maxCombo * 3;
    const rank = score >= 145 ? 'S' : score >= 110 ? 'A' : score >= 80 ? 'B' : score >= 50 ? 'C' : 'D';
    const reward = this.profile.recordResult(this.coverage, this.hits, victory);
    if (reward.levelsGained > 0) {
      this.audio.levelUp();
      this.hud.toast(`升级！当前 LV.${this.profile.data.level}`, 3000);
    }
    const rewardText = `+${reward.xpGained} XP${reward.levelsGained ? ` · 升级 ×${reward.levelsGained}` : ''}${reward.newBest ? ' · 新纪录!' : ''}`;
    this.hud.setStats(0, this.coverage, this.hits, this.combo, this.goalReached);
    this.hud.showResult({
      coverage: this.coverage,
      hits: this.hits,
      maxCombo: this.maxCombo,
      victory,
      rank: victory ? rank : 'D',
      reward: rewardText,
    });
    this.view.shake(0.7);
    this.view.burst(this.position.x, 1.6, this.position.z, this.currentColor.hex, 60, 1.8);
  }

  dispose(): void {
    this.clearProjectiles();
    this.projectileGeometry.dispose();
    this.projectileMaterials.forEach((material) => material.dispose());
    this.avatar.dispose();
  }
}
