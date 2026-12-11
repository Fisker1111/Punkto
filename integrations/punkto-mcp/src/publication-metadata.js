import { fail, digest } from './upstream.js';

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
export const PROFILE = 'punkti/pub/0.6';
export const INDEX_DEPTH = 2;
export const LEAF_DEPTH = 10;

// Publication metadata is canonical JSON with shallow protocol objects and integers.
function canonicalJson(value, depth = 0) {
  if (depth > 4) throw new RangeError('metadata depth');
  if (Array.isArray(value)) return '[' + value.map(child => canonicalJson(child, depth + 1)).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ':' + canonicalJson(value[key], depth + 1)).join(',') + '}';
  }
  return JSON.stringify(value);
}

export function reference(value) {
  try { return digest(value); } catch { fail('corrupt_object', 'Invalid publication digest reference.'); }
}
export function publicationJson(bytes, canonical = false) {
  try {
    const source = decoder.decode(bytes);
    const value = JSON.parse(source);
    if (value && typeof value === 'object' && !Array.isArray(value)
        && (!canonical || canonicalJson(value) === source)) return value;
  } catch { /* Typed below. */ }
  fail('corrupt_object', 'Invalid publication JSON object.');
}

export async function readRoot(client, canonical = false) {
  const root = publicationJson(await client.get('root'), canonical);
  reference(root.head);
  if (root.v !== PROFILE || !Number.isSafeInteger(root.seq) || root.seq < 1) fail('corrupt_object', 'Invalid publication root.');
  return root;
}

export async function readManifest(client, root, canonical = false) {
  const manifest = publicationJson(await client.get('manifest', root.head), canonical);
  if (manifest.v !== root.v || manifest.seq !== root.seq || !manifest.index || typeof manifest.index !== 'object' || Array.isArray(manifest.index)) fail('corrupt_object', 'Invalid publication manifest.');
  return manifest;
}

export async function readShard(client, sha, prefix, canonical = false) {
  const shard = publicationJson(await client.get('shard', reference(sha), prefix), canonical);
  if (shard.v !== PROFILE || shard.prefix !== prefix) fail('corrupt_object', 'Shard prefix differs from its reference.');
  return shard;
}
