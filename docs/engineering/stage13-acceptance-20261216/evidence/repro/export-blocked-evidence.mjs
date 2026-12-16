import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';

const REPO = 'D:/MAOMAO/worktrees/mao-cumulative-20261216';
const BUILD16 = 'D:/MAOMAO/worktrees/mao-build-16';
const OUT = REPO + '/docs/engineering/stage13-acceptance-20261216/blocked-patches';
mkdirSync(OUT, { recursive: true });
const BASE = '6bcb48874743a92e657dfe4902d0b6e2941d66e1';

function git(args, cwd = REPO) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['pipe','pipe','pipe'] });
}
function safeName(s) { return s.replace(/[^a-zA-Z0-9_.-]+/g, '-'); }

const groups = [
  { id:'01-keyboard-wallpaper', tip:'c3efb7f39dc88841ad93f557f93ab8a8a0599dda', commits:['35066379f','bee6e9a6a','c3efb7f39'],
    title:'键盘弹出时视口/壁纸几何与输入条遮挡',
    missing:'MI PAD 4 真机在最新累计构建上仍复现软键盘弹出后输入条不可见/被裁剪；旧补丁只覆盖当时视口与壁纸实现，不能直接替代当前聊天布局和 #655-#657 修复。' },
  { id:'02-desktop-image-resources', tip:'4e97867c76e4e8abd693ef9e9e373cb4f0919cb4', commits:['cf83a3de5','d41573e11','4e97867c7'],
    title:'桌面图片解码、Bitmap/对象 URL 释放与降级',
    missing:'需要与当前壁纸墓碑、存储降频、bitmap 释放和 Stage12 壁纸修复逐文件合并；直接摘取可能回退已有数据保护或压缩质量逻辑。' },
  { id:'03-group-admission-queue', tip:'7848c70bedea40704d8f7d4d48cc226406fad627', commits:['ca30fc3c1','48b899c79','73c29df03','04d67bd98','7848c70be'],
    title:'群聊异步准入、迟到响应与排队 token 失效',
    missing:'当前分支已有发送锁、单聊准入、群发言者隔离和迟到响应测试；旧补丁的队列/token 方案需按当前调度器重新适配，不能整分支覆盖。' },
  { id:'04-group-round-cap', tip:'8046b064990b8147163630068ac285cc9f43b164', commits:['c11e1b23e','cf7ac98fa','8046b0649'],
    title:'群自动续聊轮次硬上限与容量放大',
    missing:'需要对齐当前手动继续、群发言者策略和自动续聊入口；旧硬上限测试需迁移到当前模块与断言。' },
  { id:'05-request-metrics-monitor', tip:'3081d03a0004b4cbd4ecba6b27b87ca7b81cea40', commits:['a49925a29','9aa335074','17504ba90','3081d03a0'],
    title:'请求指标、账号切换失效与 API monitor 差异',
    missing:'mao-build-16 仍有未提交 phone_api_monitor/Chrome61/PWA 相关修改；移植前必须先逐文件裁定本地改动，不能覆盖未提交工作。' }
];

const manifest = [];
for (const g of groups) {
  const dir = OUT + '/' + g.id;
  mkdirSync(dir, { recursive: true });
  const nameStatus = git(['diff','--name-status',BASE,g.tip]);
  const stat = git(['diff','--stat',BASE,g.tip]);
  const patch = git(['diff','--binary','--full-index','--no-renames',BASE+'...'+g.tip]);
  writeFileSync(dir + '/branch-diff.patch', patch, 'utf8');
  writeFileSync(dir + '/branch-stat.txt', stat, 'utf8');
  writeFileSync(dir + '/changed-files.txt', nameStatus, 'utf8');
  const commits = [];
  for (const sha of g.commits) {
    const full = git(['rev-parse',sha]).trim();
    const showStat = git(['show','--stat','--oneline','--decorate=no',full]);
    const formatPatch = git(['format-patch','-1','--stdout',full]);
    writeFileSync(dir + '/' + safeName(full.slice(0,10)) + '.patch', formatPatch, 'utf8');
    writeFileSync(dir + '/' + safeName(full.slice(0,10)) + '.show.txt', showStat, 'utf8');
    commits.push({ sha:full, subject:git(['log','-1','--format=%s',full]).trim(), stat:showStat });
  }
  const testFiles = nameStatus.split(/\r?\n/).filter(Boolean).map(line=>line.split('\t').pop()).filter(p=>p.startsWith('tests/') || /test|spec/i.test(p));
  manifest.push({ ...g, base:BASE, tip:g.tip, dir, changedFiles:nameStatus.trim().split(/\r?\n/).filter(Boolean), testFiles, commits, patchBytes:Buffer.byteLength(patch) });
}

// Preserve the uncommitted mao-build-16 monitor work as a read-only patch reference.
try {
  const status = git(['status','--short','--','shared/js/phone/phone_api_monitor.js','shared/js/phone/phone_api.js'], BUILD16);
  const diff = git(['diff','--binary','--full-index','--','shared/js/phone/phone_api_monitor.js','shared/js/phone/phone_api.js'], BUILD16);
  writeFileSync(OUT + '/05-request-metrics-monitor/mao-build-16-uncommitted-status.txt', status, 'utf8');
  writeFileSync(OUT + '/05-request-metrics-monitor/mao-build-16-uncommitted.patch', diff, 'utf8');
  manifest[4].build16Uncommitted = { status:status.trim(), patchBytes:Buffer.byteLength(diff) };
} catch (e) {
  manifest[4].build16Uncommitted = { error:e.message };
}

writeFileSync(OUT + '/manifest.json', JSON.stringify({ generatedAt:new Date().toISOString(), groups:manifest }, null, 2), 'utf8');
for (const g of manifest) {
  console.log('\n###', g.id, g.tip.slice(0,10), 'patchBytes='+g.patchBytes);
  console.log(g.changedFiles.join('\n'));
  if (g.build16Uncommitted) console.log('build16', JSON.stringify(g.build16Uncommitted));
}
