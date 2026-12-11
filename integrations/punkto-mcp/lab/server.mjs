import { spawn } from 'node:child_process';
import { mkdir, readdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { z } from 'zod';
import { getRecord } from '../src/publication.js';
import { registerTools } from '../src/tools.js';
import { inspectSigned, MAX_BASE64 } from './carrier.mjs';
import { createPrivate, privateDirectory, readPrivate } from './files.mjs';

function result(data) {
  return { ...(data.code ? { isError: true } : {}),
    content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
}
const error = code => result({ code, scope: 'isolated_fixture' });

async function run(path) {
  const lab = await privateDirectory(path);
  const lock = join(lab, 'server-lock');
  await createPrivate(lock, '');
  let child;
  try {
    const data = join(lab, 'node');
    await mkdir(data, { mode: 0o700 }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    await privateDirectory(data);
    child = spawn('python3', [fileURLToPath(new URL('./node_fixture.py', import.meta.url)), data], { stdio: ['pipe', 'pipe', 'ignore'] });
    child.on('error', () => child.stdout.destroy());
    child.stdin.on('error', () => {});
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    async function readReply() {
      let timer;
      try {
        const reply = await Promise.race([lines.next(), new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('fixture timeout')), 5000);
        })]);
        if (reply.done) throw new Error('fixture ended');
        return JSON.parse(reply.value);
      } catch {
        child.kill();
        throw new Error('fixture unavailable');
      } finally { clearTimeout(timer); }
    }

    const { port } = await readReply();
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('fixture unavailable');
    const options = { loopbackOrigin: 'http://127.0.0.1:' + port };
    console.error('Private fixture publication available at ' + options.loopbackOrigin);
    let busy = false;

    async function submit({ record_base64 }) {
      if (busy) return error('busy');
      busy = true;
      try {
        let signed;
        try { signed = await inspectSigned(record_base64); } catch { return error('invalid_signed_record'); }
        const { sha256, mid, atom } = signed;
        let approval;
        try { approval = JSON.parse((await readPrivate(join(lab, 'approve-' + sha256), 256)).toString('utf8')); }
        catch { return error('approval_required'); }
        const now = Date.now();
        if (approval?.sha256 !== sha256 || !Number.isSafeInteger(approval.expires)
            || approval.expires <= now || approval.expires > now + 300_000) return error('approval_invalid_or_expired');
        const attempts = (await readdir(lab)).filter(name => /^used-[0-9a-f]{64}$/.test(name));
        if (attempts.includes('used-' + sha256)) return error('already_attempted');
        if (attempts.length >= 16) return error('fixture_write_limit');
        try { await createPrivate(join(lab, 'used-' + sha256), ''); }
        catch (cause) { return error(cause.code === 'EEXIST' ? 'already_attempted' : 'claim_failed'); }
        if (Date.now() >= approval.expires) return error('approval_invalid_or_expired');
        try {
          child.stdin.write(JSON.stringify({ record: record_base64, address: mid, sha256 }) + '\n');
          const reply = await readReply();
          const receipt = reply.results?.[0];
          if (reply.results?.length !== 1 || receipt.state !== 'VALID' || !receipt.admitted
              || receipt.address !== mid || receipt.sha256 !== sha256) return error('fixture_admission_refused');
          const observed = await getRecord({ sha256, include_raw: true }, options);
          if (observed.record_base64 !== record_base64 || observed.mid !== mid || observed.h !== atom.h) return error('readback_mismatch');
          return result({ scope: 'isolated_fixture', status: 'admitted_and_read_back', sha256, mid, h: atom.h,
            signer_public_key: atom.pk, publication_head: reply.head, root_seq: reply.seq, origin: options.loopbackOrigin });
        } catch { return error('outcome_unknown_read_back_before_any_new_action'); }
      } catch { return error('fixture_unavailable'); }
      finally { busy = false; }
    }

    const transport = new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 64 * 1024 });
    const closed = Promise.withResolvers();
    const close = transport.close.bind(transport);
    transport.close = async () => { closed.resolve(); await close(); };
    const handle = serveStdio(() => {
      const server = new McpServer({ name: 'punkto-isolated-fixture', version: '0.1.0' });
      registerTools(server, options);
      server.registerTool('submit_signed_atom', {
        description: 'Submit one canonical Ed25519 record to the isolated fixture after a separate operator approval of its exact digest. Send signed bytes only. Your key and recovery stay with your runtime.',
        inputSchema: z.strictObject({ record_base64: z.string().max(MAX_BASE64) }),
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      }, submit);
      return server;
    }, { transport, onerror: () => {} });
    // EOF on either side shuts down the private fixture. No HTTP write transport.
    child.once('close', closed.resolve);
    process.once('SIGINT', closed.resolve);
    process.once('SIGTERM', closed.resolve);
    await closed.promise;
    await handle.close();
  } finally {
    child?.stdin.end();
    if (child?.exitCode === null && child.signalCode === null) {
      await new Promise(resolve => {
        const timer = setTimeout(() => child.kill('SIGKILL'), 2000);
        child.once('close', () => { clearTimeout(timer); resolve(); });
      });
    }
    await unlink(lock);
  }
}

try { await run(process.argv[2]); }
catch {
  console.error('Isolated fixture unavailable. Check directory ownership, its server lock and the local node dependencies.');
  process.exitCode = 1;
}
