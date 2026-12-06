# 可选真实 3DGS 场景资产

默认游戏**不需要**此目录下的任何文件，程序化 splat 代理层开箱即用。

要切换到真实 3D Gaussian Splatting：

1. 把训练好的场景文件放到本目录，命名为 `arena.ksplat`（也支持 `.ply` / `.splat`，此时改一下 `SplatArenaRenderer.ts` 里的默认路径）。
2. 用 `npm run dev` 启动后访问 `http://127.0.0.1:5173/?renderer=3dgs`，或在开始页点击渲染层切换按钮后再进入游戏。
3. 资产不存在或加载失败时会自动降级为程序化代理层，HUD 会提示。

`.ksplat` 推荐用 GaussianSplats3D 的转换工具从 `.ply` 生成，加载最快：

```bash
node node_modules/@mkkellogg/gaussian-splats-3d/util/create-ksplat.js input.ply arena.ksplat 1 5
```

注意：

- 该包采用 `sharedMemoryForWorkers:false` + `gpuAcceleratedSort:false` 集成，因此**不需要** COOP/COEP 响应头；代价是排序性能较低。
- 3DGS 场景与透明物体混排有限制，建议使用不透明背景。
- 大文件未加入版本控制（`.gitignore` 已排除 `*.ksplat / *.ply / *.splat`）。
- 若长期维护，建议评估 Spark（当前更活跃）替代 GaussianSplats3D。
