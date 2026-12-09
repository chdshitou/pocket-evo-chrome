/**
 * Safari 构建：临时把 public/manifest.json 替换为 Safari 变体（弹窗形态），
 * 执行 vite build 后无论成败都还原 Chrome 原 manifest，保证 Chrome 构建不受影响。
 * 产物输出到 dist/，可直接交给 xcrun safari-web-extension-converter 转换。
 */
import { execSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';

const chromeManifestPath = new URL('../public/manifest.json', import.meta.url);
const safariManifestPath = new URL('../public/manifest.safari.json', import.meta.url);
const versionPath = new URL('../../pocket-evo-safari/VERSION', import.meta.url);
const safariVersion = (await readFile(versionPath, 'utf8')).trim();
if (!/^\d+\.\d+\.\d+$/.test(safariVersion)) throw new Error(`Safari VERSION 格式无效：${safariVersion}`);

const chromeManifest = await readFile(chromeManifestPath, 'utf8');
const safariManifest = await readFile(safariManifestPath, 'utf8');

const safariBuildManifest = JSON.parse(safariManifest);
safariBuildManifest.version = safariVersion;
const safariManifestText = `${JSON.stringify(safariBuildManifest, null, 2)}\n`;
await writeFile(chromeManifestPath, safariManifestText);
await writeFile(safariManifestPath, safariManifestText);
console.log('[build:safari] 已切换为 Safari manifest（action.default_popup 弹窗形态）');
try {
  execSync('vite build', { stdio: 'inherit', cwd: new URL('..', import.meta.url).pathname });
} finally {
  await writeFile(chromeManifestPath, chromeManifest);
  await writeFile(safariManifestPath, safariManifest);
  console.log('[build:safari] 已还原 Chrome manifest');
}
