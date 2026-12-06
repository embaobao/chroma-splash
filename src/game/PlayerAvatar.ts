import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export interface AvatarState {
  position: THREE.Vector3;
  yaw: number;
  speed: number;
  firing: boolean;
  special: boolean;
  color: string;
  /** 墨量 0..1，驱动背包观察窗 */
  inkRatio: number;
  /** 特殊技充能 0..1，驱动全身辉光 */
  chargeRatio: number;
  airborne: boolean;
  /** 转向倾斜 -1..1，用于身体侧倾 */
  turnLean: number;
}

/**
 * 原创角色「墨滴特工」：完全程序化建模，无外部资产、无商标风险。
 * 由水滴形躯干、表情头部、双喷嘴、墨量背包与触角组成，
 * 所有部件都参与动画（呼吸、跑动、跳跃拉伸、喷射后坐、特殊技辉光）。
 */
export class PlayerAvatar {
  readonly group = new THREE.Group();

  private readonly body: THREE.Mesh;
  private readonly bodyOutline: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly chest: THREE.Mesh;
  private readonly mouth: THREE.Mesh;
  private readonly brows: THREE.Mesh[] = [];
  private readonly antennas: THREE.Group[] = [];
  private readonly antennaTips: THREE.Mesh[] = [];
  private readonly nozzles: THREE.Mesh[] = [];
  private readonly feet: THREE.Mesh[] = [];
  private readonly tank: THREE.Mesh;
  private readonly visor: THREE.Mesh;
  private readonly tankStripe: THREE.Mesh;
  private readonly shadow: THREE.Mesh;

  private readonly inkMaterial: THREE.MeshStandardMaterial;
  private readonly outlineMaterial: THREE.Material;
  private readonly chestMaterial: THREE.MeshStandardMaterial;
  private readonly glowMaterial: THREE.MeshStandardMaterial;
  private readonly visorMaterial: THREE.MeshStandardMaterial;
  private readonly antennaMaterial: THREE.MeshStandardMaterial;

  constructor() {
    const baseColor = new THREE.Color(0xff3ea5);

    this.inkMaterial = new THREE.MeshStandardMaterial({
      color: baseColor.clone(),
      roughness: 0.3,
      metalness: 0.05,
      emissive: baseColor.clone(),
      emissiveIntensity: 0.18,
    });
    this.outlineMaterial = new THREE.MeshBasicMaterial({
      color: 0x1a0b35,
      side: THREE.BackSide,
    });
    this.chestMaterial = new THREE.MeshStandardMaterial({
      color: 0xfff0f8,
      roughness: 0.55,
      transparent: true,
      opacity: 0.92,
    });
    this.glowMaterial = new THREE.MeshStandardMaterial({
      color: 0xffe45e,
      emissive: 0xffe45e,
      emissiveIntensity: 0.35,
      roughness: 0.28,
    });
    this.visorMaterial = new THREE.MeshStandardMaterial({
      color: baseColor.clone(),
      emissive: baseColor.clone(),
      emissiveIntensity: 0.6,
      transparent: true,
      opacity: 0.78,
      roughness: 0.15,
      metalness: 0.2,
    });
    this.antennaMaterial = new THREE.MeshStandardMaterial({
      color: 0x2b1a5e,
      roughness: 0.6,
    });

    // ---- 水滴形躯干（Lathe 轮廓，原创形体） ----
    const profile = [
      new THREE.Vector2(0.02, 0.0),
      new THREE.Vector2(0.34, 0.04),
      new THREE.Vector2(0.55, 0.2),
      new THREE.Vector2(0.64, 0.48),
      new THREE.Vector2(0.6, 0.78),
      new THREE.Vector2(0.48, 1.02),
      new THREE.Vector2(0.28, 1.2),
      new THREE.Vector2(0.02, 1.26),
    ];
    const bodyGeometry = new THREE.LatheGeometry(profile, 28);
    this.body = new THREE.Mesh(bodyGeometry, this.inkMaterial);
    this.body.position.y = 0.12;
    this.group.add(this.body);

    this.bodyOutline = new THREE.Mesh(bodyGeometry, this.outlineMaterial);
    this.bodyOutline.scale.setScalar(1.055);
    this.bodyOutline.position.y = 0.12;
    this.group.add(this.bodyOutline);

    this.chest = new THREE.Mesh(new THREE.SphereGeometry(0.4, 18, 14), this.chestMaterial);
    this.chest.scale.set(0.86, 1.05, 0.34);
    this.chest.position.set(0, 0.78, -0.53);
    this.group.add(this.chest);

    // ---- 头部与表情 ----
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 18), this.inkMaterial);
    this.head.scale.set(1, 0.94, 0.95);
    this.head.position.set(0, 1.42, -0.04);
    this.group.add(this.head);

    const eyeWhite = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const pupilMaterial = new THREE.MeshBasicMaterial({ color: 0x160c30 });
    const shineMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), eyeWhite);
      eye.position.set(side * 0.19, 1.49, -0.42);
      eye.scale.set(1, 1.12, 0.62);
      this.group.add(eye);

      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), pupilMaterial);
      pupil.position.set(side * 0.2, 1.48, -0.53);
      this.group.add(pupil);

      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.027, 8, 6), shineMaterial);
      shine.position.set(side * 0.2 - 0.025, 1.51, -0.585);
      this.group.add(shine);

      const brow = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.035, 0.04), new THREE.MeshBasicMaterial({ color: 0x2a1450 }));
      brow.position.set(side * 0.2, 1.7, -0.45);
      brow.rotation.z = side * -0.12;
      this.brows.push(brow);
      this.group.add(brow);
    }

    this.mouth = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 12, 8),
      new THREE.MeshBasicMaterial({ color: 0x3a1242 }),
    );
    this.mouth.scale.set(1.5, 0.32, 0.35);
    this.mouth.position.set(0, 1.27, -0.45);
    this.group.add(this.mouth);

    // ---- 触角：随速度摆动 ----
    for (const side of [-1, 1]) {
      const antenna = new THREE.Group();
      antenna.position.set(side * 0.22, 1.78, 0.0);
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.06, 0.42, 8), this.antennaMaterial);
      stalk.position.y = 0.2;
      stalk.rotation.z = side * -0.22;
      antenna.add(stalk);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), this.glowMaterial);
      tip.position.set(side * 0.05, 0.42, 0);
      antenna.add(tip);
      this.antennaTips.push(tip);
      this.antennas.push(antenna);
      this.group.add(antenna);
    }

    // ---- 墨量背包：圆角外壳 + 观察窗 + 能量条 ----
    this.tank = new THREE.Mesh(
      new RoundedBoxGeometry(0.78, 0.88, 0.44, 3, 0.14),
      new THREE.MeshStandardMaterial({ color: 0x2d1d63, roughness: 0.42, metalness: 0.22 }),
    );
    this.tank.position.set(0, 0.98, 0.6);
    this.group.add(this.tank);

    this.visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.03), this.visorMaterial);
    this.visor.position.set(0, 0.98, 0.835);
    this.group.add(this.visor);

    this.tankStripe = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.055, 0.03), this.glowMaterial);
    this.tankStripe.position.set(0, 1.35, 0.835);
    this.group.add(this.tankStripe);

    // ---- 双喷嘴 ----
    for (const side of [-1, 1]) {
      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.17, 0.62, 14), this.glowMaterial);
      nozzle.rotation.x = Math.PI / 2;
      nozzle.position.set(side * 0.44, 0.92, -0.62);
      this.nozzles.push(nozzle);
      this.group.add(nozzle);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), this.inkMaterial);
      hand.scale.set(1, 0.9, 1);
      hand.position.set(side * 0.44, 0.94, -0.34);
      this.group.add(hand);
    }

    // ---- 脚 ----
    const footMaterial = new THREE.MeshStandardMaterial({ color: 0x241553, roughness: 0.75 });
    for (const side of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 10), footMaterial);
      foot.scale.set(1, 0.52, 1.3);
      foot.position.set(side * 0.27, 0.13, -0.06);
      this.feet.push(foot);
      this.group.add(foot);
    }

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.75, 28),
      new THREE.MeshBasicMaterial({ color: 0x120a30, transparent: true, opacity: 0.42, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    this.group.add(this.shadow);
  }

  setColor(hex: string): void {
    const color = new THREE.Color(hex);
    this.inkMaterial.color.copy(color);
    this.inkMaterial.emissive.copy(color);
    this.visorMaterial.color.copy(color);
    this.visorMaterial.emissive.copy(color);
    // 胸口保留浅色对比，只混入少量主色，避免整体失去层次。
    this.chestMaterial.color.copy(new THREE.Color(0xffffff).lerp(color, 0.12));
  }

  update(state: AvatarState, dt: number, elapsed: number): void {
    this.group.position.copy(state.position);
    // forward = (sin(yaw), 0, -cos(yaw))，故 mesh 取负 yaw。
    this.group.rotation.y = -state.yaw;

    const moving = THREE.MathUtils.clamp(state.speed / 7, 0, 1);
    const stride = elapsed * (8 + moving * 8);
    const bob = Math.sin(stride) * (0.028 + moving * 0.065);
    this.body.position.y = 0.12 + bob;
    this.bodyOutline.position.y = this.body.position.y;
    this.chest.position.y = 0.78 + bob;
    this.head.position.y = 1.42 + bob * 0.7;
    this.mouth.position.y = 1.27 + bob * 0.7;

    // 跑动前倾 + 喷射后坐，跳跃时 squash & stretch。
    this.body.rotation.x = THREE.MathUtils.lerp(
      this.body.rotation.x,
      moving * 0.09 - (state.firing ? 0.05 : 0),
      1 - Math.exp(-dt * 8),
    );
    this.bodyOutline.rotation.x = this.body.rotation.x;
    const stretch = state.airborne ? 1.13 : 1 - Math.sin(stride * 2) * 0.018 * moving;
    this.body.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
    this.bodyOutline.scale.set(this.body.scale.x * 1.055, this.body.scale.y * 1.055, this.body.scale.z * 1.055);

    // 表情：喷射时张嘴、眉毛上扬；特殊技时触角高频甩动。
    this.mouth.scale.y = THREE.MathUtils.lerp(this.mouth.scale.y, state.firing || state.special ? 1.9 : 0.32, 1 - Math.exp(-dt * 12));
    this.brows.forEach((brow, i) => {
      brow.position.y = 1.7 + bob * 0.7 + (state.firing ? 0.04 : 0);
      brow.rotation.z = (i === 0 ? 1 : -1) * (state.special ? -0.34 : 0.12);
    });
    this.antennas.forEach((antenna, i) => {
      const side = i === 0 ? -1 : 1;
      antenna.rotation.z = Math.sin(elapsed * (state.special ? 16 : 4.5) + i) * (0.1 + moving * 0.14) + side * 0.08;
      antenna.rotation.x = Math.sin(elapsed * 3.2 + i * 1.7) * 0.09;
    });

    this.nozzles.forEach((nozzle, i) => {
      const recoil = state.firing ? Math.abs(Math.sin(elapsed * 44 + i * Math.PI)) * 0.13 : 0;
      nozzle.position.z = -0.62 + recoil;
      nozzle.rotation.z = (i === 0 ? 1 : -1) * (state.special ? 0.22 : 0);
    });
    this.feet.forEach((foot, i) => {
      foot.position.z = -0.06 + Math.sin(stride + i * Math.PI) * 0.2 * moving;
      foot.position.y = 0.13 + Math.max(0, Math.sin(stride + i * Math.PI)) * 0.09 * moving;
    });

    const ink = THREE.MathUtils.clamp(state.inkRatio, 0, 1);
    this.visor.scale.y = Math.max(0.06, ink);
    this.visor.position.y = 0.98 - (1 - ink) * 0.23;
    this.visorMaterial.emissiveIntensity = 0.35 + ink * 0.45;

    const charge = THREE.MathUtils.clamp(state.chargeRatio, 0, 1);
    this.glowMaterial.emissiveIntensity = 0.35 + charge * 0.7 + (state.special ? 0.35 : 0);
    this.antennaTips.forEach((tip) => tip.scale.setScalar(0.85 + charge * 0.4));
    this.tankStripe.scale.x = 0.2 + charge * 0.8;

    this.group.rotation.z = THREE.MathUtils.lerp(
      this.group.rotation.z,
      state.special ? Math.sin(elapsed * 18) * 0.14 : -state.turnLean * 0.12,
      1 - Math.exp(-dt * 8),
    );

    this.shadow.position.y = 0.012 - state.position.y;
    const heightFade = THREE.MathUtils.clamp(1 - state.position.y / 6, 0.22, 1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 0.42 * heightFade;
    this.shadow.scale.setScalar(1 + state.position.y * 0.05);
  }

  dispose(): void {
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) object.geometry.dispose();
    });
    [
      this.inkMaterial,
      this.outlineMaterial,
      this.chestMaterial,
      this.glowMaterial,
      this.visorMaterial,
      this.antennaMaterial,
    ].forEach((material) => material.dispose());
  }
}
