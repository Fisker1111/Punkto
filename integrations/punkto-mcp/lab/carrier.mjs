import { readFile } from 'node:fs/promises';
import { runInThisContext } from 'node:vm';
import { b64, decodeRecord, sha256Hex, State, unb64, validate } from '../../../pwa/punkti/carrier.js';

export const MAX_RECORD = 8192;
export const MAX_BASE64 = Math.ceil(MAX_RECORD / 3) * 4;

// Load the same vendored Ed25519 used by the PWA. The service uses verification only.
globalThis.self = globalThis;
runInThisContext(await readFile(new URL('../../../pwa/nacl.min.js', import.meta.url), 'utf8'));

export async function inspectSigned(record_base64) {
  if (typeof record_base64 !== 'string' || record_base64.length > MAX_BASE64) throw new Error('Invalid signed record size');
  const bytes = unb64(record_base64);
  if (!bytes.length || bytes.length > MAX_RECORD || b64(bytes) !== record_base64) throw new Error('Invalid signed record size');
  const check = await validate(bytes);
  if (check.state !== State.VALID) throw new Error('A canonical Ed25519 signature is required');
  const { atom } = decodeRecord(bytes);
  return { bytes, atom, mid: check.address, sha256: await sha256Hex(bytes) };
}
