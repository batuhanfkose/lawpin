#!/usr/bin/env python3
"""Compare product output with an independent XML text comparison, offline."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET


def xml_text(xml):
    if xml is None:
        return None
    root = ET.fromstring(xml)
    def walk(el):
        value = re.sub(r'[ \t\r\n]+', ' ', el.text or '').strip(' ')
        if value:
            yield (el.tag, value)
        for child in el:
            yield from walk(child)
            tail = re.sub(r'[ \t\r\n]+', ' ', child.tail or '').strip(' ')
            if tail:
                yield (el.tag, tail)
    return list(walk(root))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('recording', type=Path)
    ap.add_argument('result', type=Path)
    args = ap.parse_args()
    raw = args.recording.read_bytes()
    data = json.loads(raw)
    worker = Path(__file__).with_name('product.ts')
    product = json.loads(subprocess.run(['node', str(worker)], input=raw,
                                        capture_output=True, check=True).stdout)
    if len(product) != len(data['rows']):
        raise ValueError('Product result count not equal to paired row count')
    rows = []
    for sample, prod in zip(data['rows'], product, strict=True):
        if (sample['law'], sample['article']) != (prod['law'], prod['article']):
            raise ValueError('Product result misaligned with sample')
        old, new = (xml_text(ver['xml']) for ver in sample['versions'])
        reference = 'UNKNOWN' if old is None or new is None else ('CHANGED' if old != new else 'UNCHANGED')
        status = prod['status']
        verdict = 'uncertain' if 'UNKNOWN' in (reference, status) else ('correct' if reference == status else 'incorrect')
        extras = {key: prod[key] for key in ('difference', 'reason') if key in prod and prod[key]}
        rows.append({'law': sample['law'], 'article': sample['article'], 'xml': reference,
                     'lawpin': status, 'verdict': verdict, **extras})
    totals = {key: sum(r['verdict'] == key for r in rows) for key in ('correct', 'incorrect', 'uncertain')}
    totals.update(pairs=len(rows), decided=totals['correct'] + totals['incorrect'],
                  unchanged=sum(r['xml'] == 'UNCHANGED' and r['verdict'] != 'uncertain' for r in rows),
                  false_negatives=sum(r['xml'] == 'CHANGED' and r['lawpin'] == 'UNCHANGED' for r in rows))
    result = {'collected_at': data['collected_at'], 'selection': data['selection'], 'totals': totals, 'rows': rows}
    args.result.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf8')
    print(json.dumps(totals, sort_keys=True))
    for r in rows:
        if r['verdict'] != 'correct':
            print(r['law'], r['article'], r['xml'], r['lawpin'], r['verdict'], r.get('reason', ''))
    return 1 if totals['incorrect'] or totals['uncertain'] else 0


if __name__ == '__main__':
    raise SystemExit(main())
