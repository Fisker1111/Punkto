// Read-only catalog-vs-live reliability re-check — CEO-OS #83.
// Usage (Node >= 22): node scripts/recheck-m10.mjs [--json]
// Only GET requests to publication origins; never writes files.
import { readFile } from 'node:fs/promises';
import { ORIGINS } from '../src/upstream.js';
import { sha256Hex } from '../src/hash.js';

const catalog = JSON.parse(await readFile(new URL('../src/catalog.json', import.meta.url), 'utf8'));
const json = process.argv.includes('--json');
const report = { snapshot: catalog.snapshot, origins: [], summary: {} };
const indexes = [];
const log = message => { if (!json) console.log(message); };
async function get(path) {
  const response = await fetch(path, {
    method: 'GET',
    headers: { 'User-Agent': 'punkto-mcp-recheck/1.0' },
    redirect: 'manual',
    signal: AbortSignal.timeout(10000),
  });
  if (response.status !== 200) {
    await response.body?.cancel();
    throw new Error(`http ${response.status}`);
  }
  return response;
}

for (const origin of ORIGINS) {
  const result = { origin, reachable: false, parity: false, records: [] };
  report.origins.push(result);
  try {
    const { head, seq, v } = await (await get(`${origin}/publication/root.json`)).json();
    if (typeof head !== 'string' || !/^[0-9a-f]{64}$/.test(head) || !Number.isInteger(seq)) {
      throw new Error('invalid root');
    }
    result.root = { head, seq, v };
    result.reachable = true;
    result.parity = head === catalog.snapshot.publication_head && seq === catalog.snapshot.publication_seq;
    log(`${origin} root: head=${head} seq=${seq} parity=${result.parity}`);
  } catch (error) {
    result.root_error = error.message;
    log(`${origin} root: failed (${error.message})`);
    continue;
  }
  try {
    const manifest = await (await get(`${origin}/publication/manifests/${result.root.head}.json`)).json();
    result.manifest = {
      seq: manifest.seq, prev: manifest.prev,
      record_count: manifest.record_count, pack_count: manifest.pack_count,
    };
    if (!manifest.index || typeof manifest.index !== 'object') throw new Error('invalid manifest index');
    indexes.push(manifest.index);
    log(`${origin} manifest: ${JSON.stringify(result.manifest)}`);
  } catch (error) {
    result.manifest_error = error.message;
    log(`${origin} manifest: failed (${error.message})`);
  }
  for (const place of catalog.places) {
    const sha = place.record_sha256;
    const record = { h: place.h, sha256: sha };
    result.records.push(record);
    try {
      const bytes = await (await get(`${origin}/publication/records/${sha.slice(0, 2)}/${sha}`)).arrayBuffer();
      record.status = await sha256Hex(bytes) === sha ? 'ok' : 'digest_mismatch';
    } catch (error) {
      record.status = error.message;
    }
    log(`${origin} record ${place.h} ${sha}: ${record.status}`);
  }
}
const records = report.origins.flatMap(origin => origin.records);
const apexParity = report.origins.find(origin => origin.origin === 'https://punkto.xyz')?.parity === true;
const indexEquality = indexes.length === ORIGINS.length
  ? indexes.every(index => JSON.stringify(index) === JSON.stringify(indexes[0])) : null;
const recordsOk = records.filter(record => record.status === 'ok').length;
report.summary = { apex_parity: apexParity, index_equality: indexEquality, records_ok: recordsOk, records_total: records.length };
report.ok = apexParity && recordsOk === records.length;
log(`Summary: apex parity=${apexParity}, index equality=${indexEquality}, records ${recordsOk}/${records.length} ok`);
if (json) console.log(JSON.stringify(report, null, 2));
process.exitCode = report.ok ? 0 : 1;
