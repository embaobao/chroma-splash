# 参与贡献

谢谢你想把 Chroma Splash 做得更好。这个项目刻意坚持两条底线：**程序化基线可独立运行**、**任何增强都能优雅降级**。

## 开发环境

```bash
npm install
npm run fetch:model   # 可选：本地化 WASM + 模型；不执行则走 CDN
npm run dev
```

需要 Node.js ≥ 20.19、支持 WebGL2 的浏览器。手势模式需要 HTTPS 或 localhost。

## 提交前检查

```bash
npm run build    # tsc --noEmit + vite build
npm run smoke    # 需另开终端先 npm run dev
```

CI 会在 Node 20 / 22 上跑同样两步。冒烟脚本通过 CDP 驱动无头浏览器，用 `window.__chromaDebug.step(0.05)` 确定性推进游戏，因此不要在生产代码里依赖该钩子（`import.meta.env.DEV` 保护）。

## 提交约定

- 分支：`feat/<主题>`、`fix/<主题>`、`docs/<主题>`、`perf/<主题>`。
- 提交信息：`<type>: <简短中文描述>`，例如 `fix: 修正掌心朝镜头时转向饱和`。
- 一个提交只做一件事；涉及渲染与手势的改动拆开提交。

## 设计原则

1. **零外部资产也能玩**：任何第三方 GLB / 贴图必须加载失败后回退到现有程序化模型，不能让游戏打不开。
2. **授权可核实**：新增资产优先 CC0，逐条记录授权链接到 `docs/THIRD_PARTY_ASSETS.md`；排除 NC / ND / SA / 授权不明。
3. **输入可降级**：新增手势必须同时给出键盘等价操作，并在 `docs/GESTURE_MAP.md` 记录阈值。
4. **性能有数据**：性能优化请附前后实测数字，写入 `docs/PERFORMANCE.md`。
5. **配置集中**：手感数值放 `src/core/config.ts` 或 `src/game/Game.ts` 顶部，不散落在逻辑里。

## 常见问题定位

| 现象 | 先看哪里 |
| --- | --- |
| 手势模式起不来 | `HandGestureInput.start()` 的阶段化错误提示；`?delegate=CPU` 与 `?worker=0` 可强制回退路径 |
| 画面过曝 | `EffectComposer` 是否挂了 `OutputPass` |
| 涂色率不更新 | `InkCanvas` 脏矩形 `flush()` 是否被 `render()` 调用 |
| 帧时间抖动 | `__chromaDebug.perf` / `perfReset`，以及 `docs/PERFORMANCE.md` |
| 第三方模型加载失败 | `SplatArenaRenderer` 的降级工厂与浏览器控制台 |

## 行为准则

参与即表示你同意遵守 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)。安全问题不要公开 Issue，按 [SECURITY.md](SECURITY.md) 报告。
