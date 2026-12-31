"""Offline release hygiene. Print counts only, never matching bytes or filenames."""
import argparse
import hashlib
from collections import Counter
from pathlib import Path
import re
from zipfile import ZipFile
import delivery as d

RULES = {
    'private-key': re.compile(rb'-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----'),
    'provider-token': re.compile(rb'(?:gh[pousr]_[a-zA-Z0-9]{36,}|github_pat_[a-zA-Z0-9_]{50,}|sk-(?:proj-)?[a-zA-Z0-9_-]{32,})'),
    'literal-credential': re.compile(rb'''(?i)(?:admin[_-]?(?:token|password|secret)|service[_-]?role[_-]?key|client[_-]?secret|cloudflare[_-]?api[_-]?token)["']?\s*[:=]\s*["'][^"'\s]{12,}["']''')
}


def inspect_entry(name, data, apk=False):
    lower = name.lower()
    flags = Counter()
    if lower.endswith(('.jks','.keystore','.pfx','.p12','.pem','.key','.sqlite','.sql','.map')) or any(
            part == '.env' or part.startswith('.env.') for part in lower.split('/')):
        flags['private-file'] += 1
    if lower.startswith(('worker/', 'scripts/', '.git/')) or lower in ('worker.js','worker-app.js'):
        flags['backend'] += 1
    if apk and (lower.startswith('assets/www/') or lower.endswith('.onnx')):
        flags['embedded-web-or-model'] += 1
    for key, rule in RULES.items():
        if rule.search(data):
            # Quantized bytes in the verified upstream Kokoro model resemble
            # a provider token. Match only this reviewed chunk, never its directory.
            if (key == 'provider-token' and not apk and
                    name == 'shared/voice-pack/pack/model-05.bin' and
                    hashlib.sha256(data).hexdigest() ==
                    'fc1bc15cf149d00990b03aeedfa11b2095d7695fbc3d1195240a014251857955'):
                print("verified upstream model chunk match")
                continue
            flags[key] += 1
    return flags


def scan(path):
    flags = Counter()
    count = 0
    if path.is_dir():
        for name, file in d.files(path):
            flags.update(inspect_entry(name, file.read_bytes()))
            count += 1
    else:
        with ZipFile(path) as archive:
            for item in archive.infolist():
                if item.is_dir():
                    continue
                flags.update(inspect_entry(item.filename, archive.read(item), True))
                count += 1
    d.require(count > 0, "empty input")
    print("entries", count, "review", dict(flags))
    return flags


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('inputs', nargs='+', type=Path)
    raise SystemExit(int(any([bool(scan(p)) for p in parser.parse_args().inputs])))
