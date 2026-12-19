"""Real HTTP coverage of optional UI hosting and deployment route aliases."""
import gzip
from hashlib import sha256
import http.client
import json
from pathlib import Path
import socket
import tempfile
import unittest
from urllib.parse import quote
from .config import load_config
from .store import PersistentNode
from .web import StaticWeb


class WebTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.web = self.root / 'web'
        self.web.mkdir()
        for name in ['index.html', 'app.js', 'module.mjs', 'manifest.json', 'icon.png', 'style.css', 'font.woff2']:
            (self.web / name).write_text(name)
        (self.root / 'secret').write_text('secret')
        (self.web / 'escape').symlink_to(self.root / 'secret')
        (self.web / 'dir').mkdir()
        (self.web / 'dir/index.html').write_text('directory')
        self.config = load_config(environ={'PUNKTO_WEB_ROOT': str(self.web), 'PUNKTO_DATA_DIR': str(self.root / 'data')})
        self.node = PersistentNode(self.config).start(0, '127.0.0.1')
        self.publication = self.root / 'data' / 'publication'
        self.publication.mkdir(parents=True, exist_ok=True)
        (self.publication / 'root.json').write_text('{"head":"0"}')
        self.node.web = StaticWeb(self.web, True, {'/publication': self.publication})
        self.addCleanup(self.node.durable.close)
        self.addCleanup(self.node.stop)

    def get(self, path, method='GET', body=None, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.node.server.server_port)
        conn.request(method, path, body=json.dumps(body) if body else None, headers=headers or {})
        response = conn.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        conn.close()
        return result

    def wire_body(self, path, method, headers=()):
        # http.client discards the body of HEAD and 304 even if the server sends one.
        request = '\r\n'.join([f'{method} {path} HTTP/1.1', 'Host: localhost',
                              'Connection: close', *headers, '', ''])
        with socket.create_connection(('127.0.0.1', self.node.server.server_port), timeout=3) as sock:
            sock.sendall(request.encode('ascii'))
            with sock.makefile('rb') as reply:
                return reply.read().split(b'\r\n\r\n', 1)[1]

    def test_static_and_headers(self):
        for path, mime in [('/', 'text/html'), ('/app.js', 'text/javascript'), ('/module.mjs', 'text/javascript'), ('/manifest.json', 'application/json'), ('/icon.png', 'image/png'), ('/style.css', 'text/css'), ('/font.woff2', 'font/woff2')]:
            status, headers, raw = self.get(path)
            self.assertEqual(status, 200)
            self.assertEqual(headers['Content-Type'], mime)
            self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
            self.assertIn('max-age=3600' if path.endswith(('.png', '.css', '.woff2')) else 'no-store', headers['Cache-Control'])
            self.assertTrue(raw)
        status, headers, raw = self.get('/app.js', 'HEAD')
        self.assertEqual(status, 200)
        self.assertEqual(raw, b'')
        self.assertEqual(headers['Content-Length'], '6')
        self.assertEqual(self.get('/dir/')[2], b'directory')
        self.assertEqual(self.get('/publication/root.json')[0], 200)
        self.assertEqual(self.get('/p/exact-link')[2], b'index.html')
        # SPA fallback must not turn unknown API-like paths into HTML 200s.
        for path in ['/atom', '/feed', '/latest', '/atoms/v1/info', '/missing']:
            self.assertEqual(self.get(path)[0], 404, path)
        self.node.web.spa_fallback = False
        self.assertEqual(self.get('/missing')[0], 404)

    def test_lib_cache_and_gzip(self):
        (self.web / 'lib').mkdir()
        big = ('const vendored = 1;\n' * 400).encode()
        (self.web / 'lib' / 'vendor.js').write_bytes(big)
        (self.web / 'lib' / 'vendor.css').write_bytes(b'a{}' * 600)
        (self.web / 'big.js').write_bytes(big)
        # Vendored /lib/* is cacheable; root app JS stays no-store.
        status, headers, raw = self.get('/lib/vendor.js')
        self.assertEqual(status, 200)
        self.assertEqual(headers['Cache-Control'], 'public, max-age=86400, immutable')
        self.assertEqual(raw, big)
        self.assertNotIn('Content-Encoding', headers)
        status, headers, raw = self.get('/lib/vendor.js;v=1')
        self.assertEqual((status, raw), (200, big))
        self.assertEqual(headers['Cache-Control'], 'public, max-age=86400, immutable')
        self.assertEqual(self.get('/lib/vendor.css')[1]['Cache-Control'], 'public, max-age=86400, immutable')
        self.assertIn('no-store', self.get('/big.js')[1]['Cache-Control'])
        # Publication mount keeps its existing policy even under a lib-like name.
        self.assertIn('no-store', self.get('/publication/root.json')[1]['Cache-Control'])
        # gzip only when accepted, above the size floor, and byte-exact on decode.
        status, headers, raw = self.get('/lib/vendor.js', headers={'Accept-Encoding': 'br, gzip;q=0.8'})
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        self.assertEqual(headers['Vary'], 'Accept-Encoding')
        self.assertEqual(int(headers['Content-Length']), len(raw))
        self.assertLess(len(raw), len(big))
        self.assertEqual(gzip.decompress(raw), big)
        status, headers, raw = self.get('/big.js', 'HEAD', headers={'Accept-Encoding': 'gzip'})
        self.assertEqual(raw, b'')
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        self.assertNotIn('Content-Encoding', self.get('/big.js', headers={'Accept-Encoding': 'gzip;q=0'})[1])
        self.assertNotIn('Content-Encoding', self.get('/app.js', headers={'Accept-Encoding': 'gzip'})[1])
        self.assertNotIn('Content-Encoding', self.get('/icon.png', headers={'Accept-Encoding': 'gzip'})[1])
        # Cache refreshes when the file changes.
        (self.web / 'lib' / 'vendor.js').write_bytes(big + b'//v2\n' * 300)
        raw = self.get('/lib/vendor.js', headers={'Accept-Encoding': 'gzip'})[2]
        self.assertTrue(gzip.decompress(raw).endswith(b'//v2\n'))

    def test_explicit_gzip_overrides_wildcard(self):
        big = b'const app = 1;\n' * 400
        (self.web / 'big.js').write_bytes(big)
        for value, accepted in [
            ('*;q=1, gzip;q=0', False),
            ('*;q=0, gzip;q=1', True),
            ('gzip;q=0, *;q=1', False),
            ('gzip;q=1, *;q=0', True),
        ]:
            with self.subTest(accept_encoding=value):
                status, headers, raw = self.get('/big.js', headers={'Accept-Encoding': value})
                self.assertEqual(status, 200)
                self.assertEqual(headers['Vary'], 'Accept-Encoding')
                self.assertIn('no-store', headers['Cache-Control'])
                self.assertEqual(int(headers['Content-Length']), len(raw))
                if accepted:
                    self.assertEqual(headers['Content-Encoding'], 'gzip')
                    self.assertEqual(gzip.decompress(raw), big)
                else:
                    self.assertNotIn('Content-Encoding', headers)
                    self.assertEqual(raw, big)

    def test_confinement(self):
        for path in ['/../secret', '/%2e%2e/secret', '/%252e%252e/secret', '/escape', '/%2fetc/passwd', '/dir/../../secret', '/missing.js', '/%00']:
            self.assertIn(self.get(path)[0], (400, 404), path)
        for path in ['/api/missing', '/api/missing.js', '/api']:
            self.assertEqual(self.get(path)[0], 400)

    def test_page_alias(self):
        (self.web / 'ai.html').write_text('<h1>machine entrance</h1>')
        self.node.web = StaticWeb(self.web, True, pages=self.config['web']['pages'])
        status, headers, raw = self.get('/ai')
        self.assertEqual(status, 200)
        self.assertEqual(raw, b'<h1>machine entrance</h1>')
        self.assertEqual(headers['Content-Type'], 'text/html; charset=utf-8')
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(headers['Cache-Control'], 'no-cache')
        self.assertEqual(self.get('/ai', headers={'If-None-Match': headers['ETag']})[0], 304)
        self.assertEqual(self.get('/ai', 'HEAD')[2], b'')
        self.assertEqual(self.get('/ai.html')[0], 200)
        self.assertEqual(self.get('/ai/')[1]['Location'], '/ai')
        for route in ['/ai/child', '/aix', '/%61i']:
            self.assertEqual(self.get(route)[0], 404)
        self.node.web.pages['/leak'] = 'escape'
        self.assertEqual(self.get('/leak')[0], 404)
        self.node.web.pages['/leak'] = '../secret'
        self.assertEqual(self.get('/leak')[0], 404)

    def test_ai_root_uses_storage_and_can_be_overridden(self):
        data = str(self.root / 'data')
        env = {'PUNKTO_WEB_ROOT': str(self.web), 'PUNKTO_DATA_DIR': data}
        self.assertEqual(load_config(environ=env)['web']['ai_root'], data + '/ai-views/current')
        config = self.root / 'overrides.yml'
        config.write_text('web: {ai_root: /custom/current}\n')
        self.assertEqual(load_config(config, environ=env)['web']['ai_root'], '/custom/current')
        self.assertEqual(load_config(config, environ={**env, 'PUNKTO_AI_ROOT': ''})['web']['ai_root'], '')
        legacy = {'PUNKTO_WEB_ENABLED': 'false', 'PUNKTO_DATA_DIR': 'state',
                  'PUNKTO_PUBLICATION_PATH': data + '/publication'}
        self.assertEqual(load_config(environ=legacy)['web']['ai_root'], str(Path.cwd() / 'state/ai-views/current'))

    def test_ai_snapshot_redirect_live_pointer_and_confinement(self):
        (self.web / 'ai.html').write_text('fallback entrance')
        current = self.root / 'current'
        self.node.web = StaticWeb(self.web, True, pages=self.config['web']['pages'], ai_root=current)
        self.assertEqual(self.get('/ai')[2], b'fallback entrance')
        self.assertEqual(self.get('/ai/')[1]['Location'], '/ai')
        query = '?next=%2F%2Fexample.test&line=%0d%0a&tag=a+b&tag=b'
        for method in ('GET', 'HEAD'):
            for uppercase in ('/AI', '/AI/'):
                code, headers, raw = self.get(uppercase + query, method)
                self.assertEqual((code, headers['Location'], raw), (307, '/ai' + query, b''))
                self.assertEqual(self.get(headers['Location'], method)[0], 200)
        self.assertEqual(self.get('/AI/other')[0], 404)
        for label in ('first', 'second'):
            view = self.root / label
            view.mkdir()
            (view / 'index.html').write_text(label)
            (view / 'index.json').write_text('{}')
            (view / 'escape').symlink_to(self.root / 'secret')
            temporary = self.root / 'pointer'
            temporary.symlink_to(view.name)
            temporary.replace(current)
            code, headers, raw = self.get('/ai')
            self.assertEqual((code, headers['Location'], raw), (307, '/ai/', b''))
            self.assertIn('no-store', headers['Cache-Control'])
            self.assertEqual(self.get('/ai/')[2].decode(), label)
            self.assertEqual(self.get('/ai/index.json')[1]['Content-Type'], 'application/json')
            for method in ('GET', 'HEAD'):
                for alias in ('/AI', '/AI/', '/ai'):
                    code, headers, raw = self.get(alias + query, method)
                    self.assertEqual((code, headers['Location'], raw), (307, '/ai/' + query, b''))
                    self.assertEqual(self.get(headers['Location'], method)[0], 200)
        self.assertEqual(self.get('/AI/index.json')[0], 404)
        for route in ('/ai/escape', '/ai/%2e%2e/secret', '/ai//index.json', '/ai/missing.json'):
            self.assertEqual(self.get(route)[0], 404, route)

    def test_ai_cache_by_representation_and_retained_route(self):
        self.node.web = StaticWeb(self.web, ai_root=self.root / 'view')
        view = self.root / 'view'
        raw = json.dumps({'value': 'body ' * 500}).encode()
        digest = sha256(raw).hexdigest()
        immutable = [f'pages/{digest}.json', f'html/{digest}.html',
                     f'publication/manifests/{digest}.json', f'publication/h/s/0/{digest}.json',
                     f'publication/records/{digest[:2]}/{digest}', f'publication/segments/{digest[:2]}/{digest}']
        mutable = ['index.html', 'index.json', 'discover.json', 'discover/ys.json', 'read/ys123_0.json',
                   'publication/root.json', f'full/{digest}.json', 'pages/' + '0' * 64 + '.json']
        for relative in immutable + mutable:
            file = view / relative
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(raw)
        for relative in immutable + mutable:
            with self.subTest(path=relative):
                path = '/ai/' + relative
                status, headers, body = self.get(path)
                self.assertEqual((status, body), (200, raw))
                expected = 'public, max-age=86400, immutable' if relative in immutable else 'no-cache'
                self.assertEqual(headers['Cache-Control'], expected)
                self.assertEqual(headers['ETag'], f'"{digest}"')
                self.assertEqual(self.get(path, headers={'If-None-Match': '*'})[0], 304)
        target = '/ai/index.json'
        status, headers, body = self.get(target, headers={'Accept-Encoding': 'gzip'})
        encoded_tag = f'"{sha256(body).hexdigest()}"'
        self.assertEqual((status, gzip.decompress(body)), (200, raw))
        self.assertEqual(headers['ETag'], encoded_tag)
        self.assertNotEqual(encoded_tag, f'"{digest}"')
        self.assertEqual(headers['Vary'], 'Accept-Encoding')
        head = self.get(target, 'HEAD', headers={'Accept-Encoding': 'gzip'})
        for key in ('ETag', 'Content-Length', 'Content-Encoding', 'Vary', 'Cache-Control'):
            self.assertEqual(head[1][key], headers[key])
        self.assertEqual(int(headers['Content-Length']), len(body))
        self.assertEqual(self.wire_body(target, 'HEAD', ['Accept-Encoding: gzip']), b'')
        condition = f'"nonmatching, opaque", W/{encoded_tag}'
        for method in ('GET', 'HEAD'):
            code, headers, body = self.get(target, method, headers={'Accept-Encoding': 'gzip', 'If-None-Match': condition})
            self.assertEqual((code, body), (304, b''))
            self.assertEqual(headers['ETag'], encoded_tag)
            self.assertEqual(headers['Vary'], 'Accept-Encoding')
            self.assertEqual(headers['Cache-Control'], 'no-cache')
            self.assertNotIn('Content-Length', headers)
            self.assertEqual(self.wire_body(target, method, ['Accept-Encoding: gzip', 'If-None-Match: ' + condition]), b'')
        self.assertEqual(self.get(target, headers={'If-None-Match': encoded_tag})[0], 200)
        self.assertEqual(self.get(target, headers={'Accept-Encoding': 'gzip', 'If-None-Match': f'"{digest}"'})[0], 200)
        (view / 'index.json').write_text('{}')
        self.assertEqual(self.get(target, headers={'If-None-Match': f'"{digest}"'})[0], 200)
        status, headers, _ = self.get('/ai/pages/' + '1' * 64 + '.json', headers={'If-None-Match': '*'})
        self.assertEqual(status, 404)
        self.assertNotIn('immutable', headers.get('Cache-Control', ''))

    def test_aliases(self):
        for path in ['/hello', '/health', '/ready', '/node/info', '/pull?q=' + quote('{"limit":1}')]:
            native = self.get(path)
            alias = self.get('/api' + path)
            self.assertEqual(native[0], alias[0])
            a, b = json.loads(native[2]), json.loads(alias[2])
            a.pop('metrics', None); b.pop('metrics', None)
            self.assertEqual(a, b)
        for path, body in [('/push', {'records': []}), ('/sync', {'peer': 'http://unconfigured.example', 'phase': 'push'})]:
            native = self.get(path, 'POST', body)
            alias = self.get('/api' + path, 'POST', body)
            self.assertEqual((native[0], native[2]), (alias[0], alias[2]))

    def test_disabled_and_config(self):
        self.node.web = StaticWeb(None, False, {'/publication': self.publication})
        self.assertEqual(self.get('/')[0], 400)
        self.assertEqual(self.get('/publication/root.json')[0], 200)
        for path in ('/nodes.json', '/api/nodes.json'):
            get = self.get(path)
            head = self.get(path, 'HEAD')
            self.assertEqual((get[0], head[0]), (200, 200))
            self.assertEqual(head[1]['Content-Type'], get[1]['Content-Type'])
            self.assertEqual(int(head[1]['Content-Length']), len(get[2]))
            self.assertEqual(self.wire_body(path, 'HEAD'), b'')
        self.assertNotEqual(self.get('/api/push', 'HEAD')[0], 200)
        self.assertEqual(self.wire_body('/api/push', 'HEAD'), b'')
        for value in ['0', 'false', 'no', 'off']:
            self.assertFalse(load_config(environ={'PUNKTO_WEB_ENABLED': value})['web']['enabled'])
        for root in ['relative', str(self.root / 'missing')]:
            with self.assertRaisesRegex(ValueError, 'web.root'):
                load_config(environ={'PUNKTO_WEB_ROOT': root})


if __name__ == '__main__':
    unittest.main()
