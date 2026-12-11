import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { encodeRecord } from '../../../pwa/punkti/carrier.js';
import { createPrivate, readPrivate } from './files.mjs';
import { MAX_RECORD } from './carrier.mjs';

const window = {};
runInNewContext(await readFile(new URL('../../../pwa/key-management.js', import.meta.url), 'utf8'),
  { window, nacl: globalThis.nacl, crypto, TextEncoder, btoa, Uint8Array, console: { log() {} } });
try {
  const [mode, intentFile, recordFile, backupFile, ...extra] = process.argv.slice(2);
  if (!intentFile || !recordFile || extra.length
      || !(mode === 'ephemeral' ? !backupFile : ['new', 'recover'].includes(mode) && backupFile)) throw new Error();
  const intent = JSON.parse(await readPrivate(intentFile, MAX_RECORD));
  const identity = mode === 'recover'
    ? await window.importKeyFromJson((await readPrivate(backupFile, 8192)).toString('utf8'))
    : await window.generateIdentity();
  if (mode === 'new') await createPrivate(backupFile, window.exportKeyJson(identity));
  const secret = Uint8Array.from(identity.secretKey);
  try {
    const { record, address, sha256 } = await encodeRecord({
      h: intent.h, x: intent.x, refs: intent.refs, t: intent.t ?? Date.now(),
    }, secret);
    if (record.length > MAX_RECORD) throw new Error();
    await createPrivate(recordFile, record);
    console.log(JSON.stringify({ h: intent.h, mid: address, sha256, signer_public_key: identity.pubkey,
      custody: mode === 'ephemeral' ? 'ephemeral' : 'client_owned_recovery' }));
  } finally { secret.fill(0); identity.secretKey.fill(0); }
} catch {
  console.error('Signing failed. Use: sign.mjs new|recover INTENT RECORD BACKUP, or sign.mjs ephemeral INTENT RECORD.');
  process.exitCode = 1;
}
