# Cache policy for the static AI view

The bundled `punkti_node.web.StaticWeb` handler applies this policy to successful
responses from the guarded `/ai/` export and its bundled entrance fallback.

| Resource | Cache-Control |
| --- | --- |
| Entrances, catalog, Discover and Read aliases (including continuations), and copied `publication/root.json` | `no-cache` |
| `full/<raw-R-sha256>.json` | `no-cache` |
| `pages/<sha256>.json`, `html/<sha256>.html`, and copied publication manifests, h-shards, records and segments whose decoded bytes match their path digest | `public, max-age=86400, immutable` |

Full-atom JSON names identify the original binary record, so the JSON
representation revalidates. Missing responses do not receive immutable caching.
The canonical `/publication/` mount and PWA assets retain their existing policy.

Strong ETags hash the selected response body. A gzip response has its own tag
and length. Compressible responses vary by `Accept-Encoding`. Matching
`If-None-Match` on GET or HEAD returns a bodyless `304` with the selected tag and
cache policy. HEAD on a fresh representation reports its GET length and sends
no body.

Before activating an image with this policy, use the existing `publish.mjs`
guard to validate the candidate against the actual serving view and preserve
all issued immutable files. Verify public cache headers, variants, conditional
requests and retained bytes after cutover. Rollback uses that same guarded path
to republish the previous source while retaining objects from both generations.
Reverting headers cannot revoke freshness already cached by clients. Keep
issued URLs available through the announced freshness window.
[Release runbook](../../docs/static-ai-publication.md)

The earlier file-backed cache simulation is preserved in `evidence/r2-cache.json`.
It estimated second-walk fetches and body sizes without making HTTP requests or
measuring validators, compression, or production behaviour.
