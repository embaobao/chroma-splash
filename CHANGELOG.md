# 变更记录

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/) 约定，版本号遵循 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [未发布]

### 计划中
- 手势 S0/P0 修复：掌宽滚转角分支割线（`wrapHalf`）、捏合触发与单手边走边喷、去抖/滞回/冷却、推理卡死兜底。
- 美术 C1–C8：卡通街机材质底座、描边、弹簧动画、深色地面、Neutral 色调映射、Standard 可访问性档位。
- 可选 CC0 第三方 GLB 模型层（加载失败时回退程序化基线）。

## [0.1.0] - 2026-12-05

首个可公开游玩的完整版本。

### 新增
- 双输入源：`MediaPipe HandLandmarker` 手势输入与完整键盘输入，失败时自动降级并提示根因。
- 双对局模式：涂色冲刺（Turf Rush）与靶场挑战（Target Drill），含 3-2-1 倒计时、教程、评级结算。
- 成长系统：本地 XP / 等级 / 最佳成绩存档，设置持久化。
- 程序化美术：墨滴特工角色、竞技场、观众席、广告牌、动态灯光、Bloom 与 WebAudio 音效，零外部美术资产。
- 渲染降级链：可选真实 3DGS（`DropInViewer`）→ 程序化 splat 代理层；摄像头/模型失败 → 键盘；WebGL2 不可用 → 错误页。
- 五档自适应画质，按帧时间自动降档并提供升档冷却。
- 开发期性能探针与 `__chromaDebug` 确定性推进钩子，供无头浏览器端到端冒烟测试使用。
- 完整文档：玩法设计、技术选型、手势映射、性能剖析、手势 UX 调研、美术升级清单、第三方资产清单。

### 性能
- 手势推理由 `video.currentTime` 轮询改为 `requestVideoFrameCallback` + 自适应节流（8.3–60 Hz）：推理次数 241 → 80，帧均值 26.78 ms → 17.31 ms，>33 ms 帧数 73 → 2。
- 推理超预算时升级到 Worker，避免与渲染抢占主线程。
- 涂色纹理改为脏矩形 + `texSubImage2D` 局部上传：`paint + render` 4.27 ms → 0.31 ms。
- 大量场景对象改 `InstancedMesh`；HUD 加变更检测，避免每帧无意义 DOM 写入。

### 修复
- Vite 8 会把 MediaPipe 内部的动态 `import()` 改写并追加 `?import`，导致 `/public` 下的 WASM loader 被当作源码模块加载。Worker 内以原生 `import()` 垫片接管，本地 WASM 正常加载，保留 CDN 回退。
- `EffectComposer` 链路补齐 `OutputPass`，解决画面过曝发白。
- 边沿动作（跳跃 / 换色）改为锁存消费，消除 Worker 异步下丢边沿或连跳。
- 摄像头权限请求 12 秒超时，区分「摄像头阶段」与「模型阶段」失败原因。
- 移除屏幕颗粒 DOM 层与对应 `mix-blend-mode` 合成开销。

[未发布]: https://github.com/embaobao/chroma-splash/compare/main...HEAD
[0.1.0]: https://github.com/embaobao/chroma-splash/releases/tag/v0.1.0
