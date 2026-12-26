"""Usage: python3 perf/frame-summary.py /tmp/frame-{a1,b1,b2,a2,c1} > perf/frame-results.json"""
import json
import sys
from pathlib import Path


def chromium(folder, sample):
    events = json.loads((folder / (sample['id'] + '.json')).read_text())
    mark = next(e for e in events if e['name'] == 'chatFrame0')
    zero = mark['ts'] - 1000 * mark['args']['data']['startTime']
    events = [e for e in events if e['tid'] == mark['tid'] and e.get('dur')]
    for e in events:
        e['begin'] = (e['ts'] - zero) / 1000
        e['end'] = e['begin'] + e['dur'] / 1000

    def phase(start, end):
        result = {}
        for name in ['ThreadControllerImpl::RunTask', 'EvaluateScript', 'ParseHTML',
                     'Layout', 'UpdateLayoutTree', 'Paint', 'FunctionCall', 'Receive mojo message']:
            # Merge nested events of each type. Totals across types can overlap.
            last = start
            ms = 0
            for e in sorted((e for e in events if e['name'] == name), key=lambda e: e['begin']):
                ms += max(0, min(end, e['end']) - max(last, e['begin']))
                last = max(last, e['end'])
            result[name.split('::')[-1]] = round(ms, 1)
        return result

    first = sample['frames'][0]
    top = []
    for e in sorted(events, key=lambda e: -e['dur']):
        if not sample['init'] <= e['begin'] < sample['ready']:
            continue
        if e['name'] not in ['EvaluateScript', 'FunctionCall', 'Layout', 'UpdateLayoutTree', 'Paint']:
            continue
        d = e['args'].get('data', {})
        top.append([e['name'], round(e['begin']), round(e['dur']/1000),
                    d.get('url', '').split('/')[-1].split('?')[0], d.get('lineNumber')])
        if len(top) == 10:
            break
    return dict(before=phase(sample['init'], first), after=phase(first, sample['ready']), top=top)


out = {}
for path in sys.argv[1:]:
    folder = Path(path)
    run = out[folder.name] = []
    for line in (folder / 'log').read_text().splitlines():
        if not line.startswith('{'):
            continue
        d = json.loads(line)
        frames = d['frames']
        d['initialGap'] = frames[0] - d['init']
        d['laterGap'] = max([0] + [b-a for a, b in zip(frames, frames[1:])])
        if d['trace']:
            d['preFrameScripts'] = sum(t < frames[0] and name.endswith('.js') for name,t,*_ in d['events'])
            if d['engine'] == 'chromium':
                d['timeline'] = chromium(folder, d)
        run.append(d)
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
print()
