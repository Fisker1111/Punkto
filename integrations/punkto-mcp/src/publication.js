import { parse_h, xy_key, decode_xy } from '../../../pwa/punkti/spatial.js';
import { fail, digest, withOrigin } from './upstream.js';
import { metadata, b64, trust } from './records.js';
import { INDEX_DEPTH, LEAF_DEPTH, reference, readRoot, readManifest, readShard } from './publication-metadata.js';
const DEFAULT_H = 's00000000000_0';
export async function readPlace({ h = DEFAULT_H, limit = 4 } = {}, options) {
  let xy, spatial;
  try {
    const parsed = parse_h(h);
    xy = parsed.xy;
    // Preserve decode_xy centre and bounds as-is, without rounding.
    spatial = { ...parsed, ...decode_xy(xy),
      height_note: 'z is a WGS84 ellipsoidal height in metres, not ground elevation; lat/lon are the cell centre, bounds are the cell extent' };
  } catch { fail('invalid_h', 'Supply a canonical Punkti xy_z address.'); }
  if (!Number.isInteger(limit) || limit < 1) fail('invalid_h', 'limit must be an integer of at least 1.');
  const clamped = limit > 8;
  limit = Math.min(limit, 8);
  const leaf = xy_key(xy).slice(0, LEAF_DEPTH);
  return withOrigin(async client => {
    const root = await readRoot(client);
    const manifest = await readManifest(client, root);
    let prefix = leaf.slice(0, INDEX_DEPTH);
    let sha = manifest.index?.[prefix];
    if (!sha) fail('not_found_in_publication', 'Address absent from this published snapshot.');
    let shard;
    while (prefix.length <= LEAF_DEPTH) {
      shard = await readShard(client, sha, prefix);
      if (prefix.length === LEAF_DEPTH) break;
      prefix = leaf.slice(0, prefix.length + 1);
      sha = shard.children?.[prefix];
      if (!sha) fail('not_found_in_publication', 'Address absent from this published snapshot.');
    }
    if (!Array.isArray(shard.records)) fail('corrupt_object', 'Leaf records are missing.');
    const entriesByMid = new Map(shard.records.map(entry => [entry.mid, entry]));
    const entries = shard.records.filter(entry => entry.h === h).slice(0, limit);
    if (!entries.length) fail('not_found_in_publication', 'Exact address absent from this published snapshot.');
    const records = [];
    for (const entry of entries) {
      const bytes = await client.get('record', reference(entry.sha256));
      const decoded = await metadata(bytes);
      const parent = decoded.reply_to_mid && entriesByMid.get(decoded.reply_to_mid);
      const parentRef = parent ? reference(parent.sha256) : undefined;
      records.push({ h: entry.h, mid: entry.mid, ...decoded,
        ...(decoded.mid && decoded.mid !== entry.mid ? { mid_matches_leaf: false } : {}),
        ...(parent ? { reply_to_sha256: parent.sha256, reply_to_record_url: client.url('record', parentRef) } : {}),
        record_sha256: entry.sha256, record_url: client.url('record', entry.sha256), record_bytes: bytes.length });
    }
    return { h, spatial, records, publication_root: root.head, root_seq: root.seq, publication_head: root.head,
      root_verification: 'unverified-by-digest', snapshot_note: "one node's published view; not a completeness or persistence claim",
      ...(clamped ? { limit_note: 'limit clamped to 8' } : {}), ...trust };
  }, options);
}
export async function getRecord({ sha256, include_raw = false } = {}, options) {
  if (typeof sha256 === 'string' && /^punkti\/[^:]+:/.test(sha256)) fail('use_sha256_not_mid', 'Use the record SHA-256; a MID has no direct static record URL.');
  digest(sha256);
  if (typeof include_raw !== 'boolean') fail('invalid_sha256', 'include_raw must be a boolean.');
  return withOrigin(async client => {
    const bytes = await client.get('record', sha256, undefined, 'digest_mismatch');
    if (include_raw && bytes.length > 32768) fail('record_too_large', `Download ${client.url('record', sha256)} and verify its digest locally.`);
    return { sha256, record_url: client.url('record', sha256), record_bytes: bytes.length,
      ...await metadata(bytes), ...(include_raw ? { record_base64: b64(bytes) } : {}), ...trust };
  }, options);
}
