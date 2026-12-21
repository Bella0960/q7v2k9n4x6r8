import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const AUDITED_PLAYWRIGHT_VERSION = '1.64.1';
const chromiumInstall = ['playwright', 'install', '--with-deps', 'chromium'];
const webkitInstall = ['playwright', 'install', '--with-deps', 'webkit'];

function equalArgs(args, expected) {
  return args.length === expected.length && args.every((value, index) => value === expected[index]);
}

function hasAuditedPlaywrightLock() {
  try {
    const json = file => JSON.parse(readFileSync(join(process.cwd(), file), 'utf8'));
    const locked = json('package-lock.json').packages;
    return ['playwright', 'playwright-core'].every(name =>
      locked['node_modules/' + name]?.version === AUDITED_PLAYWRIGHT_VERSION &&
      json('node_modules/' + name + '/package.json').version === AUDITED_PLAYWRIGHT_VERSION);
  } catch {
    return false;
  }
}

export function createQaBrowserProvisioner({
  adaptive, deploy, qaOnly, mode, env = process.env,
  platform = process.platform, arch = process.arch, hasPinnedCli = hasAuditedPlaywrightLock
}) {
  const fixedRunner = env.GITHUB_ACTIONS === 'true' && env.ImageOS === 'ubuntu24' &&
    platform === 'linux' && arch === 'x64';
  const enabled = fixedRunner && adaptive && (!deploy || qaOnly) && mode === 'standard' &&
    env.QA_SERIAL_BROWSER_SETUP !== '1';
  let combinedInstallPassed = false;
  return function provision(command, args, run) {
    if (!enabled || command !== 'npx') return false;
    const installChromium = equalArgs(args, chromiumInstall);
    if (!installChromium && !equalArgs(args, webkitInstall)) return false;
    try {
      if (installChromium && hasPinnedCli()) {
        // Playwright installs the union of both runtime dependency sets in a
        // single Linux apt cycle. Download the identical locked browser set.
        combinedInstallPassed = false;
        try {
          run('npx', ['playwright', 'install', '--with-deps', 'chromium', 'webkit']);
          combinedInstallPassed = true;
        } catch {
          // An early WebKit download/apt failure must not swallow otherwise
          // runnable Chromium checks. Revert to the exact original gates.
          run(command, args);
        }
        return true;
      }
      if (!installChromium && combinedInstallPassed) {
        try {
          // This is apt's read-only simulation, not a second update/install.
          // If Linux dependencies drifted, keep the original repair and gate.
          run('npx', ['playwright', 'install-deps', '--dry-run', 'webkit']);
        } catch {
          run(command, args);
          return true;
        }
        // Still verify/install the pinned browser at the original gate before
        // any real WebKit tests; Playwright reuses its earlier same-job download.
        run('npx', ['playwright', 'install', 'webkit']);
        return true;
      }
      return false;
    } catch (error) {
      // Keep the fixed runner's sealed failure mapping by original gate/signature.
      const detail = String(error?.message || 'browser provisioning failed');
      const status = detail.match(/failed \(exit ([0-9]+|null)\)/)?.[1] || 'null';
      throw new Error(command + ' ' + args.join(' ') + ' failed (exit ' +
        status + '): ' + detail, { cause: error });
    }
  };
}
