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
| Catalog staleness | RE-CHECKED 2026-12-08 | Independent read-only audit (CEO-OS #83) | Catalog snapshot (head c77ba862…, seq 14, checked_at 2026-11-07T13:05:00Z) equals the canonical apex root exactly; all 6 catalog record SHA-256 values resolve via get_record on both endpoints (12/12 digest checks). Manual curation, no automatic refresh; the re-check is reproducible with scripts/recheck-m10.mjs. |
| Cloudflare WAF 1010 | OPEN | Live UA-boundary audit 2026-12-08 | Both endpoints still deny User-Agent Python-urllib* with HTTP 403 error_code 1010; python-httpx, python-requests, curl, node, Mozilla, custom and empty UAs all return 200. Edge-level Cloudflare rule; the Worker never sees the request, so no Worker-code fix exists. README client guidance added in this change; relaxing the rule remains a Founder operational decision. |
| Browser-origin support | OPEN | Carried forward from M9 | Historical preflight/origin limitations remain; no routing or origin-policy changes. |
| Publication snapshot divergence | OPEN (quantified) | Live audit 2026-12-08 | Apex root seq 14 vs test2 root seq 16; the two manifest indexes are deep-equal and only seq/prev chain metadata differ (content-identical re-publication on test2). read_place reports per-response origin, publication_root, root_seq and fetch accounting; three consecutive read_place calls per endpoint all resolved from the apex origin at seq 14. discover_places remains an offline catalog snapshot by design. |
| Runtime metrics and degraded-node behaviour | PARTIAL | Wall-clock latency measured 2026-12-08 | Independent-client latency: discover_places 82–241 ms, read_place 126–457 ms (apex) / 168–351 ms (direct), get_record 86–328 ms; zero transport errors across ~40 read-only calls. Worker CPU-time and degraded-fallback metrics still require the Cloudflare dashboard (Founder). Duplicate response overhead remains. |
| Deployment and rollback | UNVERIFIED | This change does not deploy | Existing separately approved operator workflow remains applicable; no deployment or rollback exercised. |

## Open items for Founder approval

WAF restrictions, browser-origin support and node parity require separate
operational work, as described in M9. Live M10 acceptance remains open until a
separately approved deployment and verification; catalog freshness must be
rechecked against the publication used by the client.

## 2026-12-08 re-check (CEO-OS #83)

Independent read-only audit of both live endpoints with a stdlib-Python
JSON-RPC client: tools/list, discover_places, read_place (3x per endpoint),
get_record for all 6 catalog digests on both endpoints, typed-error edges,
405/404/406 protocol edges, UA-boundary probes and wall-clock latency. Results
are folded into the table above. No deployment, no WAF change, no catalog
content change, no tool schema change. Reproducible re-check tool:
`node scripts/recheck-m10.mjs` (read-only; see the script header).

Remaining strategic decisions (Founder/operations, not adapter code):

1. WAF rule for `Python-urllib*` signatures: relax or keep. Keep + the README
   guidance above keeps blank agents working with any non-urllib User-Agent.
2. Catalog refresh vs node parity: apex (canonical) is at seq 14 and matches
   the catalog; test2 has re-issued the same content at seq 16. Decide whether
   the catalog is refreshed only after the two nodes converge on one head.
3. Worker CPU-time metrics and live degraded-fallback behaviour remain
   dashboard/operations items.

## Scope of this change

Adapter-only additive spatial and signer metadata, parent-record navigation,
Null Island-first catalog, tool descriptions, tests and documentation. No new
tool, argument, endpoint, error code, signature verification, write path or
protocol change. No deployment, Cloudflare/Caddy/DNS change or PR creation.
