/**
 * 无头浏览器冒烟测试：启动游戏 → 模拟按住 J 喷射 → 读取 HUD 的涂色率。
 * 仅用于本地/CI 验证，不影响游戏运行时。
 *
 * 用法：先 npm run dev，再 npm run smoke
 * 可用 CHROME_PATH 指定浏览器可执行文件。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

let executable;
for (const candidate of candidates) {
  try {
    await fs.access(candidate);
    executable = candidate;
    break;
  } catch {
    // 尝试下一个
  }
}
if (!executable) throw new Error('未找到 Chrome/Edge，请设置 CHROME_PATH');

const port = 9333;
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'chroma-smoke-'));
const url = process.env.SMOKE_URL ?? 'http://127.0.0.1:5173/?autostart=keyboard';

const browser = spawn(
  executable,
  [
    '--headless=new',
    '--disable-gpu',
    '--enable-unsafe-swiftshader',
    '--no-sandbox',
    '--hide-scrollbars',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    '--window-size=1280,800',
    url,
  ],
  { stdio: 'ignore' },
);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await response.json();
      const pages = targets.filter(
        (target) => target.type === 'page' && target.url.includes('127.0.0.1'),
      );
      const page = pages.at(-1);
      if (page?.webSocketDebuggerUrl) return page;
    } catch {
      // 浏览器尚未就绪
    }
    await sleep(500);
  }
  throw new Error('浏览器调试端口未就绪');
}

try {
  const page = await waitForPage();
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let messageId = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.method === 'Runtime.exceptionThrown') {
      console.log('页面异常：', message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      console.log('页面错误：', message.params.args.map((arg) => arg.value ?? arg.description).join(' '));
    }
    if (message.id && pending.has(message.id)) {
      pending.get(message.id)(message);
      pending.delete(message.id);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve) => {
      const id = ++messageId;
      pending.set(id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });

  await send('Runtime.enable');
  await sleep(1500);

  const readHud = async () => {
    const result = await send('Runtime.evaluate', {
      expression: `JSON.stringify({
        coverage: document.getElementById('stat-coverage')?.textContent,
        hits: document.getElementById('stat-score')?.textContent,
        gesture: document.getElementById('gesture-name')?.textContent,
        ink: document.getElementById('ink-value')?.textContent,
        debug: window.__chromaDebug?.snapshot?.() ?? null,
        hudVisible: !!document.getElementById('hud') && !document.getElementById('hud').classList.contains('hidden')
      })`,
      returnByValue: true,
    });
    return JSON.parse(result.result.result.value);
  };

  const dispatchKey = (type) =>
    send('Runtime.evaluate', {
      expression: `window.dispatchEvent(new KeyboardEvent('${type}', { key: 'j', code: 'KeyJ', bubbles: true })); 'ok'`,
      returnByValue: true,
    });

  // 无头环境的 rAF 会被节流，用 dev 调试钩子按固定步长确定性推进游戏。
  const step = async (count) => {
    for (let i = 0; i < count; i++) {
      await send('Runtime.evaluate', { expression: 'window.__chromaDebug?.step(0.05)', returnByValue: true });
      if (i % 10 === 0) await sleep(5);
    }
  };

  await step(70); // 3.5 秒：走完开局倒计时
  await dispatchKey('keydown');
  await step(80); // 4 秒：持续喷射
  await dispatchKey('keyup');
  await step(12); // 等待弹丸落地与覆盖率刷新
  const data = await readHud();

  console.log('冒烟测试结果：', data);
  if (!data.hudVisible) throw new Error('HUD 未显示');
  if (!data.debug || data.debug.phase !== 'playing') throw new Error('游戏未进入对局阶段');
  if (data.coverage === undefined || parseFloat(data.coverage) <= 0) {
    throw new Error('喷射后涂色率仍为 0，玩法链路可能异常');
  }
  console.log('通过：游戏启动、喷射输入、涂色统计均正常。');
  socket.close();
} finally {
  browser.kill();
  await fs.rm(profile, { recursive: true, force: true }).catch(() => {});
}
