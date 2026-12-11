import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function privateDirectory(path) {
  const stat = await lstat(path);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077) throw new Error('private directory required');
  return realpath(path);
}

export async function readPrivate(path, cap) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.mode & 0o077) throw new Error('private file required');
    const data = Buffer.alloc(cap + 1);
    let offset = 0;
    while (offset < data.length) {
      const { bytesRead } = await file.read(data, offset, data.length - offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset > cap) throw new Error('file too large');
    return data.subarray(0, offset);
  } finally { await file.close(); }
}

export async function createPrivate(path, bytes) {
  const file = await open(path, 'wx', 0o600);
  try {
    await file.writeFile(bytes);
    await file.sync();
  } finally { await file.close(); }
  const directory = await open(dirname(path), 'r');
  try { await directory.sync(); } finally { await directory.close(); }
}
