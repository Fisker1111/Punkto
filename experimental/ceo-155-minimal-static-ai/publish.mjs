// Operator-side release preparation. No network, node credentials or deploy.
import path from 'node:path';
import { mkdir, rmdir, realpath } from 'node:fs/promises';
import { args, assert, digest, serialize } from './common.mjs';
import { generate } from './generate_views.mjs';

const options = args(['publication', 'out', 'expect-head']);
assert.ok(options.publication && options.out && options['expect-head'],
  'Usage: node publish.mjs --publication DIR --out DIR/current --expect-head SHA256');
const expectedHead = digest(options['expect-head']);
const out = path.resolve(options.out);
const publication = await realpath(options.publication);
assert.notEqual(out, publication, 'output must not overwrite publication');
const lock = out + '.lock';

// The output contains verified public data. The HTTP process can run as another UID.
process.umask(0o022);
await mkdir(path.dirname(out), { recursive: true });
await mkdir(lock);
try {
  console.log(serialize(await generate(publication, out, { expectedHead, generatedAt: new Date().toISOString() })));
} finally {
  await rmdir(lock);
}
