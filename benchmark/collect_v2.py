#!/usr/bin/env python3
"""Collect the pre-registered, stratified benchmark. No product results enter selection."""
import argparse
import datetime as dt
import json
from pathlib import Path
import xml.etree.ElementTree as ET
from collect import Egov, xml_articles, pick_xml
from compare import xml_text

LAWS = ('322AC0000000049', '129AC0000000089', '415AC0000000057',
        '417AC0000000086', '340AC0000000033', '349AC0000000116')

def pairs(api, law):
    revisions = json.loads(api.get(f'law_revisions/{law}', response_format='json'))['revisions']
    current, = [r['law_revision_id'] for r in revisions if r['current_revision_status'] == 'CurrentEnforced']
    old = sorted({r['law_revision_id'] for r in revisions if r['current_revision_status'] == 'PreviousEnforced'}, reverse=True)
    sequence = [current, *old[:3]]
    if any(not rev.startswith(law + '_') or not rev.replace('_', '').isalnum() for rev in sequence):
        raise ValueError('invalid revision')
    return [(older, newer) for newer, older in zip(sequence, sequence[1:])]

def unique_numbers(elements):
    counts = {}
    for el in elements:
        n = el.get('Num', '')
        if n.isascii() and n.isdigit() and int(n) > 0:
            counts[int(n)] = counts.get(int(n), 0) + 1
    return {n for n, count in counts.items() if count == 1}

def select(api, law, errors):
    changed, unchanged = [], []
    used = set()
    for old, new in pairs(api, law):
        try:
            xmls = [xml_articles(api, revision) for revision in (old, new)]
        except (OSError, ValueError, ET.ParseError) as exc:
            errors.append({'law': law, 'revisions': [old, new], 'error': str(exc)})
            continue
        for n in sorted(unique_numbers(xmls[0]) & unique_numbers(xmls[1])):
            key = (law, n, old, new)
            if key in used:
                continue
            used.add(key)
            left, right = (pick_xml(elements, n) for elements in xmls)
            if left is None or right is None:
                continue
            sample = {'law': law, 'article': n, 'versions': [
                {'revision': old, 'xml': left}, {'revision': new, 'xml': right}]}
            group = changed if xml_text(left) != xml_text(right) else unchanged
            group.append(sample)
        if len(changed) >= 5 and len(unchanged) >= 5:
            break
    first = changed[:5]
    return first + unchanged[:10-len(first)]

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--output', type=Path, required=True)
    ap.add_argument('--cache', type=Path, default=Path('.probe/benchmark-v2-cache'))
    args = ap.parse_args()
    api = Egov(args.cache)
    rows, errors = [], []
    selection = {}
    for law in LAWS:
        try:
            selected = select(api, law, errors)
        except (OSError, ValueError, KeyError, ET.ParseError) as exc:
            errors.append({'law': law, 'error': str(exc)})
            selected = []
        selection[law] = [dict(article=s['article'], revisions=[v['revision'] for v in s['versions']]) for s in selected]
        for sample in selected:
            for ver in sample['versions']:
                try:
                    ver['json'] = json.loads(api.get(f"law_data/{ver['revision']}", elm=f"MainProvision-Article_{sample['article']}",
                                                    response_format='json', json_format='light'))
                    ver['json_problem'] = None
                except (OSError, ValueError) as exc:
                    ver['json'] = None
                    ver['json_problem'] = str(exc)
            rows.append(sample)
            print(f"{law}: Article_{sample['article']} recorded ({len(rows)} total)", flush=True)
        dataset = {'protocol': 'PROTOCOL-v2.md', 'collected_at': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                   'source': 'https://laws.e-gov.go.jp/api/2', 'attribution': '出典：e-Gov法令検索（デジタル庁）; processed by LawPin.',
                   'selection': selection, 'errors': errors, 'rows': rows}
        args.output.write_text(json.dumps(dataset, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf8')
    print(f'{len(rows)} pairs recorded, {len(errors)} collection errors', flush=True)

if __name__ == '__main__':
    main()
