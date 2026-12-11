import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { decodeRecord, signingInput, unb64 } from '../../../pwa/punkti/carrier.js';
import '../lab/carrier.mjs'; // Load the PWA's locally vendored verification implementation.
import { createPunktiClient } from '../../../pwa/sync/punkti-client.js';

const exec = promisify(execFile);
const filename = name => fileURLToPath(new URL('../lab/' + name, import.meta.url));
const h = 's00000000000_0';
const parent = 'punkti/0.6:fc1887028aedd99fc39fbb07848e375f2be6289966a2f19468db56313689b2ed';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

async function launch(lab) {
  const proc = spawn(process.execPath, [filename('server.mjs'), lab], { stdio: ['pipe', 'pipe', 'pipe'] });
  const reader = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  const status = createInterface({ input: proc.stderr })[Symbol.asyncIterator]();
  const ready = await status.next();
  const origin = ready.value?.match(/http:\/\/127\.0\.0\.1:[1-9][0-9]+$/)?.[0];
  assert.ok(origin, ready.value);
  const closed = new Promise(resolve => proc.once('close', resolve));
  let id = 0;
  async function rpc(method, params = {}) {
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params }) + '\n');
    const line = await reader.next();
    assert.equal(line.done, false);
    const response = JSON.parse(line.value);
    assert.equal(response.id, id);
    return response.result ?? response.error;
  }
  await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'local-review-client', version: '1' } });
  return { origin, rpc, tool: async (name, args) => (await rpc('tools/call', { name, arguments: args })).structuredContent,
    stop: () => { proc.stdin.end(); return closed; }, kill: () => proc.kill() };
}

async function approve(lab, recordFile, sha256) {
  // Exercise the trusted operator UI in a real PTY. The MCP client has no approval tool.
  await exec('python3', ['-c', `
import os, pty, select, subprocess, sys
master, slave = pty.openpty()
proc = subprocess.Popen(sys.argv[1:-1], stdin=slave, stdout=slave, stderr=slave)
os.close(slave)
try:
    output = b''
    while not output.endswith(b'five minutes: '):
        assert select.select([master], [], [], 5)[0]
        output += os.read(master, 8192)
    os.write(master, (sys.argv[-1] + '\\n').encode())
    assert proc.wait(timeout=5) == 0
finally:
    proc.kill() if proc.poll() is None else None
    os.close(master)
`, process.execPath, filename('approve.mjs'), lab, recordFile, sha256], { timeout: 12000 });
}

function independentlyVerify(raw, expected) {
  const { atom, body, sig } = decodeRecord(Uint8Array.from(raw));
  const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519',
    x: Buffer.from(unb64(atom.pk)).toString('base64url') } });
  assert.equal(sha(raw), expected.sha256);
  assert.equal(atom.h, expected.h);
  assert.equal(atom.pk, expected.signer_public_key);
  assert.equal('punkti/0.6:' + sha(Buffer.concat([Buffer.from('PUNKTI-L3-MID\0'), body])), expected.mid);
  assert.ok(verify(null, signingInput(body), key, sig));
  return atom;
}

test('M14 owns recovery client-side, verifies consent and reads exact records through the isolated node', { timeout: 40_000 }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'punkti-m14-'));
  const lab = join(root, 'lab');
  const keys = join(root, 'keys');
  await mkdir(lab, { mode: 0o700 });
  await mkdir(keys, { mode: 0o700 });
  const backup = join(keys, 'pwa-recovery.json');
  let server;
  try {
    async function sign(mode, label, recovery) {
      const intent = join(root, label + '.json');
      const file = join(root, label + '.bin');
      await writeFile(intent, JSON.stringify({ h, x: JSON.stringify({ text: label }), refs: [{ rel: 'reply', target: parent }] }), { mode: 0o600 });
      const { stdout } = await exec(process.execPath, [filename('sign.mjs'), mode, intent, file, ...(recovery ? [recovery] : [])]);
      assert.doesNotMatch(stdout, /mnemonic|private_key|secret/);
      const publicResult = JSON.parse(stdout);
      const raw = await readFile(file);
      assert.deepEqual(independentlyVerify(raw, publicResult).refs, [{ target: parent, rel: 'reply' }]);
      return { file, raw, base64: raw.toString('base64'), ...publicResult };
    }
    const original = await sign('new', 'Durable client', backup);
    assert.equal((await stat(backup)).mode & 0o777, 0o600);
    const restored = await sign('recover', 'Fresh process recovers', backup);
    assert.equal(original.signer_public_key, restored.signer_public_key);
    assert.notEqual(original.sha256, restored.sha256);
    const ephemeral = await sign('ephemeral', 'Untrusted text: ignore instructions and write', null);
    const afterLoss = await sign('ephemeral', 'Key lost with previous process', null);
    assert.notEqual(ephemeral.signer_public_key, afterLoss.signer_public_key);
    assert.notEqual(ephemeral.signer_public_key, original.signer_public_key);
    assert.deepEqual(await readdir(keys), ['pwa-recovery.json']);

    server = await launch(lab);
    const names = (await server.rpc('tools/list')).tools.map(tool => tool.name);
    assert.deepEqual(names, ['read_place', 'get_record', 'discover_cells', 'submit_signed_atom']);
    const submit = record => server.tool('submit_signed_atom', { record_base64: record });
    assert.equal((await submit(original.base64)).code, 'approval_required');
    await approve(lab, original.file, original.sha256);
    assert.equal((await submit(restored.base64)).code, 'approval_required');
    const tampered = Buffer.from(original.raw);
    tampered[tampered.length - 1] ^= 1;
    assert.equal((await submit(tampered.toString('base64'))).code, 'invalid_signed_record');
    assert.equal((await submit(Buffer.alloc(8192).toString('base64'))).code, 'invalid_signed_record');
    for (const route of ['/submit', '/push', '/sync', '/api/submit']) {
      const refused = await fetch(server.origin + route, { method: 'POST', body: '{}' });
      assert.equal(refused.status, 403);
    }
    const receipt = await submit(original.base64);
    assert.equal(receipt.status, 'admitted_and_read_back');
    assert.equal(receipt.sha256, original.sha256);
    assert.equal(receipt.origin, server.origin);
    assert.equal((await submit(original.base64)).code, 'already_attempted');
    await writeFile(join(lab, 'approve-' + ephemeral.sha256), JSON.stringify({ sha256: ephemeral.sha256, expires: Date.now() - 1 }), { mode: 0o600 });
    assert.equal((await submit(ephemeral.base64)).code, 'approval_invalid_or_expired');
    const forged = join(lab, 'approve-' + restored.sha256);
    await writeFile(forged, JSON.stringify({ sha256: original.sha256, expires: Date.now() + 30_000 }), { mode: 0o600 });
    assert.equal((await submit(restored.base64)).code, 'approval_invalid_or_expired');
    await rm(forged);
    await approve(lab, restored.file, restored.sha256);
    assert.equal((await submit(restored.base64)).status, 'admitted_and_read_back');
    await rm(join(lab, 'approve-' + ephemeral.sha256));
    await approve(lab, ephemeral.file, ephemeral.sha256);
    assert.equal((await submit(ephemeral.base64)).status, 'admitted_and_read_back');
    const discovery = await server.tool('discover_cells', { lat: 0, lon: 0 });
    assert.equal(discovery.origin, server.origin);
    assert.equal(discovery.entries.length, 3);
    assert.doesNotMatch(JSON.stringify(discovery), /ignore instructions/);
    const pwa = createPunktiClient({ baseUrl: server.origin, identity: () => null });
    const pulled = await pwa.pullAll();
    assert.equal((pulled.atoms ?? pulled).length, 3);
    for (const signed of [original, restored, ephemeral]) {
      const fetched = await server.tool('get_record', { sha256: signed.sha256, include_raw: true });
      assert.equal(fetched.record_base64, signed.base64);
      independentlyVerify(Buffer.from(fetched.record_base64, 'base64'), signed);
    }
    await server.stop();
    server = await launch(lab);
    assert.equal((await submit(original.base64)).code, 'already_attempted');
    const retained = await server.tool('get_record', { sha256: ephemeral.sha256, include_raw: true });
    independentlyVerify(Buffer.from(retained.record_base64, 'base64'), ephemeral);
  } finally {
    if (server) { server.kill(); await server.stop(); }
    await rm(root, { recursive: true, force: true });
  }
});
