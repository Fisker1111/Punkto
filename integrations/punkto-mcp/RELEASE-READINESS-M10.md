# M10 release readiness

Audit: **2026-12-01 UTC**, local source and offline fixtures only. PASS is scoped
to the stated check, not release or deployment approval. Historical live M9
observations remain in [RELEASE-READINESS-M9.md](RELEASE-READINESS-M9.md) unchanged;
none were re-measured or re-claimed here.

| Item | Status | Evidence | Notes |
| --- | --- | --- | --- |
| Null Island discovery | PASS | Offline discovery tests | First entry is s00000000000_0 / welcome_conversation; default and clamped counts remain 5; zero upstream fetches. Catalog snapshot unchanged. |
| Spatial decoding | PASS | Offline Null Island fixture | Existing decode_xy values preserved without rounding; centre and bounds, canonical string z and ellipsoidal-height note exposed only by read_place. |
| Signer provenance | PASS | Offline metadata, read_place and get_record assertions | Public key equals hex(unb64(atom.pk)); algorithm preserved; signature_verification is not_performed_by_adapter. No new signature bytes; opt-in raw bytes preserved exactly. |
| Reply navigation | PASS | Offline Null Island root/reply fixture | Parent SHA-256 and URL resolve from the full leaf, including a parent beyond limit; no extra fetch. Root has neither navigation field. |
| Compatibility | PASS | Existing regression coverage | Three tools, arguments, annotations, errors and limits unchanged; trust note extended. Discovery response-size bounds retained. |
| Local installation | PASS | Node v26.9.0; npm ci | Added 117 packages; npm reported 22 packages seeking funding and blocked install scripts for core-js-pure, esbuild and workerd. |
| Local tests | PASS | npm test; individual test-file runs | npm test reports 4 file-level tests, 4 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo. Individual cases: adapter 35, M3 8, M6 7, M7 39; total 89 pass, 0 fail, 0 cancelled, 0 skipped, 0 todo. Offline mocks only. |
| Syntax and patch checks | PASS | node --check on all three changed .js files; git diff --check | Allowed-path status checked before commit; root spec deleted. |
| Live M10 behaviour / exact-commit CI | UNVERIFIED | No live M10 audit or deployment | Local results do not establish remote CI or deployed behaviour. |
| Catalog staleness | OPEN | Carried forward from M9 | Manual curation, no automatic refresh; snapshot seq 14, checked_at 2026-11-07T13:05:00Z. Re-check after node parity rollout. |
| Cloudflare WAF 1010 | OPEN | Carried forward from M9 | Historical Python-urllib* blocking remains unresolved here; no WAF change or new live claim. |
| Browser-origin support | OPEN | Carried forward from M9 | Historical preflight/origin limitations remain; no routing or origin-policy changes. |
| Publication snapshot divergence | OPEN | Carried forward from M9 | Fallback may return a different snapshot from catalog metadata; no node-parity work performed. |
| Runtime metrics and degraded-node behaviour | UNVERIFIED | No live measurements | No performance, CPU, cost or live fallback claim. Duplicate response overhead remains. |
| Deployment and rollback | UNVERIFIED | This change does not deploy | Existing separately approved operator workflow remains applicable; no deployment or rollback exercised. |

## Open items for Founder approval

WAF restrictions, browser-origin support and node parity require separate
operational work, as described in M9. Live M10 acceptance remains open until a
separately approved deployment and verification; catalog freshness must be
rechecked against the publication used by the client.

## Scope of this change

Adapter-only additive spatial and signer metadata, parent-record navigation,
Null Island-first catalog, tool descriptions, tests and documentation. No new
tool, argument, endpoint, error code, signature verification, write path or
protocol change. No deployment, Cloudflare/Caddy/DNS change or PR creation.
