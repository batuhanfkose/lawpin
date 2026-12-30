#!/usr/bin/env python3
"""Capture the first actual upcoming text difference, if any, in the sample laws."""
import argparse
import datetime as dt
import json
from pathlib import Path
from urllib.error import URLError
from collect import Egov, LAWS, pick_xml, xml_articles
from compare import xml_text


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('output', type=Path)
    args = p.parse_args()
    api = Egov(Path('.probe/benchmark-cache'))
    for law in LAWS:
        revisions = json.loads(api.get(f'law_revisions/{law}', response_format='json'))['revisions']
        current, = [r for r in revisions if r['current_revision_status'] == 'CurrentEnforced']
        future = min((r for r in revisions if r['current_revision_status'] == 'UnEnforced'),
                     key=lambda r: r['law_revision_id'], default=None)
        if future is None:
            continue
        records = [current, future]
        ids = [r['law_revision_id'] for r in records]
        try:
            left, right = (xml_articles(api, rev) for rev in ids)
        except (URLError, ValueError):
            continue
        for number in sorted({int(x.get('Num', '0')) for x in left if x.get('Num', '').isdigit()}):
            xml = [pick_xml(tree, number) for tree in (left, right)]
            if None in xml or xml_text(xml[0]) == xml_text(xml[1]):
                continue
            values = []
            for i, rev in enumerate(ids):
                try:
                    obj = json.loads(api.get(f'law_data/{rev}', elm=f'MainProvision-Article_{number}',
                                             response_format='json', json_format='light'))
                except (OSError, ValueError):
                    break
                values.append({'revision': rev, 'xml': xml[i], 'json': obj,
                               'date': records[i].get('amendment_enforcement_date'),
                               'status': records[i]['current_revision_status']})
            if len(values) == 2 and values[0]['json']['law_full_text'] != values[1]['json']['law_full_text']:
                result = {'law': law, 'article': number, 'versions': values,
                          'collected_at': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
                          'source': 'https://laws.e-gov.go.jp/api/2',
                          'attribution': '出典：e-Gov法令検索（デジタル庁）; XML selections processed by LawPin.'}
                args.output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + '\n', encoding='utf8')
                print(f'{law} Article {number}: recorded current and upcoming revisions')
                return
    print('No actual upcoming difference found in this sample')


if __name__ == '__main__':
    main()
