# Layer-4 isolated proof evidence

2026-12-02. Source inspected at HEAD
`2a8d9b7844bac8557fc3c2071469e72a258a1866`. Python 3.14.9,
cryptography 50.0.1. Only public fixture keys and invented plaintext used.
No production code changes, commits, deployments, or network submissions.

## Construction and reproducibility

`layer4.py` implements an **HPKE-style** envelope, not RFC 9180 HPKE: it
has its own suite names, JSON framing, AAD and KDF schedule; no RFC 9180
interoperability is claimed. Crypto primitives come from `cryptography`.
Classical IKM is ephemeral/static X25519 ECDH. Hybrid IKM is the 32-byte
ML-KEM-768 shared secret followed by the 32-byte X25519 shared secret.
HKDF-SHA256 derives a 32-byte ChaCha20Poly1305 content key. HKDF salt is
SHA256(`PUNKTI-L4-KDF\0` || AAD), info is `PUNKTI-L4-content-key\0`.

Envelope bytes are sorted, compact UTF-8 JSON. Its header contains version,
suite, ephemeral X25519 public key, 12-byte nonce, recipient fingerprint and
(for hybrid) KEM ciphertext. The ciphertext field includes the 16-byte AEAD
tag. AAD binds the complete header, recipient public keys, sender atom `pk`,
`h`, `t`, and an AAD domain label. Fingerprint = SHA256 of canonical JSON
containing the X25519 public key and ML-KEM public key (null for classical).
**MID is excluded from AAD**: it commits to the resulting ciphertext bytes,
so including it would create a circular dependency. Sender authenticity
requires validating the signed outer carrier, not merely decrypting.

`fixture=True` fixes the ephemeral scalar and nonce. `fixture_keys()` fixes
Ed25519 and X25519 32-byte private inputs and the ML-KEM 64-byte seed.
These are public TEST-ONLY keys; never reuse these keys/nonces for real data.
The proof API also returns the content key solely for fixture evidence.
The published fixtures themselves have **no confidentiality**, because their
private inputs and content keys are deliberately published.

The amended ML-KEM rule is followed: `encapsulate()` has no seed argument;
it returns `(shared_secret, ciphertext)` with lengths 32 and 1088 here.
`vectors.json` records one randomized encapsulation, derived content key,
envelope, signed record, MID and plaintext hash. `make_vectors.py` always
regenerates classical bytes but preserves and decapsulates the existing
hybrid fixture. Deleting the vector file creates a new hybrid fixture.
The test verifies whole-file regeneration with an existing recorded fixture
is byte-identical; fresh encapsulations are round-trip tested and differ.

Run from this directory:

```sh
python3 make_vectors.py
python3 test_layer4.py
```

## What the tests demonstrate

- (a) Both stored profiles decrypt to the exact original bytes; exported
  content keys independently open their AEADs. Fresh profiles round-trip.
- (b) Wrong X25519 recipient rejects for both profiles; wrong ML-KEM key
  rejects for hybrid.
- (c) One-bit changes to ciphertext and tag each reject with `InvalidTag`.
- (d) Changed h, t, sender pk, recipient fingerprint, version, suite, nonce,
  ephemeral key, and hybrid KEM ciphertext reject. Header validation may
  reject before AEAD; changed h/t/pk specifically fail AEAD authentication.
- (e) Imports the unchanged `punkti_node/carrier.py`; builds actual v0.6
  atoms, signs `SIGN_DOMAIN + body`, gets `State.VALID`, and checks the
  exact record survives record→decode→record. MID is SHA256(`MID_DOMAIN`
  + body), not the record hash; the carrier address adds `punkti/0.6:`.
- (f) Changing ciphertext inside base64 `x` without re-signing gives
  `INVALID-provenance` and a different MID.
- (g) Without decrypting, the record exposes h, t, alg, pk, refs, ext, MID,
  and ciphertext length. The test asserts their values and inventory.
- Reconstructed static recipient keys decrypt archived envelopes without
  the sender ephemeral private key. This is a concrete counterexample to
  forward secrecy against compromise of the full recipient key material.

Additional public leakage: carrier version/signature, envelope version/suite,
recipient fingerprint (linkability), ephemeral public key, nonce, ML-KEM
ciphertext, envelope/record lengths. The AEAD ciphertext length is plaintext
length + 16: there is no padding. h exposes the spatial point and t the
 timestamp; pk, refs and ext remain public even when x is encrypted.
Network traffic analysis, timing and transport observers are not tested.

## Signing-discrepancy investigation

Line numbers below refer to the inspected HEAD, not the experimental files.

**Canonical v0.6:** `punkti_node/carrier.py:19–21` defines sign/MID domains
and fields `v,t,h,x,alg,pk,refs,ext,sig`. `canonical()` at :68 uses binary
length-prefixed fields (:91–107); sig is checked for encoding but excluded
from the canonical body. `record()` at :130 frames body and signature;
`decode()` at :137 reconstructs them. `validate()` at :199 computes
SHA256(MID_DOMAIN + body) at :206 and verifies Ed25519 over SIGN_DOMAIN +
body at :210. JavaScript mirrors this in `pwa/punkti/carrier.js:146`
(canonical), :184–210 (framing), :251–252 (`signingInput`), :264–265
(`computeMid`), :268–295 (encode/sign), :381 (verify).

**Legacy:** `relay/relay.py:585–590` serializes UTF-8 sorted-key compact JSON,
excluding only the top-level `sig`. `compute_atom_id()` at :593–594 is
SHA256 of those bytes without the v0.6 domain prefix.
`canonical_atom_for_signing()` at :612–626 returns the same JSON bytes;
:634 reads `pubkey`, :643 verifies that signature. The corresponding legacy
PWA signer is `pwa/key-management.js:2201–2226` (`_canonicalJson`, `signAtom`),
which adds `pubkey` before signing. Its recursive exclusion of `sig` differs
from the relay's top-level exclusion for objects containing nested `sig`
keys; no assertion of universal JSON equivalence is made here.

**Exactly what app.js stableJson does:** `pwa/app.js:260–266` defines the
serializer. Its two external call sites, :662–669 and :792, serialize reply
and creation **payloads** into `x_payload`. It neither signs nor computes
atom IDs. `pwa/sync/punkti-client.js:130–148` places that payload string in
carrier `x`; :202–208 submits it. The misleadingly named
`signAtomForSubmit` at `pwa/app.js:731–736` only checks identity and returns
its input. Actual signing is `pwa/punkti/submit.js:37` → carrier encodeRecord;
:54 sends `/submit`. A separate serializer in `pwa/protocol/atom-id.js:7–17`
is used for legacy SHA256 IDs at :31–37. `pwa/protocol/exact-link.js:16–22`
returns an existing v0.6 MID preferentially and only falls back to legacy
ID computation. These are distinct functions with distinct roles.

**Verdict:** two protocols coexist; sorted-JSON signing is not a description
of v0.6 canonical signing. Current checkout PWA publication uses v0.6.
The legacy deployment examples (`deploy/node1/Caddyfile:8–13` and
`deploy/node2/Caddyfile:5–10`) route legacy endpoints to relay, while
`deploy/docker-compose.yml:1–5` describes the combined submit/publication
service. Deployment files alone cannot establish live traffic.

Read-only HTTPS GETs on 2026-12-02 checked served JavaScript (no atoms, user
keys, private data, or traffic logs fetched):

| Served source | Observed path | SHA256 of served bytes |
| --- | --- | --- |
| https://punkto.xyz/app.js | :53/:68 creates Punkti client; :670/:801 pushes | c90aa17d5e08821bca614f87cfcdd0ae90f5e3f0cd583b3b9415c36cbcb837fa |
| https://punkto.xyz/sync/punkti-client.js | :208 submits carrier | 02e8bcc22e4a3672f5cc6082888a232ebd92e920c515be26418e3c5374320816 |
| https://punkto.xyz/punkti/submit.js | :37 encodeRecord; :54 `/submit` | 4e7588ff37c94e2bb98e60cfd1fb9447985967f87c2ba85f1ceef88f35bc23b6 |
| https://punkto.xyz/punkti/carrier.js | :9/:10 domains; :290 signing; :295 MID | 5083c2a28b4bd0b06ee6ff5b269ac62076ecd7313a476f7eab16c9c7ca64aaeb |
| https://node1.punkto.xyz/app.js | :51 network-client; :647 legacy window.signAtom | bf72b339f5d5c7f51cfacd55383acfefcc825cf4d0734949ad1eb3cfcf6282f3 |
| https://node2.punkto.xyz/app.js | :27 network-client; :1249 legacy window.signAtom | f7e4b20e0b9bcf0b0298a6104f26374019af95ba43d6795362d636d7f1760f8c |
| https://node1.punkto.xyz/sync/network-client.js and node2 equivalent | :18 `/atom` | d5a2990d04200d56424d1cd456c7ed3a128acd27cb1e2fc7d466456d480932ec |
| https://node1.punkto.xyz/key-management.js and node2 equivalent | :2201 JSON; :2219 pubkey; :2223 sign | 4f67b40ec97ca0b2410a72b399c7b9e5567000d4ff77c5726d86508acf7a1d23 |

All table fetches returned HTTP 200. The v0.6 client and submit module URLs
returned 404 on node1/node2. Thus **the served main application is wired for
v0.6, while the served node1/node2 applications are wired for legacy JSON**.
This identifies the publication paths of those served clients, not the
volume, success, or protocol of every production request. No packet/log
inspection or production write was performed; a stronger traffic-wide
claim would be unsupported.

**Bounded recommendation, separate task only:** document and implement an
explicit versioned adapter if interoperability is required. Acceptance:
retain original signed bytes and original namespaced ID; verify each protocol
with its own canonicalizer; never silently relabel/re-sign as the original
author; test legacy/v0.6 fixtures, nested-field differences, invalid versions,
signature failures, preserved references and immutable round trips; verify
the actual deployed endpoint routing. No adapter/protocol changes here.

## Security interpretation and non-claims

| Property | Classical HPKE-style | Hybrid feasibility profile |
| --- | --- | --- |
| Local evidence | X25519/HKDF/AEAD round trips and rejection cases | ML-KEM + X25519/HKDF/AEAD round trips and rejection cases |
| Passive-observer intent with secret non-fixture keys | Payload confidentiality under the primitives' assumptions | Same intent using both secret contributions |
| Harvest now, decrypt later | Recorded ephemeral and static public keys expose ECDH to a future break of X25519 | Adds ML-KEM contribution intended to resist a break of X25519 alone; tests do not establish quantum resistance or a secure-combiner proof |
| Forward secrecy for archived payloads | **NONE under static recipient-key compromise** | **NONE under compromise of the full static recipient key bundle** |

Round-trip and negative tests are functional evidence, not cryptographic
security proofs. The hybrid is not standardized HPKE and has no independent
cryptographic review here. No claim that compromising only one hybrid secret
breaks the other; that is distinct from full-recipient compromise tested here.
Neither profile tests quantum adversaries or establishes post-quantum security.

Rotation changes future recipient keys/fingerprints but cannot revoke a copied
old key or decryptable archive. Recovering archived data requires retaining old
recipient keys (both hybrid private components), or an explicitly designed
re-encryption/recovery scheme. Losing them loses access; backing them up also
preserves compromise exposure. Rotation/recovery workflows are not implemented
or validated by this proof.

**Explicit non-claims:** no PQ claim for classical; no proven PQ security for
hybrid; no forward-secrecy claim for either; no production readiness, audited
protocol, interoperability, key-distribution, authorization, replay protection,
secure memory erasure, or anonymity claim. No browser/manual UX testing applies
to this isolated Python proof.

## Actual test output

Captured directly from `python3 test_layer4.py` in this directory (stdout and
stderr combined); process exit code 0:

```text
test_a_fresh_randomized_roundtrip (__main__.Proof.test_a_fresh_randomized_roundtrip) ... ok
test_a_recorded_roundtrip_and_content_key (__main__.Proof.test_a_recorded_roundtrip_and_content_key) ... ok
test_archived_payloads_decrypt_with_static_recipient_keys (__main__.Proof.test_archived_payloads_decrypt_with_static_recipient_keys) ... ok
test_b_wrong_recipient (__main__.Proof.test_b_wrong_recipient) ... ok
test_c_ciphertext_and_tag_single_bit_tamper (__main__.Proof.test_c_ciphertext_and_tag_single_bit_tamper) ... ok
test_d_aad_context_tamper (__main__.Proof.test_d_aad_context_tamper) ... ok
test_e_real_carrier_signature_and_mid_replication (__main__.Proof.test_e_real_carrier_signature_and_mid_replication) ... ok
test_f_ciphertext_change_invalidates_outer_signature (__main__.Proof.test_f_ciphertext_change_invalidates_outer_signature) ... ok
test_g_public_metadata_inventory_without_decryption (__main__.Proof.test_g_public_metadata_inventory_without_decryption) ... ok
test_vectors_regenerate_classical_and_preserve_hybrid_bytes (__main__.Proof.test_vectors_regenerate_classical_and_preserve_hybrid_bytes) ... ok

----------------------------------------------------------------------
Ran 10 tests in 0.166s

OK
```
