import { decode_xy, encode_xy, parse_h, parse_z, xy_key } from '../../../pwa/punkti/spatial.js';
import { INDEX_DEPTH, LEAF_DEPTH, reference, readRoot, readManifest, readShard } from './publication-metadata.js';
import { ORIGINS, ToolError, fail, withOrigin } from './upstream.js';

const SCOPE = "One node's advertised snapshot; absence here is not absence from Punkti.";
const MID_PREFIX = 'punkti/0.6:';
const CURSOR_LIMIT = 512;
const RECORD_KEY = row => row.record_sha256;
const CELL_KEY = key => key;

function prefixAt(value, length) {
  if (value?.length !== length) return false;
  try { xy_key(value, length); return true; } catch { return false; }
}

function queryOf({ prefix, lat, lon, z, depth = 1, limit = 10 }) {
  const coordinate = lat !== undefined || lon !== undefined;
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) fail('invalid_limit', 'Use a page size from 1 to 20.');
  if (!Number.isInteger(depth) || depth < 1 || depth > 9) fail('invalid_depth', 'Use a refinement depth from 1 to 9.');
  if (prefix !== undefined && coordinate) fail('invalid_coordinates', 'Choose either a prefix or a coordinate pair.');
  if (prefix !== undefined && (!prefixAt(prefix, prefix?.length) || prefix.length < INDEX_DEPTH || prefix.length > LEAF_DEPTH)) {
    fail('invalid_prefix', 'Use a lowercase Punkti cell prefix of 2 to 10 characters.');
  }
  if (z !== undefined) {
    if (!coordinate) fail('invalid_coordinates', 'A height filter requires a coordinate pair.');
    try { parse_z(z); } catch { fail('invalid_coordinates', 'Use a canonical WGS84 ellipsoidal height string.'); }
  }
  if (coordinate) {
    try {
      return { prefix: encode_xy(lat, lon, LEAF_DEPTH), depth, limit, point: [lat, lon], z: z ?? null };
    } catch { fail('invalid_coordinates', 'Supply both finite WGS84 latitude and longitude within range.'); }
  }
  return { prefix: prefix ?? '', depth, limit, point: null, z: null };
}

function encodeCursor(fields) {
  return btoa(JSON.stringify(fields)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function cursorOf(cursor, query, loopbackOrigin) {
  if (cursor === undefined) return null;
  let fields;
  try {
    if (typeof cursor !== 'string' || cursor.length > CURSOR_LIMIT || !/^[A-Za-z0-9_-]+$/.test(cursor)) throw new Error();
    fields = JSON.parse(atob(cursor.replaceAll('-', '+').replaceAll('_', '/')));
    if (!Array.isArray(fields) || fields.length !== 5 || encodeCursor(fields) !== cursor) throw new Error();
    const [version, origin, head, boundQuery, key] = fields;
    if (version !== 1 || !(loopbackOrigin ? origin === loopbackOrigin : ORIGINS.includes(origin)) || boundQuery !== JSON.stringify(query)
        || typeof key !== 'string' || !(prefixAt(key, key.length) && key.length >= INDEX_DEPTH && key.length <= LEAF_DEPTH || /^[0-9a-f]{64}$/.test(key))) throw new Error();
    reference(head);
    return { origin, head, key };
  } catch { fail('invalid_cursor', 'Use the cursor returned for this exact query and page size.'); }
}

function shape(value, fields) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).length !== fields.length || !fields.every(field => Object.hasOwn(value, field))) {
    fail('corrupt_object', 'Unexpected publication object members.');
  }
}

function indexOf(value, parent) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('corrupt_object', 'Missing occupied-cell index.');
  const length = parent ? parent.length + 1 : INDEX_DEPTH;
  const keys = Object.keys(value).sort();
  if (keys.length > (parent ? 32 : 1024)) fail('corrupt_object', 'Too many occupied children.');
  for (const key of keys) {
    if (!prefixAt(key, length) || !key.startsWith(parent)) fail('corrupt_object', 'Invalid occupied child prefix.');
    reference(value[key]);
  }
  return keys;
}

function bounds(prefix) {
  const low = decode_xy(prefix.padEnd(4, '0'));
  const high = decode_xy(prefix.padEnd(4, 'z'));
  return { prefix, lat: (low.lat_min + high.lat_max) / 2, lon: (low.lon_min + high.lon_max) / 2,
    bounds: { lat_min: low.lat_min, lat_max: high.lat_max, lon_min: low.lon_min, lon_max: high.lon_max } };
}

function recordRows(shard, leaf, z) {
  let last = '';
  const rows = [];
  for (const entry of shard.records) {
    shape(entry, ['h', 'mid', 'sha256']);
    let address;
    try { address = parse_h(entry.h); } catch { fail('corrupt_object', 'Invalid leaf record address.'); }
    const sha = reference(entry.sha256);
    if (xy_key(address.xy).slice(0, LEAF_DEPTH) !== leaf || sha <= last
        || typeof entry.mid !== 'string' || !entry.mid.startsWith(MID_PREFIX)) {
      fail('corrupt_object', 'Invalid leaf record placement, order or MID.');
    }
    reference(entry.mid.slice(MID_PREFIX.length));
    last = sha;
    if (z === null || address.z === z) rows.push({ h: entry.h, mid: entry.mid, record_sha256: sha });
  }
  return rows;
}

function page(rows, keyOf, cursor, client, head, query) {
  const offset = cursor ? rows.findIndex(row => keyOf(row) === cursor.key) + 1 : 0;
  if (cursor && (!offset || offset % query.limit !== 0 || offset >= rows.length)) fail('invalid_cursor', 'Cursor is not a continuation of this result.');
  const entries = rows.slice(offset, offset + query.limit);
  const partial = offset + entries.length < rows.length;
  return { entries, partial, available_at_level: rows.length,
    ...(partial ? { next_cursor: encodeCursor([1, client.origin, head, JSON.stringify(query), keyOf(entries.at(-1))]) } : {}) };
}

async function branch(client, sha, prefix) {
  const shard = await readShard(client, sha, prefix, true);
  shape(shard, ['v', 'prefix', 'children', 'records', 'packs']);
  const children = indexOf(shard.children, prefix);
  if (!Array.isArray(shard.records) || !Array.isArray(shard.packs)) fail('corrupt_object', 'Invalid shard lists.');
  if (prefix.length < LEAF_DEPTH) {
    if (!children.length || shard.records.length || shard.packs.length) fail('corrupt_object', 'Invalid interior shard.');
  } else {
    if (children.length || !shard.records.length || shard.packs.length && shard.packs.length !== Math.ceil(shard.records.length / 256)) {
      fail('corrupt_object', 'Invalid leaf shard.');
    }
    let previous = '';
    for (const pack of shard.packs) {
      if (reference(pack) <= previous) fail('corrupt_object', 'Invalid pack reference order.');
      previous = pack;
    }
  }
  return { shard, children };
}

export async function discoverCells(args = {}, options) {
  let context = { origin: null, publication_head: null, root_seq: null, fetch_count: 0 };
  try {
    const query = queryOf(args);
    const cursor = cursorOf(args.cursor, query, options?.loopbackOrigin);
    return await withOrigin(async client => {
      context = { origin: client.origin, publication_head: null, root_seq: null, fetch_count: 0 };
      const root = await readRoot(client, true);
      shape(root, ['v', 'head', 'seq']);
      context.publication_head = root.head;
      context.root_seq = root.seq;
      if (cursor && root.head !== cursor.head) fail('stale_cursor', 'Publication changed. Restart the query without a cursor.');
      const manifest = await readManifest(client, root, true);
      shape(manifest, ['v', 'seq', 'prev', 'index', 'record_count', 'pack_count']);
      if ((root.seq === 1) !== (manifest.prev === null)
          || ![manifest.record_count, manifest.pack_count].every(count => Number.isSafeInteger(count) && count >= 0)) {
        fail('corrupt_object', 'Invalid publication manifest metadata.');
      }
      if (manifest.prev !== null) reference(manifest.prev);
      const roots = indexOf(manifest.index, '');
      if ((!roots.length) !== (manifest.record_count === 0) || roots.length > manifest.record_count
          || manifest.pack_count > manifest.record_count) fail('corrupt_object', 'Manifest counts disagree with its index.');
      const result = { publication_head: root.head, root_seq: root.seq, prefix: query.prefix || null, scope_note: SCOPE };
      if (!query.prefix) {
        const view = page(roots, CELL_KEY, cursor, client, root.head, query);
        view.entries = view.entries.map(bounds);
        return { ...result, mode: 'cells', occupied: roots.length > 0, ...view };
      }
      let at = '';
      let edges = manifest.index;
      let current;
      for (let length = INDEX_DEPTH; length <= query.prefix.length; length++) {
        const next = query.prefix.slice(0, length);
        if (!Object.hasOwn(edges, next)) {
          if (cursor) fail('invalid_cursor', 'Cursor does not refer to an occupied result.');
          return { ...result, mode: 'empty', occupied: false, partial: false, entries: [],
            reason: 'prefix_absent_from_snapshot', last_occupied_prefix: at || null };
        }
        at = next;
        current = await branch(client, edges[at], at);
        edges = current.shard.children;
      }
      // Collapse only a consecutive single-child path. Keep choices at each fork
      // and never enumerate unrelated subtrees, even for the maximum depth.
      for (let step = 1; step < query.depth && current.children.length === 1; step++) {
        const [child] = current.children;
        current = await branch(client, current.shard.children[child], child);
        at = child;
      }
      const leaf = at.length === LEAF_DEPTH;
      const rows = leaf ? recordRows(current.shard, at, query.z) : current.children;
      const view = page(rows, leaf ? RECORD_KEY : CELL_KEY, cursor, client, root.head, query);
      if (!leaf) view.entries = view.entries.map(bounds);
      return { ...result, resolved_prefix: at, mode: leaf ? 'records' : 'cells', occupied: rows.length > 0,
        ...(leaf && !rows.length ? { reason: 'no_record_at_height' } : {}), ...view };
    }, { ...options, pinnedOrigin: cursor?.origin, observeFailure: (client, total, attempts, maxAttempts) => {
      const stats = client.stats();
      context = { ...context, ...stats, fetch_count: total,
        budget: { ...stats.budget, attempts, max_attempts: maxAttempts, total_fetches: total } };
    } });
  } catch (error) {
    if (!(error instanceof ToolError)) throw error;
    return { ...context, scope_note: SCOPE, mode: 'error', code: error.code, message: error.message };
  }
}
