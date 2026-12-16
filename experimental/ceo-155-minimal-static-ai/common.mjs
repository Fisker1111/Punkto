// Local tooling only. Network callers use GET explicitly; payloads are never executed.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseArgs } from 'node:util';
import * as carrier from '../../pwa/punkti/carrier.js';
globalThis.nacl = createRequire(import.meta.url)('../../pwa/nacl.min.js');
export { carrier, assert };
export const here = path.dirname(fileURLToPath(import.meta.url));
export const repo = path.resolve(here, '../..');
export const sha = carrier.sha256Hex;
export const json = b => JSON.parse(Buffer.from(b).toString('utf8'));
export const sorted = v => Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : v;
export const serialize = v => JSON.stringify(sorted(v), null, 2) + '\n';
export const escape = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const args = (strings, booleans = []) => parseArgs({options: Object.fromEntries([...strings.map(k => [k,{type:'string'}]), ...booleans.map(k => [k,{type:'boolean',default:false}])])}).values;
export function digest(s) { assert.match(s, /^[a-f0-9]{64}$/); return s; }
export function shardPath(prefix, hash) { assert.match(prefix, /^[0123456789bcdefghjkmnpqrstuvwxyz]{2,10}$/); return `h/${prefix.split('').join('/')}/${digest(hash)}.json`; }
export const recordPath = hash => `records/${digest(hash).slice(0,2)}/${hash}`;
export const packPath = hash => `segments/${digest(hash).slice(0,2)}/${hash}`;
export async function save(file, content) { await mkdir(path.dirname(file),{recursive:true}); await writeFile(file, content); }
export const localRead = dir => relative => readFile(path.join(dir, relative));
export async function checkedRecord(raw, entry) {
  // Carrier framing expects Uint8Array slicing semantics, not Buffer views.
  raw = Uint8Array.from(raw);
  assert.equal(await sha(raw), entry.sha256, 'record SHA-256');
  const result = await carrier.validate(raw);
  assert.equal(result.state, 'VALID', `record ${entry.sha256} signature/structure`);
  const {atom,body} = carrier.decodeRecord(raw);
  assert.deepEqual(carrier.canonical(atom), body);
  const mid = `punkti/0.6:${await carrier.computeMid(body)}`;
  assert.equal(mid, result.address);
  assert.equal(mid, entry.mid, 'leaf MID');
  assert.equal(atom.h, entry.h, 'leaf h');
  return {atom,mid,sha256:entry.sha256};
}
// All record failures are accumulated; no output is written by this traversal.
export async function walk(get, {prefixFilter = () => true, reportInvalid = false} = {}) {
  const failures = [], invalid = [], entries = [], records = [], files = new Set(), leaves = new Set();
  const read = async (relative, hash) => {
    const raw = await get(relative); files.add(relative);
    if (hash) assert.equal(await sha(raw), hash, `content address: ${relative}`);
    return raw;
  };
  const root = json(await read('root.json'));
  const manifest = json(await read(`manifests/${digest(root.head)}.json`, root.head));
  assert.equal(root.v, 'punkti/pub/0.6'); assert.equal(manifest.v, root.v); assert.equal(root.seq, manifest.seq);
  let packs = 0;
  async function descend(prefix, hash) {
    const s = json(await read(shardPath(prefix, hash),hash));
    assert.equal(s.prefix,prefix); assert.equal(s.v, root.v);
    if (!Object.keys(s.children).length) leaves.add(prefix);
    for (const [child, childHash] of Object.entries(s.children).sort()) {
      assert.ok(child.startsWith(prefix) && child.length === prefix.length + 1);
      await descend(child,childHash);
    }
    for (const hash of s.packs) { await read(packPath(hash),hash); packs++; }
    for (const entry of s.records) {
      entries.push(entry);
      try {
        assert.ok(entry.h.split('_')[0].padEnd(10, '0').startsWith(prefix), 'leaf indexing key');
        records.push(await checkedRecord(await read(recordPath(entry.sha256)),entry));
      }
      catch (error) { invalid.push({sha256:entry.sha256, claimed_mid:entry.mid, error:error.message}); }
    }
  }
  const selected = Object.entries(manifest.index).sort().filter(([prefix]) => prefixFilter(prefix));
  for (const [prefix,hash] of selected) await descend(prefix,hash);
  if (selected.length === Object.keys(manifest.index).length) {
    if (entries.length !== manifest.record_count) failures.push('record_count mismatch');
    if (packs !== manifest.pack_count) failures.push('pack_count mismatch');
  }
  if (new Set(entries.map(e=>e.sha256)).size !== entries.length) failures.push('duplicate record');
  if (!reportInvalid) failures.push(...invalid.map(i=>`${i.sha256}: ${i.error}`));
  if (failures.length) throw new Error(failures.join('\n'));
  return {root,manifest,records,invalid,entries,leaf_count:leaves.size,files:[...files]};
}
export function textOf(atom) {
  try { const x = JSON.parse(atom.x); if (x && !Array.isArray(x) && typeof x === 'object' && typeof x.text === 'string') return {text:x.text,text_source:'x.text'}; } catch {}
  return {text:atom.x,text_source:'x.raw'};
}
