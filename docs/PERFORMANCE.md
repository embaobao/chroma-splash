# Chroma Splash 性能说明

本文记录手势模式卡顿问题的剖析结论、已实施的优化、测量方法与剩余风险。
所有数字都来自实测（见「测量方法」），不是估算。

---

## 1. 结论速览

用户报告的「手势模式明显卡顿」有**两个独立主因**，都不在渲染而在主线程：

| 主因 | 实测证据 | 修复后 |
| --- | --- | --- |
| **手势推理按 60Hz 跑，而不是摄像头帧率** | 4 秒内推理 241 次（= 每个 rAF 一次），单次 8.8ms，占主线程帧时间 **90%** | 推理次数降到 80 次/4s（20Hz），主线程帧时间 9.87ms → 4.43ms |
| **1024² 涂色纹理整张重传** | 单次上传 **4.1ms**（`render` 0.38ms → `paint+render` 4.27ms） | 脏矩形局部上传，`paint+render` 4.27ms → **0.31ms**（-93%） |

渲染侧另有 draw call 偏高（154 → 68）等问题，一并处理。
**主理人初判的第 3 点（`getImageData` 触发 GPU 读回阻塞）经实测证伪**，见 §2.3。

在 4× CPU 节流（模拟中低端机器）下，修复前后的帧节奏：

```
基线    : avg 26.78ms  p95 49.8ms  73/150 帧 > 33ms
优化后  : avg 17.31ms  p95 16.8ms   2/232 帧 > 33ms
```

---

## 2. 瓶颈清单（实测）

### 2.1 手势推理与渲染抢占主线程 —— 主因

`HandGestureInput.poll()` 原先用 `video.currentTime !== lastVideoTime` 判断「是否有新摄像头帧」。
**对 MediaStream 视频，`currentTime` 是连续推进的媒体时钟，几乎每个 rAF 都不同**，
所以该判断等价于「每帧都推理」：实测 4 秒 241 次推理 = 60Hz，而摄像头本身只有 20~30fps。
一半以上的推理是纯浪费，且每次都同步占用主线程。

| delegate | 单次推理 | 主线程帧时间 | 其中输入 | 帧节奏 |
| --- | --- | --- | --- | --- |
| GPU（RTX 4080） | 8.8ms | 9.87ms | 8.87ms | 60fps 勉强维持 |
| CPU | 24.6ms | 26.02ms | 24.75ms | **avg 29.3ms，89/137 帧 > 33ms** |

### 2.2 涂色纹理整张上传 —— 渲染侧最大单项

`InkCanvas.paint()` 每次都置 `texture.needsUpdate = true`，触发 1024×1024 RGBA（4MB）整张上传。
分解实测（同一台机器）：

| 操作 | 耗时 |
| --- | --- |
| 只渲染一帧 | 0.38ms |
| 只 `paint()`（2D 绘制） | 0.011ms |
| `paint()` + `getImageData` 强制 flush | 0.094ms |
| **`paint()` + 渲染（触发上传）** | **4.27ms** |
| 只置 `needsUpdate` + 渲染（纯上传） | 4.15ms |
| 关闭 mipmap 后纯上传 | 4.14ms |
| 512² 纹理上传 | 1.09ms |
| **128² 局部 `texSubImage2D`** | **0.02~0.06ms** |

结论：瓶颈**就是像素传输本身**，与 mipmap、2D 绘制都无关；局部更新便宜两个数量级。
在 4× CPU 节流下该项放大到 19.7ms/次。

### 2.3 像素读回 —— 证伪

`InkCanvas` 的 2D canvas 用 `willReadFrequently: true` 创建，是 **CPU 后端**，
`getImageData` 是内存拷贝，**不会**触发 GPU 读回阻塞。实测 `isPaintedWith` 单次 **0.002ms**，
每帧调用一次，4 秒累计 < 0.5ms，占比 < 0.2%。这不是瓶颈。
仍然做了低成本改进（50ms 探测缓存 + 颜色解析缓存），但它不是卡顿原因。

### 2.4 draw call 偏高 —— 确认

基线 154~159 个 draw call / 14.4k 三角形：

- 72 个独立观众席 Mesh（4 面 × 2 排 × 9 座）
- 32 个敌人部件（8 敌人 × 4 部件）
- 12 个障碍物盖 + 底座环、8 个装饰环、4 面墙、4 条灯带、4 块广告牌

### 2.5 Bloom + 4 盏动态点光源 + `MeshStandardMaterial` —— 弱机风险

在独显上不是问题（`render` 0.38~0.8ms），但在软件渲染/核显上是主要 GPU 负载。
已改为**自适应降级**（§3.5），不做静态削减，保证高端机画质不变。

### 2.6 环境 splat overdraw —— 部分确认

1500 个点、`gl_PointSize` 上限 64、全部 `depthWrite: false` 的透明点精灵，overdraw 确实不低。
已把上限降到 48，并让环境 splat 数量随画质档位裁剪。

### 2.7 新发现的两个主线程浪费

- **HUD 每帧无条件写 DOM**：`setGesture` / `setResources` / `setCrosshair` 每帧都写
  `textContent` 与 `style.width`，即使值没变也会触发样式重算与布局。
- **每帧临时数组**：`EnemyManager.meshList` 是 getter，每次调用都 `map()` 新建数组，
  而它在弹丸循环里**每颗弹丸调用一次**。

---

## 3. 已实施的优化

### 3.1 手势推理解耦与节流 —— `src/input/HandGestureInput.ts` + `handLandmarker.worker.ts`

1. **新帧判定改用 `requestVideoFrameCallback`**
   精确判断「摄像头是否真的来了新帧」，不再被连续推进的 `currentTime` 骗。
   不支持该 API 的浏览器退化为 `currentTime` 比较 + 最小间隔兜底。

2. **自适应推理间隔**
   按实测单次推理耗时的滑动均值反推最小间隔：
   `minInterval = clamp(ema / 0.3, 16ms, 120ms)`。
   推理 9ms → 30ms 间隔（33Hz）；推理 30ms → 100ms（10Hz）。慢机自动降频而不是每帧卡。

3. **推理搬进 Worker（自适应升级，不是默认）**
   Worker 里跑 `HandLandmarker`，主线程只做 `createImageBitmap(video)` 调度与结果映射。
   **为什么不是默认**：实测 Worker 方案会让开局头 2 秒出现数次 400~600ms 的卡顿
   （`createImageBitmap(video)` 首次建立 GPU 读回通道 + Worker 侧着色器编译），
   而独显上主线程推理 9ms 完全在帧预算内。
   因此策略是：**先用主线程推理；连续 30 次采样均值 > 10ms 时异步升级到 Worker**。
   升级后主线程帧时间从 26.0ms 降到 1.07ms（CPU delegate 场景）。

4. **预热**：启动阶段用真实视频帧跑一次推理，把着色器编译挡在「加载模型」期间
   （实测首次推理可达 2.2s，预热后最大单次推理降到 33ms）。

5. **上升沿锁存**：`jump` / `switchColor` 在两次 `poll()` 之间连续到达时不丢边沿。

6. **回退链完整保留**：Worker 不可用 → 主线程推理 → 模型加载失败 → 键盘模式。

### 3.2 涂色纹理上传节流 + 局部更新 —— `src/render/InkCanvas.ts`

- `paint()` 不再直接置 `needsUpdate`，只做 2D 绘制并扩大脏矩形。
- 每帧 `flush()`（由渲染器在 `render()` 前调用）合并本帧所有涂色，**每帧最多上传一次**；
  并支持按画质档位设置最小上传间隔。
- 脏矩形面积 ≤ 40% 时走 `gl.texSubImage2D` 局部更新（手工翻转行序以匹配 `flipY`），
  否则整张上传。首次上传（GPU 纹理尚未建立）或任何异常时自动回退整张上传。
- 缓存颜色解析与渐变字符串，消除每次 `paint()` 的 `parseInt` / 字符串拼接。

### 3.3 像素读回节流 —— `src/render/InkCanvas.ts`

`isPaintedWith` 加 50ms 探测缓存（键 = 颜色 + 位置），读回次数从每帧一次降到 20Hz。
结果只驱动持续回墨速率（0.46/s），50ms 延迟对玩法无感知。
`coverage()` 保持每 0.5 秒一次（由 `Game` 控制）。

### 3.4 draw call 削减 —— `src/render/MeshArenaRenderer.ts`、`src/game/Enemies.ts`

| 对象 | 之前 | 之后 |
| --- | --- | --- |
| 观众席（72） | 72 Mesh | 1 `InstancedMesh`（保留自转动画） |
| 墙体（4） | 4 Mesh | 1 `InstancedMesh` |
| 灯带（4） | 4 Mesh | 1 `InstancedMesh` + 实例色 |
| 障碍物盖（6） | 6 Mesh | 1 `InstancedMesh` + 实例色 |
| 障碍物底座环（6） | 6 Mesh | 1 `InstancedMesh` + 实例色 |
| 装饰环（8） | 8 Mesh | 1 `InstancedMesh` + 实例色 |
| 敌人（8 × 4 部件） | 32 Mesh | 4 `InstancedMesh` |

**合计：154~159 → 54~68 draw call（-56%）**，几何体对象 140 → 53。
`EnemyManager` 不再暴露渲染对象，改为稳定的 `targets` 数组（`{position, visible}`），
顺带消除了每帧临时数组分配。

### 3.5 渲染开销自适应降级 —— `src/render/AdaptiveQuality.ts`

5 档画质（`ultra / high / medium / low / minimal`），每档控制：
像素比上限、Bloom、环境 splat 数量、动态点光源数量、纹理上传间隔。

- 帧间隔滑动均值 > 21ms（< 48fps）持续 1.2s → 降一档，降档后冷却 2s。
- 均值 < 11ms 持续 8s → 升一档；**升档后 6s 内又降档则锁定不再回升**，避免来回抖动。
- > 250ms 的帧视为标签页挂起，不参与统计。
- 关掉 Bloom 时**整条 EffectComposer 链一起旁路**（省掉额外全屏 pass 与渲染目标），
  色调映射与 sRGB 转换由 renderer 直接完成，画面一致。
- **只调渲染开销，不改任何玩法参数**，也不影响 3DGS → 程序化 splat 的降级链。

### 3.6 其它

- `SplatField`：`gl_PointSize` 上限 64 → 48；没有活跃粒子时不再重传 5 个顶点属性缓冲区；
  像素比变化时同步 `uPixelRatio`。
- `HUD`：`setGesture` / `setResources` / `setCrosshair` 加变更检测，值没变不碰 DOM。
- `Game`：特殊技三向喷射复用向量，消除每帧 `clone()`。

---

## 4. 优化前后对比

环境：Windows 11 + NVIDIA RTX 4080 SUPER，Chrome `headless=new`，ANGLE/D3D11，
1280×800；手势模式用 Chrome 假摄像头（`--use-fake-device-for-media-stream`）。
`4×` 表示 CDP `Emulation.setCPUThrottlingRate` 4 倍节流，用来模拟中低端机器。

### 4.1 帧节奏（rAF 真实间隔，4 秒窗口）

| 场景 | 基线 avg / p95 / >33ms 帧 | 优化后 avg / p95 / >33ms 帧 |
| --- | --- | --- |
| 键盘模式 | 17.62 / 16.8 / 2 | **17.39 / 16.8 / 2** |
| 手势 GPU | 17.39 / 16.8 / 2 | **17.16 / 16.8 / 2** |
| 手势 GPU + 4× 节流 | 26.78 / 49.8 / **73** | **17.31 / 16.8 / 2** |
| 手势 CPU delegate | 29.32 / 33.5 / **89** | **20.21 / 33.4 / 26** |
| 手势 CPU + 4× 节流 | 138.5 / 150 / 29 | **55.86 / 133.3 / 33** |

### 4.2 主线程帧时间拆分（毫秒，perf 探针 4 秒窗口）

| 场景 | 基线 帧 / 输入 / 渲染 | 优化后 帧 / 输入 / 渲染 |
| --- | --- | --- |
| 键盘模式 | 2.20 / 0.01 / 1.92 | **0.99 / 0.01 / 0.80** |
| 手势 GPU | 9.87 / 8.87 / 0.84 | **4.43 / 3.53 / 0.76** |
| 手势 GPU + 4× 节流 | 14.28 / 8.76 / 4.78 | **6.55 / 3.13 / 2.97** |
| 手势 CPU delegate | 26.02 / 24.75 / 1.08 | **1.07 / 0.05 / 0.87**（已升级 Worker） |
| 手势 CPU + 4× 节流 | 138.3 / 127.5 / 9.55 | **17.42 / 6.17 / 10.57** |

### 4.3 关键单项

| 指标 | 基线 | 优化后 |
| --- | --- | --- |
| 推理次数（4 秒，手势 GPU） | 241（60Hz） | **80（20Hz）** |
| draw call | 154~159 | **54~68** |
| 几何体对象数 | 140 | **53** |
| `paint()` + 渲染 | 4.27ms | **0.31ms** |
| `paint()` + 渲染（4× 节流） | 19.66ms | **4.07ms** |
| 纯渲染一帧 | 0.73ms | **0.39ms** |
| `isPaintedWith` 读回次数（4 秒） | 241 | **69** |

### 4.4 正确性验证

- 局部纹理上传的位置与朝向：用 4 个已知世界坐标的色块做投影 + `gl.readPixels` 回读，
  优化前后像素值一致（仅随机墨滴边缘有差异），空白对照点未被污染。
- `npm run build`：通过（39 modules）。
- `npm run smoke`：通过（`phase: playing`、涂色率 > 0）。
- 手势 → 键盘降级：无摄像头环境下实测 `inputMode: KEYBOARD`，
  提示「摄像头不可用，已切换到键盘模式」，无致命错误。
- 3DGS → 程序化 splat 降级：`createArenaRenderer` 未改动，默认 `use3dgs: false`。

---

## 5. 测量方法

`.edge-perf/`（已被 `.gitignore` 忽略的本地工具）里的脚本：

| 脚本 | 用途 |
| --- | --- |
| `measure.mjs` | 一站式测量：rAF 帧节奏、perf 探针分段耗时、draw call、单项微基准 |
| `pacing-experiment.mjs` | 只测真实 rAF 帧节奏，并列出所有 > 20ms 的慢帧时间点 |
| `pixel-check.mjs` | 局部纹理上传的位置/朝向校验 |
| `upload-experiment.mjs` | 纹理上传成本分解（整张 / mipmap / 局部 / 不同尺寸） |
| `swap.mjs` | 在基线源码与优化后源码之间切换，用于同口径前后对比 |

用法（需先 `npm run dev`）：

```bash
node .edge-perf/measure.mjs hand 9455 4          # 手势模式，4× CPU 节流
node .edge-perf/measure.mjs hand 9456 1 CPU      # 强制 CPU delegate
node .edge-perf/pacing-experiment.mjs 9541 ""    # 真实帧节奏 + 慢帧时间线
node .edge-perf/swap.mjs baseline                # 切到基线源码再测一遍
```

运行时探针（DEV-only，不影响生产构建）：

- `src/core/Perf.ts`：固定容量环形缓冲，记录每帧的输入 / 逻辑 / 渲染耗时、
  推理耗时、纹理上传与读回次数。热路径只写 `Float32Array`，零分配。
- `window.__chromaDebug.perf()` / `perfReset()` / `renderer()` / `quality()`。
  原有的 `step(dt)` 与 `snapshot()` 行为保持不变。

---

## 6. 可调参数位置

| 参数 | 位置 | 说明 |
| --- | --- | --- |
| `INFERENCE_BUDGET_RATIO` | `src/input/HandGestureInput.ts` | 推理时间预算占比（默认 0.3），决定推理频率 |
| `MIN_INTERVAL_FLOOR` / `MIN_INTERVAL_CEIL` | 同上 | 推理最小间隔的下限 / 上限（16ms / 120ms） |
| `WORKER_SWITCH_MS` / `WORKER_SWITCH_SAMPLES` | 同上 | 升级到 Worker 的阈值（10ms / 30 次采样） |
| `WORKER_INIT_TIMEOUT` | 同上 | Worker 初始化超时（25s），超时回退主线程 |
| `PARTIAL_AREA_LIMIT` | `src/render/InkCanvas.ts` | 脏矩形超过该面积比例就整张上传（0.4） |
| `PROBE_INTERVAL` | 同上 | 回墨探测缓存间隔（50ms） |
| `TEXTURE_SIZE` | 同上 | 涂色纹理边长（1024） |
| `QUALITY_LEVELS` | `src/render/AdaptiveQuality.ts` | 5 档画质的像素比 / Bloom / splat 数 / 光源数 / 上传间隔 |
| `SLOW_FRAME_MS` / `DEGRADE_AFTER_MS` / `COOLDOWN_MS` | 同上 | 降档判定阈值与冷却 |
| `UPGRADE_AFTER_MS` / `UPGRADE_LOCK_WINDOW_MS` | 同上 | 升档判定与防抖锁定 |
| `QUALITY_START` / `QUALITY_FLOOR` | `src/render/MeshArenaRenderer.ts` | 菜单「画质」到档位的映射 |
| `PLAYER.fireInterval` | `src/core/config.ts` | 喷射间隔（85ms），决定涂色频率 |

调试用 URL 参数：`?delegate=CPU`、`?worker=1`（强制 Worker）、`?worker=0`（禁用 Worker）、
`?quality=low|high`、`?autostart=hand|keyboard`。

---

## 7. 剩余风险与未解决问题

1. **`createImageBitmap(video)` 的启动开销**
   Worker 路径在开局头 2 秒仍会出现数次 400~600ms 卡顿。已用「先主线程、超预算再升级」
   规避，但一旦升级（慢机），这次卡顿仍然会发生一次。彻底解法是把 `MediaStreamTrack`
   转移给 Worker 并用 `MediaStreamTrackProcessor` 取帧（主线程零参与），但该 API 目前
   只有 Chromium 支持，需要再做一层能力检测与回退，本轮未实施。

2. **自适应升级阈值偏敏感**
   `WORKER_SWITCH_MS = 10ms` 在独显上（实测 8.8~9.7ms）余量不大，个别机器可能误升级。
   误升级的代价是开局一次卡顿，之后帧率更好，不会更差。

3. **极端组合仍然很慢**
   CPU delegate + 4× CPU 节流下 avg 仍有 55.9ms（基线 138.5ms）。这类机器建议用键盘模式；
   目前没有「手势模式启动前先做一次性能探测并主动建议键盘模式」的引导。

4. **画质降档不可见**
   自适应降档只体现在画面上，HUD 没有提示，玩家可能不知道画质被降了。

5. **降档会触发一次着色器重编译**
   减少动态点光源数量会改变材质程序，导致一次卡顿。已用 2s 冷却避免把它误判成持续低帧，
   但卡顿本身无法消除。

6. **局部纹理更新依赖 three.js 内部属性**
   用到 `renderer.properties.get(texture).__webglTexture` 与 `renderer.state`。
   升级 three 大版本时需重新确认；任何异常都会自动回退到整张上传，不会崩。

7. **未在真实摄像头 + 真实人手场景验证**
   所有手势测量都用 Chrome 假摄像头（无手部画面），因此只验证了推理管线的**性能**，
   没有验证真实手势的识别率与延迟。`applyResult` 的锁存逻辑在真实手势下应再确认一次。

8. **未做移动端/ Safari / Firefox 验证**
   `requestVideoFrameCallback`（Safari 15.4+）、module worker + MediaPipe `useModule` wasm 变体
   在非 Chromium 浏览器上的行为未实测。回退链（主线程推理 → 键盘）理论上能兜底。
