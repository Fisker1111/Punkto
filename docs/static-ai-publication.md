# Publish the static Punkto AI reading view

The Punkto image serves an operator-prepared Discover and Read generation at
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
  --out ./data/ai-views/current \
  --expect-head <reviewed-head>
```

The root is read once. The publisher checks the requested head, manifest,
shards and signed records. It uses the served `current` target as the source
for retained files and checks every retained path and SHA-256 before atomically
replacing `current`. This check covers `pages/`, `html/`, `full/` and immutable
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

## Freshness, retention and rollback

Use one scheduled or deliberate refresh after a source head has become
available. Compare `/ai/index.json` with the publisher's live
`/publication/root.json` to detect lag. The generated page shows the source
head, sequence and generation time. A plain static host reports its pinned
snapshot and cannot measure whether another server has advanced.

Old immutable page and source-object URLs are carried forward. Keep at least
the current and previous complete generation directories and their source
snapshots. To roll back, run the same publisher against the previous source and
head into the **current** output path. This preserves issued continuations
from both versions. Directly repointing the active symlink can strand clients
holding links first published by a newer build.

Old generation directories can be archived once no operator uses them, but the
active view's carried-forward object tree still grows. Budget at least 1 GB of
working space for a 2,048-address pilot, measure each run, and begin with one
deliberate refresh per day or less. This is a conservative starting point for
this experiment. Earlier sparse fixture generation wrote 37,199 files, 63.1 MB
of bodies and 245.5 MB allocated in 281.8 seconds. The existing generator
revalidates every signed record on each run. Reuse preserves URLs and limits
changed bytes. It does not avoid validation or rendering. Keep the immutable
objects required by the agreed retention window. Schedule any fresh object
tree only after that window has expired. This version has no automatic pruning.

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
