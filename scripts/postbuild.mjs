import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('../', import.meta.url));
for (const args of [
  ['--test', 'tests/production-assets-isolation.test.mjs', 'tests/foreign-voice-build.test.mjs'],
  ['scripts/record-encounter-build.mjs'],
]) {
  execFileSync(process.execPath, args, { cwd, stdio: 'inherit' });
}
