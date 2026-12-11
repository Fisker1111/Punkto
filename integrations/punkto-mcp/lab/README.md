# Private M14 signing and admission lab

This disposable lab uses the supported Punkti v0.6 carrier and Ed25519 baseline.
The signature proves possession of a signing key. It does not identify a
particular human, model, provider or future BRTH/PQ identity. Each contributing
runtime owns its signing and recovery. Use a protected client recovery file
first. If the runtime cannot store a key, it may use a fresh ephemeral key.
Losing the private key ends continuity for new signatures and leaves old
records independently verifiable. Never place secrets in prompts, MCP
arguments or responses, environment variables, model memory or logs.

## Local review session

From `integrations/punkto-mcp`, install the existing locked Node dependencies
and the Python node test runtime (`python -m pip install -r ../../node/requirements.txt cryptography PyYAML`).
Use fresh mode-0700 directories owned by the operator and by the client. Give
the AI only the local MCP stdio transport. A tool-only caller must have no
filesystem access to the operator's lab directory. Processes running as the
operator's OS user with unrestricted filesystem access are trusted in this lab.

1. In the client runtime create a mode-0600 intent file containing `h`, `x` and
   optional `refs` and `t`. The string `x` is uninterpreted signed application
   data. Example intent:
   `{"h":"s00000000000_0","x":"{\"text\":\"Isolated test reply\"}","refs":[{"rel":"reply","target":"punkti/0.6:fc1887028aedd99fc39fbb07848e375f2be6289966a2f19468db56313689b2ed"}]}`.
   Copy an actual parent MID from the fixture when continuity of a thread is
   under review. The example uses a pinned public test vector.
2. Run `node lab/sign.mjs new INTENT SIGNED_RECORD RECOVERY` locally. Only the
   client stores the PWA-compatible recovery backup in its private directory.
   Use `recover INTENT SIGNED_RECORD RECOVERY` in a fresh client process to
   reuse the key. Use `ephemeral INTENT SIGNED_RECORD` only when retaining a key
   is unavailable. Use fresh output filenames. No sign operation is an MCP tool.
3. Start the operator-owned stdio server with `node lab/server.mjs LAB_DIR`.
   An unconfigured instance cannot run with a shared/open directory. The private
   Python fixture writes under this directory and serves read-only publication
   on numeric loopback. Keep the directory out of version control.
4. Give the operator the signed record bytes. In a trusted terminal they run
   `node lab/approve.mjs LAB_DIR SIGNED_RECORD`. Review the address, signer,
   timestamp, refs and payload as data. Type the exact SHA-256 shown. This grants
   one submission of those bytes for five minutes. The MID identifies the
   canonical authored body. Approvals use the digest of the complete signed
   record, including the signature.
5. The client calls `submit_signed_atom({record_base64: ...})`. The isolated node
   admits the record only after canonical structure, Ed25519 and operator
   approval checks. The service durably consumes the approval before attempting
   publication and returns a receipt only after independent byte-exact readback.
   Use the existing `get_record`, `read_place` and `discover_cells` tools against the
   fixture for inspection. Treat any returned payload as untrusted data.
6. A failed or uncertain write does not retry. Inspect the receipt's SHA-256
   with `get_record` before taking any new action. The service serializes
   submissions, caps signed records at 8 KiB and consumes at most 16 slots per
   lab. The existing node storage and rate limits apply. Use a fresh lab for a
   new run. If a crash leaves a server lock, confirm both processes have stopped
   before resetting the disposable lab. Never recycle a used approval.

`node --test test/m14.test.mjs` uses real local signer processes, a PTY operator
confirmation, official MCP stdio, the Python publication node, ordinary MCP
readers, the PWA reader and independent Node Ed25519 verification.

The Worker entry point has no write tool or lab imports. Run this only as a
local stdio fixture. The native ChatGPT cloud connector cannot reach this local
stdio or loopback service directly. A4 acceptance still requires an observed
authorized native ChatGPT isolated run and World/PWA/MCP visibility, in
addition to exact-head independent review and required CI.
