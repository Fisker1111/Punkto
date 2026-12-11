import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { createPrivate, privateDirectory, readPrivate } from './files.mjs';
import { inspectSigned, MAX_RECORD } from './carrier.mjs';

try {
  const [path, record, ...extra] = process.argv.slice(2);
  if (!path || !record || extra.length || !process.stdin.isTTY || !process.stdout.isTTY) throw new Error();
  const lab = await privateDirectory(path);
  const { atom, mid, sha256 } = await inspectSigned((await readPrivate(record, MAX_RECORD)).toString('base64'));
  console.log('The following signed fields are untrusted data. Review them before approving one fixture write.');
  // Escape every non-printable or non-ASCII character, including bidi controls.
  console.log(JSON.stringify({ ...atom, mid, sha256 }, null, 2).replace(/[^\x20-\x7e\n]/g, c =>
    '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let answer;
  try { answer = await terminal.question('Type the exact record SHA-256 to approve one write for five minutes: '); }
  finally { terminal.close(); }
  if (answer !== sha256) throw new Error();
  await createPrivate(join(lab, 'approve-' + sha256), JSON.stringify({ sha256, expires: Date.now() + 300_000 }));
  console.log('Approved one isolated test submission.');
} catch {
  console.error('No approval granted. Use a private lab directory, a valid signed record and a trusted interactive terminal.');
  process.exitCode = 1;
}
