# 技术栈选型与 3DGS 可行性调研

调研时间：2026-12-05。所有版本号均来自 npm registry / 官方文档当日查询结果。

## 一、感知层：为什么是 Hand Landmarker 而不是 Gesture Recognizer

MediaPipe 官方仓库（`google-ai-edge/mediapipe`）当前约 38k stars，主文档已迁移到 `developers.google.com/edge/mediapipe`。Web 端推荐 `@mediapipe/tasks-vision`（1.3.0，Apache-2.0）。它提供两条相关路径：

| 方案 | 输出 | 优点 | 代价 |
| --- | --- | --- | --- |
| `GestureRecognizer` | 手势类别 + 21 点关键点 | 开箱即用的分类 | 需额外下载 `gesture_recognizer.task`；类别固定，难调整 |
| `HandLandmarker` | 21 点 3D 关键点 + 左右手 + 置信度 | 模型更小、结果透明、可自定义任意手势规则 | 需自己写手势判定 |

MVP 选 `HandLandmarker`，原因：

1. **可控性**：agent 可直接阅读并修改 `gestureClassifier.ts` 中的判定阈值，不需要重训模型。
2. **延迟与依赖**：少一个模型文件；本地资产仅 `hand_landmarker.task`（约 7.5 MB）+ WASM。
3. **扩展性**：掌宽滚转角、指尖方向、手掌法向都来自同一份 21 点数据，后续可扩展瞄准/力度。
4. **官方 API 稳定**：`FilesetResolver.forVisionTasks()` → `HandLandmarker.createFromOptions({ runningMode:'VIDEO', numHands:2 })` → `detectForVideo(video, monotonicTimestamp)`；支持 GPU/CPU delegate 切换。

注意点：

- 摄像头画面与模型文件不能通过 `file://` 直接打开，必须走本地 HTTP（Vite 已处理）。
- `detectForVideo` 的时间戳必须单调递增，代码中用 `Math.max(now, lastTimestamp + 1)` 保证。
- 官方建议直播场景用 `VIDEO` 模式 + `requestAnimationFrame`，只处理最新帧；本项目正是如此。
- `FilesetResolver` 的 WASM 路径可以是本地目录或 CDN。代码先探测本地模型（HEAD + content-type/size 校验，避免 Vite SPA fallback 误判），失败再回退 CDN；每套资产再依次尝试 GPU/CPU delegate。

## 二、渲染层：Three.js 作为底座

Three.js 0.187.0（MIT）当日为 npm 最新稳定版。选择理由：

- `WebGLRenderer` / `Points` / `ShaderMaterial` 足以实现程序化 splat；`InstancedMesh` 为后续批量敌人留了空间。
- `CanvasTexture` 让「涂色」变成一张可读回的纹理，覆盖率统计只需 `drawImage` 到 96×96 再逐像素判断。
- addons 中已有 `GaussianSplat`、`GaussianSplatPLYLoader`、`SPLATLoader` 等，未来可切到官方实现，而不需要换渲染底座。
- 社区与文档规模最大，agent 检索资料成本最低。

没有选择 Babylon.js / PlayCanvas：对本项目而言能力过剩，且 3DGS 生态适配不如 Three.js 直接。

## 三、高斯泼溅可行性

### 3.1 真实 3DGS 路径

`@mkkellogg/gaussian-splats-3d` 0.4.7（MIT，`three >=0.160.0`）：

- 提供 `DropInViewer`，可作为普通 Three.js 对象加入现有场景，也能注入外部 `renderer/camera` 并手动 `update()/render()`；
- 支持 `.ply / .splat / .ksplat`，`.ksplat` 加载最快；
-  octree 剔除 + WASM(SIMD) 排序 + 部分 GPU 加速排序，支持一/二阶球谐与 WebXR；
- **但 README 明确写明已停止活跃开发**，推荐转向 Spark。

部署约束：

- 默认 `sharedMemoryForWorkers: true` 需要 `SharedArrayBuffer`，要求 COOP/COEP 响应头；本项目设为 `false` 且 `gpuAcceleratedSort:false`，从而不要求 cross-origin isolation，也不会阻断 MediaPipe CDN 资源。
- 与 Three.js 透明物体混排困难；建议 3DGS 场景作为不透明背景。
- 快速旋转可能看到 CPU 排序伪影；移动端性能次优。
- splat 上限：球谐 0 阶约 1600 万，1 阶约 1100 万，2 阶约 800 万。

结论：**技术上可行，适合做可替换实验层，不适合作为 MVP 唯一路径。**

### 3.2 程序化 splat 代理路径（默认）

`SplatField.ts` 用 `THREE.Points` + 自定义 shader 实现：

```glsl
float core = exp(-d * d * 13.0);   // d = 点内到中心的距离
gl_FragColor = vec4(vColor, core * flicker * vAlpha);
```

每个点是一个带高斯核软边的 billboard，具备 splat 的视觉语法（软边、彩色、体积雾），但：

- 不需要训练数据或外部资产；
- 没有 3DGS 的视角相关重建能力，本质是「风格代理」；
- 可与涂色地面、喷射粒子共用一套视觉语言。

这正是「优先探索可行性，并保留可替换降级方案」的落点：先交付能跑的视觉语言，资产到位后无缝切真实 3DGS。

### 3.3 长期方案

Spark（World Labs 与社区维护）是当前更活跃的 3DGS 方案，建议作为后续迁移目标。Three.js 官方 addons 中的 `GaussianSplat` 系列也值得跟进。

## 四、工具链

- Vite 8.4.1：原生 ESM、快速 HMR；动态 `import('@mkkellogg/gaussian-splats-3d')` 自动分包，构建产物中 3DGS 独立约 247 KB。
- TypeScript 7.0.2 + `strict` + `noUnusedLocals`：对 agent 生成代码尤其重要。3DGS 包无类型声明，项目自带 `src/types/gaussian-splats-3d.d.ts`。
- 不引入物理引擎：MVP 只需要水平移动、抛物线弹丸、圆柱体推挤，自实现更轻且更易调参。

## 五、验证结果

- `npm run build`：通过（24 modules，无 TS 错误）。
- 无头 Edge + 虚拟摄像头 `?autostart=hand`：HUD 显示「手势追踪已就绪」，说明本地 WASM/模型加载链路可用。
- `npm run smoke`：模拟按住 J，`coverage: 1%`、`hits: 2`，说明输入 → 弹丸 → 涂色 → HUD 全链路可用。
