#!/usr/bin/env python3
"""Archive the shared SCB and Kolada tables for the municipalities of another county.

    python3 scripts/fetch_county.py orebro 1814 1860 ...

Repeats the queries recorded in the manifests of Östergötland's shared archives (data/municipalities/
ostergotland-sources.json) for the given municipality codes, so both counties rest on the same tables, years and
definitions. Writes one new folder per archive under data/downloads/, each with a manifest (URL, query, bytes,
SHA-256), and data/municipalities/<county>-sources.json. The archives used only by the hindcasts are left out.
Källa: SCB, Statistikdatabasen (CC0); Kolada (RKA), öppna data.
"""
import hashlib
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARCHIVES = {'archive': 'county', 'cohortArchive': 'cohorts', 'migrationArchive': 'migration', 'historyArchive': 'history'}


def request(url, query=None, attempts=4):
    body = None if query is None else json.dumps(query).encode()
    for attempt in range(attempts):
        try:
            req = urllib.request.Request(url, data=body, headers={'User-Agent': 'municipal-research-data/1.0',
                                                                  'Content-Type': 'application/json'})
            with urllib.request.urlopen(req, timeout=120) as response:
                return response.read()
        except OSError:
            if attempt == attempts - 1:
                raise
            time.sleep(5 * (attempt + 1))


def for_codes(url, query, codes):
    """The same request for other municipalities: the region list is replaced in the URL and in the query."""
    url = re.sub(r'(?:&valueCodes\[Region\]=\d{4})+', ''.join(f'&valueCodes[Region]={c}' for c in codes), url)
    url = re.sub(r'/municipality/[\d,]+/', f'/municipality/{",".join(codes)}/', url)
    if query:
        query = json.loads(json.dumps(query))
        for part in query['query']:
            if part['code'] == 'Region':
                part['selection']['values'] = list(codes)
    return url, query


def main():
    county, codes = sys.argv[1], sys.argv[2:]
    if not codes or not all(re.fullmatch(r'\d{4}', c) for c in codes):
        raise SystemExit(__doc__)
    template = json.loads((ROOT / 'data/municipalities/ostergotland-sources.json').read_text())
    sources = {}
    for key, suffix in ARCHIVES.items():
        old = json.loads((ROOT / template[key] / 'manifest.json').read_text())
        out = ROOT / 'data/downloads' / f'{datetime.now(timezone.utc):%Y%m%dT%H%M%SZ}-{suffix}'
        out.mkdir(parents=True)
        manifest = {'retrieved_at': datetime.now(timezone.utc).isoformat(), 'municipalities': codes,
                    'source': 'SCB, Statistikdatabasen (CC0); Kolada (RKA), open data', 'files': []}
        for entry in old['files']:
            url, query = for_codes(entry['url'], entry.get('query'), codes)
            data = request(url, query)
            if json.loads(data).get('next_url'):
                raise SystemExit(f'{entry["file"]}: the response is paged; fetch the remaining pages')
            (out / entry['file']).write_bytes(data)
            manifest['files'].append({'file': entry['file'], 'url': url, 'query': query, 'bytes': len(data),
                                      'sha256': hashlib.sha256(data).hexdigest()})
            print(out.name, entry['file'], len(data), flush=True)
            time.sleep(1)
        (out / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
        sources[key] = str(out.relative_to(ROOT))
    sources.update({k: v for k, v in template.items() if k.endswith('Locator')})
    (ROOT / f'data/municipalities/{county}-sources.json').write_text(json.dumps(sources, indent=2, ensure_ascii=False) + '\n')


if __name__ == '__main__':
    main()
