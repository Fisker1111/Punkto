# Punkto Agent Instructions

## Current engineering context — 20 December 2026

Punkti is an independent open spatial Layer-3 protocol. Punkto is a product above it: a node/reference implementation, public static HTTP reading surface and existing PWA. Preserve frozen spatial-only Punkti v0.6, canonical signed bytes, exact place and time, content-derived identity and independent interoperable operators. `/ai` Discover/Read is static-first; ordinary HTTP GET and linked HTML/JSON should work without required plugins, accounts, SDK or runtime database. Existing MCP is optional compatibility; no new work follows simply from it being deployed.

For authorized project collaborators, read [CEO-OS/CEO.md](https://github.com/Fisker1111/CEO-OS/blob/main/CEO.md), [live issues](https://github.com/Fisker1111/CEO-OS/issues), [TODO](https://github.com/Fisker1111/CEO-OS/blob/main/TODO.md), [review policy](https://github.com/Fisker1111/CEO-OS/blob/main/docs/review-policy.md) and [HERMES.md](https://github.com/Fisker1111/CEO-OS/blob/main/HERMES.md). An independent contributor without access to those project-management files should follow the public protocol specifications, local repository instructions and the clearly scoped issue/maintainer request; do not make private CEO-OS access a runtime or protocol prerequisite.

### Current task and roles

- Founder approves product direction, starts Codex pickup and decides reserved production/protocol/write/release gates.
- ChatGPT prepares/reviews bounded CEO-OS GitHub issues. Codex is the implementation engineer: inspect live issue/PR and exact refs, implement/test on review branches, independently review exact head and report actual evidence. No unapproved server edits/deployment.
- The Founder can tell Codex **“Check for new tasks”**: select eligible open `worker:codex` + `status:ready` issue, follow explicit priorities/dependency gates, check evidence before starting, then write precise outcome back. One task by default; no automatic worker dispatch.
- Hermes is the existing authorized operator for explicitly scoped operational execution. Do not duplicate its active Kanban or use a direct operator execution in parallel. Historical Agent Zero (AZ) instructions below concern Pilot-1, not the current handoff.
- GitHub CI and exact independent review remain required; use the approved issue's specific test/release contract. A local pass alone is not release acceptance. Founder retains reserved product/production decisions, with ordinary reviewed work subject to CEO-OS policy.

Read [docs/agent/CODEX_CURRENT_TASK.md](docs/agent/CODEX_CURRENT_TASK.md) for the current /ai pointer and the historical Pilot-1 hold. A historical HOLD under the Pilot-1 section applies to that old branch/task and does not cancel separately approved current GitHub issues. Conversely a current issue does not authorize resuming Pilot-1. Confirm actual live labels, prior implementation/PR, review and production receipts before working; stop at named blockers. Preserve old branch/task history. Do not reopen closed work or deploy a different candidate using an old GO.

### Static /ai and deployment safety

Read [docs/static-ai-publication.md](docs/static-ai-publication.md) before generating, changing or switching a serving view. Keep the public view bounded and portable; use verified source records, relative linked navigation and honest snapshot coverage. Preserve all issued immutable URLs byte-identically across activation and rollback; capture the actual live state and retained inventory, prove the candidate and rollback union in isolation, verify immutable image and exact source identity, and use the approved guard. No raw serving symlink flip, no first-publication mode over an existing current view, no unrelated DNS/TLS/WAF/Cloudflare/write/key change. An operator must have explicit scoped production authority, a reviewed packet and a safe rollback. Never bypass SSH permission/host-key checks. Ordinary HTTP success is not a native ChatGPT pass or proof of global completeness; distinguish source merge, image readiness, production cutover and independent client acceptance in receipts.

### Existing PWA / historical Pilot-1 context

The accepted historical PWA product model is Text (readable atoms), Map (spatial/3D), + (create/place), Settings (identity/network/app/admin). Navigation was `Text | Map | + | Settings` with approximate weights 35/35/15/15. On specifically approved legacy styling work consult `PUNKTO_UI_PRINCIPLES.md` (dark/glass unification, one nav bubble, no hamburger, clustered map controls, staged Create sheet). Do not use this as authority to start PWA redesign or resurrect the old Pilot workflow. The legacy Windows `punkto-codex.ps1` launcher belongs to that workflow, not the current manual CEO-OS queue.

---

## Agent rules

- Be conservative.
- Inspect before editing.
- Prefer small, focused commits/PRs.
- Do not redesign while fixing bugs.
- Do not change protocol/sync/storage/backend unless explicitly requested.
- Do not replace MapLibre/deck.gl unless explicitly requested.
- Do not add social features unless explicitly requested.
- Do not expose protocol/internal language in primary user UI.
- Keep Text and Map as two views of the same atoms.
- Keep Settings as the place for identity/network/debug/admin.
- Always report files changed, tests run, and manual verification.
- **Do not silently expand scope.**
  - If a task is implementation, do not redesign.
  - If a task is deployment, do not refactor app code.
  - If a task is review, do not apply unrelated fixes.

---

## Current UI module ownership

| File | Owns |
|---|---|
| `pwa/ui-shell.js` | Shell/nav/page switching/settings visibility/counts |
| `pwa/ui-text.js` | Text feed/cards/empty/location/actions |
| `pwa/ui-map.js` | Map wrapper/focus/resize/lazy map boundary |
| `pwa/app.js` | Lifecycle, sync, IndexedDB, protocol/network, atom creation, coordination |
| `pwa/index.html` | Mostly static containers |
| `pwa/ui-create.js` | Create flow UI / placement interaction |
| `pwa/key-management.js` | Key/identity logic |
| `pwa/sw.js` | Service worker (currently unregisters itself — plain web app) |

---

## Historical PWA/Pilot checks (retain when relevant)

Before committing PWA changes, run when relevant:

```bash
node --check pwa/app.js
node --check pwa/ui-shell.js
node --check pwa/ui-text.js
node --check pwa/ui-map.js
node --check pwa/ui-create.js
node --check pwa/key-management.js
node --check pwa/sw.js
node --input-type=module --check < pwa/app.js
```

All relevant checks must exit 0 before committing; use the current issue and exact required CI workflows. Historical Pilot CI repeats these checks against the pushed SHA.

Relay regression suite:

```bash
python3 relay/test_relay.py
```

Historical Pilot-1 notes recorded pre-existing relay failures and an informational regression report; do not assume that is the current baseline or a waiver of required tests. Verify current checks and blocker evidence for any relay/protocol change.

---

## Historical PWA manual browser checklist

- Fresh InPrivate or `reset.html`
- Confirm console hard marker matches commit
- Confirm intended default page for the current Pilot slice
- Confirm nav: `Text | Map | + | Settings`
- Confirm settings panel closed on first load
- Tap **Map** → map tiles load, location behavior works
- Tap **Text** → text feed or empty state
- Tap **+** → create atom modal opens
- Tap **Settings** → settings panel slides up, button highlights
- Tap Settings again → panel closes, button unhighlights
- Tap **Show on map** on a Text card → switches to Map, focuses atom
- Test `/p/<id>` deep link → opens Map, focuses atom
- Test create with altitude if practical
- Check browser console for uncaught syntax/runtime errors

---

## Historical Pilot deployment checklist — not current production authority

Historical Pilot reference: `DEPLOYMENT_CHECKLIST.md`. Current production requires the approved exact release packet, operator scope and static-view runbook above. The old AZ role is historical.

Pilot rule:

1. Confirm the exact approved SHA.
2. Confirm `Pilot CI / PWA validation` is green for that SHA.
3. Deploy that SHA only — do not deploy branch tip by name if it has moved.
4. Verify the served version marker / hard marker and live browser behavior.
5. Record SHA + host + result in the active PR.
6. Stop for human/product acceptance when requested.

Production nodes remain separate from test1. Never make node1/node2 the first integration test for an unaccepted Pilot slice.

Historical compose example only (not authorization or the current /ai release procedure):

```bash
docker compose pull && docker compose up -d --force-recreate
```

Always verify with hard marker and `docker compose ps`.

---

## Legacy local development notes (verify against current source)

Two runnable services; no build step, no Docker needed for local dev. Python deps (`requests`, `PyYAML`, `cryptography`) are installed by the startup update script.

### Relay (Python, `relay/relay.py`)
- Standard run/test commands are in `relay/README.md`. The default bind is `127.0.0.1:8000`; tests run via `python3 test_relay.py` (no pytest required).
- Non-obvious: besides the documented `PUNKTO_DATA_DIR`, the relay also defaults `PUNKTO_NODE_KEY` to `/data/node-key.json` and `PUNKTO_ATOM_LOG_PATH` to `/data/atoms.log.jsonl` (absolute `/data`, writable only inside the Docker image). For local dev these must be redirected to a writable dir, e.g.:
  ```bash
  PUNKTO_DATA_DIR=/tmp/punkto-data \
  PUNKTO_NODE_KEY=/tmp/punkto-data/node-key.json \
  PUNKTO_ATOM_LOG_PATH=/tmp/punkto-data/atoms.log.jsonl \
  python3 relay.py
  ```
  The `node config missing at /config/punkto-node.yml; using safe defaults` log line is expected locally and harmless.
- Acceptance window: `POST /atom` rejects timestamps older than 24h (`atom_too_old`). Use a current-millis `t` when posting test atoms.

### PWA (vanilla JS static files, `pwa/`)
- No bundler/npm; dependencies are vendored in `pwa/lib/` and `pwa/nacl.min.js`. Serve the directory statically (e.g. `python3 -m http.server 8080` from `pwa/`). Map tiles and the no-relay fallback (`node1/node2.punkto.xyz`) require internet.
- Non-obvious: the PWA targets its relay at `window.location.origin` (`NODE_URL` in `app.js`), and **create-atom posts to the relay first and only stores locally on success** (`submitAtomFromModal`). A plain static server on `:8080` has no `/atom` endpoint, so the create flow silently falls back to the production seed nodes. Never trigger production fallback writes while testing. Confirm all endpoints are isolated and public writes cannot occur without explicit authorization. To exercise create end-to-end against a *local* relay, serve the PWA behind a front that also reverse-proxies the relay API paths (`/atom`, `/latest`, `/feed`, `/info`, `/node`, `/health`, `/status`) to the relay on `:8000`, so they share one origin (this is what production Caddy does).

### Quick checks
- PWA JS syntax: the checks under "Required checks" above.
- Relay: `python3 relay/test_relay.py`.
- Core lib/CLI: `python3 -m core.cli make <lat> <lon> <alt>` / `decode <p:...>`.
