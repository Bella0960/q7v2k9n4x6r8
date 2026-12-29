// One local preview and one Chromium instance. Each case owns its context.
// No other QA gate runs concurrently with this matrix.
import { availableParallelism, totalmem } from 'node:os';
import { readFileSync } from 'node:fs';

export function capacity(cpus, memory, free) {
  const GiB = 1024 ** 3;
  return cpus >= 2 && memory >= 6 * GiB && free >= 3 * GiB ? 2 : 1;
}

function slots() {
  if (process.env.BASE_URL) return 1; // An externally managed fixture may share state.
  try {
    let cpus = availableParallelism();
    if (process.platform === 'linux') {
      const [quota, period] = readFileSync('/sys/fs/cgroup/cpu.max', 'utf8').trim().split(/\s+/);
      if (quota !== 'max') cpus = Math.min(cpus, Math.floor(Number(quota) / Number(period)));
    }
    return capacity(cpus, Math.min(totalmem(), process.constrainedMemory() || Infinity),
      process.availableMemory());
  } catch {
    return 1;
  }
}

export async function runChatMatrix(browser, check, limit = slots()) {
  const cases = [375, 390, 430, 1280].flatMap(width =>
    ['default', 'imessage', 'wechat', 'qq', 'silver-butterfly', 'atmosphere']
      .map(theme => ({width, theme})));
  let next = 0;
  const errors = [];
  async function worker() {
    while (!errors.length && next < cases.length) {
      const {width, theme} = cases[next++];
      let context;
      try {
        context = await browser.newContext({
          viewport: { width, height: 844 },
          isMobile: width <= 430, hasTouch: width <= 430,
          serviceWorkers: 'block'
        });
        await check(context, width, theme);
      } catch (error) {
        // Stop admitting work before asynchronous cleanup begins.
        errors.push(error);
      } finally {
        try { await context?.close(); } catch (error) { errors.push(error); }
      }
    }
  }
  // Drain in-flight work before the caller closes the shared browser.
  await Promise.all(limit === 2 ? [worker(), worker()] : [worker()]);
  if (errors.length) throw errors[0];
}
