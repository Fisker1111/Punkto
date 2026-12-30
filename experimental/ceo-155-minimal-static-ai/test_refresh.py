"""Black-box, loopback-only rehearsal. Uses real signed publication and the served CLI."""
import gzip
import hashlib
import json
from pathlib import Path
import re
import select
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.error import HTTPError
from urllib.parse import urljoin
from urllib.request import Request, urlopen

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
sys.path.insert(0, str(REPO))
from punkti_node import carrier
from punkti_node.config import load_config
from punkti_node.mesh import wire
from punkti_node.publication import Publisher
from punkti_node.store import PersistentNode, Response
from punkti_node.web import StaticWeb

CITY = 'u3butz7k9q_23'
ISLAND = 's00000000000_0'


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def signed(h, t, text, parent=None):
    key = Ed25519PrivateKey.generate()
    atom = dict(v=carrier.VERSION, t=t, h=h, alg='ed25519', ext='',
                pk=carrier.b64(key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)),
                sig=carrier.b64(bytes(64)), x=json.dumps({'text': text, 'name': '<b>unverified</b>'}),
                refs=[dict(rel='reply', target=parent)] if parent else [])
    atom['sig'] = carrier.b64(key.sign(carrier.SIGN_DOMAIN + carrier.canonical(atom)))
    return wire(carrier.record(atom))


class Rehearsal(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.pub, self.out = self.root / 'publication', self.root / 'views/current'
        conf = load_config(environ={'PUNKTO_WEB_ROOT': str(REPO / 'pwa'),
                                    'PUNKTO_DATA_DIR': str(self.root / 'data'),
                                    'PUNKTO_PUBLICATION_PATH': str(self.pub)})
        self.node = PersistentNode(conf).start()
        self.addCleanup(self.node.durable.close)
        self.addCleanup(self.node.stop)
        self.node.web = StaticWeb(REPO / 'pwa', True, {'/publication': self.pub}, ai_root=self.out)
        self.origin = self.node.url
        self.base = self.origin + '/ai/'
        self.advert = dict(id='test', base=self.origin, publication=self.origin+'/publication',
                           submit=self.origin+'/submit')
        conf['bootstrap']['nodes'] = [self.advert]
        self.opts = ['--publication', self.pub, '--out', self.out, '--origin', self.origin]
        self.refresh = ['node', HERE / 'refresh.mjs', *self.opts]
        self.posts = []
        self.mode = 'normal'
        route = self.node.special_route

        def observe(method, path, query, body=None):
            if method == 'POST' and body is not None:
                self.posts.append(path)
                if self.mode == 'reject':
                    return Response(403, error='denied')
                if self.mode == 'pending':
                    item = body['records'][0]
                    return Response(results=[dict(address=item['address'], sha256=item['sha256'],
                                                  admitted=True, state='VALID')])
                if self.mode == 'lost':
                    route(method, path, query, body)
                    return Response(results=[{}])
            return route(method, path, query, body)

        self.node.special_route = observe
        self.initial = self.source()
        self.publish(self.initial, '--first-publication')

    def source(self):
        return json.loads((self.pub / 'root.json').read_bytes())

    def publish(self, target, *extra):
        result = subprocess.check_output(['node', HERE / 'publish.mjs', *self.opts,
                                          '--expect-head', target['head'], *extra], timeout=60)
        return json.loads(result)

    def fetch(self, path='', method='GET', etag=None, compress=False, expected=200):
        url = urljoin(self.base, path)
        self.assertTrue(url.startswith(self.base))
        headers = {'If-None-Match': etag} if etag else {}
        if compress:
            headers['Accept-Encoding'] = 'gzip'
        try:
            response = urlopen(Request(url, headers=headers, method=method), timeout=10)
        except HTTPError as exc:
            response = exc
        with response:
            self.assertEqual(response.status, expected)
            body = response.read()
            if body and response.headers.get('Content-Encoding') == 'gzip':
                body = gzip.decompress(body)
            return body, response.headers

    def get(self, path=''):
        return self.fetch(path)[0]

    def start_worker(self):
        process = subprocess.Popen([*self.refresh, '--interval', '1', '--warn-after', '1'],
                                   stdout=subprocess.PIPE)
        self.addCleanup(self.stop_worker, process)
        return process

    def stop_worker(self, process):
        if process.poll() is None:
            process.terminate()
            process.wait(30)
        process.stdout.close()

    def status(self, process, outcome):
        for _ in range(10):
            self.assertTrue(select.select([process.stdout], [], [], 30)[0])
            result = json.loads(process.stdout.readline())
            if result['outcome'] == outcome:
                return result
            self.assertNotEqual(result['outcome'], 'error', result)
        self.fail(outcome)

    def inventory(self):
        return {str(p.relative_to(self.out)): digest(p.read_bytes())
                for folder in ('pages', 'html', 'full', 'clients', 'replies', 'publication')
                for p in (self.out / folder).rglob('*') if p.is_file() and p.name != 'root.json'}

    def preserved(self, old):
        for path, sha in old.items():
            self.assertEqual(digest(self.get(path)), sha, path)

    def test_round_trip(self):
        process = self.start_worker()
        self.status(process, 'unchanged')
        cache = {}
        for path in ('', 'latest', 'latest.html', 'latest.json'):
            body, headers = self.fetch(path, compress=True)
            self.assertEqual(headers['Cache-Control'], 'no-cache')
            cache[path] = headers['ETag']
            self.assertEqual(self.fetch(path, 'HEAD', compress=True)[1]['ETag'], cache[path])
            self.fetch(path, etag=cache[path], compress=True, expected=304)
        old = self.inventory()
        parent = signed(CITY, 2100000000000, 'First visitor in Copenhagen')
        self.node.submit_records([parent, signed(ISLAND, 5, 'Null Island')])
        self.node.submit_records([signed(ISLAND, 7, 'Missing', 'punkti/0.6:' + 'f'*64)])
        self.node.submit_records([signed(CITY, 1, '<img src=x onerror=alert()> ' + '🌍'*12000, parent['address'])])
        start = time.monotonic()
        result = self.status(process, 'refreshed')
        self.assertEqual(result['served'], self.source())
        self.assertEqual(result['attempts'], 1)
        for path, tag in cache.items():
            self.assertNotEqual(self.fetch(path, etag=tag, compress=True)[1]['ETag'], tag)
        self.assertEqual(self.get('latest'), self.get('latest.html'))
        latest = json.loads(self.get('latest.json'))
        self.assertEqual(latest['source']['head'], self.source()['head'])
        self.assertIn(self.source()['head'].encode(), self.get('latest'))
        elapsed = time.monotonic() - start
        self.assertLess(elapsed, 300)
        self.preserved(old)
        old = self.inventory()
        # A visitor follows only the entrance, then repeats using visible URLs without link IDs.
        home = self.get().decode()
        href = re.search(r'href="([^"]+)">Latest conversations', home)[1]
        html = self.get(href).decode()
        self.assertEqual(html, self.get(re.search(r'https?://[^<]+/ai/latest.html', home)[0]).decode())
        self.assertIn('Null Island', html)
        self.assertIn('Parent unavailable', html)
        self.assertNotIn('<img', html)
        self.assertIn('&lt;b&gt;unverified', html)
        self.assertIn('Copenhagen', html.split('</article>')[0])
        entry = latest['entries'][0]
        self.assertEqual(entry['parent_mid'], parent['address'])
        self.assertEqual(entry['messages'], 2)
        for key in ('parent_html', 'reply', 'original_R'):
            self.assertIn('href="' + entry[key] + '"', html)
            self.assertIn(self.base + entry[key], html)
            self.assertEqual(self.get(self.base + entry[key]), self.get(entry[key]))
        self.assertIn(b'First visitor in Copenhagen', self.get(entry['parent_html']))
        guide = self.get(entry['reply']).decode()
        self.assertIn('UNSENT', guide)
        self.assertNotIn('<img', guide)
        self.assertIn('🌍'*12000, guide)
        instructions = json.loads(self.get(entry['reply_json']))
        argv = instructions['argv']
        self.assertIn(' '.join(argv) + ' &lt; reply.txt', guide)
        client, headers = self.fetch(urljoin(self.base + entry['reply'], instructions['client']))
        self.assertIn('immutable', headers['Cache-Control'])
        self.assertEqual(digest(client), instructions['client_sha256'])
        (self.root / 'reply.mjs').write_bytes(client)

        def invoke(command, ok=True, text='Disposable reply'):
            run = subprocess.run(command, cwd=self.root, input=text.encode(), capture_output=True, timeout=30)
            self.assertEqual(run.returncode, 0 if ok else 1, run.stdout[:500] or run.stderr[:500])
            return json.loads(run.stdout)

        invoke(instructions['recheck'])
        invoke(argv[:-2], False)
        invoke([ISLAND if x == CITY else x for x in argv], False)
        invoke(['0'*64 if x == entry['sha256'] else x for x in argv], False)
        invoke(['punkti/0.6:' + '0'*64 if x == entry['mid'] else x for x in argv], False)
        self.advert['submit'] = self.origin + '/other'
        invoke(argv, False)
        self.advert['submit'] = self.origin + '/submit'
        self.assertFalse(self.posts)
        receipt = invoke(argv)
        self.assertEqual(receipt['outcome'], 'accepted')
        self.assertEqual(receipt['visibility'], 'independently-readable')
        self.assertEqual(self.posts, ['/submit'])
        self.status(process, 'refreshed')
        found = json.loads(self.get('latest.json'))['entries'][0]
        self.assertEqual(found['mid'], receipt['mid'])
        self.assertIn(b'Disposable reply', self.get(found['thread']))
        read = json.loads(self.get('read/' + CITY + '.json'))
        self.assertIn(receipt['mid'], [r['mid'] for r in read['entries']])
        raw, headers = self.fetch(found['original_R'])
        self.assertIn('immutable', headers['Cache-Control'])
        self.assertEqual(digest(raw), receipt['sha256'])
        self.assertEqual(carrier.validate(raw).state, carrier.State.VALID)
        atom = carrier.decode(raw)[0]
        self.assertEqual(atom['h'], CITY)
        self.assertEqual(atom['refs'], [dict(target=entry['mid'], rel='reply')])
        self.assertEqual(json.loads(atom['x'])['text'], 'Disposable reply')
        self.preserved(old)
        self.assertEqual(self.status(process, 'unchanged')['attempts'], 0)
        self.stop_worker(process)
        self.assertIn(b'Disposable reply', self.get('latest'))
        self.mode = 'reject'
        self.assertEqual(invoke(argv, False)['outcome'], 'rejected')
        self.mode = 'pending'
        self.assertEqual(invoke(argv)['visibility'], 'publication-pending')
        self.mode = 'lost'
        lost = invoke(argv, False)
        self.assertEqual(lost['outcome'], 'uncertain')
        self.assertIn(lost['sha256'], [r['sha256'] for r in invoke(instructions['recheck'])['records']])
        self.assertEqual(len(self.posts), 4)
        restarted = self.start_worker()
        self.assertEqual(self.status(restarted, 'refreshed')['served'], self.source())
        self.stop_worker(restarted)
        old = self.inventory()
        (self.pub / 'root.json').write_text(json.dumps(self.initial, sort_keys=True, separators=(',', ':')))
        self.publish(self.initial)
        self.preserved(old)
        print(json.dumps(dict(burst_seconds=round(elapsed, 3), build_ms=result['build_ms'],
                              allocated=result['allocated_bytes'], rollback_objects=len(old))))

    def test_recovery(self):
        old = self.out.resolve()
        root = self.pub / 'root.json'
        self.node.submit_records([signed(CITY, 1, 'one')])
        first = root.read_bytes()
        self.node.submit_records([signed(CITY, 2, 'two')])
        second = root.read_bytes()
        root.write_bytes(first)
        lock = Path(str(self.out) + '.lock')
        lock.mkdir()
        process = self.start_worker()
        self.assertEqual(self.status(process, 'error')['phase'], 'lock')
        self.assertTrue(self.status(process, 'error')['warning'])
        self.stop_worker(process)
        lock.rmdir()
        low = subprocess.run(['node', '--input-type=module', '-e', '''
          import {worker} from './refresh.mjs';
          const [publication,out,origin] = process.argv.slice(1);
          const poll = worker({publication,out,origin,minFreeMiB:Number.MAX_SAFE_INTEGER});
          console.log(JSON.stringify(await poll()));
        ''', self.pub, self.out, self.origin], cwd=HERE, capture_output=True)
        self.assertEqual(json.loads(low.stdout)['phase'], 'disk')
        root.write_bytes(b'{"token":"never-log"}')
        bad = subprocess.run([*self.refresh, '--once'], capture_output=True)
        self.assertNotIn(b'never-log', bad.stdout + bad.stderr)
        self.assertEqual(json.loads(bad.stdout)['phase'], 'source')
        root.write_bytes(first)
        record = next(p for p in (self.pub/'records').rglob('*') if p.is_file() and carrier.decode(p.read_bytes())[0]['t'] == 1)
        data = record.read_bytes()
        record.write_bytes(data[:-1])
        lagged = self.start_worker()
        self.assertEqual(self.status(lagged, 'error')['phase'], 'generate')
        warning = self.status(lagged, 'error')
        self.assertGreater(warning['lag_seq'], 0)
        self.assertTrue(warning['warning'])
        self.stop_worker(lagged)
        record.write_bytes(data)
        self.assertEqual(self.out.resolve(), old)
        (self.root / 'second').write_bytes(second)
        code = """
          import {worker} from './refresh.mjs';
          import {copyFile} from 'node:fs/promises';
          const [publication,out,origin,second] = process.argv.slice(1);
          const poll = worker({publication,out,origin,
            beforeSwitch: () => copyFile(second, publication+'/root.json')});
          console.log(JSON.stringify(await poll()));
        """
        result = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', code,
                            self.pub, self.out, self.origin, self.root/'second'], cwd=HERE))
        self.assertEqual(result['attempts'], 2, result)
        self.assertEqual(result['served'], self.source())
        current = self.out.resolve()
        root.write_bytes(first)
        self.assertEqual(self.status_once()['phase'], 'lineage')
        root.write_text(json.dumps(dict(json.loads(second), head='0'*64), sort_keys=True, separators=(',', ':')))
        self.assertEqual(self.status_once()['phase'], 'lineage')
        self.assertEqual(self.out.resolve(), current)
        # A newer, even internally consistent publication without this ancestor is a fork.
        fork = self.root / 'fork'
        other = Publisher(fork)
        records = []
        for i in range(self.source()['seq'] + 1):
            records.append(carrier.unb64(signed(ISLAND, i, 'fork')['record']))
            other.publish(records)
        command = [fork if arg == self.pub else arg for arg in self.refresh]
        result = subprocess.run([*command, '--once'], capture_output=True)
        self.assertEqual(json.loads(result.stdout)['phase'], 'generate')
        self.assertEqual(self.out.resolve(), current)

    def status_once(self):
        return json.loads(subprocess.run([*self.refresh, '--once'], capture_output=True).stdout)


if __name__ == '__main__':
    unittest.main()
