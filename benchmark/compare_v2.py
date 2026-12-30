#!/usr/bin/env python3
"""Replay v2 with the independent comparator and report both strata separately."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('recording', type=Path)
    ap.add_argument('result', type=Path)
    args = ap.parse_args()
    data = json.loads(args.recording.read_text())
    with tempfile.TemporaryDirectory() as directory:
        temp = Path(directory) / 'comparison.json'
        proc = subprocess.run([sys.executable, str(Path(__file__).with_name('compare.py')),
                               str(args.recording), str(temp)], check=False)
        if not temp.exists():
            return proc.returncode or 2
        output = json.loads(temp.read_text())
    if len(data['rows']) != len(output['rows']):
        raise ValueError('misaligned recording')
    for row, sample in zip(output['rows'], data['rows'], strict=True):
        row['revisions'] = [version['revision'] for version in sample['versions']]
    output['strata'] = {
        label: {
            'pairs': sum(row['xml'] == label for row in output['rows']),
            **{v: sum(row['xml'] == label and row['verdict'] == v for row in output['rows'])
               for v in ('correct', 'incorrect', 'uncertain')},
        } for label in ('CHANGED', 'UNCHANGED', 'UNKNOWN')
    }
    output['laws'] = len({row['law'] for row in output['rows']})
    output['false_positives'] = sum(row['xml'] == 'UNCHANGED' and row['lawpin'] == 'CHANGED'
                                    for row in output['rows'])
    output['collection_errors'] = data.get('errors', [])
    args.result.write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps({'laws': output['laws'], 'strata': output['strata'],
                      'false_positives': output['false_positives'], 'collection_errors': len(output['collection_errors'])}))
    return proc.returncode

if __name__ == '__main__':
    sys.exit(main())
