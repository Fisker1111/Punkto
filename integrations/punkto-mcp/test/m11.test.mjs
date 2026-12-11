import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { decodeRecord, signingInput, unb64, computeMid } from '../../../pwa/punkti/carrier.js';
import { discoverCells } from '../src/discover-cells.js';
import { getRecord } from '../src/publication.js';
import { invoke } from '../src/tools.js';
import { ORIGINS } from '../src/upstream.js';

const fixture = new URL('./fixtures-m6/', import.meta.url);
const head = 'c77ba862be21e00d37bdc62f35bac7359d09698d19cd4ef8b2ce5be33ff0a9e5';
const prefixList = ['0n', '5j', '94', 'dq', 'e7', 's0', 'u3', 'u4', 'ys'];
const rootPath = '/publication/root.json';
const manifestPath = '/publication/manifests/' + head + '.json';
const digest = value => createHash('sha256').update(value).digest('hex');

function harness(override = () => undefined) {
  const calls = [];
  return { calls, fetchImpl: async (url, opts) => {
    const { origin, pathname } = new URL(url);
    calls.push([origin, pathname]);
    assert.ok(ORIGINS.includes(origin));
    assert.equal(opts.method, 'GET');
    assert.equal(opts.redirect, 'manual');
    return await override(origin, pathname) ?? await readFile(new URL('.' + pathname, fixture))
      .then(bytes => new Response(bytes), () => new Response(null, { status: 404 }));
  } };
}

test('M11 Earth returns paged occupied depth-2 cells with complete bounds and fresh snapshot', async () => {
  const upstream = harness();
  let cursor;
  const seen = [];
  do {
    const result = await discoverCells({ limit: 3, cursor }, upstream);
    assert.equal(result.fetch_count, 2);
    assert.equal(result.publication_head, head);
    assert.equal(result.root_seq, 14);
    assert.equal(result.origin, ORIGINS[0]);
    assert.equal(result.available_at_level, 9);
    assert.equal(result.partial, !!result.next_cursor);
    for (const cell of result.entries) {
      assert.equal(cell.bounds.lat_max - cell.bounds.lat_min, 5.625);
      assert.equal(cell.bounds.lon_max - cell.bounds.lon_min, 11.25);
      seen.push(cell.prefix);
    }
    cursor = result.next_cursor;
  } while (cursor);
  assert.deepEqual(seen, prefixList);
  assert.equal(upstream.calls.filter(([, path]) => path === rootPath).length, 3);
});

test('M11 follows only the selected branch and resolves exact height and actual precision', async () => {
  const upstream = harness();
  const result = await discoverCells({ lat: 55.6761, lon: 12.5683, z: '23' }, upstream);
  assert.equal(result.resolved_prefix, 'u3butzxby9');
  assert.equal(result.mode, 'records');
  assert.equal(result.entries[0].record_sha256, 'db1a95385171073552237efac4ca3f0835fcfc8b63ac8e76f04c875484327306');
  assert.ok(result.fetch_count <= 11);
  assert.ok(!upstream.calls.some(([, path]) => path.includes('/records/') || path.includes('/h/s/')));
  const nullIsland = await discoverCells({ lat: 0, lon: 0, z: '0' }, upstream);
  assert.ok(nullIsland.entries.some(row => row.h === 's00000000000_0'));
  assert.ok(nullIsland.entries.every(row => Object.keys(row).sort().join() === 'h,mid,record_sha256'));
  const empty = await discoverCells({ prefix: 'zz' }, upstream);
  assert.equal(empty.mode, 'empty');
  assert.equal(empty.partial, false);
  assert.equal((await discoverCells({ lat: 0, lon: 0, z: '-23.5' }, upstream)).reason, 'no_record_at_height');
  for (const [lat, lon] of [[90, 180], [-90, -180], [0, -180]]) {
    assert.equal((await discoverCells({ lat, lon }, upstream)).mode, 'empty');
  }
});

test('M11 cold client chooses from returned cells and independently verifies real signed bytes', async () => {
  const upstream = harness();
  let result = await discoverCells({}, upstream);
  let discoveryCalls = 1;
  while (result.mode === 'cells' && discoveryCalls < 10) {
    const closest = [...result.entries].sort((a, b) => Math.hypot(a.lat, a.lon) - Math.hypot(b.lat, b.lon))[0];
    result = await discoverCells({ prefix: closest.prefix, depth: 9 }, upstream);
    discoveryCalls++;
  }
  assert.ok(discoveryCalls <= 4);
  assert.equal(result.mode, 'records');
  let verified = 0;
  for (const chosen of result.entries) {
    const read = await getRecord({ sha256: chosen.record_sha256, include_raw: true }, upstream);
    const bytes = Uint8Array.from(Buffer.from(read.record_base64, 'base64'));
    assert.equal(digest(bytes), chosen.record_sha256);
    if (read.signature_algorithm !== 'ed25519') continue;
    const { atom, body, sig } = decodeRecord(bytes);
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519',
      x: Buffer.from(unb64(atom.pk)).toString('base64url') }, format: 'jwk' });
    assert.equal('punkti/0.6:' + await computeMid(body), chosen.mid);
    assert.equal(atom.h, chosen.h);
    assert.ok(verify(null, signingInput(body), key, sig));
    verified++;
  }
  assert.ok(verified > 0);
});

test('M11 invalid parameters and cursor syntax are typed and use zero fetches', async () => {
  const upstream = harness();
  for (const [args, code] of [
    [{ prefix: 's0', lat: 0, lon: 0 }, 'invalid_coordinates'], [{ lat: 0 }, 'invalid_coordinates'],
    [{ lon: 181, lat: 0 }, 'invalid_coordinates'], [{ prefix: 's0\n' }, 'invalid_prefix'],
    [{ prefix: 'S0' }, 'invalid_prefix'], [{ prefix: 's00000000000' }, 'invalid_prefix'],
    [{ limit: 0 }, 'invalid_limit'], [{ limit: 21 }, 'invalid_limit'], [{ limit: 1.2 }, 'invalid_limit'],
    [{ depth: 0 }, 'invalid_depth'], [{ depth: 10 }, 'invalid_depth'], [{ z: '0' }, 'invalid_coordinates'],
    [{ lat: 0, lon: 0, z: '-0' }, 'invalid_coordinates'], [{ lat: 0, lon: 0, z: '1.00' }, 'invalid_coordinates'],
    [{ cursor: 'a'.repeat(513) }, 'invalid_cursor'],
  ]) {
    const result = await invoke('discover_cells', args, upstream);
    assert.equal(result.structuredContent.code, code);
    assert.equal(result.structuredContent.origin, null);
    assert.equal(result.structuredContent.publication_head, null);
    assert.equal(result.isError, true);
  }
  assert.deepEqual(upstream.calls, []);
});

test('M11 pages leaves, rejects forged keys, changed query, stale roots and does not drift across origins', async () => {
  const query = { prefix: 'u3butz7k9q', limit: 1 };
  const page = await discoverCells(query, harness());
  const next = await discoverCells({ ...query, cursor: page.next_cursor }, harness());
  assert.equal(page.entries.length, 1);
  assert.notDeepEqual(next.entries, page.entries);
  assert.equal((await discoverCells({ ...query, limit: 2, cursor: page.next_cursor }, harness())).code, 'invalid_cursor');
  const forged = JSON.parse(Buffer.from(page.next_cursor, 'base64url'));
  forged[4] = 'f'.repeat(64);
  assert.equal((await discoverCells({ ...query, cursor: Buffer.from(JSON.stringify(forged)).toString('base64url') }, harness())).code, 'invalid_cursor');
  const newer = '0'.repeat(64);
  const changed = harness((_, path) => path === rootPath ? Response.json({ head: newer, seq: 15, v: 'punkti/pub/0.6' }) : undefined);
  const stale = await discoverCells({ ...query, cursor: page.next_cursor }, changed);
  assert.equal(stale.code, 'stale_cursor');
  assert.equal(stale.publication_head, newer);
  assert.equal(stale.fetch_count, 1);
  const limited = harness(() => new Response(null, { status: 429 }));
  assert.equal((await discoverCells({}, limited)).code, 'upstream_unavailable');
  assert.equal(limited.calls.length, 1);
  const failPrimary = () => new Response(null, { status: 503 });
  const primaryDown = harness(origin => origin === ORIGINS[0] ? failPrimary() : undefined);
  const fallback = await discoverCells(query, primaryDown);
  assert.equal(fallback.origin, ORIGINS[1]);
  const nextHost = harness();
  await discoverCells({ ...query, cursor: fallback.next_cursor }, nextHost);
  assert.ok(nextHost.calls.every(([origin]) => origin === ORIGINS[1]));
  const pinnedDown = harness(failPrimary);
  assert.equal((await discoverCells({ ...query, cursor: fallback.next_cursor }, pinnedDown)).code, 'upstream_unavailable');
  assert.deepEqual(pinnedDown.calls, [[ORIGINS[1], rootPath]]);
});

test('M11 distinguishes missing, digest-corrupt, duplicate-key, out-of-scope and over-budget objects from empty', async () => {
  const missing = harness((_, path) => path === manifestPath ? new Response(null, { status: 404 }) : undefined);
  const corrupt = harness((_, path) => path === manifestPath ? new Response('{}') : undefined);
  const duplicate = harness((_, path) => path === rootPath
    ? new Response('{"head":"' + head + '","head":"' + head + '","seq":14,"v":"punkti/pub/0.6"}') : undefined);
  const hostileJson = '{"index":{"a0":"' + head + '"},"pack_count":0,"prev":null,"record_count":1,"seq":1,"v":"punkti/pub/0.6"}';
  const hostileHead = digest(hostileJson);
  const hostile = harness((_, path) => path === rootPath
    ? Response.json({ head: hostileHead, seq: 1, v: 'punkti/pub/0.6' }) : new Response(hostileJson));
  for (const [transport, code] of [[missing, 'upstream_missing_object'], [corrupt, 'corrupt_object'],
    [duplicate, 'corrupt_object'], [hostile, 'corrupt_object'], [{ ...harness(), budget: 1 }, 'fetch_budget_exceeded']]) {
    const result = await discoverCells({}, transport);
    assert.equal(result.mode, 'error');
    assert.equal(result.code, code);
    assert.equal('occupied' in result, false);
  }
});
