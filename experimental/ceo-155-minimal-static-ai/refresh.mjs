// Opt-in local worker. No request handlers, network access or automatic pruning.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { statfs, stat } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { args, assert, json, localRead } from './common.mjs';
import { generate, VERSION } from './generate_views.mjs';
import { checkRoot } from './history.mjs';
import { publicOrigin } from './latest.mjs';
import { currentView, withWriter } from './view_switch.mjs';

const same = (a,b) => a.seq === b.seq && a.head === b.head;
const stamp = () => new Date().toISOString();
const hints = {
  lock: 'check for another publisher or an abandoned lock before restarting',
  catalog: 'check managed current, catalog and pinned root',
  source: 'check local publication root and read permissions',
  lineage: 'check for rollback, fork or mismatched publication directory',
  disk: 'check space and inodes on the view filesystem',
  generate: 'verify publication history, objects, signatures and retained view integrity',
  moving: 'publication changed during generation; waiting for a stable head'
};

export function worker({publication, out, origin, warnAfter = 120, minFreeMiB = 64, beforeSwitch}) {
  origin = publicOrigin(origin);
  assert.ok(origin && publication && out);
  out = path.resolve(out);
  const read = localRead(publication);
  let lagStart, lastSuccess = null, allocated = null;
  const source = async () => {
    const bytes = await read('root.json');
    const {head, seq, v} = checkRoot(json(bytes));
    assert.ok(bytes.equals(Buffer.from(JSON.stringify({head, seq, v}))));
    return {head, seq, v};
  };
  return async function poll() {
    const start = performance.now();
    const log = {checked_at: stamp(), attempts: 0, served: null, source: null};
    let phase = 'lock';
    try {
      await withWriter(out, async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          phase = 'catalog';
          const current = await currentView(out, false);
          const view = localRead(current);
          const catalog = json(await view('index.json'));
          const served = checkRoot(json(await view('publication/root.json')));
          assert.ok(catalog.complete === true && catalog.v === VERSION && same(catalog.source, served));
          assert.ok(catalog.source.publication_v === served.v &&
            Number.isSafeInteger(catalog.source.record_count) &&
            catalog.source.record_count === catalog.counts?.record_count &&
            Number.isFinite(Date.parse(catalog.generated_at)));
          log.generated_at = new Date(catalog.generated_at).toISOString();
          log.served = served;
          phase = 'source';
          const target = log.source = await source();
          phase = 'lineage';
          assert.ok(target.seq > served.seq || same(target, served));
          phase = 'disk';
          const disk = await statfs(current);
          log.free_bytes = disk.bavail * disk.bsize;
          log.free_inodes = disk.ffree;
          if (same(target, served) && catalog.public_origin === origin && catalog.links?.latest === 'latest.json') {
            phase = 'catalog';
            assert.ok(same(json(await view('latest.json')).source, served));
            for (const file of ['index.html', 'latest.html']) {
              assert.ok((await stat(path.join(current, file))).isFile());
            }
            log.outcome ??= 'unchanged';
            return;
          }
          lagStart ??= performance.now();
          assert.ok(log.free_bytes >= minFreeMiB * 1048576 && (!disk.files || disk.ffree > 0));
          phase = 'generate';
          const generatedAt = stamp();
          log.attempts++;
          try {
            const result = await generate(publication, out, {
              origin, served, expectedHead: target.head, firstPublication: false, generatedAt,
              beforeSwitch: async pinned => {
                await beforeSwitch?.();
                assert.deepEqual(pinned, target);
                log.source = await source();
                if (!same(log.source, target)) {
                  phase = 'moving';
                  throw new Error('head changed');
                }
              }
            });
            allocated = result.verified.allocated_bytes;
            log.retained_checked = result.verified.retained_immutable_files_checked;
            log.build_ms = Math.round(result.build_ms);
            log.served = target;
            log.generated_at = generatedAt;
            log.outcome = 'refreshed';
          } catch (error) {
            if (['ENOSPC', 'EDQUOT'].includes(error.code)) phase = 'disk';
            if (phase === 'moving' && !attempt) continue;
            throw error;
          }
          phase = 'source';
          log.source = await source();
          if (same(log.source, target)) return;
          phase = 'moving';
        }
        throw new Error('retry budget reached');
      });
      lastSuccess = stamp();
      lagStart = undefined;
    } catch {
      // Neither assertion text nor exception details may contain loggable data.
      lagStart ??= start;
      Object.assign(log, {outcome: 'error', phase, hint: hints[phase]});
    }
    const lag = lagStart === undefined ? 0 : (performance.now() - lagStart) / 1000;
    return {...log, last_successful_check: lastSuccess, allocated_bytes: allocated,
      lag_seq: log.source && log.served ? log.source.seq - log.served.seq : null,
      lag_or_unconfirmed_seconds: Math.floor(lag), warning: lagStart !== undefined && lag >= warnAfter,
      runtime_ms: Math.round(performance.now() - start)};
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = args(['publication','out','origin','interval','warn-after','min-free-mib'], ['once']);
  const interval = Number(options.interval ?? 30);
  const warnAfter = Number(options['warn-after'] ?? 120);
  const minFreeMiB = Number(options['min-free-mib'] ?? 64);
  for (const n of [interval, warnAfter, minFreeMiB]) assert.ok(Number.isSafeInteger(n) && n > 0 && n <= 1000000);
  process.umask(0o022);
  const poll = worker({...options, warnAfter, minFreeMiB});
  const stop = new AbortController();
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => stop.abort());
  do {
    const status = await poll();
    console.log(JSON.stringify(status));
    if (options.once) {
      if (status.outcome === 'error') process.exitCode = 1;
      break;
    }
    await sleep(interval * 1000, null, {signal: stop.signal}).catch(error => {
      if (error.name !== 'AbortError') throw error;
    });
  } while (!stop.signal.aborted);
}
