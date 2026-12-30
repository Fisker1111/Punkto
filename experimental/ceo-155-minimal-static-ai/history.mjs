// Publication time is the first manifest indexing the raw record, never the signed t.
import { createReader } from '../../pwa/punkti/reader.js';
import { assert, digest, json, sha, shardPath } from './common.mjs';

export function checkRoot(root) {
  assert.deepEqual(Object.keys(root).sort(), ['head', 'seq', 'v']);
  digest(root.head);
  assert.ok(root.v === 'punkti/pub/0.6' && Number.isSafeInteger(root.seq) && root.seq >= 1);
  return root;
}

// Run the ordinary protocol reader without a second filesystem or network traversal.
export async function verifyPinned(pinned, root) {
  const reader = createReader({ maxRetries: 0, fetchImpl: async url => {
    const bytes = pinned.get(new URL(url).pathname.slice(1));
    assert.ok(bytes);
    return new Response(bytes);
  } });
  const result = await reader.readPublication('https://snapshot.invalid');
  assert.equal(result.head, root.head);
  assert.equal(result.seq, root.seq);
}

export async function publicationOrder(read, {root, manifest, records}, served) {
  const order = new Map(), chain = [], visited = new Set();
  const current = new Map(records.map(r => [r.sha256, r]));
  async function object(name, hash) {
    const bytes = await read(name);
    assert.equal(await sha(bytes), hash, 'history digest');
    return json(bytes);
  }
  let head = root.head;
  for (let seq = root.seq; seq >= 1; seq--) {
    if (served && served.seq === seq) assert.equal(head, served.head, 'divergent history');
    let item;
    try {
      item = seq === root.seq ? manifest : await object(`manifests/${digest(head)}.json`, head);
    } catch (error) {
      // A one-shot export may have only the tip. Never infer chronology from author clocks.
      if (!served && error.code === 'ENOENT') return new Map();
      throw error;
    }
    assert.ok(item.seq === seq && item.v === root.v);
    chain.push(item);
    head = item.prev;
    if (!served && head === null && seq > 1) return new Map();
    if (seq === 1) assert.equal(head, null);
  }
  async function visit(prefix, hash, seq) {
    const name = shardPath(prefix, hash);
    if (visited.has(name)) return;
    visited.add(name);
    const shard = await object(name, hash);
    assert.ok(shard.v === root.v && shard.prefix === prefix);
    for (const entry of shard.records) {
      const match = current.get(entry.sha256);
      assert.ok(match && match.mid === entry.mid && match.atom.h === entry.h, 'publication lost a record');
      if (!order.has(entry.sha256)) order.set(entry.sha256, seq);
    }
    for (const [child, childHash] of Object.entries(shard.children)) {
      assert.ok(child.startsWith(prefix) && child.length === prefix.length + 1);
      await visit(child, childHash, seq);
    }
  }
  for (const item of chain.reverse()) {
    for (const [prefix, hash] of Object.entries(item.index)) {
      assert.equal(prefix.length, 2);
      await visit(prefix, hash, item.seq);
    }
    assert.equal(order.size, item.record_count, 'inconsistent history counts');
  }
  assert.equal(order.size, records.length);
  return order;
}
