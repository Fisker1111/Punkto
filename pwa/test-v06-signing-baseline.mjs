// Public fixture identities only. No browser storage, public requests, or new crypto.
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { b64, canonical, signingInput, encodeRecord, decodeRecord, validate, sha256Hex } from './punkti/carrier.js';
import { createSubmitClient } from './punkti/submit.js';

const root = fileURLToPath(new URL('../', import.meta.url));
globalThis.nacl = createRequire(import.meta.url)('./nacl.min.js');
// Execute the unchanged classic browser script with only its required globals.
const context = vm.createContext({ window: {}, crypto: webcrypto, nacl: globalThis.nacl,
  TextEncoder, Uint8Array, btoa, atob, console });
vm.runInContext(readFileSync(new URL('./key-management.js', import.meta.url), 'utf8'), context);
const keys = context.window;
const mnemonic = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
const recovered = await keys.identityFromMnemonic(mnemonic);
const backup = keys.exportKeyJson(recovered);
const imported = await keys.importKeyFromJson(backup);
assert.equal(imported.pubkey, recovered.pubkey);
assert.equal(imported.authorId, recovered.authorId);
assert.deepEqual(Array.from(imported.secretKey), Array.from(recovered.secretKey));
assert.equal(keys.exportKeyJson(imported), backup);
const otherKey = nacl.sign.keyPair.fromSeed(new Uint8Array(32).fill(42));
await assert.rejects(keys.importKeyFromJson(JSON.stringify({ ...JSON.parse(backup), pubkey: b64(otherKey.publicKey) })), /public key does not match/);
await assert.rejects(keys.importKeyFromJson(JSON.stringify({ ...JSON.parse(backup), author_id: 'wrong' })), /author ID does not match/);
console.log('identity: fixture mnemonic recovery/export/import identical; wrong pubkey and author ID rejected');

const secretKey = Uint8Array.from(imported.secretKey);
const encoded = await encodeRecord({ t: 1796342400000, h: 'u3butz7k9q_23.025', x: 'Issue 80 fixture: æ 🌍' }, secretKey);
const decoded = decodeRecord(encoded.record);
assert.equal(decoded.atom.pk, imported.pubkey);
assert.equal((await validate(encoded.record)).state, 'VALID');
assert.deepEqual((await encodeRecord(decoded.atom, secretKey)).record, encoded.record);
function frame(body, sig) {
  const lp = bytes => { const length = Buffer.alloc(4); length.writeUInt32BE(bytes.length); return Buffer.concat([length, bytes]); };
  return new Uint8Array(Buffer.concat([lp(body), lp(sig)]));
}
const negatives = [
  ['wrong-key', frame(decoded.body, nacl.sign.detached(signingInput(decoded.body), otherKey.secretKey))],
  ['tampered-x', frame(canonical({ ...decoded.atom, x: 'tampered' }), decoded.sig)],
  ['mutated-h', frame(canonical({ ...decoded.atom, h: 'u3butz7k9q_24.025' }), decoded.sig)],
];
for (const [name, raw] of negatives) assert.equal((await validate(raw)).state, 'INVALID-provenance', name);

// Exercise the real submission serializer using an injected local-only transport.
let wrapper;
const client = createSubmitClient({ baseUrl: 'https://fixture.invalid', identity: { secretKey },
  fetchImpl: async (url, init) => {
    assert.equal(url, 'https://fixture.invalid/submit');
    assert.equal(init.method, 'POST');
    [wrapper] = JSON.parse(init.body).records;
    assert.equal(wrapper.record, b64(encoded.record));
    return { status: 200, json: async () => ({ results: [{ ...wrapper, state: 'VALID' }] }) };
  } });
assert.equal((await client.submit(decoded.atom)).address, encoded.address);

// Python independently decodes/verifies C/S/R and exercises actual node admission.
// Its disposable data/config live inside this worktree and are removed on exit.
const py = spawnSync('python3', ['-c', `
import hashlib, json, pathlib, sys, tempfile
from punkti_node import carrier
from punkti_node.config import load_config
from punkti_node.store import PersistentNode
p = json.load(sys.stdin)
w = p['wrapper']
raw = carrier.unb64(w['record'])
a, c, sig = carrier.decode(raw)
assert carrier.validate(raw).state == carrier.State.VALID
assert carrier.record(a) == raw
assert c.hex() == p['C']
assert (carrier.SIGN_DOMAIN + c).hex() == p['S']
assert carrier.validate(raw).address == w['address']
assert hashlib.sha256(raw).hexdigest() == w['sha256']
assert a['h'] == p['h']
with tempfile.TemporaryDirectory(prefix='.issue80-', dir='.') as directory:
    directory = pathlib.Path(directory)
    config = directory / 'config.json'
    config.write_text(json.dumps({'web': {'enabled': False}, 'storage': {'data_path': str(directory / 'data')}}))
    node = PersistentNode(load_config(config, {}))
    try:
        bad_mid = dict(w, address='punkti/0.6:' + '0' * 64)
        try:
            node.submit_records([bad_mid])
        except ValueError as e:
            assert str(e) == 'address mismatch', str(e)
        else:
            raise AssertionError('tampered MID accepted')
        for case in p['negatives']:
            bad_raw = carrier.unb64(case['record'])
            assert carrier.validate(bad_raw).state == carrier.State.PROVENANCE
            try:
                node.submit_records([case])
            except ValueError as e:
                assert str(e) == 'INVALID-provenance', str(e)
            else:
                raise AssertionError('invalid signature accepted')
        result = node.submit_records([w])
        assert result['results'][0]['state'] == 'VALID'
    finally:
        node.durable.close()
print('cross-language: C/S/R, MID, h and signature agree; record round trip byte-identical')
print('negative cases: wrong-key, tampered x, mutated h rejected in JS/Python/node; tampered MID rejected by node')
`], { cwd: root, encoding: 'utf8', input: JSON.stringify({ wrapper,
  C: Buffer.from(decoded.body).toString('hex'), S: Buffer.from(signingInput(decoded.body)).toString('hex'), h: decoded.atom.h,
  negatives: await Promise.all(negatives.map(async ([name, raw]) => ({ name, record: b64(raw), address: encoded.address, sha256: await sha256Hex(raw) }))),
}) });
assert.equal(py.status, 0, py.stderr || py.stdout);
process.stdout.write(py.stdout);
console.log('v0.6 signing baseline: PASS (fixture-only, no public network)');
