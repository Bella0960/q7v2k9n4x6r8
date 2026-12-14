/**
 * 可复用「生产契约」本地预览入口
 *
 * 为什么不用 vite preview：
 *   构建产物里的 JS/CSS 带 ?mao_rev=<release>，Service Worker 要求响应带
 *   x-mao-release 且与请求值一致，否则 fail-closed 返回 409（sw.js 版本边界）。
 *   生产由 worker.js 注入该头；vite preview / 普通静态服务器不注入，所以会 409。
 *
 * 本脚本复用 tests/helpers/pwa-built-server.mjs 的契约模拟：
 *   - stamped 资源命中时回 X-Mao-Release 与 immutable 缓存头
 *   - 版本不匹配回 409（与生产同语义）
 *   - /account/index.html、/account/bootstrap.html 回 no-cache, must-revalidate
 *
 * 用法：
 *   npm run preview:contract            # 服务 dist，端口 4175
 *   npm run preview:contract -- dist 4180
 *   node scripts/preview-contract.mjs --root dist --port 4175
 */
import path from 'node:path';
import fs from 'node:fs';
import { startPwaBuiltServer } from '../tests/helpers/pwa-built-server.mjs';

const argv = process.argv.slice(2);
function arg(name, fallback) {
  const i = argv.indexOf('--' + name);
  if (i >= 0 && argv[i + 1]) return argv[i + 1];
  return fallback;
}
const positional = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--')));
const root = arg('root', positional[0] || 'dist');
const port = Number(arg('port', process.env.PORT || 4175));

if (!fs.existsSync(path.join(root, 'pwa-release.json'))) {
  console.error(`[preview-contract] ${root} 缺少 pwa-release.json：请先完成一次正式构建（清空 dist 后 vite build）。`);
  process.exit(1);
}

const server = await startPwaBuiltServer({ root, port });
console.log(`[preview-contract] root=${path.resolve(root)}`);
console.log(`[preview-contract] release=${server.release}`);
console.log(`[preview-contract] ${server.origin}/settings/settings.html`);
console.log('[preview-contract] 这是本地契约模拟，不模拟登录、不授权私有 API；验收后 Ctrl+C 结束');

const stop = async () => { try { await server.close(); } catch (e) {} process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);