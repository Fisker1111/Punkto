# Static Discover/Read candidate (CEO-OS #155 round 2)

The primary view is now `export/index.json`, format `punkti/discover-read/0.1`.
`generate_projection.mjs` and the historical evidence remain only as the superseded
unbounded projection baseline. Do not use that generator for this candidate.
The product image can serve a verified generation at `/ai/`. The existing
generator still supplies its files. The operator-side publisher pins and
verifies the input before publishing its pointer. The [serving and publication
runbook](../../docs/static-ai-publication.md) describes the product mount,
portable fixture, refresh policy and rollback. Historical round-2 evidence in
`REPORT.md` and `evidence/` describes the earlier export-only candidate.

## Reproduce offline

From the repository root, Node 22+ and Python 3 (the original run used Node
26.9.0). The full offline safety and equivalence suite is self-contained on a
clean checkout:

```sh
export PYTHONDONTWRITEBYTECODE=1
E=experimental/ceo-155-minimal-static-ai
node "$E/test_projection_safety.mjs"
node "$E/extra_checks.mjs"
```

Without `snapshot/`, both suites generate a synthetic publication using fresh
throwaway signing keys held only in memory and zeroed after use. Determinism,
exact carrier fidelity, entrance, relocation, head-change, interruption, invalid
record, empty and sparse checks still run. Real-snapshot-specific checks are
reported as `skipped: real snapshot not mirrored (optional external input)` in
the evidence, not passed. A present but invalid mirror fails validation.

The optional real-snapshot mirror can be acquired with
`python3 "$E/mirror_snapshot.py"` (GET-only, requires network); it is NOT required
for the offline suite. With the preserved mirror present, the suites also check
the pinned live head, seq 14 and 15 records. The following optional reproduction
commands require that mirror and reproduce the real-export measurements:

```sh
node "$E/generate_views.mjs" --publication "$E/snapshot" --out "$E/export"
node "$E/measure_views.mjs"
node "$E/cache_demo.mjs" "$E/export"
node "$E/offline_verify.mjs" "$E/export/publication"
node "$E/verify_views.mjs" "$E/export"
python3 "$E/verify_bundle.py" "$E/export"
node "$E/build_bundle.mjs" --out "$E/test-only-copy-new"
```

Choose a new bundle destination each time. The safety suite creates fresh signed
fixtures in gitignored `test-only-*`, including 2,048 sparse atoms and a 69-record
mixed dense/precision/height fixture. It checks every-file SHA-256 determinism,
retained continuations, failed-build atomicity, missing-file semantics, exact
Unicode/hostile JSON round trips and HTML escaping. Fixture publications are
never mixed with the real export. `measure_views` consumes the safety suite's
fixture paths. New runs produce new measurements; REPORT.md retains the original
historical measurements.

Separate compatibility checks (not required by the offline suite):

```sh
python3 -m unittest discover -s scripts/qa/tests -p 'test_ai_entrance_copy.py' -v
node pwa/test-ai-hostile.mjs
node pwa/test-ai-coldstart.mjs
node pwa/test-ai-first-agent.mjs
node pwa/test-ai-cli.mjs
node pwa/test-punkto-m8-ux.mjs
node pwa/test-punkto-m8b-map-first.mjs
```

The copy and hostile harnesses check the product fallback and preserved bootstrap guide. The release smoke also checks the generated reading view.

Compatibility tests are authorized to POST only to their isolated loopback
fixtures; candidate mirror/generator/walker tooling stays GET-only. The sandbox
denies socket binding for Codex runs, so the four network compatibility harnesses
were run and PASS in the authorized host environment (2026-12-16), transcript
`evidence/r2-host-verification.json`; remote CI remains tracked on the PR.

## Layout and publication

`export/` is an atomic symlink to a retained sibling `test-only-view-*` generation.
A build validates the pinned source first, copies exact publication bytes, writes
referenced full atoms and pages, and writes entrance/catalog last. A temporary
symlink is atomically renamed over the export pointer. `--interrupt-after N`
throws after writing N files in staging, before exposure. There is no live-server
operation. Old generations remain usable; old immutable objects are also copied
forward so an in-flight continuation through the current export still resolves.
Copy with symlink dereferencing (`build_bundle.mjs` does this) to create a portable
ordinary directory. Do not copy just the symlink. No retention garbage collector
is implemented; retention has a measured storage cost.

- Convenient mutable links: `index.html`, `ai.html`, `index.json`, `discover.json/.html`,
  `discover/<prefix>.json/.html`, `read/<exact-h>.json/.html` (and `.p2` etc).
- Immutable JSON: `pages/<SHA256-of-JSON-bytes>.json`.
- Immutable HTML: `html/<SHA256-of-HTML-bytes>.html`.
- `full/<raw-R-sha256>.json`: exact existing carrier atom, not a new envelope.
  The name is **raw R identity**, not a claim that JSON has that hash.
- `publication/`: exact pinned source objects; `root.json` remains mutable.

A page's JSON `html` link names its paired immutable HTML. HTML displays the same
model, escaped as inert text, with visible navigation links. It includes readable
derived text separately from the exact atom; never execute payloads. Continuation
links are immutable. Broader navigation explicitly refreshes catalog context; it
is not an immutable snapshot continuation. The retained old export is a complete
view with its own broader-navigation aliases.

Discover retains spatial order. Read sorts by the numeric signed time claim,
then MID and raw record hash before pagination. Read shows the bounds of the
signed XY cell and retains the exact signed h, including Z. `refs` retains the
signed values. The `reference_links` array follows the same order and adds
navigation only for valid targets in the pinned snapshot. Each link selects the
lowest raw hash among that target's valid variants. JSON uses standalone full
atom links. HTML can link locally within the same page. A `reply` link requires
the signed `reply` relation and the same exact h. Missing targets have a `null`
link, including targets only retained from an older snapshot. Large previews
link to full JSON for the complete signed references.

Sparse Discover shortcuts include an excerpt from the first record in that
address’s Read order. Each excerpt carries text provenance, signed time, MID,
raw SHA-256, truncation status and the original record link. The preview is
at most 128 Unicode code points. The signed record stays available in full.
The entrance and key Read links show relative destinations in visible text so
a reader can recover the path even when link rendering is stripped.

The candidate budgets are 50 entries and 32 KiB JSON, whichever first. Prefixes use standard interval-decoded
bounds and collapse single-child chains. Counts distinguish MID, raw hash, and h.
Every count and absence claim is publisher/snapshot scoped. Short XY remains coarse;
padded publication lower-edge keys are only indexing keys. `_0` is not ground.

`--generated-at ISO` is optional and changes only the catalog. Default generation
has no wall-clock metadata. `--report-invalid` returns an explicit audit with valid
counts, indexed record count and invalid variants; it does not expose a partial
view. The normal generator fails strictly on any invalid record.

## Evidence and limits

Historical files in `evidence/` are preserved. Round-2 results use `r2-*`; earlier
`r2-*-contradiction` files describe resolved historical stops. Failed development
runs also remain, alongside the final passing file-level suite.

Walk/cache timings are file-backed simulated GETs, not real HTTP/network timings
or fresh ordinary-AI sessions. `coldstart_walk.mjs` retains its original HTTP
baseline CLI and exports `walkViews` for Discover/Read (used by `measure_views`).
The before comparison requires client-side carrier decoding; after needs only
JSON/HTML. Byte counts are uncompressed bodies, not headers/TLS. Local HTML checks
parse actual file links; they are not graphical-browser or physical USB/CD-ROM
trials. Three fresh sessions across two genuinely different AI browsing environments
remain a product acceptance gate and cannot be substituted by these scripted tests.
The subsequent host browser evidence (`evidence/r2-browser-sessions.json`) records
three fresh sessions plus relocation in one real headless Chromium environment;
the second environment is unavailable (capability blocker). No human session
was performed, and screenshots were not committed.

See `CONTRACT_EXAMPLES.md`, `REPORT.md`, `CACHE_HEADERS.md`, and
`CONTRIBUTION_LIMITS.md`. The product mount and updated preflight are covered by the release candidate.
Ordinary-AI acceptance across a second browsing environment and production
deployment remain separate gates.
