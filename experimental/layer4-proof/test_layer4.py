"""Run with python3 test_layer4.py; no network or production writes."""
import sys
sys.dont_write_bytecode = True
import copy
import hashlib
import json
from pathlib import Path
import unittest
from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.mlkem import MLKEM768PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
import layer4 as l
import make_vectors


class Proof(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.vectors = json.loads(Path(__file__).with_name('vectors.json').read_text())
        cls.sender, cls.recipient, cls.pq = l.fixture_keys()
        cls.ctx = l.context(cls.sender)

    def profiles(self):
        for name, pq in [('classical', None), ('hybrid', self.pq)]:
            yield name, pq, self.vectors[name], l.unb64(self.vectors[name]['envelope'])

    def test_a_recorded_roundtrip_and_content_key(self):
        for name, pq, vector, envelope in self.profiles():
            with self.subTest(profile=name):
                for _ in range(2):
                    self.assertEqual(l.decrypt(envelope, self.recipient, self.ctx, pq=pq), l.PLAINTEXT)
                header = json.loads(envelope)
                ct = l.unb64(header.pop('ciphertext'))
                keys = l.recipient_keys(self.recipient.public_key(), pq.public_key() if pq else None)
                plaintext = ChaCha20Poly1305(l.unb64(vector['content_key'])).decrypt(
                    l.unb64(header['nonce']), ct, l.aad(header, keys, self.ctx))
                self.assertEqual(plaintext, l.PLAINTEXT)
                self.assertEqual(hashlib.sha256(plaintext).hexdigest(), vector['plaintext_sha256'])

    def test_a_fresh_randomized_roundtrip(self):
        for name, pq, _, _ in self.profiles():
            envelopes = []
            for _ in range(2):
                envelope, _ = l.encrypt(l.PLAINTEXT, self.recipient.public_key(), self.ctx,
                                        pq=pq.public_key() if pq else None)
                self.assertEqual(l.decrypt(envelope, self.recipient, self.ctx, pq=pq), l.PLAINTEXT)
                envelopes.append(envelope)
            self.assertNotEqual(*envelopes)
        # Fixed scalars/nonces do NOT make fresh ML-KEM encapsulations deterministic.
        first, _ = l.encrypt(l.PLAINTEXT, self.recipient.public_key(), self.ctx,
                             pq=self.pq.public_key(), fixture=True)
        second, _ = l.encrypt(l.PLAINTEXT, self.recipient.public_key(), self.ctx,
                              pq=self.pq.public_key(), fixture=True)
        self.assertNotEqual(json.loads(first)['kem_ciphertext'], json.loads(second)['kem_ciphertext'])

    def test_b_wrong_recipient(self):
        wrong = X25519PrivateKey.from_private_bytes(b'\xff' * 32)
        for name, pq, _, envelope in self.profiles():
            with self.subTest(profile=name), self.assertRaises((ValueError, InvalidTag)):
                l.decrypt(envelope, wrong, self.ctx, pq=pq)
        with self.assertRaises((ValueError, InvalidTag)):
            l.decrypt(l.unb64(self.vectors['hybrid']['envelope']), self.recipient, self.ctx,
                      pq=MLKEM768PrivateKey.from_seed_bytes(b'\xff' * 64))

    def test_c_ciphertext_and_tag_single_bit_tamper(self):
        for name, pq, _, envelope in self.profiles():
            for index in (0, -1):
                obj = json.loads(envelope)
                ct = bytearray(l.unb64(obj['ciphertext']))
                ct[index] ^= 1
                obj['ciphertext'] = l.b64(ct)
                with self.subTest(profile=name, byte=index), self.assertRaises(InvalidTag):
                    l.decrypt(l.encode(obj), self.recipient, self.ctx, pq=pq)

    def test_d_aad_context_tamper(self):
        for name, pq, _, envelope in self.profiles():
            for field, value in [('h', 'u4pruydqqv_13'), ('t', self.ctx['t'] + 1),
                                 ('pk', l.b64(b'\xff' * 32))]:
                ctx = dict(self.ctx, **{field: value})
                with self.subTest(profile=name, field=field), self.assertRaises(InvalidTag):
                    l.decrypt(envelope, self.recipient, ctx, pq=pq)
            for field, value in [('recipient_fingerprint', '00' * 32), ('v', 'unknown'),
                                 ('suite', 'unknown'), ('nonce', l.b64(b'\xff' * 12)),
                                 ('epk', l.b64(X25519PrivateKey.generate().public_key().public_bytes_raw()))]:
                obj = dict(json.loads(envelope), **{field: value})
                with self.subTest(profile=name, field=field), self.assertRaises((ValueError, InvalidTag)):
                    l.decrypt(l.encode(obj), self.recipient, self.ctx, pq=pq)
            if pq:
                obj = json.loads(envelope)
                ct = bytearray(l.unb64(obj['kem_ciphertext']))
                ct[0] ^= 1
                obj['kem_ciphertext'] = l.b64(ct)
                with self.assertRaises((ValueError, InvalidTag)):
                    l.decrypt(l.encode(obj), self.recipient, self.ctx, pq=pq)

    def test_e_real_carrier_signature_and_mid_replication(self):
        for name, pq, vector, envelope in self.profiles():
            with self.subTest(profile=name):
                atom = l.atom_for(envelope, self.sender, self.ctx)
                raw = l.carrier.record(atom)
                self.assertEqual(atom, vector['atom'])
                self.assertEqual(raw, l.unb64(vector['record']))
                self.assertEqual(l.carrier.validate(raw).state, l.carrier.State.VALID)
                decoded, body, _ = l.carrier.decode(raw)
                self.assertEqual(l.carrier.record(decoded), raw)
                mid = hashlib.sha256(l.carrier.MID_DOMAIN + body).hexdigest()
                self.assertEqual(mid, vector['mid'])
                self.assertEqual(l.carrier.validate(raw).address, l.carrier.VERSION + ':' + mid)
                self.assertEqual(l.decrypt(l.unb64(decoded['x']), self.recipient, decoded, pq=pq), l.PLAINTEXT)

    def test_f_ciphertext_change_invalidates_outer_signature(self):
        for name, _, vector, envelope in self.profiles():
            atom = copy.deepcopy(vector['atom'])
            obj = json.loads(envelope)
            ct = bytearray(l.unb64(obj['ciphertext']))
            ct[0] ^= 1
            obj['ciphertext'] = l.b64(ct)
            atom['x'] = l.b64(l.encode(obj))
            with self.subTest(profile=name):
                result = l.carrier.validate(l.carrier.record(atom))
                self.assertEqual(result.state, l.carrier.State.PROVENANCE)
                self.assertNotEqual(result.address, l.carrier.VERSION + ':' + vector['mid'])

    def test_g_public_metadata_inventory_without_decryption(self):
        for name, _, vector, _ in self.profiles():
            atom, body, _ = l.carrier.decode(l.unb64(vector['record']))
            visible = {k: atom[k] for k in ('h', 't', 'alg', 'pk', 'refs', 'ext')}
            visible['MID'] = hashlib.sha256(l.carrier.MID_DOMAIN + body).hexdigest()
            obj = json.loads(l.unb64(atom['x']))
            visible['ciphertext_length'] = len(l.unb64(obj['ciphertext']))
            self.assertEqual(set(visible), {'h', 't', 'alg', 'pk', 'refs', 'ext', 'MID', 'ciphertext_length'})
            for field in ('h', 't', 'alg', 'pk', 'refs', 'ext'):
                self.assertEqual(visible[field], vector['atom'][field])
            self.assertEqual(visible['MID'], vector['mid'])
            self.assertEqual(visible['ciphertext_length'], len(l.PLAINTEXT) + 16)
            self.assertNotIn(l.PLAINTEXT, l.unb64(atom['x']))
            self.assertEqual(obj['recipient_fingerprint'], l.fingerprint(
                self.vectors['recipient_public_keys'] if name == 'hybrid' else
                dict(x25519=self.vectors['recipient_public_keys']['x25519'], mlkem768=None)))

    def test_vectors_regenerate_classical_and_preserve_hybrid_bytes(self):
        regenerated = make_vectors.generate(self.vectors)
        self.assertEqual(regenerated, self.vectors)
        self.assertEqual(make_vectors.serialized(regenerated),
                         Path(__file__).with_name('vectors.json').read_text())

    def test_archived_payloads_decrypt_with_static_recipient_keys(self):
        # No saved sender ephemeral private key or content key is needed.
        _, recovered_recipient, recovered_pq = l.fixture_keys()
        for _, pq, _, envelope in self.profiles():
            self.assertEqual(l.decrypt(envelope, recovered_recipient, self.ctx,
                                       pq=recovered_pq if pq else None), l.PLAINTEXT)


if __name__ == '__main__':
    unittest.main(verbosity=2)
