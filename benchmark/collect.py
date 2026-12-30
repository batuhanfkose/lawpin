#!/usr/bin/env python3
"""Collect e-Gov benchmark inputs. No dependencies; all HTTP requests serialized."""
import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path
import time
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import build_opener, HTTPRedirectHandler, Request
import xml.etree.ElementTree as ET

BASE = 'https://laws.e-gov.go.jp/api/2/'
LAWS = ('322AC0000000049', '129AC0000000089', '415AC0000000057')
CAP = 12 * 1024 * 1024


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class Egov:
    def __init__(self, cache):
        self.opener = build_opener(NoRedirect())
        self.cache = cache
        cache.mkdir(parents=True, exist_ok=True)
        self.last = None
        self.memo = {}

    def get(self, route, **params):
        url = BASE + route + '?' + urlencode(params)
        if url in self.memo:
            return self.memo[url]
        key = self.cache / hashlib.sha256(url.encode()).hexdigest()
        if key.exists():
            value = key.read_bytes()
            self.memo[url] = value
            return value
        for attempt in range(3):
            if self.last is not None:
                time.sleep(max(0, 2 ** attempt - (time.monotonic() - self.last)))
            try:
                with self.opener.open(Request(url, headers={'User-Agent': 'LawPin reproducible benchmark'}), timeout=20) as res:
                    value = res.read(CAP + 1)
                    if len(value) > CAP:
                        raise ValueError(f'oversize response: {url}')
                key.write_bytes(value)
                self.memo[url] = value
                return value
            except HTTPError as exc:
                if attempt == 2 or exc.code < 500:
                    raise
            except (TimeoutError, URLError):
                if attempt == 2:
                    raise
            finally:
                self.last = time.monotonic()
        raise AssertionError('unreachable')


def current_and_previous(api, law):
    revisions = json.loads(api.get(f'law_revisions/{law}', response_format='json'))['revisions']
    current, = [r for r in revisions if r['current_revision_status'] == 'CurrentEnforced']
    previous = max((r for r in revisions if r['current_revision_status'] == 'PreviousEnforced'),
                   key=lambda r: r['law_revision_id'])
    return [previous['law_revision_id'], current['law_revision_id']]


def xml_articles(api, rev):
    root = ET.fromstring(api.get(f'law_data/{rev}', response_format='xml'))
    if root.findtext('revision_info/law_revision_id') != rev:
        raise ValueError(f'XML revision mismatch: {rev}')
    provision = root.find('law_full_text/Law/LawBody/MainProvision')
    if provision is None:
        raise ValueError(f'MainProvision missing: {rev}')
    return list(provision.iter('Article'))


def pick_xml(elements, number):
    matches = [el for el in elements if el.get('Num') == str(number)]
    return ET.tostring(matches[0], encoding='unicode').strip() if len(matches) == 1 else None


def collect(api, selection):
    rows = []
    for law, revs in selection.items():
        xmls = []
        for rev in revs:
            try:
                xmls.append(xml_articles(api, rev))
            except (ET.ParseError, OSError, ValueError) as exc:
                print(f'XML unavailable for {rev}: {exc}')
                xmls.append([])
        for n in range(1, 8):
            values = []
            for i, rev in enumerate(revs):
                try:
                    reply = json.loads(api.get(f'law_data/{rev}', elm=f'MainProvision-Article_{n}',
                                               response_format='json', json_format='light'))
                    problem = None
                except (OSError, ValueError) as exc:
                    reply = None
                    problem = str(exc)
                values.append({'revision': rev, 'json': reply, 'json_problem': problem,
                               'xml': pick_xml(xmls[i], n)})
            rows.append({'law': law, 'article': n, 'versions': values})
        print(f'{law}: 7 fixed article pairs recorded', flush=True)
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path('.probe/benchmark-cache'))
    parser.add_argument('--revisions', type=Path, help='one recorded data file to reuse its revision selection')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    api = Egov(args.cache)
    selection = (json.loads(args.revisions.read_text())['selection'] if args.revisions else
                 {law: current_and_previous(api, law) for law in LAWS})
    if set(selection) != set(LAWS) or any(len(ids) != 2 or any(not v.startswith(law + '_') or not v.replace('_', '').isalnum() for v in ids) for law, ids in selection.items()):
        raise ValueError('invalid revision selection')
    dataset = {'collected_at': dt.datetime.now(dt.timezone.utc).isoformat(timespec='seconds'),
               'source': 'https://laws.e-gov.go.jp/api/2',
               'attribution': '出典：e-Gov法令検索（デジタル庁）; XML selections processed by LawPin.',
               'selection': selection, 'rows': collect(api, selection)}
    args.output.write_text(json.dumps(dataset, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


if __name__ == '__main__':
    main()
