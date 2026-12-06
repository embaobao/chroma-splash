import { defineConfig } from 'vite';

/**
 * 注意：默认不开启 COOP/COEP。
 * 真实 3DGS 适配层使用 sharedMemoryForWorkers:false + gpuAcceleratedSort:false，
 * 因此不需要 cross-origin isolation，也不会拦截 MediaPipe 的 CDN 资源。
 * 若后续启用 Spark / GaussianSplats3D 的高性能排序，可在生产环境加上：
 *   'Cross-Origin-Opener-Policy': 'same-origin'
 *   'Cross-Origin-Embedder-Policy': 'require-corp'
 * 并确保所有外部资源支持 CORP/CORS。
 */
export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
