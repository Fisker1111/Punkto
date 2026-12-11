"""Disposable Punkti node with a read-only loopback endpoint and private stdin admission."""
import json
from pathlib import Path
import sys

repo = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(repo), str(repo / 'punkti_node')]
from punkti_node.config import load_config
from punkti_node.store import PersistentNode, Response
from punkti_node.web import StaticWeb


class FixtureNode(PersistentNode):
    def special_route(self, method, path, query, body=None):
        if method == 'POST':
            return Response(403, error='Fixture HTTP is read-only')
        return super().special_route(method, path, query, body)


config = load_config(environ={'PUNKTO_DATA_DIR': sys.argv[1], 'PUNKTO_WEB_ENABLED': 'false'})
config['network'].update(peers=[], advertise_url='')
config['bootstrap']['nodes'] = []
config['replication']['static_peers'] = []
config['node']['public_url'] = ''
config['write_safety'].update(min_free_bytes=0, max_data_bytes=4 * 1024 * 1024, max_http_bytes=16384)
node = FixtureNode(config)
publication = config['publication']
node.web = StaticWeb(None, False, {publication['serve_prefix']: publication['path']})
node.start(0, '127.0.0.1')
try:
    print(json.dumps({'port': node.server.server_port}), flush=True)
    while line := sys.stdin.buffer.readline(16385):
        if len(line) > 16384:
            break
        try:
            row = json.loads(line)
            with node.write_guard.admit('127.0.0.1', {'Content-Length': str(len(line))}, config['storage']['data_path']):
                raw = node.submit_records([row])
            print(json.dumps(raw), flush=True)
        except Exception:
            # Protocol content and diagnostics never become logs or instructions.
            print(json.dumps({'error': 'Fixture admission failed'}), flush=True)
finally:
    node.stop()
    node.durable.close()
