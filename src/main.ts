import './style.css';
import { ArcadeAudio } from './core/Audio';
import { perf } from './core/Perf';
import { Profile } from './core/Profile';
import { Settings } from './core/Settings';
import type { ArenaRenderer, InputSource } from './core/types';
import { Game } from './game/Game';
import { HandGestureInput, HandInputError } from './input/HandGestureInput';
import { KeyboardInput } from './input/KeyboardInput';
import { createArenaRenderer } from './render/SplatArenaRenderer';
import type { RenderQuality } from './render/MeshArenaRenderer';
import { HUD, type GameMode } from './ui/HUD';

const viewport = document.getElementById('viewport') as HTMLDivElement;
const startOverlay = document.getElementById('start-overlay') as HTMLDivElement;
const video = document.getElementById('webcam') as HTMLVideoElement;
const overlay = document.getElementById('hand-overlay') as HTMLCanvasElement;
const startGesture = document.getElementById('start-gesture') as HTMLButtonElement;
const startKeyboard = document.getElementById('start-keyboard') as HTMLButtonElement;
const restartButton = document.getElementById('restart-btn') as HTMLButtonElement;
const menuButton = document.getElementById('menu-btn') as HTMLButtonElement;
const splatToggle = document.getElementById('splat-toggle') as HTMLButtonElement;
const qualityToggle = document.getElementById('quality-toggle') as HTMLButtonElement;
const soundToggle = document.getElementById('sound-toggle') as HTMLButtonElement;
const invertToggle = document.getElementById('invert-toggle') as HTMLButtonElement;
const modeTurf = document.getElementById('mode-turf') as HTMLButtonElement;
const modeTarget = document.getElementById('mode-target') as HTMLButtonElement;
const fatalOverlay = document.getElementById('fatal-error') as HTMLDivElement;
const fatalMessage = document.getElementById('fatal-message') as HTMLDivElement;
const fatalReload = document.getElementById('fatal-reload') as HTMLButtonElement;

const hud = new HUD();
const audio = new ArcadeAudio();
const profile = new Profile();
const settings = new Settings();
const params = new URLSearchParams(location.search);

let mode: GameMode = settings.data.mode;
let input: InputSource | null = null;
let game: Game | null = null;
let view: ArenaRenderer | null = null;
let animationFrame = 0;
let lastTime = performance.now();
let fpsFrames = 0;
let fpsElapsed = 0;

function showFatal(message: string): void {
  fatalMessage.textContent = message;
  fatalOverlay.classList.remove('hidden');
}

fatalReload.addEventListener('click', () => location.reload());

function updateMenu(): void {
  const level = profile.data.level;
  const needed = 120 + (level - 1) * 60;
  document.getElementById('menu-level')!.textContent = `LV.${level}`;
  document.getElementById('menu-xp-text')!.textContent = `${profile.data.xp} / ${needed} XP`;
  (document.getElementById('menu-xp-fill') as HTMLDivElement).style.width = `${(profile.data.xp / needed) * 100}%`;

  modeTurf.classList.toggle('active', mode === 'turf');
  modeTarget.classList.toggle('active', mode === 'target');
  soundToggle.textContent = `音效：${settings.data.sound ? '开' : '关'}`;
  invertToggle.textContent = `转向：${settings.data.invertTurn ? '反转' : '正常'}`;
  qualityToggle.textContent = `画质：${settings.data.quality === 'high' ? '高' : '低'}`;
  splatToggle.textContent = `渲染：${settings.data.use3dgs ? '真实 3DGS' : '程序化 SPLAT'}`;
  audio.setEnabled(settings.data.sound);
}

modeTurf.addEventListener('click', () => {
  mode = 'turf';
  settings.set('mode', mode);
  audio.unlock();
  audio.ui();
  updateMenu();
});
modeTarget.addEventListener('click', () => {
  mode = 'target';
  settings.set('mode', mode);
  audio.unlock();
  audio.ui();
  updateMenu();
});
soundToggle.addEventListener('click', () => {
  settings.set('sound', !settings.data.sound);
  audio.setEnabled(settings.data.sound);
  audio.unlock();
  audio.ui();
  updateMenu();
});
invertToggle.addEventListener('click', () => {
  settings.set('invertTurn', !settings.data.invertTurn);
  audio.ui();
  updateMenu();
});
qualityToggle.addEventListener('click', () => {
  settings.set('quality', settings.data.quality === 'high' ? 'low' : 'high');
  audio.ui();
  updateMenu();
});
splatToggle.addEventListener('click', () => {
  settings.set('use3dgs', !settings.data.use3dgs);
  audio.ui();
  updateMenu();
});
updateMenu();

function supportsWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

async function boot(inputMode: 'hand' | 'keyboard'): Promise<void> {
  startGesture.disabled = true;
  startKeyboard.disabled = true;
  audio.unlock();
  audio.ui();

  try {
    if (!supportsWebGL2()) {
      throw new Error('当前浏览器不支持 WebGL2。请使用最新版 Chrome / Edge，或在显卡设置中启用硬件加速。');
    }

    const qualityOverride = params.get('quality');
    const quality: RenderQuality =
      qualityOverride === 'low' || qualityOverride === 'high'
        ? qualityOverride
        : settings.data.quality;
    view = await createArenaRenderer(viewport, {
      prefer3dgs: settings.data.use3dgs,
      quality,
      onNotice: (message) => hud.toast(message),
    });
    game = new Game(view, hud, audio, profile, mode);
    hud.show();
    // 关闭自动重置：后处理链一帧内会多次调用 render()，需要手动按帧统计 draw call。
    view.renderer.info.autoReset = false;

    if (inputMode === 'hand') {
      try {
        const hand = new HandGestureInput({
          video,
          overlay,
          invertTurn: settings.data.invertTurn,
          onStatus: (message) => hud.setCameraStatus(message),
          delegate: params.get('delegate') === 'CPU' || params.get('delegate') === 'GPU' ? (params.get('delegate') as 'GPU' | 'CPU') : undefined,
          disableWorker: params.get('worker') === '0',
          forceWorker: params.get('worker') === '1',
        });
        await hand.start();
        input = hand;
        hud.setInputMode('hand');
        hud.toast('手势追踪已就绪 · 张开手掌开始移动');
      } catch (error) {
        console.warn('[Chroma Splash] 手势输入初始化失败：', error);
        const detail = error instanceof Error ? error.message : String(error);
        const isCamera = error instanceof HandInputError && error.phase === 'camera';
        hud.toast(
          isCamera ? '摄像头不可用，已切换到键盘模式' : '手势模型加载失败，已切换到键盘模式',
          5200,
        );
        hud.setCameraStatus(`失败原因：${detail}`);
        input = new KeyboardInput();
        hud.setInputMode('keyboard');
        video.style.display = 'none';
        overlay.style.display = 'none';
      }
    } else {
      input = new KeyboardInput();
      hud.setInputMode('keyboard');
      video.style.display = 'none';
      overlay.style.display = 'none';
    }

    startOverlay.classList.add('hidden');
    view.resize(viewport.clientWidth, viewport.clientHeight);
    game.start();
    lastTime = performance.now();
    cancelAnimationFrame(animationFrame);
    animationFrame = requestAnimationFrame(frameLoop);
  } catch (error) {
    console.error('[Chroma Splash] 启动失败：', error);
    showFatal(error instanceof Error ? error.message : String(error));
    startGesture.disabled = false;
    startKeyboard.disabled = false;
  }
}

function frameLoop(now: number): void {
  animationFrame = requestAnimationFrame(frameLoop);
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;

  runFrame(dt, now);

  fpsFrames++;
  fpsElapsed += dt;
  if (fpsElapsed >= 0.5) {
    hud.setFps(Math.round(fpsFrames / fpsElapsed));
    fpsFrames = 0;
    fpsElapsed = 0;
  }
}

/** 单帧主线程流程：输入 → 逻辑 → 渲染。帧循环与调试钩子共用，保证测量口径一致。 */
function runFrame(dt: number, now: number): void {
  if (!input || !game || !view) return;
  try {
    const t0 = performance.now();
    const frame = input.poll(now);
    const t1 = performance.now();
    hud.setGesture(frame);
    game.update(dt, frame);
    const t2 = performance.now();
    view.renderer.info.reset();
    game.render();
    const t3 = performance.now();
    perf.recordFrame(t3 - t0, t1 - t0, t2 - t1, t3 - t2);
    perf.recordRenderInfo(view.renderer.info.render.calls, view.renderer.info.render.triangles);
  } catch (error) {
    console.error('[Chroma Splash] 帧更新异常：', error);
  }
}

startGesture.addEventListener('click', () => void boot('hand'));
startKeyboard.addEventListener('click', () => void boot('keyboard'));
restartButton.addEventListener('click', () => {
  audio.ui();
  game?.restart();
});
menuButton.addEventListener('click', () => location.reload());

window.addEventListener('resize', () => {
  if (view) view.resize(viewport.clientWidth, viewport.clientHeight);
});
window.addEventListener('error', (event) => {
  console.error('[Chroma Splash] 未捕获错误：', event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  console.error('[Chroma Splash] 未处理的 Promise 拒绝：', event.reason);
});
window.addEventListener('beforeunload', () => {
  cancelAnimationFrame(animationFrame);
  input?.stop();
  game?.dispose();
  view?.dispose();
});

// 仅开发环境暴露调试快照，供自动化冒烟测试读取内部状态；生产构建会被摇树移除。
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__chromaDebug = {
    snapshot: () => {
      if (!game) return null;
      const g = game as unknown as Record<string, unknown>;
      return {
        phase: g.phase,
        timeLeft: g.timeLeft,
        elapsed: g.elapsed,
        ink: g.ink,
        hits: g.hits,
        projectiles: (g.projectiles as unknown[]).length,
      };
    },
    // 手动推进一帧，供无头浏览器做确定性验证（无头环境 rAF 会被节流）。
    step: (dt: number) => {
      runFrame(dt, performance.now());
    },
    // 性能探针快照：帧时间拆分（输入/逻辑/渲染）、推理耗时、纹理上传与像素读回次数。
    perf: () => perf.snapshot(),
    perfReset: () => perf.reset(),
    view: () => view,
    quality: () => {
      const renderer = view as unknown as { qualityLevel?: number; qualityName?: string } | null;
      return { level: renderer?.qualityLevel ?? -1, name: renderer?.qualityName ?? 'unknown' };
    },
    renderer: () => ({
      calls: view?.renderer.info.render.calls ?? 0,
      triangles: view?.renderer.info.render.triangles ?? 0,
      programs: view?.renderer.info.programs?.length ?? 0,
      geometries: view?.renderer.info.memory.geometries ?? 0,
      textures: view?.renderer.info.memory.textures ?? 0,
    }),
  };
}

const autostart = params.get('autostart');
if (autostart === 'keyboard' || autostart === 'hand') void boot(autostart);
