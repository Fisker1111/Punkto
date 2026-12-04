"""HTTP-only independent-store proof; no DNS, TLS, proxies or founder origins."""
from contextlib import ExitStack
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import socket
import threading
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener

from punkti_node import test_publication as helpers
from punkti_node import test_two_node_parity as parity
from punkti_node.carrier import State, validate
from punkti_node.mesh import Node, wire
from punkti_node.publication import Publisher, PublicationReadError, digest, object_path
from punkti_node.store import PersistentNode
from support import fixture


class HTTPOnlyProofTests(unittest.TestCase):
    close_nodes = helpers.PublicationTests.close_nodes
    config = helpers.PublicationTests.config
    node = helpers.PublicationTests.node
    snapshot = parity.TwoNodeParityTests.snapshot
    runtime_cycles = parity.TwoNodeParityTests.runtime_cycles

    def setUp(self):
        helpers.PublicationTests.setUp(self)
        resolve, connect = socket.getaddrinfo, socket.socket.connect
        self.urls = []
        violations = []
        # Runtime logs exceptions; keep forbidden attempts fatal to the test
        # even if a worker catches the assertion and later makes progress.
        self.addCleanup(self.assertEqual, violations, [])

        def require(condition, message):
            if not condition:
                violations.append(message)
                raise AssertionError(message)

        opener = build_opener(ProxyHandler({}))
        original_open = opener.open

        def numeric_resolve(host, *args, **kwargs):
            require(host == '127.0.0.1', 'DNS/non-loopback forbidden: ' + str(host))
            return resolve(host, *args, **kwargs)

        def numeric_connect(sock, address):
            require(address[0] == '127.0.0.1', 'non-loopback forbidden: ' + str(address))
            return connect(sock, address)

        def http_open(request, *args, **kwargs):
            url = request if isinstance(request, str) else request.full_url
            require(url.startswith('http://127.0.0.1:'), 'non-HTTP/numeric URL: ' + url)
            require(urlsplit(url).path not in ('/hello', '/push', '/pull', '/sync'),
                    'dynamic mesh URL: ' + url)
            self.urls.append(url)
            return original_open(request, *args, **kwargs)

        # Guard the actual runtime replication operation. The worker's separate
        # sync_known() with peers=[] is a no-op, outside static replication.
        replicate = PersistentNode.replicate_publication

        def static_only(node, base):
            with ExitStack() as stack:
                for name in ('pull', 'push_to', 'connect', 'sync_known'):
                    def forbidden(*args, method=name, **kwargs):
                        require(False, 'dynamic mesh during replication: ' + method)
                    stack.enter_context(patch.object(Node, name, side_effect=forbidden))
                return replicate(node, base)

        for target, replacement in (
            ('socket.getaddrinfo', numeric_resolve),
            ('socket.socket.connect', numeric_connect),
            ('urllib.request._opener', opener),
        ):
            self.enterContext(patch(target, replacement))
        self.enterContext(patch.object(opener, 'open', http_open))
        self.enterContext(patch.object(PersistentNode, 'replicate_publication', static_only))

    def independent_config(self, node):
        config = node.config
        self.assertFalse(config['web']['enabled'])
        self.assertEqual(config['network']['peers'], [])
        self.assertEqual(config['bootstrap']['nodes'], [])
        origins = config['network']['peers'] + config['replication']['static_peers'] + [
            config['network']['advertise_url'], config['node']['public_url']]
        for origin in origins:
            for founder in ('punkto.xyz', 'www.punkto.xyz', 'node1.punkto.xyz',
                            'node2.punkto.xyz', 'ghcr.io'):
                self.assertNotIn(founder, origin)
            if origin:
                self.assertTrue(origin.startswith('http://127.0.0.1:'))

    def assert_records(self, node, raws):
        expected = {(validate(raw).address, digest(raw)) for raw in raws}
        self.assertEqual({(mid, digest(entry.raw)) for mid, entry in node.store.items()}, expected)
        self.assertEqual({mid: entry.raw for mid, entry in node.store.items()},
                         {validate(raw).address: raw for raw in raws})
        for entry in node.store.values():
            self.assertEqual(validate(entry.raw).state, State.VALID)

    def test_http_only_static_replication_blocks_founder_origins(self):
        a, b = self.node('publisher-a'), self.node('replicator-b')
        raws = [fixture(i) for i in range(1, 4)]
        self.assertNotEqual(a.durable.path, b.durable.path)
        self.assertNotEqual(a.epoch, b.epoch)
        a.submit_records([wire(raw) for raw in raws])
        a.stop()
        self.assertIsNone(a.server)

        # Reserve a port without listening: failure is immediate and cannot
        # accidentally hit another process before the static source starts.
        reservation = self.enterContext(socket.socket())
        reservation.bind(('127.0.0.1', 0))
        address = reservation.getsockname()
        base = f'http://127.0.0.1:{address[1]}'
        b.config['replication']['static_peers'] = [base]
        for node in (a, b):
            self.independent_config(node)
        b.after_sync()
        before = self.snapshot(b)
        epoch = b.epoch
        with self.assertLogs('punkti_node.runtime', level='WARNING') as logs:
            self.runtime_cycles(b)
        self.assertTrue(any('static replication failed' in line for line in logs.output))
        self.assertEqual(self.snapshot(b), before)
        self.assert_records(b, [])
        b = PersistentNode(b.config)
        self.nodes.append(b)
        self.assertEqual(b.epoch, epoch)
        reservation.close()

        class Handler(SimpleHTTPRequestHandler):
            def log_message(self, *_):
                pass

        server = ThreadingHTTPServer(address, partial(Handler, directory=a.config['publication']['path']))
        self.addCleanup(server.server_close)
        thread = threading.Thread(target=server.serve_forever,
                                  kwargs={'poll_interval': 0.02}, daemon=True)
        thread.start()
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.assertEqual(b.config['replication']['static_peers'], [base])
        self.runtime_cycles(b)
        self.assert_records(b, raws)
        stable = self.snapshot(b)

        b.stop()
        b.durable.close()
        restarted = PersistentNode(b.config)
        self.nodes.append(restarted)
        self.assertEqual(restarted.epoch, epoch)
        self.independent_config(restarted)
        self.assert_records(restarted, raws)
        self.assertEqual(self.snapshot(restarted), stable)
        self.runtime_cycles(restarted)
        self.assert_records(restarted, raws)
        self.assertEqual(self.snapshot(restarted), stable)
        self.assertTrue(self.urls)
        paths = [urlsplit(url).path for url in self.urls]
        for prefix in ('/root.json', '/manifests/', '/h/', '/records/'):
            self.assertTrue(any(path.startswith(prefix) for path in paths), prefix)

    def test_http_only_hostile_records_leave_fresh_store_unchanged(self):
        b = self.node('fresh-b2')
        raw = fixture(1)
        broken = raw[:-1] + bytes([raw[-1] ^ 1])
        self.assertEqual(validate(broken).address, validate(raw).address)
        self.assertEqual(validate(broken).state, State.PROVENANCE)
        hostile = self.root / 'hostile'
        with patch('punkti_node.publication.carrier.validate', return_value=validate(raw)):
            Publisher(hostile).publish([broken])
        before = self.snapshot(b)
        with helpers._StaticSource(hostile) as source:
            b.config['replication']['static_peers'] = [source.url]
            self.independent_config(b)
            b.replicate_publication(source.url)
            self.assertEqual(self.snapshot(b), before)
            self.assert_records(b, [])
            (hostile / object_path('records', digest(broken))).write_bytes(raw)
            with self.assertRaisesRegex(PublicationReadError, 'corrupt object'):
                b.replicate_publication(source.url)
            self.assertEqual(self.snapshot(b), before)
            self.assert_records(b, [])
        self.assertTrue(self.urls)


if __name__ == '__main__':
    unittest.main()
