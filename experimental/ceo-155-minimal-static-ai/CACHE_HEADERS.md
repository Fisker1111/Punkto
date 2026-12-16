# Cache proposal — not deployed

Preserved per-route observations (`evidence/mirror_requests.json`): publication
root, manifests and h-shards returned `no-cache, no-store, must-revalidate`;
raw records returned `public, max-age=3600`. The orchestrator rechecked the live
entrance at 17:30 UTC on 2026-12-16: `no-cache, no-store, must-revalidate`.
No external recheck was needed for this offline continuation. These observations
must not be generalized into a blanket “all routes are no-store” statement.

`evidence/r2-cache.json` records a file-backed GET cache simulation over the new
export. First walk: 10 body fetches / 19,082 bytes in both policies. Second walk:
8 fetches / 18,516 bytes under the recorded baseline (raw records stay fresh),
versus 2 fetches / 4,887 bytes under the proposal (entrance + catalog revalidate).
New derived routes have no live observations: the baseline conservatively models
them as no-cache. This does not measure HTTP latency, validators/304s, headers,
compression or live cache behavior. The release candidate serves its routes with no-store by default.

Convenience addresses, including `discover/<prefix>.json`, `read/<h>.json` and
`.p2` aliases, are MUTABLE even though their bytes duplicate immutable pages.
Only byte-addressed targets qualify for immutable caching. Full atom JSON uses the raw record hash as its name and has its own representation, so it remains revalidated. Never mark all
of `publication/` immutable: its `root.json` is mutable.

Proposed header-only Caddy fragment, after the separate release gate mounts the
export at `/ai/` (not executed here):

```caddyfile
@aiMutable path /ai /ai/ /ai/ai.html /ai/ai-advanced.html /ai/index.html /ai/index.json /ai/full/* /ai/discover.json /ai/discover.html /ai/discover/* /ai/read/* /ai/publication/root.json
header @aiMutable {
    >Cache-Control "no-cache"
}
@aiImmutable path_regexp aiImmutable ^/ai/(pages/[0-9a-f]{64}\.json|html/[0-9a-f]{64}\.html|publication/(manifests/[0-9a-f]{64}\.json|h/([0123456789bcdefghjkmnpqrstuvwxyz]/){2,10}[0-9a-f]{64}\.json|records/[0-9a-f]{2}/[0-9a-f]{64}|segments/[0-9a-f]{2}/[0-9a-f]{64}))$
header @aiImmutable {
    >Cache-Control "public, max-age=86400, immutable"
}
```

This is a reviewable proposal, not a validated operational config. Deployment
must check actual handler ordering, response status handling (do not cache errors
as immutable), correct MIME types, Caddy syntax, and the mounted paths. Deferred
`>` assignment is intended to replace upstream Cache-Control at response time,
not add conflicting values. Immutable objects must be retained for their promised
freshness period. The generator currently retains all prior immutable objects and
entire generation directories; no storage eviction policy is implemented.

Rollback: remove these two matchers/header blocks through the existing deployment
workflow and reload the reviewed prior configuration. This restores previous
server headers, but **cannot revoke freshness already cached by clients**; keep
old immutable URLs available. Rollback republishes a retained source into the active directory so already-issued links from both generations remain available. No production config, DNS, server state or deployment
was changed here. Validate compression separately; no custom decoder is required.
