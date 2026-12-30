"""Protocol-neutral, confined static serving for an optional bundled UI."""
import gzip
from hashlib import sha256
from pathlib import Path
import re
from urllib.parse import quote, unquote

# Shared by retained byte-addressed AI files and the existing vendored /lib/ policy.
IMMUTABLE_CACHE_CONTROL = 'public, max-age=86400, immutable'
NO_STORE = 'no-cache, no-store, must-revalidate'
GZIP_SUFFIXES = ('.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.map', '.webmanifest')
GZIP_MIN_BYTES = 1024
AI_IMMUTABLE = re.compile(
    r'/(?:pages/|replies/|publication/manifests/|publication/h/(?:[0123456789bcdefghjkmnpqrstuvwxyz]/){2,10})[a-f0-9]{64}\.json'
    r'|/clients/[a-f0-9]{64}\.mjs'
    r'|/html/[a-f0-9]{64}\.html'
    r'|/publication/(?:records|segments)/([a-f0-9]{2})/\1[a-f0-9]{62}'
)
ENTITY_TAG = re.compile(r'(?:^|,)[ \t]*(?:W/)?("[\x21\x23-\x7e\x80-\xff]*")[ \t]*(?=,|$)')


class StaticWeb:
    SPA_PREFIXES = ('/p/',)
    MIME = {'.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
            '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
            '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
            '.map': 'application/json', '.txt': 'text/plain', '.wasm': 'application/wasm',
            '.woff': 'font/woff', '.woff2': 'font/woff2', '.jpg': 'image/jpeg'}

    def __init__(self, root=None, spa_fallback=False, mounts=None, pages=None, *, ai_root=None):
        self.root = Path(root).resolve() if root else None
        self.spa_fallback = spa_fallback
        self.pages = dict(pages or {})
        # Keep the current pointer unresolved until each static request.
        self.ai_root = Path(ai_root) if root and ai_root else None
        self.mounts = []
        for prefix, directory in (mounts or {}).items():
            if not isinstance(prefix, str) or not prefix.startswith('/') or (prefix != '/' and prefix.endswith('/')):
                raise ValueError('mount prefix')
            self.mounts.append((prefix, Path(directory).resolve()))
        self.mounts.sort(key=lambda item: len(item[0]), reverse=True)
        self._gzip_cache = {}

    def _gzipped(self, target, raw):
        """Return gzip bytes for ``target``, cached per (path, mtime, size)."""
        stat = target.stat()
        key = str(target)
        stamp = (stat.st_mtime_ns, stat.st_size)
        cached = self._gzip_cache.get(key)
        if cached and cached[0] == stamp:
            return cached[1]
        body = gzip.compress(raw, compresslevel=6, mtime=0)
        self._gzip_cache[key] = (stamp, body)
        return body

    @staticmethod
    def _accepts_gzip(handler):
        headers = getattr(handler, 'headers', None)
        value = headers.get('Accept-Encoding', '') if headers is not None else ''
        accepted = {}
        for part in value.split(','):
            token, _, params = part.strip().partition(';')
            token = token.strip().lower()
            if token in ('gzip', '*'):
                q = params.strip().lower()
                accepted.setdefault(token, not (q.startswith('q=') and q[2:].strip() in ('0', '0.0', '0.00', '0.000')))
        # An explicit gzip preference takes precedence over the wildcard.
        return accepted.get('gzip', accepted.get('*', False))

    def _resolve(self, root, decoded):
        if not decoded.startswith('/') or decoded.startswith('//') or '\\' in decoded or '\x00' in decoded or '..' in decoded.split('/') or '%' in decoded:
            return None
        target = (root / decoded.lstrip('/')).resolve()
        if not target.is_relative_to(root):
            return None
        return target

    def _serve_path(self, handler, root, decoded, spa_fallback=False, page_alias=False, cacheable_lib=False, *, ai_view=False):
        target = self._resolve(root, decoded)
        if target is None:
            handler.send_error(404)
            return True
        if decoded.endswith('/'):
            target = (target / 'index.html').resolve()
        if not target.is_file() and spa_fallback and decoded.startswith(self.SPA_PREFIXES):
            target = (root / 'index.html').resolve()
        if not target.is_relative_to(root) or not target.is_file():
            handler.send_error(404)
            return True
        raw = target.read_bytes()
        compressible = page_alias or target.suffix in GZIP_SUFFIXES
        encoded = compressible and len(raw) >= GZIP_MIN_BYTES and self._accepts_gzip(handler)
        body = raw
        if encoded:
            body = gzip.compress(raw, compresslevel=6, mtime=0) if ai_view else self._gzipped(target, raw)
        status = 200
        etag = None
        if ai_view:
            digest = sha256(raw).hexdigest()
            immutable = AI_IMMUTABLE.fullmatch(decoded) and Path(decoded).stem == digest
            cache_control = IMMUTABLE_CACHE_CONTROL if immutable else 'no-cache'
            etag = f'"{sha256(body).hexdigest() if encoded else digest}"'
            conditions = ','.join(handler.headers.get_all('If-None-Match', []))
            if conditions.strip() == '*' or etag in ENTITY_TAG.findall(conditions):
                status = 304
        elif page_alias or (target.suffix in ('.html', '.js', '.mjs', '.json') and not cacheable_lib):
            cache_control = NO_STORE
        elif cacheable_lib:
            cache_control = IMMUTABLE_CACHE_CONTROL
        else:
            cache_control = 'public, max-age=3600'
        handler.send_response(status)
        if status == 200:
            handler.send_header('Content-Type', 'text/html; charset=utf-8' if page_alias else self.MIME.get(target.suffix, 'application/octet-stream'))
            handler.send_header('Content-Length', str(len(body)))
        if encoded:
            handler.send_header('Content-Encoding', 'gzip')
        if compressible:
            handler.send_header('Vary', 'Accept-Encoding')
        if etag is not None:
            handler.send_header('ETag', etag)
        handler.send_header('X-Content-Type-Options', 'nosniff')
        handler.send_header('Cache-Control', cache_control)
        handler.end_headers()
        if status == 200 and handler.command != 'HEAD':
            handler.wfile.write(body)
        return True

    @staticmethod
    def _redirect(handler, location, query):
        if query:
            location += '?' + quote(query, safe="!$&'()*+,/:;=?@%[]")
        handler.send_response(307)
        handler.send_header('Location', location)
        handler.send_header('Cache-Control', NO_STORE)
        handler.send_header('Content-Length', '0')
        handler.end_headers()
        return True

    def serve(self, handler, path, query=''):
        if handler.command not in ('GET', 'HEAD'):
            return False
        decoded = unquote(path)
        if decoded == '/api' or decoded.startswith('/api/'):
            return False
        uppercase_entrance = path in ('/AI', '/AI/')
        if self.ai_root and (uppercase_entrance or path == '/ai' or path.startswith('/ai/')):
            root = self.ai_root.resolve()
            if (root / 'index.html').is_file() and (root / 'index.json').is_file():
                if uppercase_entrance or path == '/ai':
                    return self._redirect(handler, '/ai/', query)
                target = '/latest.html' if path == '/ai/latest' else decoded[len('/ai'):]
                return self._serve_path(handler, root, target, ai_view=True)
        if self.root and '/ai' in self.pages and (uppercase_entrance or path == '/ai/'):
            return self._redirect(handler, '/ai', query)
        for prefix, root in self.mounts:
            if decoded == prefix or decoded.startswith(prefix + '/'):
                relative = decoded[len(prefix):] or '/'
                if not relative.startswith('/'):
                    relative = '/' + relative
                return self._serve_path(handler, root, relative, spa_fallback=False)
        if self.root is None:
            return False
        if path in self.pages:
            return self._serve_path(handler, self.root, '/' + self.pages[path], page_alias=True, ai_view=path == '/ai')
        if path in ('/ai.html', '/ai-advanced.html'):
            return self._serve_path(handler, self.root, decoded, ai_view=True)
        return self._serve_path(handler, self.root, decoded, spa_fallback=self.spa_fallback,
                                cacheable_lib=decoded.startswith('/lib/'))
