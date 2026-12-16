# Signed contribution limits

Signed contributions today use the existing HTTP POST submit path and client-owned signing through `pwa/punkti/punkto-reply.mjs` and `submit.js`. A persistent `--key-file` keeps a local 32-byte hex seed outside git with mode 0600; absent secure storage, an ephemeral in-memory Ed25519 key is possible. Candidate tooling performs no POST and implements no new production signing or write path. Existing mandatory compatibility harnesses are permitted to POST only to isolated loopback fixtures; the current sandbox denies their listener setup. Synthetic fixture signing reuses the existing carrier with throwaway in-memory keys. Public contribution UX remains future work.

Ed25519 is not post-quantum. Key custody is the signer's problem. Loss ends continuity, not validity of earlier signatures. Do not send secrets or recovery words to MCP or chat memory. Signature checks establish key control, not the real actor, truth or physical presence.

Acceptance ≠ visibility ≠ preservation. Publication can lag; hosts may limit submissions. Replication remains not-measured; independent custody is not guaranteed. Public, unencrypted content may be independently archived and cannot be promised permanent erasure. No content is guaranteed to survive forever.

Replies inherit the verified parent's exact h. New marks require an explicit h or all of latitude, longitude and chosen WGS84 ellipsoidal height; never infer ground elevation or default to zero. Future key-custody improvements or post-quantum migration are optional future work, not implemented in this slice.
