# Issue 81: HTTP-only independent-store proof

Evidence recorded 2026-12-04 against the working tree based on
`d166f99d74fd3d6558e17f98c9782e787bbb92ef`. No commit or deployment was made.
This is local executable evidence, not an independent-operator acceptance claim.

## Topology and assertions

`publisher A -> publication directory -> plain static HTTP server -> replicator B`

A and B are real `PersistentNode` instances with separate temporary data paths,
distinct store epochs, `web.enabled=false`, no dynamic mesh peers and no bootstrap
nodes. This is the node-only generic image configuration shape (equivalent to
`PUNKTO_WEB_ENABLED=false`). A submits `fixture(1)` through `fixture(3)`, then
`A.stop()` stops its daemon. Only A's publication directory is served by a separate
stdlib `ThreadingHTTPServer`, bound to numeric `127.0.0.1`.

B has `network.peers=[]` and exactly one `replication.static_peers` entry, the
static server's HTTP base. The test drives the actual `runtime.run` worker using
the existing deterministic lifecycle helper, without real interval sleeps:

1. Before the static server starts, its reserved port has no listener. B logs
   `static replication failed`, shuts down normally and preserves its snapshot.
2. Start the static server at the same address and reopen B's durable store.
   The next runtime replication cycle converges. Compare the full set of
   `(MID, SHA256(R))`, byte-identical raw R, and independent `validate(R).state`
   equal to `VALID` for all three records.
3. Stop B and construct a new `PersistentNode` with the same configuration/data
   path. Its epoch and records persist; another cycle leaves the complete durable
   file snapshot unchanged.
4. A separate fresh B2 sees a hash-consistent hostile publication containing a
   broken signature with the same MID as a valid fixture. Only hostile fixture
   construction bypasses validation. Real reception leaves B2's durable snapshot
   and record store unchanged. Replacing the record object with different bytes
   then raises `PublicationReadError('corrupt object')`, again without changes.

Every urllib request, including redirects, is checked for the
`http://127.0.0.1:` prefix; an empty `ProxyHandler` disables environment proxies.
`socket.getaddrinfo` and `socket.socket.connect` reject every host other than
numeric `127.0.0.1` (including `localhost`). Config scans reject `punkto.xyz`,
`www.punkto.xyz`, `node1.punkto.xyz`, `node2.punkto.xyz` and `ghcr.io` in peers,
static peers, advertise URL and public URL. Forbidden attempts remain fatal to
the test even if the worker catches the exception.

During `replicate_publication`, `Node.pull`, `push_to`, `connect`, and `sync_known`
are patched to raise if called. The runtime worker separately calls the ordinary
empty-peer `sync_known()` before replication; this makes no network requests.
No `/hello`, `/push`, `/pull` or `/sync` request occurs. The observed paths include
root, manifests, shards and records. There is no TLS or DNS dependency in this
proof.

## Reproduction and results

Run from the repository root with the existing node dependencies installed.
This host used Python 3.14.9; no dependencies were added by this change.

```sh
python3 -m unittest punkti_node.test_http_only_proof -v
python3 -m unittest punkti_node.test_http_only_proof punkti_node.test_publication punkti_node.test_two_node_parity punkti_node.test_node -v
python3 -m unittest discover -s punkti_node -t . -v
PUNKTO_WEB_ENABLED=false python3 -m punkti_node --check-config --config node-config.example.yml
PUNKTO_WEB_ENABLED=false python3 -m punkti_node --check-config --config punkto-config.example.yml
git diff --check
```

| Verification | Result |
| --- | --- |
| `test_http_only_static_replication_blocks_founder_origins` | PASS |
| `test_http_only_hostile_records_leave_fresh_store_unchanged` | PASS |
| New proof module | 2 tests, OK; 0.723 seconds on the recorded standalone run (<30 seconds) |
| Required combined modules | 44 tests, OK |
| Full `punkti_node` discovery | 133 tests, OK |
| Both example configs, with web disabled for host validation | Configuration valid |
| `git diff --check` | PASS |

Pilot CI already ran `test_two_node_parity`; the new proof command is placed
beside it. Local results do not claim a pushed-SHA CI result. No browser manual
verification was performed; this task changes tests, documentation and examples,
not the PWA.

## Doctrine verification

Locations below refer to the unchanged implementation on the base SHA. Relative
links identify source files; function names and line numbers locate the evidence.

| Frozen claim | Implementation location and result |
| --- | --- |
| Publication URL is sufficient as a peer; normative root + manifest + shards + records (+ packs) via GET (publication §11) | [`publication.py`](../../../punkti_node/publication.py), `Publisher` line 260, `Reader.get` line 367 and `_attempt` line 396; [`store.py`](../../../punkti_node/store.py), `replicate_publication` line 249. The proof observes the object tree without dynamic mesh calls. |
| TLS is optional local policy, never required for reading/verifying (publication §11) | [`config.py`](../../../punkti_node/config.py), static-peer validation line 110 accepts HTTP; [`mesh.py`](../../../punkti_node/mesh.py), `peer_url` line 44 accepts HTTP; `Reader.get` uses ordinary urllib GET. Numeric plain HTTP passes with TLS excluded by the request guard. |
| Static-first reads survive a stopped publisher (Layer-3 reset static-first section; CEO §§12–13) | `Publisher.publish` line 270 writes the directory; `Reader` line 358 reads it independently. A is stopped before the separate static server runs. This validates the shared node read path, not browser execution. |
| No mandatory founder service; operator configuration (CEO §11) | `config.py` `DEFAULTS` lines 13–38: peers/static peers/bootstrap default empty, advertise/public URLs empty, publication enabled, packs false; web defaults true and is explicitly disabled here. Both store configs pass founder-origin scans. |
| Dynamic mesh optional, separate from normative static replication (CEO §12) | `mesh.py` `pull` line 206, `push_to` line 227, `connect` line 248, `sync_known` line 267; [`runtime.py`](../../../punkti_node/runtime.py), worker calls `sync_known` line 35 then static peers at lines 45–49. Empty mesh peers make the first step a no-op; static failures are logged and retried. |
| Independently verify immutable R, distinguish MID from SHA256(R) | `publication.py` `Reader._attempt.verify` line 415 checks hash, MID, h and validation state; `store.py` `replicate_publication` line 249 stages reads before admission. Exact-byte, signature and hostile-object assertions pass. |
| PWA static-first, submission separate (CEO §13) | `runtime.py` lines 18–25 mounts publication independently of web assets; `publication.py` supplies static GET reading; `store.py` `submit_records` line 268 is separate write admission. Browser secure-context requirements are not a Layer-3 TLS requirement. PWA behavior itself was not tested here. |

No implementation mismatch was found for the frozen HTTP/static-first claims.
Existing documentation drift was found: the self-host guide's spatial section
still describes a provisional **3D** hash and altitude from a **12-character**
address, whereas CEO §12 defines 4–12-character 2D XY plus independent exact-decimal
Z. This is reported rather than reinterpreting spatial semantics in an HTTP-only
change. The Layer-3 reset proposal's final historical paragraph still says the
2026-10-29 correction is under review; CEO §22 records its later acceptance.
Neither historical proposal nor protocol semantics were changed. The older
canonical task file's HOLD/commit workflow was superseded for this task by the
explicit Issue 81 implementation request and no-commit instruction.

## Limits and non-claims

- No Docker daemon is available on this host (no Docker CLI or local Docker
  socket). This is in-process testing of two real PersistentNode stores over real
  loopback HTTP, using the same node code the generic image runs. Image builds,
  container networking, permissions and remote-host deployment were not tested.
- There is no real independent operator. **CEO-OS #39 / C2 is NOT fulfilled and
  NOT claimed.** No PR #145 onboarding artifacts are duplicated.
- The node mesh/storage remain draft implementation surfaces. This is not a
  protocol audit, public launch approval or claim of global completeness,
  freshness, permanent custody or availability.
- A static server must serve the publication directory after the daemon stops.
  Stopping both daemon and static hosting makes the source unavailable. Provisioning
  software/images is separate from runtime DNS/registry independence.
- Subscriptions filter admission/replication; `[]` accepts nothing. The proof uses
  global subscriptions and three small signed records, not scale/load testing.
- No automatic compaction, retention, repair or epoch rotation is supplied.
  Operators still need storage capacity, backups and maintained replicas.
- Optional packs use the existing publication tests; this explicit proof exercises
  the default individual-record path (`publication.packs=false`).
- Node-only HTTP verification does not remove browser secure-context restrictions
  for crypto/geolocation, mixed-content rules or map-provider dependencies.
