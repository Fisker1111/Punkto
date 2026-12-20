"""Isolated fixture proof: HPKE-style, NOT RFC 9180 HPKE. Never production.

AAD excludes MID: MID commits to the resulting ciphertext, so including it
would be circular. Fixture scalars/nonces and exported content keys are public
TEST DATA. ML-KEM encapsulation remains randomized, including in fixture mode.
"""
import base64
import hashlib
import json
import os
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # Import unchanged carrier without writing there.
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / 'punkti_node'))
import carrier
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.asymmetric.mlkem import MLKEM768PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

CLASSICAL = 'X25519-HKDF-SHA256-ChaCha20Poly1305'
HYBRID = 'MLKEM768-X25519-HKDF-SHA256-ChaCha20Poly1305'
VERSION = 'punkti-layer4-proof/1'
PLAINTEXT = b'Fixture only: a private note at a public point.'
SEEDS = dict(sender=bytes(range(32)), recipient=bytes(range(32, 64)),
             ephemeral=bytes(range(64, 96)), mlkem=bytes(range(64)))


def b64(raw):
    return base64.b64encode(raw).decode('ascii')


def unb64(value):
    raw = base64.b64decode(value, validate=True)
    if b64(raw) != value:
        raise ValueError('noncanonical base64')
    return raw


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()


def fixture_keys():
    """Public fixed private keys, for tests ONLY; ML-KEM uses a 64-byte seed."""
    return (Ed25519PrivateKey.from_private_bytes(SEEDS['sender']),
            X25519PrivateKey.from_private_bytes(SEEDS['recipient']),
            MLKEM768PrivateKey.from_seed_bytes(SEEDS['mlkem']))


def context(sender):
    return dict(pk=b64(sender.public_key().public_bytes_raw()), h='u4pruydqqv_12.5', t=1796169600000)


def recipient_keys(recipient, pq=None):
    return dict(x25519=b64(recipient.public_bytes_raw()),
                mlkem768=b64(pq.public_bytes_raw()) if pq else None)


def fingerprint(keys):
    return hashlib.sha256(encode(keys)).hexdigest()


def aad(header, keys, ctx):
    return encode(dict(domain='PUNKTI-L4-AAD', envelope=header,
                       recipient_public_keys=keys, sender_pk=ctx['pk'], h=ctx['h'], t=ctx['t']))


def derive(secret, authenticated):
    return HKDF(algorithm=hashes.SHA256(), length=32,
                salt=hashlib.sha256(b'PUNKTI-L4-KDF\0' + authenticated).digest(),
                info=b'PUNKTI-L4-content-key\0').derive(secret)


def encrypt(plaintext, recipient, ctx, *, pq=None, fixture=False):
    """Return envelope and (test evidence only) derived content key.

    Hybrid IKM is ML-KEM secret || X25519 secret, both 32 bytes.
    No sender authentication without validation of the outer signed carrier.
    """
    ephemeral = (X25519PrivateKey.from_private_bytes(SEEDS['ephemeral']) if fixture
                 else X25519PrivateKey.generate())
    keys = recipient_keys(recipient, pq)
    header = dict(v=VERSION, suite=HYBRID if pq else CLASSICAL,
                  epk=b64(ephemeral.public_key().public_bytes_raw()),
                  nonce=b64(bytes(range(12)) if fixture else os.urandom(12)),
                  recipient_fingerprint=fingerprint(keys))
    secret = ephemeral.exchange(recipient)
    if pq:
        pq_secret, kem_ciphertext = pq.encapsulate()  # No seed argument.
        header['kem_ciphertext'] = b64(kem_ciphertext)
        secret = pq_secret + secret
    authenticated = aad(header, keys, ctx)
    key = derive(secret, authenticated)
    return encode(dict(header, ciphertext=b64(ChaCha20Poly1305(key).encrypt(
        unb64(header['nonce']), plaintext, authenticated)))), key


def decrypt(envelope, recipient, ctx, *, pq=None):
    header = json.loads(envelope)
    if encode(header) != envelope:
        raise ValueError('noncanonical envelope')
    ciphertext = unb64(header.pop('ciphertext'))
    suite = HYBRID if pq else CLASSICAL
    fields = {'v', 'suite', 'epk', 'nonce', 'recipient_fingerprint'}
    if pq:
        fields.add('kem_ciphertext')
    if set(header) != fields or header['v'] != VERSION or header['suite'] != suite:
        raise ValueError('unsupported envelope')
    keys = recipient_keys(recipient.public_key(), pq.public_key() if pq else None)
    if header['recipient_fingerprint'] != fingerprint(keys):
        raise ValueError('wrong recipient fingerprint')
    secret = recipient.exchange(X25519PublicKey.from_public_bytes(unb64(header['epk'])))
    if pq:
        secret = pq.decapsulate(unb64(header['kem_ciphertext'])) + secret
    authenticated = aad(header, keys, ctx)
    return ChaCha20Poly1305(derive(secret, authenticated)).decrypt(
        unb64(header['nonce']), ciphertext, authenticated)


def atom_for(envelope, sender, ctx):
    atom = dict(v=carrier.VERSION, **ctx, x=b64(envelope), alg='ed25519',
                refs=[dict(target='punkti/0.6:' + 'ab' * 32, rel='fixture')],
                ext=b64(b'public fixture extension'), sig=b64(bytes(64)))
    atom['sig'] = b64(sender.sign(carrier.SIGN_DOMAIN + carrier.canonical(atom)))
    return atom


def vector(envelope, key, sender, ctx):
    atom = atom_for(envelope, sender, ctx)
    return dict(envelope=b64(envelope), content_key=b64(key), atom=atom,
                record=b64(carrier.record(atom)),
                mid=hashlib.sha256(carrier.MID_DOMAIN + carrier.canonical(atom)).hexdigest(),
                plaintext_sha256=hashlib.sha256(PLAINTEXT).hexdigest())
