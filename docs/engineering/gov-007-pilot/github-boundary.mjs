import { pathToFileURL } from 'node:url';

const repo = 'Bella0960/q7v2k9n4x6r8';
const branchPattern = /^gov-007\/pilot-work\/[a-f0-9-]{36}$/;
const required = ['creation', 'update', 'deletion', 'non_fast_forward'];

export async function inspectBranchRules(branch) {
  if (!branchPattern.test(branch)) throw Error('Expected a GOV-007 managed branch');
  const response = await fetch('https://api.github.com/repos/' + repo + '/rules/branches/' +
    encodeURIComponent(branch), { redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' } });
  if (!response.ok) throw Error('Could not read effective GitHub rules (HTTP ' + response.status + ')');
  const rules = await response.json();
  if (!Array.isArray(rules)) throw Error('Invalid GitHub rules response');
  const observed = [...new Set(rules.map(rule => rule.type))].sort();
  return { repository: repo, branch, observed, missing: required.filter(type => !observed.includes(type)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const report = await inspectBranchRules(process.argv[2]);
  console.log(JSON.stringify(report, null, 2));
  if (report.missing.length) process.exitCode = 1;
}
