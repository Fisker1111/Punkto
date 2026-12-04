# Issue #80: v0.6 signing integration and identity baseline

Reviewed base: `d166f99d74fd3d6558e17f98c9782e787bbb92ef` (`origin/main`).
Date: 2026-12-04. Branch: `verify/issue80-v06-signing`.
The explicit Issue #80 task supersedes the older orb-polish HOLD handoff for this
isolated verification. No application, protocol, deployment, or identity-design
change was needed. Only this report and one isolated test are added.

## Served builds

Read-only HTTPS GETs independently repeated on 2026-12-04. Hashes are SHA-256 of
response bytes. Apex files also compared byte-for-byte to this base's local files.

| Host | Path | SHA-256 | Evidence |
|---|---|---|---|
| punkto.xyz | /app.js | `c90aa17d5e08821bca614f87cfcdd0ae90f5e3f0cd583b3b9415c36cbcb837fa` | Identical to main |
| punkto.xyz | /punkti/carrier.js | `5083c2a28b4bd0b06ee6ff5b269ac62076ecd7313a476f7eab16c9c7ca64aaeb` | Identical to main |
| punkto.xyz | /punkti/submit.js | `4e7588ff37c94e2bb98e60cfd1fb9447985967f87c2ba85f1ceef88f35bc23b6` | Identical to main |
| punkto.xyz | /sync/punkti-client.js | `02e8bcc22e4a3672f5cc6082888a232ebd92e920c515be26418e3c5374320816` | Identical to main |
| node1.punkto.xyz | /app.js | `bf72b339f5d5c7f51cfacd55383acfefcc825cf4d0734949ad1eb3cfcf6282f3` | Identical to `d05c55ea0ae54b177ab69c008c7b14188fa763b6:pwa/app.js` |
| node2.punkto.xyz | /app.js | `f7e4b20e0b9bcf0b0298a6104f26374019af95ba43d6795362d636d7f1760f8c` | Identical to `653b79049c0abd4d2105302701a8c54585d35611:pwa/app.js` |

History attribution compared each served app.js against `git show <commit>:pwa/app.js`
for the commits listed by `git log --all --format=%H -- pwa/app.js`. These are
matching file-change commits, not proof of the complete deployed tree's SHA.
The normative spec additionally supplies carrier.js 404s on both bare nodes and
node1 key-management.js hash prefix `4f67b40e...` matching main; those observations
are supplied baseline evidence, not independently repeated measurements here.

`deploy/README.md:22` describes the current single-container reference architecture:
common PWA and Punkti node, same-origin `/submit` and `/publication/*`.
`deploy/docker-compose.yml:15` uses that combined image.
`deploy/README.md:65` explicitly labels node1/node2 Caddy files historical.
Those historical files serve `/srv` and proxy legacy `/atom` routes
(`deploy/node1/Caddyfile:4`, `deploy/node2/Caddyfile:1`). Node1's bare hostname
imports the same historical site as apex; node2 imports the historical site too.
Thus these templates explain a legacy serving arrangement but do not establish
an intentional, current exception keeping bare hostnames on legacy software.
The README explicitly says production truth lives on each node; no server state
was accessed to infer more.

Bounded recommendation: the operations/review lane should decide whether bare
hostnames should retain a clearly identified legacy app or serve the reviewed
combined v0.6 runtime, then verify exact image and routing under a separate
authorized deployment task. Do not mix the legacy PWA with v0.6 API assumptions.
No deployment config was changed here.

## Signing and submission trace

`pwa/index.html:33` loads key-management.js; `:2166` loads the app module.

All locations below refer to the reviewed base unless a historical commit is
explicitly named. These are signing/verification entry points in first-party PWA
and node code; vendored crypto implements the underlying primitives.

| Entry | File:line | Reachability and meaning |
|---|---|---|
| UI client and origin | `pwa/app.js:53`, `:62`, `:68` | Apex uses `createPunktiClient` at the page origin |
| Payload serialization | `pwa/app.js:260`, `:662`, `:792` | `stableJson` serializes application payload into `x_payload`; it is not the carrier signing canonicalizer |
| Identity guard | `pwa/app.js:731` | Despite its name, `signAtomForSubmit` only requires an identity and returns the atom |
| Reply/create submission | `pwa/app.js:670`, `:801` | `punktiClient.pushAtom` |
| Carrier mapping and submission | `pwa/sync/punkti-client.js:130`, `:204`, `:208` | Maps payload into x, preserves h, normalizes existing identity key, calls submit client |
| v0.6 signing entry | `pwa/punkti/submit.js:34`, `:37`, `:54` | `encodeRecord`, then POST `/submit` with address, SHA256(R), base64 R |
| C | `pwa/punkti/carrier.js:146`; `punkti_node/carrier.py:68` | Binary length-prefixed fields; refs count; sig excluded; h required and included |
| S | `pwa/punkti/carrier.js:251`, `:290` | `PUNKTI-L3-SIGN\0 || C`, signed with vendored NaCl Ed25519 |
| MID | `pwa/punkti/carrier.js:264`; `punkti_node/carrier.py:206` | SHA256(`PUNKTI-L3-MID\0 || C`), namespace `punkti/0.6:` |
| R and decode | `pwa/punkti/carrier.js:268`, `:291`, `:304`; `punkti_node/carrier.py:130`, `:137` | LP(C) || LP(sig); canonical decode and byte framing |
| v0.6 verify | `pwa/punkti/carrier.js:354`, `:381`; `punkti_node/carrier.py:199`, `:210` | Recompute C/MID, verify Ed25519 over S |
| Read-side checks | `pwa/punkti/reader.js:408`; `punkti_node/store.py:267` | Verify record and reject wrapper MID/h mismatch (reader), address/digest mismatch (submit) |
| Legacy canonical/sign/verify | `pwa/key-management.js:2201`, `:2217`, `:2230` | Sorted JSON, sig excluded, pubkey included; exposed on window at :2243; no call from current app.js |
| Legacy relay ID/signature verify | `relay/relay.py:585`, `:593`, `:612`, `:629` | Sorted JSON bytes, SHA256 ID, Ed25519 verification; legacy `/atom` path |
| Legacy atom ID helper | `pwa/protocol/atom-id.js:7`, `:32` | Sorted JSON hash; not v0.6 MID computation |
| Exact link identity | `pwa/protocol/exact-link.js:16`, `:25`, `:41`, `:49` | Prefers namespace-qualified MID; accepts legacy 64-hex IDs, with legacy hashing fallback; no signing |
| UI read identity mapping | `pwa/sync/punkti-client.js:60`, `:74` | Verified record MID becomes atom_id/mid, so exact links preserve v0.6 identity |
| CLI signing | `pwa/punkti/cli.mjs:102`; `pwa/punkti/punkto-reply.mjs:175` | Non-UI tools use the same submit/carrier path; reply helper directly encodes and checks acknowledgement |
| Agent signing | `pwa/ai-first/agent.mjs:159`, `:160` | Non-UI agent submits through createSubmitClient and the same v0.6 carrier |
| Agent verification | `pwa/ai-first/agent.mjs:132` | Non-UI agent verifies Ed25519 over the same signingInput(C) |
| Recovery/export/import | `pwa/key-management.js:2090`, `:2130`, `:2175`, `:2185` | Existing PBKDF2 mnemonic derivation, NaCl key generation, pubkey/author ID consistency checks |

Historical bare-node routes:

- node1 matching commit `d05c55e`: `pwa/app.js:51` imports network-client;
  `:640`/`:647` calls `window.signAtom` for create/replies.
- node2 matching commit `653b790`: `pwa/app.js:27` imports network-client;
  `:1242`/`:1249` calls `window.signAtom`.
- Those historical clients post legacy `/atom` at `pwa/sync/network-client.js:18`
  in each matching commit; they do not call v0.6 encodeRecord.
  The legacy network-client module no longer exists on current main.

The #73 claims quoted in the normative task are confirmed with these current
locations: v0.6 uses binary canonical signing; legacy uses sorted JSON; app.js
stableJson serializes the payload. A claim that the current apex v0.6 path signs
using legacy sorted JSON would be false. The served bare-node apps explain that
path discrepancy. The review-only experimental evidence tree was not modified.

## New test and evidence limits

`node pwa/test-v06-signing-baseline.mjs` executes the unchanged key-management.js
in a Node VM with a minimal window object, Node WebCrypto, TextEncoder,
Uint8Array, base64 functions, console, and the repository's vendored NaCl.
It uses the public 12-word `abandon ... about` fixture and a second constant
fixture seed. It exercises recovery, JSON export/import, identical key/author ID,
and rejection of mismatched backup pubkey/author ID. It does not exercise DOM,
IndexedDB persistence, backup download/upload dialogs, or clipboard flows.

It signs an anchored Unicode-text fixture, checks decode/re-encode identity,
uses the actual submission serializer with an injected transport (no network),
then passes R to Python for independent C/S/R, MID, h and signature checks.
Python calls real PersistentNode admission in disposable worktree-local storage.
Both validators and node admission reject wrong-key signatures, changed x and
changed valid h without re-signing. A mutated wrapper MID is rejected by node
admission. MID is computed from C, not a mutable field inside R; therefore this
negative case belongs at the wrapper boundary. Existing publication suites also
exercise read-side consistency. No cryptographic primitive is reimplemented.

No verified integration defect was found in the exercised scope. No production
code changes or CI edits were needed. The repo uses explicit per-suite CI lists;
no local instruction requires adding this focused verification to them. Local
passing results are not a claim that CI ran on the eventual pushed SHA.

Manual verification: inspected current and historical paths and compared served
bytes using read-only HTTPS. No interactive browser UX test, live publishing,
real identity, SSH, deployment, or server configuration access was performed.
The legacy relay suite was not run: no relay/protocol implementation changed.

## Bounded next identity milestone

Use the accepted BRTH evidence supplied in the task as the ceiling for claims:
CEO-OS #10 R1 has a 37-byte private capsule BRQ1S and 2693-byte public descriptor
BRQ1D, with binding unproven. CEO-OS #40 R2 leaves physical scanning untested and
the binding audit pending. These facts do not establish a binding between those
artifacts and a Punkto author key.

Propose a fixture-only acceptance checklist linking the existing recovery and
signing evidence to the already-owned R1/R2 evidence review. Define what evidence
the existing binding audit must supply before any product claim of identity
binding is accepted. Do not design a new trust system or duplicate physical QR
implementation/testing owned by #40. Physical scan success and binding audit
remain unresolved gates. Separately require an explicit consent review covering
what identity/public descriptor association is exposed and what a person agrees
to publish; cryptographic control of a key is not consent or physical presence.
No production post-quantum readiness or forward-secrecy claim follows from these
fixtures. No real capsule, descriptor, or recovery material is used here.

## Exact validation commands and captured output

Runtime: Node `v26.9.0`, Python `3.14.9`; existing dependencies were sufficient.
Commands below run from the worktree root. Standard output and standard error
are captured together, unchanged; exit statuses are recorded separately.

```sh
node pwa/test-punkti-vectors.mjs
```

```text
XY_Z: 211 assertions passed; carrier: 18 fixtures byte-identical; JS==Python: OK
carrier assertions: 288
```

Exit status: 0.

```sh
node pwa/test-punkti-publication.mjs
```

```text
canonical JSON regression: server bytes accepted; non-canonical bytes rejected
publication vectors: 135 assertions passed
```

Exit status: 0.

```sh
node pwa/test-spatial-xy-z.mjs
```

```text
XY_Z: 219 assertions passed; reference and clean-room Python agreement verified.
```

Exit status: 0.

```sh
node pwa/test-spatial-only-agreement.mjs
```

```text
Python/JS agreement: 64 carrier cases, 29 publication cases, 4 two-node static replications, 7 L4 reply checks passed
```

Exit status: 0.

```sh
python3 -m unittest punkti_node.test_node punkti_node.test_publication punkti_node.test_spatial_only -v
```

```text
test_bootstrap_config (punkti_node.test_node.NodeTests.test_bootstrap_config) ... ok
test_candidate_replay_and_corruption (punkti_node.test_node.NodeTests.test_candidate_replay_and_corruption) ... store replay ignored corrupt=2 duplicate=1
store replay ignored corrupt=2 duplicate=1
ok
test_cursor_restart (punkti_node.test_node.NodeTests.test_cursor_restart) ... ok
test_cursor_write_failure_not_ready (punkti_node.test_node.NodeTests.test_cursor_write_failure_not_ready) ... durable store write failed
ok
test_default_global (punkti_node.test_node.NodeTests.test_default_global) ... ok
test_durable_restart_pull_bytes (punkti_node.test_node.NodeTests.test_durable_restart_pull_bytes) ... ok
test_empty_subscriptions (punkti_node.test_node.NodeTests.test_empty_subscriptions) ... ok
test_environment (punkti_node.test_node.NodeTests.test_environment) ... ok
test_invalid_config (punkti_node.test_node.NodeTests.test_invalid_config) ... ok
test_invalid_cursor_file_restarts_from_null (punkti_node.test_node.NodeTests.test_invalid_cursor_file_restarts_from_null) ... invalid cursors.json; resuming from null
ok
test_invalid_subscription (punkti_node.test_node.NodeTests.test_invalid_subscription) ... ok
test_operational_routes (punkti_node.test_node.NodeTests.test_operational_routes) ... ok
test_page_config (punkti_node.test_node.NodeTests.test_page_config) ... ok
test_peer_origins (punkti_node.test_node.NodeTests.test_peer_origins) ... ok
test_replay_after_subscription_change (punkti_node.test_node.NodeTests.test_replay_after_subscription_change) ... ok
test_runtime_sigterm_with_unavailable_peer (punkti_node.test_node.NodeTests.test_runtime_sigterm_with_unavailable_peer) ... ok
test_spatial_filtering (punkti_node.test_node.NodeTests.test_spatial_filtering) ... ok
test_start_bind_and_advertise (punkti_node.test_node.NodeTests.test_start_bind_and_advertise) ... ok
test_two_node_sync (punkti_node.test_node.NodeTests.test_two_node_sync) ... ok
test_unknown_l4_sync (punkti_node.test_node.NodeTests.test_unknown_l4_sync) ... ok
test_write_failure_not_ready (punkti_node.test_node.NodeTests.test_write_failure_not_ready) ... durable store write failed
/home/hermes/.hermes/tools/python-3.14.9+20261021-linux-x64/lib/python3.14/tempfile.py:538: ResourceWarning: Implicitly cleaning up <HTTPError 503: 'Service Unavailable'>
  _warnings.warn(self.warn_message, ResourceWarning)
ok
test_yaml (punkti_node.test_node.NodeTests.test_yaml) ... ok
test_bootstrap_deterministic_http (punkti_node.test_publication.PublicationTests.test_bootstrap_deterministic_http) ... ok
test_manifest_chain_progression (punkti_node.test_publication.PublicationTests.test_manifest_chain_progression) ... ok
test_mesh_replication_refreshes_publication_without_restart (punkti_node.test_publication.PublicationTests.test_mesh_replication_refreshes_publication_without_restart) ... ok
test_publish_idempotent_same_root (punkti_node.test_publication.PublicationTests.test_publish_idempotent_same_root) ... ok
test_reader_matches_frozen_vectors (punkti_node.test_publication.PublicationTests.test_reader_matches_frozen_vectors) ... ok
test_restart_persists_store_and_publication (punkti_node.test_publication.PublicationTests.test_restart_persists_store_and_publication) ... ok
test_root_atomicity_on_interruption (punkti_node.test_publication.PublicationTests.test_root_atomicity_on_interruption) ... ok
test_static_replication_without_pull_or_sync (punkti_node.test_publication.PublicationTests.test_static_replication_without_pull_or_sync) ... ok
test_submit_dedupe_and_republish (punkti_node.test_publication.PublicationTests.test_submit_dedupe_and_republish) ... ok
test_submit_rejects_invalid_record (punkti_node.test_publication.PublicationTests.test_submit_rejects_invalid_record) ... ok
test_all_spatial_negative_vectors (punkti_node.test_spatial_only.SpatialOnly.test_all_spatial_negative_vectors) ... ok
test_anchored_unsupported_alg (punkti_node.test_spatial_only.SpatialOnly.test_anchored_unsupported_alg) ... ok
test_arbitrary_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_arbitrary_ed25519) ... ok
test_arbitrary_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_arbitrary_future_alg) ... ok
test_double_separator_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_double_separator_ed25519) ... ok
test_double_separator_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_double_separator_future_alg) ... ok
test_empty_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_empty_ed25519) ... ok
test_empty_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_empty_future_alg) ... ok
test_empty_record_unsupported_alg (punkti_node.test_spatial_only.SpatialOnly.test_empty_record_unsupported_alg) ... ok
test_empty_z_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_empty_z_ed25519) ... ok
test_empty_z_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_empty_z_future_alg) ... ok
test_fixture_canonical (punkti_node.test_spatial_only.SpatialOnly.test_fixture_canonical) ... ok
test_fixture_decimal (punkti_node.test_spatial_only.SpatialOnly.test_fixture_decimal) ... ok
test_fixture_height23 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_height23) ... ok
test_fixture_negative (punkti_node.test_spatial_only.SpatialOnly.test_fixture_negative) ... ok
test_fixture_opaque (punkti_node.test_spatial_only.SpatialOnly.test_fixture_opaque) ... ok
test_fixture_selection0 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection0) ... ok
test_fixture_selection1 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection1) ... ok
test_fixture_selection2 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection2) ... ok
test_fixture_selection3 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection3) ... ok
test_fixture_selection4 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection4) ... ok
test_fixture_selection5 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection5) ... ok
test_fixture_selection6 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection6) ... ok
test_fixture_selection7 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_selection7) ... ok
test_fixture_spatial0 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_spatial0) ... ok
test_fixture_spatial1 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_spatial1) ... ok
test_fixture_spatial2 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_spatial2) ... ok
test_fixture_spatial3 (punkti_node.test_spatial_only.SpatialOnly.test_fixture_spatial3) ... ok
test_fixture_zero (punkti_node.test_spatial_only.SpatialOnly.test_fixture_zero) ... ok
test_former_empty_record (punkti_node.test_spatial_only.SpatialOnly.test_former_empty_record) ... ok
test_frozen_archive_bytes (punkti_node.test_spatial_only.SpatialOnly.test_frozen_archive_bytes) ... ok
test_legacy_signature_is_historical_and_rejected (punkti_node.test_spatial_only.SpatialOnly.test_legacy_signature_is_historical_and_rejected) ... ok
test_maximum_length (punkti_node.test_spatial_only.SpatialOnly.test_maximum_length) ... ok
test_maximum_xy (punkti_node.test_spatial_only.SpatialOnly.test_maximum_xy) ... ok
test_minimum_length (punkti_node.test_spatial_only.SpatialOnly.test_minimum_length) ... ok
test_missing_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_missing_ed25519) ... ok
test_missing_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_missing_future_alg) ... ok
test_missing_separator_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_missing_separator_ed25519) ... ok
test_missing_separator_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_missing_separator_future_alg) ... ok
test_null_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_null_ed25519) ... ok
test_null_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_null_future_alg) ... ok
test_overlength_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_overlength_ed25519) ... ok
test_overlength_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_overlength_future_alg) ... ok
test_spatial_roundtrip_and_cell_size (punkti_node.test_spatial_only.SpatialOnly.test_spatial_roundtrip_and_cell_size) ... ok
test_submit_and_store_reject_legacy_without_poisoning_or_rewrite (punkti_node.test_spatial_only.SpatialOnly.test_submit_and_store_reject_legacy_without_poisoning_or_rewrite) ... ok
test_xy_bad_alphabet_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_xy_bad_alphabet_ed25519) ... ok
test_xy_bad_alphabet_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_xy_bad_alphabet_future_alg) ... ok
test_xy_too_long_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_xy_too_long_ed25519) ... ok
test_xy_too_long_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_xy_too_long_future_alg) ... ok
test_xy_too_short_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_xy_too_short_ed25519) ... ok
test_xy_too_short_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_xy_too_short_future_alg) ... ok
test_xy_uppercase_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_xy_uppercase_ed25519) ... ok
test_xy_uppercase_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_xy_uppercase_future_alg) ... ok
test_z_decimal_zero_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_decimal_zero_ed25519) ... ok
test_z_decimal_zero_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_decimal_zero_future_alg) ... ok
test_z_empty_fraction_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_empty_fraction_ed25519) ... ok
test_z_empty_fraction_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_empty_fraction_future_alg) ... ok
test_z_exponent_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_exponent_ed25519) ... ok
test_z_exponent_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_exponent_future_alg) ... ok
test_z_leading_zero_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_leading_zero_ed25519) ... ok
test_z_leading_zero_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_leading_zero_future_alg) ... ok
test_z_negative_zero_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_negative_zero_ed25519) ... ok
test_z_negative_zero_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_negative_zero_future_alg) ... ok
test_z_non_ascii_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_non_ascii_ed25519) ... ok
test_z_non_ascii_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_non_ascii_future_alg) ... ok
test_z_plus_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_plus_ed25519) ... ok
test_z_plus_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_plus_future_alg) ... ok
test_z_trailing_zero_ed25519 (punkti_node.test_spatial_only.SpatialOnly.test_z_trailing_zero_ed25519) ... ok
test_z_trailing_zero_future_alg (punkti_node.test_spatial_only.SpatialOnly.test_z_trailing_zero_future_alg) ... ok

----------------------------------------------------------------------
Ran 101 tests in 6.421s

OK
```

Exit status: 0.

```sh
node pwa/test-v06-signing-baseline.mjs
```

```text
[Punkto] key-management.js loaded (corrected)
identity: fixture mnemonic recovery/export/import identical; wrong pubkey and author ID rejected
cross-language: C/S/R, MID, h and signature agree; record round trip byte-identical
negative cases: wrong-key, tampered x, mutated h rejected in JS/Python/node; tampered MID rejected by node
v0.6 signing baseline: PASS (fixture-only, no public network)
```

Exit status: 0.

```sh
node --check pwa/test-v06-signing-baseline.mjs
```

```text
```

Exit status: 0. No output.

```sh
node --check pwa/app.js
```

```text
```

Exit status: 0. No output.

```sh
node --check pwa/ui-shell.js
```

```text
```

Exit status: 0. No output.

```sh
node --check pwa/ui-text.js
```

```text
```

Exit status: 0. No output.

```sh
node --check pwa/ui-map.js
```

```text
```

Exit status: 0. No output.

```sh
node --check pwa/ui-create.js
```

```text
```

Exit status: 0. No output.

```sh
node --check pwa/key-management.js
```

```text
```

Exit status: 0. No output.

```sh
node --check pwa/sw.js
```

```text
```

Exit status: 0. No output.

```sh
node --input-type=module --check < pwa/app.js
```

```text
```

Exit status: 0. No output.

```sh
git diff --check
```

```text
```

Exit status: 0. No output.

Final staged patch validation:

```sh
git diff --cached --check
```

Exit status: 0. No output.
