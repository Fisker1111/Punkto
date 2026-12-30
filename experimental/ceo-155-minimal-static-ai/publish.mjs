// Operator-side release preparation. No network, node credentials or deploy.
import path from 'node:path';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { args, assert, digest, json, localRead, serialize, walk } from './common.mjs';
import { counts, generate, VERSION } from './generate_views.mjs';
import { verify } from './verify_views.mjs';
import { currentView, switchView, withWriter } from './view_switch.mjs';

const options = args(['publication', 'candidate', 'out', 'expect-head', 'origin'], ['first-publication']);
assert.ok(Boolean(options.publication) !== Boolean(options.candidate) && options.out && options['expect-head'],
  'Usage: node publish.mjs (--publication DIR | --candidate DIR) --out DIR/current --expect-head SHA256 [--origin HTTPS_ORIGIN] [--first-publication]');
const expectedHead = digest(options['expect-head']);
const out = path.resolve(options.out);
const input = await realpath(options.publication ?? options.candidate);
assert.notEqual(out, input, 'output must differ from the input directory');
const firstPublication = Boolean(options['first-publication']);

// The output contains verified public data. The HTTP process can run as another UID.
process.umask(0o022);
await mkdir(path.dirname(out), { recursive: true });
await withWriter(out, async () => {
  if (options.publication) {
    console.log(serialize(await generate(input, out, { expectedHead, origin: options.origin, generatedAt: new Date().toISOString(), firstPublication })));
  } else {
    const previous = await currentView(out, firstPublication);
    const catalog = json(await readFile(path.join(input, 'index.json')));
    assert.ok(catalog.v === VERSION && catalog.complete === true, 'candidate must have a complete view catalog');
    assert.equal(catalog.source?.head, expectedHead, 'candidate head differs from requested snapshot');
    const verified = await verify(input, { retainFrom: previous });
    const { root, manifest, records } = await walk(localRead(path.join(input, 'publication')));
    assert.equal(root.head, expectedHead, 'candidate publication head differs from requested snapshot');
    assert.ok(Number.isInteger(root.seq) && root.seq >= 0, 'candidate publication sequence must be a non-negative integer');
    assert.deepEqual(catalog.source, { head: root.head, seq: root.seq, publication_v: root.v, record_count: manifest.record_count });
    assert.deepEqual(catalog.counts, counts(records));
    await switchView(out, input, previous);
    console.log(serialize({ out, head: root.head, counts: catalog.counts, verified }));
  }
});
