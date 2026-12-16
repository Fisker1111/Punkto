"""GET-only mirror of objects reachable from one captured publication root."""
import hashlib
import json
from pathlib import Path
import re
import sys
import urllib.request


def mirror(base='https://punkto.xyz/publication',
           destination='experimental/ceo-155-minimal-static-ai/snapshot'):
    out = Path(destination)
    if out.exists() and any(out.iterdir()):
        raise ValueError('destination must be empty; retain old evidence separately')
    logs = []
    seen = {}

    def digest(value):
        if not re.fullmatch('[a-f0-9]{64}', value):
            raise ValueError('invalid digest')
        return value

    def get(relative, expected=None):
        if relative in seen:
            return seen[relative]
        request = urllib.request.Request(base.rstrip('/') + '/' + relative, method='GET')
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read()
            logs.append(dict(url=request.full_url, status=response.status, bytes=len(raw),
                             cache_control=response.headers.get('Cache-Control')))
        if expected and hashlib.sha256(raw).hexdigest() != expected:
            raise ValueError('hash mismatch: ' + relative)
        file = out / relative
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(raw)
        seen[relative] = raw
        return raw

    root = json.loads(get('root.json'))
    manifest = json.loads(get('manifests/' + digest(root['head']) + '.json', root['head']))
    assert root['v'] == manifest['v'] == 'punkti/pub/0.6'
    assert root['seq'] == manifest['seq']
    records, packs = set(), set()

    def descend(prefix, sha):
        assert re.fullmatch('[0123456789bcdefghjkmnpqrstuvwxyz]{2,10}', prefix)
        shard = json.loads(get('h/' + '/'.join(prefix) + '/' + digest(sha) + '.json', sha))
        assert shard['prefix'] == prefix
        for child, value in sorted(shard['children'].items()):
            assert child.startswith(prefix) and len(child) == len(prefix) + 1
            descend(child, value)
        for entry in shard['records']:
            value = digest(entry['sha256'])
            get('records/' + value[:2] + '/' + value, value)
            records.add(value)
        for value in shard['packs']:
            digest(value)
            get('segments/' + value[:2] + '/' + value, value)
            packs.add(value)

    for prefix, sha in sorted(manifest['index'].items()):
        descend(prefix, sha)
    assert len(records) == manifest['record_count']
    assert len(packs) == manifest['pack_count']
    print(json.dumps(dict(head=root['head'], seq=root['seq'], records=len(records), packs=len(packs), requests=logs)), file=sys.stderr)
    print(json.dumps(dict(files=len(seen), bytes=sum(map(len, seen.values())), errors=0)))


if __name__ == '__main__':
    try:
        mirror(*sys.argv[1:])
    except Exception as error:
        print(json.dumps(dict(errors=1, error=str(error))), file=sys.stderr)
        sys.exit(1)
