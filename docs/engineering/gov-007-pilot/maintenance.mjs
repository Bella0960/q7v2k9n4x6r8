import { resolve } from 'node:path';
import { backupAuthority } from './authority.mjs';

const [operation, input, output] = process.argv.slice(2);
if (!['backup', 'restore'].includes(operation) || !input || !output || resolve(input) === resolve(output))
  throw Error('Usage: node maintenance.mjs backup|restore SOURCE NEW_OUTPUT');
process.umask(0o077);
await backupAuthority(resolve(input), resolve(output), { restore: operation === 'restore' });
console.log(JSON.stringify({ operation, verified: true }));
