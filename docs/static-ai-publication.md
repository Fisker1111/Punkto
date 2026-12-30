# Publish the static Punkto AI reading view

The Punkto image serves an operator-prepared Latest, Discover and Read generation at
`/ai/`. With a generation present, `/ai` redirects to `/ai/` so every relative
link works. The image ships the short fallback entrance and the existing
bootstrap guide. The fallback stays available until a complete view exists.

The view is ordinary HTML, JSON and pinned Punkti publication files. Generate
it before publication, then serve the same directory with the bundled file
server or a separate static host. Reading requires only HTTP GET. The standalone
host can serve the view with the Punkti node and its database stopped.

## Prepare and verify a release view

Run this from the source checkout using existing Node 22 tooling. Use a
readable local Punkti publication directory and substitute the reviewed
64-character SHA-256 head. This example matches the existing image's
`./data:/data` mount.

```sh
node experimental/ceo-155-minimal-static-ai/publish.mjs \
  --publication ./data/publication \
  --origin https://node.example \
  --out ./data/ai-views/current \
  --expect-head <reviewed-head>
```

The root is read once. The publisher checks the requested head, manifest,
shards and signed records. It uses the served `current` target as the source
for retained files and checks every retained path and SHA-256 before atomically
replacing `current`. This check covers `pages/`, `html/`, `full/`, `replies/`, `clients/` and immutable
objects under `publication/`, including carried-forward files outside the new
snapshot. The catalog, convenience routes and `publication/root.json` can
advance. If the live root advances after the initial read, this run still
publishes the identified older snapshot.

Pass `--first-publication` only when intentionally creating a new view on a
previously unused serving path. The default replacement requires an existing
`current` symlink. A missing or changed retained object, invalid record, failed
verification or interrupted generation leaves the previous view active. An
output lock limits each publication target to one publisher. After an abrupt
termination, inspect the lock and confirm the process is gone before clearing
it. Archive the source and kept generations as part of the existing operator
backup. Power-loss recovery depends on the hosting filesystem and those backups.

The combined image looks under its data directory, normally at
`/data/ai-views/current`. For a different layout, set an absolute path via
`web.ai_root` in YAML or the overriding `PUNKTO_AI_ROOT` environment variable.
An empty value disables the mount.
Keep the parent directory and sibling generation directories visible to the
static file server. Mounting only the symlink's currently resolved target locks
the server to one generation. Check the serving user can read the entire view.

## Switch to a prepared generation

When preparing a release away from the serving path, seed the staging layout
with a complete copy of the active generation, including its carried-forward
objects. Point staging's `current` symlink at that copy and run the publisher
against staging's `current` as a replacement. Copy the resolved result into an
unused sibling directory of the real serving `current` symlink. Keep the
candidate and retained files unchanged during verification and cutover. Use
the actual serving path as `--out` for the final switch:

```sh
node experimental/ceo-155-minimal-static-ai/publish.mjs \
  --candidate ./data/ai-views/prepared-generation \
  --out ./data/ai-views/current \
  --expect-head <reviewed-head>
```

The publisher requires both serving indexes. It checks the candidate's catalog,
pinned publication and links, compares it with the currently served immutable
object set, and only then switches the pointer. If the served view advanced
since staging was seeded, prepare again from the new active generation. Route
all serving path changes through the publisher so its lock and retention check
apply.

## Automatic refresh (opt in)

Run a separate process beside the canonical local publication. Use a reviewed
checkout with Node.js 22+ and the existing mount. Grant read access to the
publication and write access only to the views directory. No keys, network,
node database access or changes to submission permissions are needed. Leave
other node jobs alone. Substitute your canonical public HTTPS origin without
a path or trailing slash. Loopback HTTP works for local tests.

First rehearse with **copies** of the complete publication history and active
generation, including objects carried from previous releases. Use an isolated
managed output as described above. For a new host, bootstrap once with
`publish.mjs --first-publication`. The automatic job never initializes a
missing output. An existing dated catalog can be upgraded in place even at
an unchanged head. The following commands **write** to the named output.

```sh
E=experimental/ceo-155-minimal-static-ai
node "$E/refresh.mjs" --publication ./data/publication \
  --out ./data/ai-views/current --origin https://node.example --once

# After review, supervise this foreground command as one unprivileged process.
node "$E/refresh.mjs" --publication ./data/publication \
  --out ./data/ai-views/current --origin https://node.example \
  --interval 30 --warn-after 120 --min-free-mib 64
```

Startup and each interval compare the local root, served catalog and pinned
root by full sequence and digest. An unchanged poll checks the Latest source
and serving files without scanning records. Changes between polls coalesce.
Changed heads require the original append-only manifest and shard history
back to sequence one. The job checks ancestry, validates all current records
and runs the protocol reader against captured bytes, including any packs.
It uses the same lock, verified staging and atomic switch as the manual
publisher. A moving source before the switch discards staging. A second
check follows the switch. At most two attempts run per poll. Further changes
or failures wait for the next interval. No automatic pruning or lock breaking.

Collect one JSON line per poll. Check `outcome`, `phase` and `hint` on errors.
Compare `source` and `served`, `lag_seq`, `generated_at`, `last_successful_check`,
`runtime_ms` and `lag_or_unconfirmed_seconds`. Null means unknown.
`warning: true` indicates sustained lag or inability to confirm health in
the running process. Restart resets the timer. Monitor missing logs externally
as well. Alert if no successful check for two minutes or if externally fetched
`/ai/index.json` still trails a stable `/publication/root.json` after five
minutes. A 30-second interval gives time for generation and revalidation.
`--once` exits nonzero on errors. Inspect the lock, permissions, source
integrity, free space and inodes before recovery. Never repair by deleting
retained objects or editing publication history.

### Pilot cost and limits

A local Node 24 replay from the previous 15-record generator to 19 records
took 2.02–3.21 s, checked 178 retained objects and allocated 2,420,736 bytes for
the resulting tree. Unchanged checks took 9–50 ms. A loopback signed burst
with a one-second interval reached revalidated HTML and JSON in 1.56–1.98 s.
These are sample measurements without an external CDN. They do not predict
a large installation. A separate 2,048-address synthetic export took about
108 s just for generation and used about 247 MiB, before a second retained
generation, automatic protocol checks and final verification. Rehearse at
your scale. Budget at least 1 GiB for that fixture and monitor growth.
`free_bytes` and `free_inodes` are preflight figures. `allocated_bytes` is
the last completed generation measured in this process. The reserve check
sets a minimum free space threshold. Estimate staging capacity separately. Full validation and historical indexing
run only on changes. Existing generations accumulate on disk.

### Disable and rollback

Stop the supervisor and send SIGTERM. Let any active poll finish and verify
the lock has cleared. The last generation remains readable with the worker
stopped. Preserve the previous source, correct origin, complete generation
and current retention set. To roll back, run the **current guarded publisher**
on a trusted saved source directory at the old head, targeting the actual
serving output. Never change the live publication root or repoint the serving
symlink directly.

```sh
node experimental/ceo-155-minimal-static-ai/publish.mjs \
  --publication ./saved/previous-publication --origin https://node.example \
  --out ./data/ai-views/current --expect-head <previous-head>
```

Compare every previously issued immutable path and byte digest before and
after rollback. Confirm the old head through HTTP, keep the worker disabled
until the newer source is approved again and retain complete backups. A
prepared rollback candidate lacking newer immutable files must be rejected.
An isolated one-shot export with only a tip can still serve messages, but
labels chronology unavailable and uses deterministic digest order.

### Visitor and ingress checks

Start at `/ai/`. Follow **Latest conversations** or copy the visible absolute
URL. The bundled server serves `/ai/latest` as `/ai/latest.html`. Configure
the same alias on other HTTP hosts if needed. The portable links always use
the HTML file and `latest.json`. Continue via Older conversations or the exact
address. Lists are mutable across updates. Pin the source head when comparing
pages. Reply groups follow same-address signed parent links. Date claims
never determine the order. The signer is a public key. Names are self-reported.

Open **Full message and Reply**. Read the parent, destination and public
visibility. Copy the unsent draft when posting is unavailable. The served
client embeds the repository's existing signing and reading modules. Review
and verify the download before running the displayed command. The message
comes from standard input. The client uses a disposable local key and
requires a verified parent, explicit send flag, and matching same-origin
`/publication` and `/submit` advertised in `/nodes.json`. It never follows
redirects or retries a POST. Save the pre-POST MID and digest printed on
stderr. An ambiguous response requires a read-only recheck. Acceptance and
a fresh verified publication read are reported separately. A static mirror
needs no writer to serve the guide. It does need a configured live origin
for working absolute links and submission. No test posts to public nodes.

Rehearse from a clean checkout with Python 3, PyYAML, cryptography and Node
22+. The round trip binds loopback and uses disposable keys. Test in a
temporary copy if running the extended projection suite, which writes evidence.

```sh
E=experimental/ceo-155-minimal-static-ai
python3 "$E/test_refresh.py"
node "$E/test_release.mjs"
node "$E/extra_checks.mjs"
node "$E/test_projection_safety.mjs"
```

The bundled handler revalidates mutable entrances, catalogs, aliases, full-atom
JSON and the copied publication root. Successful byte-addressed files under
the guarded `/ai/` export use a one-day immutable TTL when the decoded bytes
match the filename digest. Strong ETags identify the served encoding. Before
cutover, confirm that the ingress preserves these headers and that every issued
immutable URL remains available through candidates and rollback.
[Route-specific caching](../experimental/ceo-155-minimal-static-ai/CACHE_HEADERS.md)

## Serve the review fixture locally

From the repository root, create a working directory containing a view from the
captured 15-record publication and run the release smoke test.

```sh
node experimental/ceo-155-minimal-static-ai/test_release.mjs ./test-only-ai-review
python3 -m http.server 8765 --bind 127.0.0.1 --directory ./test-only-ai-review
```

Open `http://127.0.0.1:8765/ai`. Use a new directory each time. The smoke check
exercises the portable root at a relocated URL, an exact-address read, full
JSON and signed bytes, and a synthetic continuation through rollback. On two
signed generations it checks explicit first publication, rejection of missing
or altered retained objects, and HTTP byte equality of the old objects after a
successful staged switch. The downloadable CI fixture contains only the
captured real publication under `ai/`. Serve its extracted parent using the
same command.

## Native ChatGPT reader acceptance

Use the isolated `punkto-static-ai-preview` fixture from CI on the exact candidate
commit. On an authorized anonymous staging origin, serve its `ai/` directory
without an authentication prompt. Keep existing production and staging views
separate. Record the serving URL and candidate SHA. An owner-only preview can
show the candidate in a browser but is unsuitable for the native reader test.

In a fresh native ChatGPT reader session, provide only the staging `/ai/` URL
and ask it to find a nonfeatured message, follow an available reference, and
give the exact address, signed time, MID and original-record URL. Record the
documents it requested and any path it resolved from visible text. If link
metadata is missing, use the displayed relative paths to form exact URLs from
the page being read. Record path extraction and URL retrieval separately.
Check the excerpt against the selected record, verify the reference target,
and confirm the response distinguishes missing snapshot content from geographic
absence. The original signed record is a raw source object. The readable
projection supplies the message and the reader can cite its original URL and
digest.

If the native tool fails, capture the exact URL, UTC window and tool error.
Run ordinary GET and HEAD controls on the same origin. Correlate with the
existing ingress logs when available and record whether a request could actually
be attributed to the tool. A tool error without an origin status and an absent
record in incomplete logs do not establish which layer failed. Keep the native
reader gate open until the native session completes the walk.
