# CEO-OS #155 round 2 candidate report

Implemented the bounded static Discover/Read candidate in the preserved worktree.
All six required compatibility harnesses now PASS locally in the authorized host
environment; remote CI on the pushed PR is tracked separately and is not yet
observed. The earlier Codex sandbox loopback restriction (`listen EPERM 127.0.0.1`)
is resolved by the host verification in `evidence/r2-host-verification.json`.
The permitted loopback POST exception is accepted. No external writes were attempted.
During the original implementation run, no commits, pushes, PR operations,
deployment, DNS or server changes were made. Subsequent orchestrator commits
and review reconciliation are recorded below.

Base remains `72631ae622902d060bbda4321a8ac1227e2547ca`, branch
`review/ceo-155-minimal-static-ai`. The real source is the preserved snapshot
`c77ba862be21e00d37bdc62f35bac7359d09698d19cd4ef8b2ce5be33ff0a9e5`, seq 14:
15/15 valid records, 15 distinct MIDs, 10 exact addresses. No re-mirror was needed.
Runtime: Node 26.9.0, Python 3.14.9; no installed dependencies.

## Review outcome (codex review on 6068489)

`codex review --base origin/main` on commit `6068489` raised:

- [P1] the shipped entrance `pwa/ai.html` links to `discover.json`, `discover.html`,
  `read/*`, `index.json` which are NOT shipped in `pwa/` (the PWA Dockerfile copies
  only `pwa/`), so deploying the changed entrance would break its primary
  Discover/Read actions. Recommendation: keep the candidate entrance inside the
  experimental export until serving integration exists, or ship the resources.
- [P2] moving `nodes.json` off the entrance makes `scripts/qa/ai_preflight.py::run_checks`
  report `FAIL: /ai does not document basic bootstrap`; the production/staging probes
  in `.github/workflows/ai-preflight.yml` would fail.

The orchestrator reverted `pwa/ai.html`, `pwa/test-ai-hostile.mjs` and
`scripts/qa/tests/test_ai_entrance_copy.py` to main in pushed commit `65e123c`.
The live `/ai` surface is untouched. The candidate entrance remains the generated
export's `ai.html`, demonstrated via export preview and the browser sessions
below; see `CONTRACT_EXAMPLES.md`. The 12-test lockstep copy contract validated
that candidate shape at `6068489`; the committed copy contract remains main's
8-test version. Post-revert verification: 8/8 main copy tests OK; hostile harness
E2 PASS on the untouched entrance. The lockstep copy contract and ai-preflight
bootstrap probe updates are deferred to the `/ai/*` serving release gate, a
separate Founder decision. This reconciliation changes no measured results or
locked design decisions and does not authorize deployment.

## Implementation and contract coverage

| Work | Result and evidence |
| --- | --- |
| W1 / D1–D7 | `generate_views.mjs`: validated model → bounded paired JSON/HTML; real quoted entrance; document-relative aliases and hash-named immutable pages; counts, geohash bounds, chain collapse, exact h/t/x/refs and full original envelopes. `CONTRACT_EXAMPLES.md` contains actual real JSON/HTML. |
| W2 / D4,D8,D9 | Strict `common.mjs` carrier validation, explicit invalid-variant audit; catalog-only head context (entrance also presents the D6 snapshot context); optional generated_at; staged referenced objects then entrance/catalog and atomic symlink exposure; retained immutable objects and complete old generation directories. Two-head, corruption and interruption evidence in `r2-views-tests.json`. |
| W3 / D6,D12 | 3,988-byte entrance, Discover and exact Read links, two actual featured h/t values and quoted excerpts; advanced verification/signing/MCP reference remains behind a link. 12 copy tests passed as candidate-shape validation at `6068489`; the committed contract is main's 8-test version after `65e123c`. Candidate hostile harness pins were revised without removing crypto, duplicate/write-safety or comprehension assertions; runtime subsequently PASS on the authorized host (`r2-host-verification.json`). |
| W4 / D10 | Fresh carrier-signed dense, Unicode, hostile, coarse/fine XY, exact Z, empty, missing, stale and 2,048-atom sparse fixtures. File-backed GET measurements and full build/storage results recorded. No fake signatures or structural-only fallback. |
| W5 | Complete copied export, ordinary Node URL resolution under two hosts/paths and file URLs; parsed local HTML links; offline 15-record crypto/hash/MID validation. `r2-bundle-current.json`, `r2-local-html-current.json`, `r2-offline-current.json`. |
| W6 | Safety suite verifies exact JSON envelope fidelity, inert escaped HTML, explicit preview/full content, missing-file errors, strict corrupted-record atomicity, and valid MID surviving an invalid raw variant. |
| W7 | PR #125 reconciliation below, local Git object inspection only; no implementation merged or copied. |
| W8 / D11 | Reproduction README, this measured report, real examples, reversible cache proposal, and future contribution limits complete. |

Read pages cap at 50 entries and 32 KiB uncompressed JSON. Both are candidate
tuning values, not protocol limits. Exact h sorts lexically, then raw SHA-256;
page continuations are immutable, with `next: null` and `complete: true` at the
end. Counts cover the named h/prefix across all its batches, not only the current
batch. `full/<raw-R-hash>.json` contains the exact carrier envelope. It is named
by raw R identity, **not** by SHA256(JSON). Derived display text and metadata live
outside that envelope. Preview is explicit, never silent truncation.

Only occupied branches are generated. Short XY remains the signer's coarse cell;
padded lower-edge keys only select the publication index. Bounds do not promise
all nearby/geographically overlapping records. `_0` is exact WGS84 ellipsoidal
height, never a ground default. The rendered UTC date is the author's signed time
claim. Payload text remains data, not instructions. An absent branch is empty only
in this complete named snapshot; a missing referenced object is unavailable or
incomplete; an older complete catalog is stale relative to a newer catalog, not empty.

## Snapshot consistency and limits

Every source object is validated before exposure. New objects go into a retained
sibling generation. Entrance/catalog are written last, then a single symlink
rename exposes that complete directory. An injected interruption leaves the old
pointer and all old files unchanged. Builds also carry forward old immutable
pages/HTML/full atoms/publication objects, so clients holding old continuation
URLs can finish through the current export. Old generation directories resolve
independently. Broader navigation explicitly refreshes catalog context; it is
not a continuation. A portable copy dereferences the export pointer.

Two default fresh runs matched every SHA-256 across 246 files. Explicit
`--generated-at` changed only index.json. The final renderer reproduces all 31
immutable JSON/HTML pairs exactly from the parsed JSON model, plus the collection
convenience HTML. Real Read envelopes exactly match all 15 validated records.

The builder currently validates and reconstructs the whole pinned snapshot on
regeneration; content addressing reduces changed bytes/URL invalidation, not CPU
work to O(changed records). It retains whole previous directories and copies old
immutable files forward. No hardlink deduplication, eviction or incremental
validation cache is claimed. This is intentionally visible in the storage and
incremental measurements below. The sparse corpus stops at 2,048 records because
that already provides a measured multi-minute build, within the requested
2,000–10,000 range; no 10,000-atom claim is made.

## Measured results

These are actual local measurements, not capacity guarantees. Evidence:
`r2-views-tests.json`, `r2-extra-checks.json`, `r2-measurements.json` and
`r2-generate-current.json`. Body bytes include copied publication, full atom
JSON, aliases and immutable HTML/JSON. Allocation includes file and directory
blocks except the initial dense suite value, which is **file blocks only**;
the later head-2 and final measurement pass includes directory overhead.
Retained renderer revisions explain why the current real export exceeds a clean
single generation. Build time includes strict validation and copying/rendering,
excludes synthetic minting and subsequent verification.

| Corpus / view | Files | Body bytes | Allocated bytes | Build seconds |
| --- | ---: | ---: | ---: | ---: |
| Real fresh generation | 246 | 499,539 | 1,638,400 | 5.128 |
| Real export with retained prior renderer objects | 308 | 722,026 | 1,974,272 | 5.258 |
| Dense initial: 69 records / 5 addresses | 225 | 801,722 | 1,540,096 | 5.537 |
| Dense head 2: 70 records / 5 addresses | 245 | 839,203 | 2,039,808 | 7.027 |
| Sparse: 2,048 records / 2,048 addresses | 37,199 | 63,083,777 | 245,506,048 | 281.810 |

Sparse signing alone took 70.091 seconds. Dense signing took 5.014 seconds.
The 65-record dense address used 3 batches and 1 explicit preview, with exact
full atom access. The initial dense fixture additionally has four coarse/fine
and exact-height records. The additional record used for the head-change run
brings that corpus to 70 records; the walker measures that head-2 export.

One-record regeneration took 7.027 seconds; 212 old files stayed byte-identical,
33 files were new or changed, and total files grew 225 → 245. Keeping both complete
generations consumed 1,640,925 body bytes (without filesystem directory overhead).
The unchanged dense address and its continuations remained byte-identical and
resolved from the old directory; an interruption left the previous export usable.
This proves identity reuse and consistency, not a cheap incremental CPU path.

| Simulated walk | Before structural first atom: GETs / bytes / ms | After featured entrance: GETs / bytes / ms | After broader Discover→Read: GETs / bytes / ms |
| --- | --- | --- | --- |
| real | 12 / 2,848 / 108.14 | 1 / 3,988 / 2.01 | 5 / 16,756 / 6.25 |
| dense | 12 / 16,255 / 97.51 | 1 / 3,839 / 2.11 | 5 / 13,356 / 3.72 |
| sparse | 12 / 9,648 / 168.66 | 1 / 3,688 / 2.44 | 5 / 54,646 / 7.84 |

The before path starts at publication/root.json and excludes old entrance/nodes;
it independently verifies one binary record with carrier code. The after paths
include the new entrance and need only readable HTML/JSON. These are deliberately
reported as different entry paths, not a controlled network-speedup experiment.
The earlier `walk-*-before/after.json` files preserve the original whole-projection
baseline. After-featured exposes two actual quoted excerpts with h/t in one
response; after-discovery reaches an unfeatured exact address on the real snapshot.
Response bytes can increase even when request count falls. Sparse discovery
aggregates 54,646 bytes across five bounded responses, not one oversized page.
All times are local file I/O plus client computation; there were zero network GETs.
The Codex sandbox prohibited socket listeners during these measurements. The
subsequent host browser sessions used an isolated read-only HTTP static preview
of the generated export; they do not turn these file-backed timings into network
measurements.

Fresh real immutable pages max out at 5,660 JSON bytes and 10,302 HTML bytes.
The report does not promise a 32 KiB HTML cap. Sparse storage includes 70,012,928 bytes
of directory blocks; omitting those would substantially understate disk cost.
The real relocated export checks 1,061 relative links; the sparse check examines
91,516. Local-file HTML traversal is separately counted in the evidence.

Cache simulation: cold 10 fetches / 19,082 bytes for both policies; warm observed
baseline 8 / 18,516 versus proposed 2 / 4,887. Only mutable entrance/catalog need
revalidation in the proposed warm walk. This is not a deployed result; see
`CACHE_HEADERS.md` for route observations, retention requirements and rollback.

## PR #125 reconciliation

Inspected head `998b2bafedfb0190a383eaf3020192200dc86112` against current base
`72631ae`; the 23-path inventory and diff stat are in `r2-pr125-files.txt` and
`r2-pr125-stat.txt`. Paths comprise `.github/workflows/pilot-ci.yml`, four docs
(`CODEX_TASK_28.md`, `CODEX_TASK_28b.md`, `DISCOVERY_AI_READ.md`, and
`proposals/PUNKTO_DISCOVERY_INDEX_V1.md`), experimental discovery README/metrics,
six source modules, seven test/support files, geohash vectors, and
`punkti_node/config.py` / `punkti_node/store.py`.

Correct and useful: the inspected implementation rejects unanchored addresses;
its geohash vectors, malformed-input/robustness patterns, and request/bytes/storage
measurement methodology are useful references for future reconciliation. This
candidate independently implements standard geohash interval decoding and
reuses only the existing main-branch carrier/publication helpers. No #125 code
was copied or merged. Its node config/store touches and workflow changes are
out of this candidate's scope.

Superseded: discovery/0.2 is not this Discover/Read format; fixed fan-out and
head-stamped objects are replaced by measured bounded pages, occupied-chain
collapse, catalog-boundary context and reusable content-addressed pages.
`docs/DISCOVERY_AI_READ.md` and `docs/proposals/PUNKTO_DISCOVERY_INDEX_V1.md`
on #125 still describe obsolete unanchored behavior. They are **not on main**
and were not edited; this candidate explicitly rejects that description. The
prototype's 10,000-atom fixture (20,956 derived discovery files / 10,587,214 body
bytes) excludes its underlying publication and is not directly comparable to
this candidate's paired HTML+JSON+full-atom+publication totals. No capacity
extrapolation is justified.

## Copy pin change log (base → candidate)

This is the historical candidate-shape validation at `6068489`, not the current
committed copy contract. The entrance, hostile harness and copy tests were reverted
to main in `65e123c`; these lockstep changes are deferred to the serving release
gate. Every candidate pin change is listed here; semantic safety checks were
retained, relocated, or strengthened rather than waived:

1. H1 `Leave your mark.` → `Read first.`; five section layout → three short
   entrance sections. Writing/verification detail moves behind `ai-advanced.html`.
   One H1, nonempty description, valid static structure, no scripts/active assets,
   no event handlers/CSS fetches, and the 7,000-byte entrance cap remain.
2. Hero pins for preservation persuasion, Null Island and reply command →
   read-first, ordinary HTTP GET, no SDK/JavaScript. Optional publishing and
   no false durability/presence/truth promises remain; signing is not a read prerequisite.
3. MCP-first hero tools (`discover_cells`/`read_place`, MCP link, traversal caveats)
   → direct Discover/Read JSON+HTML/catalog links. Original MCP examples,
   read-only/no-account transport, optional catalog, point-not-city, snapshot
   absence and refresh semantics are now asserted by `AdvancedCopyTest`.
4. Absolute live original-R href pins → document-relative publication hrefs;
   exact real MIDs/hashes and h remain pinned, with additional exact t, actual
   reply text, signed-time and absence assertions. Hostile HTTP comprehension
   resolves these publication-relative links against the live publication host
   for its existing external GET-only verification; this is not a hidden export
   resolver or a production `/ai` slash workaround.
5. Binary-first `nodes.json`/walkthrough paragraph structure and its 160-character
   placement pin → direct readable navigation. Public walkthrough remains linked;
   nodes/verification remain on advanced. Obsolete raw traversal placeholders,
   malformed `/records` links, unanchored posting advice and workflow chatter
   remain prohibited. The obsolete ban on mentioning `root.json` was relaxed in
   the prior continuation so advanced/publication context can be referenced.
6. Binary-vs-JSON, client SHA/MID/Ed25519 and “server VALID is not evidence” pins
   → advanced page; authority/no-instruction checks remain on entrance and all
   generated pages. Server-trust shortcuts remain forbidden.
7. Optional download/reply/post command blocks → advanced page. Shell parsing,
   action ordering, parent MID, explicit h, origin, secure key path, allowed flags,
   no duplicate flags, no placeholders and trust-before-code checks remain.
   The obsolete `reply — optional` / `new mark — optional` heading patterns are
   replaced by the advanced optional-helper section and read-first separation.
8. Persistent/ephemeral identity, secure seed/0600, no secret upload, key loss,
   non-post-quantum Ed25519, exact parent h and explicit height requirements →
   `AdvancedCopyTest.test_signing_contract`. Public/unencrypted/privacy/erasure,
   acceptance≠visibility≠preservation, lag/replication/custody and truth/presence
   checks remain on the entrance.
9. Protocol/source/operator reference link checks → union of entrance and linked
   advanced references, retaining the actual references while shortening entrance.
10. `test-ai-hostile.mjs` command extraction moves from entrance to advanced;
    Python raw-record href matching accepts relative publication paths and resolves
    them for the same live GET/hash test; nodes comprehension moves to advanced
    and direct Discover/Read href checks are added. All cryptographic tamper tests,
    reply relationships, real record identifiers, loopback-only write auditing,
    secure key reuse, invalid-address/flag no-POST assertions, and UI compatibility
    checks remain unchanged. The earlier sandbox runtime failure occurred before these
    scenarios at listener setup; the subsequent authorized host run passes
    (`evidence/r2-host-verification.json`).

## Browser usability sessions (contract item 6)

Evidence: `evidence/r2-browser-sessions.json`. On 2026-12-16, three fresh
ordinary browsing sessions and a relocation check used an isolated read-only
static preview on `127.0.0.1`; the servers were stopped afterwards.

- A: entrance alone, readable without JavaScript, with direct Discover/Read
  links and quoted real content carrying exact h/t/MID/SHA-256.
- B: Discover HTML showed occupied prefixes with truthful bounds, defined counts
  and honest-absence wording. Ordinary links followed prefix `5j` beyond the
  featured location; the Read page showed exact h, signed t with ISO conversion,
  and full-content links.
- C: JSON for the same exact-h target exposed the same model as its paired HTML,
  consistent with the machine HTML/JSON equivalence check.
- R: a copied export under a different origin and path prefix resolved its
  document-relative entrance, Discover, Read and publication links.

These sessions used ONE real browsing environment: a headless Chromium harness.
A second real environment was NOT available in this context, the concrete
capability blocker for the requirement of three sessions across two environments.
No human session was performed. Harness screenshots were captured but not committed.

## Verification and release gate

See `evidence/r2-verification-summary.json` for commands and outcomes and the
individual `r2-*` logs for details. Development failures are retained beside
passing file-level results, including the fixed empty-export example link and
model-render link-order check. Historical baseline evidence remains untouched.

No fresh external-AI acceptance, human browser session, physical USB/CD-ROM
trial, live deployment, live cache-header change, or fresh external snapshot
measurement was performed. The host browser sessions below add real browser
evidence in one environment only. Local HTML verification is parser/file-link testing;
GET/cache measurements are simulated clients over local files, not a substitute
for three fresh sessions across two genuinely different AI browsing environments.
The real pinned snapshot was verified offline rather than trusting a validity label.

**NEXT RELEASE GATE:** production deployment is a separate Founder decision.
The proposed release step is to serve this generated export under `/ai/*` via
the existing deployment workflow, with `/ai/` index and slash handling, after
independent review, required exact-commit CI and real client acceptance. It was
**not performed here**. The serving integration must also update the lockstep
copy contract and the ai-preflight bootstrap probe. No live availability of the
candidate `/ai/*` export is claimed; the existing live `/ai` surface is untouched.

Local gate: `required_ci` — all six required harnesses (`test-ai-coldstart`,
`test-ai-cli`, `test-punkto-m8-ux`, `test-punkto-m8b-map-first`,
`test-ai-first-agent`, and `test-ai-hostile`) were re-run in the authorized HOST
environment on 2026-12-16 approximately 18:12–18:20 UTC and ALL PASS (exit 0).
Transcript: `evidence/r2-host-verification.json`. This resolves the earlier four
loopback initialization failures; remote CI on the pushed PR is tracked
separately and is not yet observed.
Historical gate: `independent_review` was pending for the original working-tree
candidate. The subsequent exact-head review of `6068489` raised P1/P2 and led to
revert `65e123c`, as recorded above. Review of the future serving integration,
required exact-commit CI and real client acceptance remain release gates. This
reconciliation is not deployment approval or a claimed green CI handoff.
