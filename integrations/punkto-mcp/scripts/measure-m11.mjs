import { readFile } from 'node:fs/promises';
import { invoke } from '../src/tools.js';

const fixture = new URL('../test/fixtures-m6/', import.meta.url);
const fetchImpl = async url => new Response(await readFile(new URL('.' + new URL(url).pathname, fixture)));
const cache = new Map();
const localCache = {
  match: url => cache.has(url) ? new Response(cache.get(url)) : undefined,
  put: async (url, response) => cache.set(url, await response.arrayBuffer()),
};
const measurements = [];
const percentile = (samples, p) => [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * p) - 1];
for (const [label, args] of [
  ['Earth', {}],
  ['Fold Null Island branch', { prefix: 's0', depth: 9 }],
  ['Copenhagen coordinate', { lat: 55.6761, lon: 12.5683, z: '23' }],
]) {
  for (const warm of [false, true]) {
    globalThis.caches = warm ? { default: localCache } : undefined;
    cache.clear();
    await invoke('discover_cells', args, { fetchImpl });
    const cpu = [], wall = [];
    let result;
    for (let i = 0; i < 40; i++) {
      const start = performance.now(), cpuStart = process.cpuUsage();
      result = await invoke('discover_cells', args, { fetchImpl });
      const spent = process.cpuUsage(cpuStart);
      if (result.isError) throw new Error(result.structuredContent.code);
      cpu.push((spent.user + spent.system) / 1000);
      wall.push(performance.now() - start);
    }
    measurements.push({ label, warm, n: cpu.length, fetches: result.structuredContent.fetch_count,
      result_bytes: Buffer.byteLength(JSON.stringify(result.structuredContent)),
      rpc_result_bytes: Buffer.byteLength(JSON.stringify(result)),
      cpu_p50_ms: percentile(cpu, .5), cpu_p95_ms: percentile(cpu, .95),
      wall_p50_ms: percentile(wall, .5), wall_p95_ms: percentile(wall, .95) });
  }
}
console.log(JSON.stringify({ runtime: process.version, environment: 'Local Node, captured fixture; no Cloudflare measurements', measurements }, null, 2));
