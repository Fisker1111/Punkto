import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { mkdir, rmdir, lstat, realpath, rename, stat, symlink, unlink } from 'node:fs/promises';
import { assert } from './common.mjs';

export async function currentView(out, firstPublication) {
  const entry = await lstat(out).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (!entry) {
    assert.ok(firstPublication !== false, 'no current view at --out; use --first-publication for a new view');
    return undefined;
  }
  assert.ok(firstPublication !== true, '--first-publication requires an absent current path');
  assert.ok(entry.isSymbolicLink(), 'current view must be a managed symlink');
  const target = await realpath(out);
  assert.ok((await stat(target)).isDirectory(), 'current view must point to a directory');
  return target;
}

export async function switchView(out, stage, previous) {
  const parent = await realpath(path.dirname(out));
  const target = await realpath(stage);
  assert.equal(path.dirname(target), parent, 'candidate must be a sibling directory of current');
  const pointer = path.join(parent, `.view-switch-${randomUUID()}`);
  await symlink(path.basename(target), pointer);
  try {
    assert.equal(await currentView(out), previous, 'current view changed during verification');
    await rename(pointer, out);
  } catch (error) {
    await unlink(pointer).catch(() => {});
    throw error;
  }
}

export async function withWriter(out, fn) {
  const lock = out + '.lock';
  await mkdir(lock);
  try {
    return await fn();
  } finally {
    await rmdir(lock);
  }
}
