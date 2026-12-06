import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const wasmSource = path.join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
const wasmTarget = path.join(root, 'public', 'wasm');
const modelDir = path.join(root, 'public', 'models');
const modelTarget = path.join(modelDir, 'hand_landmarker.task');
const modelUrl =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

await fs.mkdir(wasmTarget, { recursive: true });
await fs.mkdir(modelDir, { recursive: true });

const files = await fs.readdir(wasmSource);
for (const file of files) {
  await fs.copyFile(path.join(wasmSource, file), path.join(wasmTarget, file));
}
console.log(`已复制 ${files.length} 个 WASM 文件到 public/wasm`);

try {
  const current = await fs.stat(modelTarget);
  if (current.size > 100_000) {
    console.log('模型文件已存在，跳过下载。');
    process.exit(0);
  }
} catch {
  // 文件不存在，继续下载
}

const response = await fetch(modelUrl);
if (!response.ok) throw new Error(`模型下载失败：HTTP ${response.status}`);
const buffer = Buffer.from(await response.arrayBuffer());
await fs.writeFile(modelTarget, buffer);
console.log(`已下载 hand_landmarker.task（${(buffer.length / 1024 / 1024).toFixed(2)} MB）`);
