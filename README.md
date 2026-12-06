# Chroma Splash · 手势涂色竞技场

[![CI](https://github.com/embaobao/chroma-splash/actions/workflows/ci.yml/badge.svg)](https://github.com/embaobao/chroma-splash/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node-%E2%89%A520.19-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-7.0-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Three.js](https://img.shields.io/badge/three.js-0.187-000000?logo=three.js&logoColor=white)](https://threejs.org/)

一款**可直接运行体验的完整 3D 小游戏成品**。玩家用手势或键盘控制原创「墨滴特工」，在 90 秒对局中喷射颜料涂满竞技场、击毁巡逻无人机、充能释放特殊技，并在结算中获得评级与成长经验。

> Gesture-controlled 3D ink arena. Everything runs locally in your browser — no official assets, no backend, no account.

![对局画面](docs/screenshots/gameplay.png)

| 主菜单 | |
| --- | --- |
| ![主菜单](docs/screenshots/menu.png) | 手势 / 键盘双输入、双对局模式、等级成长、画质与渲染层设置全部在浏览器内完成。 |

- 视觉语言参考高饱和街机涂色游戏，但**不使用任何官方素材、角色、商标或关卡**。
- 角色、场景、纹理、图标、音效**全部程序化生成**，素材授权清晰（MIT）。
- 摄像头手势识别在浏览器本地完成；无摄像头时键盘模式提供完整玩法。
- 完整世界观、模式、成长、教程、美术规范见 [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md)。

---

## 1. 快速开始

需要 Node.js ≥ 20.19、支持 WebGL2 的浏览器（Chrome / Edge 推荐）。

```bash
git clone https://github.com/embaobao/chroma-splash.git
cd chroma-splash
npm install
npm run fetch:model   # 推荐：本地化 MediaPipe WASM + 模型（约 37MB）
npm run dev           # http://127.0.0.1:5173
```

主菜单选择「手势模式」或「键盘模式」即可开局。手势模式需要摄像头授权；若授权失败、模型加载失败或环境不支持，会自动降级到键盘模式并显示具体原因。

```bash
npm run build         # 类型检查 + 生产构建到 dist/
npm run preview       # 预览生产构建
npm run typecheck     # 仅类型检查
npm run smoke         # 端到端冒烟测试（需先 npm run dev）
```

生产构建可直接静态托管 `dist/` 目录。

---

## 2. 游戏内容

### 2.1 世界观与阵营

近未来「色能纪元」，液态颜料能源 Chroma Flux 驱动城市。玩家所属 **Ink Team（墨队）** 在竞技场用喷墨争夺控制权；场内 **Chrome Drones（铬机）** 是旧世代巡逻无人机，被击中后爆成颜料并在别处重启。地面涂色率即控制权。

### 2.2 对局模式

| 模式 | 胜利目标 |
| --- | --- |
| **涂色冲刺 Turf Rush**（默认） | 90 秒内涂色率 ≥ 60%，且命中 ≥ 8 |
| **靶场挑战 Target Drill** | 90 秒内命中 ≥ 20，且涂色 ≥ 20% |

### 2.3 核心循环

```
倒计时 → 走位 → 喷射涂色 → 命中充能 → 特殊技 → 站己方颜料回墨 → 结算评级 → XP 成长
```

- **墨量**：喷射持续消耗；站在自己涂色区域快速回墨；耗尽时无法喷射。
- **特殊技**：命中与喷射积累充能，满格后释放 1.6 秒三向旋转喷射。
- **连击**：2.2 秒内连续命中累加，结算权重更高。
- **成长**：每局获得 XP，升级进度与最佳成绩保存在本机浏览器。

### 2.4 手势映射

| 手势 | 动作 |
| --- | --- |
| ✋ 张开手掌 | 前进；左右倾斜手掌转向 |
| ✊ 握拳 | 刹车 |
| ☝ 食指指天 | 持续喷射 |
| 👍 竖大拇指 | 跳跃（上升沿） |
| ✌ 剪刀手 | 切换颜料（上升沿） |
| 🤟 摇滚手势 | 特殊技（需充能满） |

键盘等价：WASD 移动、J 喷射、空格跳、K 换色、L 特殊技。判定规则与调参入口见 [`docs/GESTURE_MAP.md`](docs/GESTURE_MAP.md)。

### 2.5 教程与菜单

首次对局自动显示 4 步教程提示（移动 → 喷射 → 回墨 → 特殊技）。菜单包含等级进度、模式切换、音效/转向/画质/渲染层设置，结算页支持「再来一局」与「返回菜单」。

---

## 3. 技术栈选型

| 层 | 选型 | 依据 |
| --- | --- | --- |
| 手势感知 | `@mediapipe/tasks-vision` 1.3.0 `HandLandmarker` | 21 个关键点 + 左右手，端侧推理；比 Gesture Recognizer 少一个模型下载，规则透明可调 |
| 手势分类 | 自研几何分类器 | 指尖/指根距离比判定屈伸，掌宽向量判定转向；阈值集中易调 |
| 3D 渲染 | `three` 0.187.0 | WebGL2、`Points` + `ShaderMaterial`、`CanvasTexture` 涂色层、EffectComposer + Bloom |
| 构建 | `vite` 8.4.1 + `typescript` 7.0.2 | 原生 ESM、动态 import 分包、严格类型检查 |
| 可选 3DGS | `@mkkellogg/gaussian-splats-3d` 0.4.7 | `DropInViewer` 可注入现有 Three.js 场景；上游已停止活跃开发，故仅作可替换层，长期建议 Spark |
| 物理 | 自实现 | 平面移动、抛物线弹丸、圆柱推挤，无需引入重型物理引擎 |
| 音效 | WebAudio 振荡器 | 零素材、零加载 |

详细选型与 3DGS 可行性分析见 [`docs/TECH_STACK.md`](docs/TECH_STACK.md)。

### 3.1 高斯泼溅与降级链

默认使用**程序化 splat 代理层**：每个点是带高斯核软边的彩色 billboard，零资产即可获得 splat 视觉语言。真实 3DGS 作为同接口替换层：

1. `?renderer=3dgs` 或菜单切换到真实 3DGS → 尝试加载 `public/assets/splat/arena.ksplat`；
2. 资产缺失/加载失败 → 自动降级为程序化代理层并提示；
3. 摄像头/模型失败 → 自动降级键盘；
4. WebGL2 不可用 → 全屏错误页与重载按钮。

详见 [`public/assets/splat/README.md`](public/assets/splat/README.md)。

---

## 4. 目录结构

```
chroma-splash/
├── README.md                     # 本文档
├── LICENSE                       # MIT
├── index.html                    # 菜单、HUD、结算、设置
├── package.json / tsconfig.json / vite.config.ts
├── docs/
│   ├── GAME_DESIGN.md            # 世界观、玩法、成长、美术规范
│   ├── TECH_STACK.md             # 技术选型与 3DGS 可行性
│   ├── GESTURE_MAP.md            # 手势判定与调参
│   ├── GESTURE_UX.md             # 手势交互调研：S0/S1 问题与 P0/P1 方案
│   ├── PERFORMANCE.md            # 卡顿剖析、前后性能数据与优化取舍
│   ├── ART_UPGRADE.md            # 美术改造清单 C1–C8
│   ├── THIRD_PARTY_ASSETS.md     # 第三方 CC0 模型清单与授权核实
│   └── screenshots/              # 主菜单与对局截图
├── scripts/
│   ├── fetch-model.mjs           # 本地化 MediaPipe 资产
│   └── browser-smoke.mjs         # 端到端冒烟测试
├── public/
│   ├── models/                   # hand_landmarker.task（gitignore）
│   ├── wasm/                     # MediaPipe WASM（gitignore）
│   └── assets/splat/             # 可选真实 3DGS 资产
└── src/
    ├── main.ts                   # 启动、菜单、设置、存档、主循环、兜底
    ├── style.css                 # 游戏化 UI 样式
    ├── core/
    │   ├── types.ts              # InputFrame / InputSource / ArenaRenderer 契约
    │   ├── config.ts             # 场地、速度、配色、障碍
    │   ├── Audio.ts              # 程序化音效
    │   ├── Profile.ts            # 本地成长存档
    │   ├── Settings.ts           # 设置持久化
    │   └── Perf.ts               # DEV-only 性能探针（生产摇树移除）
    ├── input/
    │   ├── HandGestureInput.ts   # 摄像头 + MediaPipe + 调度/节流/降级 + 错误诊断
    │   ├── handLandmarker.worker.ts # Worker 推理 + Vite/Public WASM 加载垫片
    │   ├── GestureMapper.ts      # 手势 → InputFrame
    │   ├── gestureClassifier.ts  # 几何分类 + 掌宽滚转角
    │   └── KeyboardInput.ts      # 完整降级输入
    ├── render/
    │   ├── MeshArenaRenderer.ts  # 场景、灯光、Bloom、镜头、碰撞视觉
    │   ├── SplatArenaRenderer.ts # 真实 3DGS 适配 + 降级工厂
    │   ├── AdaptiveQuality.ts    # 五档自适应画质与冷却/升档锁
    │   ├── SplatField.ts         # 高斯核点精灵（静态云 + 粒子池）
    │   └── InkCanvas.ts          # 涂色纹理、脏矩形局部上传、覆盖率判定
    ├── game/
    │   ├── Game.ts               # 对局状态机、模式、资源、判定、结算
    │   ├── PlayerAvatar.ts       # 原创角色精细建模与动画
    │   └── Enemies.ts            # 铬机靶子
    └── ui/
        └── HUD.ts                # 全部 HUD 更新与反馈
```

---

## 5. 关键配置说明

### 5.1 持久化设置

`localStorage` 键：

- `chroma-splash.settings.v1`：`sound` / `invertTurn` / `quality` / `use3dgs` / `mode`
- `chroma-splash.profile.v1`：`level` / `xp` / `totalGames` / `wins` / `bestCoverage` / `totalHits` / `tutorialDone`

清除这两个键即可重置存档。

### 5.2 URL 调试参数

| 参数 | 作用 |
| --- | --- |
| `?autostart=keyboard\|hand` | 跳过菜单直接开局（自动化测试） |
| `?quality=high\|low` | 覆盖画质设置 |
| `?renderer=3dgs` | 覆盖渲染层设置 |
| `?invertTurn=1` | 反转转向 |

### 5.3 核心数值

集中定义在 `src/core/config.ts`（速度、跳跃、重力、喷射间隔、一行目标线）与 `src/game/Game.ts` 顶部（墨量消耗/恢复、充能增量）。改一处即可调整手感。

---

## 6. 依赖与许可证

运行时：`@mediapipe/tasks-vision ^1.3.0`、`three ^0.187.0`、`@mkkellogg/gaussian-splats-3d ^0.4.7`（动态导入，单独分包）。
开发时：`@types/three ^0.187.0`、`typescript ^7.0.2`、`vite ^8.4.1`。

| 组件 | 许可证 |
| --- | --- |
| 本项目 | MIT |
| MediaPipe | Apache-2.0 |
| Three.js / Vite / GaussianSplats3D | MIT |
| TypeScript | Apache-2.0 |
| Outfit 字体（Google Fonts） | SIL OFL |

摄像头画面只在浏览器本地处理；MediaPipe Tasks 会上报性能/使用指标给 Google，正式商用需按适用法告知用户。离线部署可删除 `src/style.css` 中的 `@import` 字体行。

---

## 7. 验证结果

在本地 Node 22 / Edge 无头环境实测：

- `npm run build`：通过，39 modules，无 TypeScript 错误；生产包 `index.js` 796 kB（gzip 212 kB）。
- `npm run smoke`：通过。确定性推进 7.9 秒游戏时间后，`coverage 1%`、`hits 1`、`ink 16%`、`phase playing`，证明「输入 → 喷射 → 涂色 → HUD」全链路可用。
- 无头浏览器 + 虚拟摄像头：手势模型加载成功，HUD 显示「手势追踪已就绪」。
- 无摄像头/权限挂起：12 秒超时后显示明确原因并降级键盘。
- 性能：推理次数 241→80，手势 + 4× 节流帧均值 26.78ms→17.31ms；`paint + render` 4.27ms→0.31ms（详见 [`docs/PERFORMANCE.md`](docs/PERFORMANCE.md)）。
- 视觉验收：主菜单、对局 HUD、Bloom 后处理、角色与场景均正常渲染。

---

## 8. 当前进度与路线图

| 状态 | 内容 |
| --- | --- |
| ✅ 已落地 | 双输入源（手势 / 键盘）与自动降级、双对局模式、3-2-1 倒计时、教程、墨量/充能/连击、评级与本地成长存档、菜单/设置、程序化角色与场景、Bloom、自适应画质、脏矩形纹理上传、Worker 推理、端到端冒烟脚本 |
| 🚧 待实施 | 手势 S0/P0 修复（`wrapHalf` 转向割线、捏合触发单手边走边喷、去抖/滞回/冷却、推理卡死兜底）；美术 C1–C8（卡通街机材质、描边、角色动画、深色地面、Neutral 色调映射、可访问性标准档） |
| 📦 可选增强 | CC0 第三方 GLB 模型层（[`docs/THIRD_PARTY_ASSETS.md`](docs/THIRD_PARTY_ASSETS.md)）：仅在授权与体积达标且加载失败可回退时接入 |
| 🔭 长期 | Spark / WebGPU 3DGS、更多模式与关卡、Rapier 物理、多人对战与排行榜 |

> 上方截图取自当前已落地版本；美术改造实施后会同步更新。

---

## 9. 参与贡献

欢迎 Issue / PR。提交前请运行 `npm run build` 与 `npm run smoke`，并保持「程序化基线 + 可降级」原则。约定见 [`CONTRIBUTING.md`](CONTRIBUTING.md)，变更记录见 [`CHANGELOG.md`](CHANGELOG.md)。

---

## 10. 后续扩展点

1. 迁移到持续维护的 Spark 作为长期 3DGS 方案；支持 WebGPU。
2. 增加更多对局模式（团队赛、限时挑战、Boss 战）与程序化关卡变体。
3. 引入 Rapier 物理与可破坏掩体；让铬机具备还击能力。
4. 接入 Gesture Recognizer 扩展手势库；增加掌心法向瞄准与校准流程。
5. WebRTC 多人对战、回放、排行榜（需后端）。
6. 把 `GestureMapper` / `InkCanvas` 抽成独立包并补单元测试；CI 接入冒烟脚本。
