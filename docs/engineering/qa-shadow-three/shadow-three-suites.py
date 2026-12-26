#!/usr/bin/env python3
"""Local, credential-free shadow timing only. No release, installs, discovery or CI edits."""
import argparse, hashlib, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.parse import quote

BASE = 'bc5b4d3a8867d9892fce6e08270c5fbb77f098f2'
SUITES = {
    'tests/character-life-record-identity.browser.test.mjs': 'legacy personal life records preserve unique opening/deletion and role isolation: ',
    'tests/chat-archive-cover.browser.test.mjs': 'each chat archive cover is directly editable and account scoped: ',
    'tests/date-before-meeting.browser.test.mjs': 'date: no fictional arrival before the user starts a meeting, verified arrival only - ',
}
EXPECTED = sorted(prefix + engine for prefix in SUITES.values() for engine in ('chromium', 'webkit'))
COUNTS = {'tests': 6, 'pass': 6, 'fail': 0, 'cancelled': 0, 'skipped': 0, 'todo': 0}

def check_tap(out, code):
    titles = sorted(re.findall(r'^ok \d+ - (.+)$', out, re.M))
    counts = [(k, int(n)) for k, n in re.findall(r'^# (tests|pass|fail|cancelled|skipped|todo) (\d+)$', out, re.M)]
    if code or titles != EXPECTED or len(counts) != len(COUNTS) or dict(counts) != COUNTS or re.search(r'^(?:not ok|Bail out!)', out, re.M):
        raise ValueError('Unexpected test identities, duplicates, totals, skip, failure, cancellation, TODO or exit code')
    return hashlib.sha256('\n'.join(titles).encode()).hexdigest()[:12]

def self_test():
    tap = '\n'.join('ok %d - %s' % (i+1, t) for i, t in enumerate(EXPECTED)) + '\n' + '\n'.join('# %s %d' % v for v in COUNTS.items())
    check_tap(tap, 0)
    for wrong, code in [(tap, 1), (tap.replace(EXPECTED[0], EXPECTED[1]), 0), (tap.replace(EXPECTED[0], 'unknown'), 0),
                        (tap.replace('# skipped 0', '# skipped 1'), 0), (tap.replace('# cancelled 0', '# cancelled 1'), 0),
                        (tap.replace('# todo 0', '# todo 1'), 0), (tap.replace('# fail 0', '# fail 1'), 0),
                        (tap.replace('# pass 6', '# pass 5'), 0), (tap.replace('ok 1 -', 'not ok 1 -'), 0)]:
        try: check_tap(wrong, code)
        except ValueError: continue
        raise RuntimeError('Negative fixture accepted')
    print('PASS verifier: exact six identities and totals; all nine negative fixtures rejected.')

def dist_fingerprint(root):
    if not (root/'pwa-release.json').is_file(): raise ValueError('Prebuilt dist is required.')
    h = hashlib.sha256()
    for f in sorted(root.rglob('*')):
        if f.is_symlink(): raise ValueError('Use a sealed dist with real files, not symlinks.')
        if not f.is_file(): continue
        h.update(f.relative_to(root).as_posix().encode() + b'\0')
        with f.open('rb') as stream:
            payload = hashlib.sha256()
            for chunk in iter(lambda: stream.read(1 << 20), b''): payload.update(chunk)
            h.update(payload.digest())
    return h.hexdigest()

def measure(args):
    if args.root is None: raise ValueError('--root must point to an already built, isolated checkout.')
    root = args.root.resolve()
    # No auth tokens, API variables, deployment variables, preloads or proxies are inherited.
    base_env = {'PATH': os.defpath, 'LANG': 'C.UTF-8', 'LC_ALL': 'C.UTF-8', 'TZ': 'UTC'}
    node = args.node.resolve()
    if not node.is_file() or not os.access(node, os.X_OK): raise ValueError('Supply installed --node executable.')
    git = lambda *cmd: subprocess.check_output(['git', *cmd], cwd=root, env=base_env, text=True).strip()
    if git('rev-parse','HEAD') != BASE or git('status','--porcelain','--untracked-files=no'):
        raise ValueError('Use the exact experiment revision in a clean tracked checkout.')
    signature = dist_fingerprint(root/'dist')
    release = json.loads((root/'dist/pwa-release.json').read_text())['release']
    print(json.dumps({'source': BASE, 'dist_sha256': signature, 'release': release, 'tests': EXPECTED}), flush=True)
    for workers in ([1, 2] if args.pair else [1, 2, 2, 1]):
        with tempfile.TemporaryDirectory(prefix='mao-shadow-three-') as tmp:
            env = dict(base_env, HOME=tmp, TMPDIR=tmp)
            if args.browsers: env['PLAYWRIGHT_BROWSERS_PATH'] = str(args.browsers.resolve(strict=True))
            if args.chromium: env['CHROMIUM_PATH'] = str(args.chromium.resolve(strict=True))
            if args.webkit:
                # In local WPE-only environments select the executable, never the test behavior.
                uri = (root/'node_modules/playwright/index.mjs').resolve(strict=True).as_uri()
                path = str(args.webkit.resolve(strict=True))
                patch = 'import {webkit} from '+json.dumps(uri)+';const f=webkit.launch.bind(webkit);webkit.launch=(o={})=>f({...o,executablePath:'+json.dumps(path)+'});'
                env['NODE_OPTIONS'] = '--import=data:text/javascript,'+quote(patch, safe='')
            start = time.monotonic()
            proc = subprocess.run([str(node), '--test', '--test-reporter=tap', '--test-concurrency='+str(workers), *SUITES], cwd=root, env=env, capture_output=True, text=True, timeout=180)
            elapsed = round(time.monotonic()-start, 3)
            digest = check_tap(proc.stdout, proc.returncode)
            print(json.dumps({'workers': workers, 'seconds': elapsed, 'tests': COUNTS, 'titles_digest': digest}), flush=True)
    if signature != dist_fingerprint(root/'dist'): raise ValueError('Build bytes changed; timings are invalid.')
    print('PASS shadow sample only. Not a release gate or deployment receipt.')

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--self-test', action='store_true', help='Check only the TAP verifier; no browsers.')
p.add_argument('--measure', action='store_true', help='Run the three file allowlist only; all other tests remain outside this experiment.')
p.add_argument('--pair', action='store_true', help='Short one-round verification (1,2); default timing experiment is 1,2,2,1.')
p.add_argument('--root', type=Path)
p.add_argument('--node', type=Path, default=Path('/usr/bin/node'))
p.add_argument('--browsers', type=Path, help='Read-only, preinstalled matching Playwright browser directory')
p.add_argument('--chromium', type=Path, help='Optional explicit local Chromium executable')
p.add_argument('--webkit', type=Path, help='Optional explicit local WPE executable')
args = p.parse_args()
if not args.self_test and not args.measure: p.error('Choose --self-test or --measure.')
try:
    if args.self_test: self_test()
    if args.measure: measure(args)
except (ValueError, OSError, RuntimeError, subprocess.SubprocessError) as exc:
    sys.exit('INCOMPLETE shadow evidence: '+str(exc))
