import * as THREE from 'three';

export const ARENA_SIZE = 42;
export const ROUND_SECONDS = 90;

/** 队伍配色。全部为原创调色板，不使用任天堂官方素材。 */
export const INK_COLORS = [
  { name: '霓虹粉', hex: '#ff3ea5', value: 0xff3ea5 },
  { name: '电光青', hex: '#25e7d6', value: 0x25e7d6 },
  { name: '柠檬黄', hex: '#ffe45e', value: 0xffe45e },
  { name: '星云紫', hex: '#9d6bff', value: 0x9d6bff },
] as const;

export const PLAYER = {
  speed: 7.4,
  acceleration: 26,
  friction: 12,
  turnRate: 2.6,
  jumpVelocity: 8.4,
  gravity: 22,
  radius: 0.62,
  fireInterval: 0.085,
  projectileSpeed: 21,
};

export const PALETTE = {
  background: new THREE.Color(0x0d0a1f),
  ground: '#e9e8f2',
  wall: 0x2c1f63,
  wallGlow: 0x7a4dff,
  obstacle: 0x45338f,
};

/** 目标涂色率，用于结算文案 */
export const COVERAGE_GOAL = 0.6;

/** 场景柱体：渲染与碰撞共用同一份数据，避免视觉与逻辑脱节。 */
export const OBSTACLES = [
  { x: -10.5, z: -8.0, radius: 1.5, height: 2.8 },
  { x: 10.8, z: -7.2, radius: 1.7, height: 2.4 },
  { x: -12.2, z: 9.0, radius: 1.4, height: 3.2 },
  { x: 9.4, z: 10.6, radius: 1.6, height: 2.6 },
  { x: 0.5, z: -15.0, radius: 1.8, height: 2.2 },
  { x: 1.5, z: 15.2, radius: 1.5, height: 3.0 },
] as const;
