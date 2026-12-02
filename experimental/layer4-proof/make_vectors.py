"""Generate classical bytes; preserve the recorded hybrid fixture if present.

Deleting vectors.json explicitly creates a NEW randomized hybrid fixture.
All exported secrets are intentionally public fixture material.
"""
import json
from pathlib import Path
import layer4 as l

PATH = Path(__file__).with_name('vectors.json')


def generate(existing=None):
    sender, recipient, pq = l.fixture_keys()
    ctx = l.context(sender)
    envelope, key = l.encrypt(l.PLAINTEXT, recipient.public_key(), ctx, fixture=True)
    classical = l.vector(envelope, key, sender, ctx)
    if existing is None:
        envelope, key = l.encrypt(l.PLAINTEXT, recipient.public_key(), ctx,
                                  pq=pq.public_key(), fixture=True)
        hybrid = l.vector(envelope, key, sender, ctx)
    else:
        hybrid = existing['hybrid']
        if l.decrypt(l.unb64(hybrid['envelope']), recipient, ctx, pq=pq) != l.PLAINTEXT:
            raise ValueError('recorded hybrid fixture failed')
    return dict(warning='PUBLIC TEST KEYS ONLY; NOT PRODUCTION',
                seeds={name: l.b64(seed) for name, seed in l.SEEDS.items()},
                recipient_public_keys=l.recipient_keys(recipient.public_key(), pq.public_key()),
                sender_public_key=ctx['pk'], context=ctx, plaintext=l.b64(l.PLAINTEXT),
                classical=classical, hybrid=hybrid)


def serialized(value):
    return json.dumps(value, indent=2, sort_keys=True) + '\n'


if __name__ == '__main__':
    old = json.loads(PATH.read_text()) if PATH.exists() else None
    PATH.write_text(serialized(generate(old)))
    print('Wrote vectors.json (classical regenerated; recorded hybrid preserved if present).')
