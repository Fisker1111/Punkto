import { spawn, execFile } from 'node:child_process';
import { mkdtemp, mkdir, readFile, realpath, rename, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { assert, carrier, here, json, recordPath, repo, sha, walk, localRead } from './common.mjs';
import { bounds, generate } from './generate_views.mjs';
import { mint, publication } from './fixtures.mjs';
import { inventory } from './verify_views.mjs';

const exec = promisify(execFile);
const root = process.argv[2] ? path.resolve(process.argv[2]) : await mkdtemp(path.join(tmpdir(), 'punkto-static-'));
await mkdir(root, { recursive: true });
const out = path.join(root, 'ai');
const source = path.join(repo, 'integrations/punkto-mcp/test/fixtures-m6/publication');
const pinned = json(await readFile(path.join(source, 'root.json')));
const release = (mode, input, head, output, firstPublication) => exec(process.execPath, [
  path.join(here, 'publish.mjs'), mode, input, '--out', output, '--expect-head', head,
  ...(firstPublication ? ['--first-publication'] : []),
], { timeout: 120000 });
const publish = (input, head, output = out, firstPublication = false) => release('--publication', input, head, output, firstPublication);
const activate = (input, head, output, firstPublication = false) => release('--candidate', input, head, output, firstPublication);
await assert.rejects(publish(source, pinned.head), /no current view.*--first-publication/);
const { stdout } = await publish(source, pinned.head, out, true);
const result = json(stdout);
assert.equal(result.head, pinned.head);
assert.ok(result.verified.relative_links_checked > 500);
const first = await realpath(out);
await assert.rejects(publish(source, pinned.head, out, true), /--first-publication requires an absent current path/);
await assert.rejects(publish(source, 'f'.repeat(64)), /source head differs/);
assert.equal(await realpath(out), first);

const python = spawn('python3', ['-u', '-c', `
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import sys
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=sys.argv[1]))
print(server.server_address[1], flush=True)
server.serve_forever()
`, root], { stdio: ['ignore', 'pipe', 'ignore'] });
const stopped = new Promise(resolve => python.once('close', resolve));
try {
  const port = await new Promise((resolve, reject) => {
    python.stdout.once('data', data => resolve(Number(data.toString().trim())));
    python.once('error', reject);
    python.once('close', () => reject(new Error('static server stopped')));
  });
  const origin = 'http://127.0.0.1:' + port;
  const get = async (target, acceptType) => {
    const response = await fetch(target, { signal: AbortSignal.timeout(3000) });
    assert.equal(response.status, 200, target);
    if (acceptType) assert.ok(response.headers.get('content-type').includes(acceptType));
    return response;
  };
  // Model the reader retaining visible text while dropping anchor destinations.
  const visiblePath = (html, expected) => {
    const text = html.replace(/<[^>]+>/g, ' ');
    const destination = text.split(/\s+/).find(token => token === expected);
    assert.ok(destination, `missing visible path ${expected}`);
    return destination;
  };
  const landing = await get(origin + '/ai', 'text/html');
  assert.equal(landing.url, origin + '/ai/');
  const html = await landing.text();
  assert.equal(html, await (await get(origin + '/ai/ai.html')).text());
  assert.match(html, /Read first\./);
  assert.match(html, /This pinned snapshot may lag live publication/);
  assert.match(html, /href="discover.html">Discover HTML<\/a> <code>discover.html<\/code>/);
  assert.match(html, /href="discover.json">Discover JSON<\/a> <code>discover.json<\/code>/);
  assert.match(html, /href="index.json">Snapshot catalog<\/a> <code>index.json<\/code>/);
  const links = [...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]);
  const discoverURL = new URL(links.find(link => link === 'discover.json'), landing.url);
  const discoverHTMLURL = new URL(links.find(link => link === 'discover.html'), landing.url);
  const discoverHTML = await (await get(discoverHTMLURL, 'text/html')).text();
  assert.match(discoverHTML, /Explore cell u3 \(HTML\)/);
  const discover = await (await get(discoverURL, 'application/json')).json();
  const sparse = discover.entries.find(row => row.prefix === 'ys');
  assert.equal(sparse.counts.address_count, 1);
  assert.equal(sparse.reads.length, 1);
  const [shortcut] = sparse.reads;
  assert.ok(!html.includes(shortcut.h), 'shortcut must reach a message outside the featured entrance');
  assert.match(shortcut.href, /^pages\/[a-f0-9]{64}\.json$/);
  assert.match(shortcut.html, /^html\/[a-f0-9]{64}\.html$/);
  const shortcutURL = new URL(visiblePath(discoverHTML, shortcut.href), discoverHTMLURL);
  const exact = await (await get(shortcutURL, 'application/json')).json();
  assert.equal(exact.kind, 'Read');
  assert.equal(exact.h, shortcut.h);
  const [message] = exact.entries;
  assert.deepEqual(shortcut.excerpt, { text: message.text, text_source: message.text_source,
    truncated: false, t: message.t, mid: message.mid, sha256: message.sha256,
    original_R: new URL(message.original_R, shortcutURL).pathname.split('/ai/')[1] });
  assert.ok(discoverHTML.includes(`MID <code>${message.mid}</code> · SHA-256 <code>${message.sha256}</code>`));
  visiblePath(discoverHTML, shortcut.excerpt.original_R);
  const fullMessage = await (await get(new URL(message.full_content, shortcutURL), 'application/json')).json();
  assert.deepEqual(fullMessage, message.atom);
  const rawMessage = new Uint8Array(await (await get(new URL(message.original_R, shortcutURL))).arrayBuffer());
  assert.equal(await sha(rawMessage), message.sha256);
  const readLink = [...discoverHTML.matchAll(/href="([^"]+)">Read ([^<]+) \(HTML\)<\/a>/g)]
    .find(([, , h]) => h === exact.h);
  assert.equal(readLink?.[1], shortcut.html);
  const sparseExplore = discoverHTML.indexOf('Explore cell ys (HTML)');
  assert.ok(sparseExplore > readLink.index, 'show the direct Read before the broader Explore link');
  const readHTMLURL = new URL(visiblePath(discoverHTML, readLink[1]), discoverHTMLURL);
  const readHTML = await (await get(readHTMLURL, 'text/html')).text();
  assert.equal(readHTML.split(message.text).length, 2, 'the message is rendered exactly once');
  assert.ok(readHTML.includes(`t=${message.t}`));
  assert.match(readHTML, /Full atom JSON \(exact x and refs\)/);
  assert.match(readHTML, /Original signed record/);
  visiblePath(readHTML, message.full_content);
  visiblePath(readHTML, message.original_R);
  for (const value of [`h=${exact.h}`, message.mid, message.sha256]) assert.ok(readHTML.includes(`<code>${value}</code>`));
  assert.ok(!readHTML.includes(path.basename(readHTMLURL.pathname)));
  assert.ok(!readHTML.includes(path.basename(shortcutURL.pathname)));
  const back = readHTML.match(/href="([^"]+)">Back to Earth Discover<\/a>/);
  assert.equal(new URL(back[1], readHTMLURL).href, discoverHTMLURL.href);
  assert.equal(await (await get(new URL(back[1], readHTMLURL), 'text/html')).text(), discoverHTML);
  const region = discover.entries.find(row => row.prefix === 'u3');
  assert.ok(region);
  visiblePath(discoverHTML, region.html);
  let link = new URL(visiblePath(discoverHTML, region.href), discoverHTMLURL);
  let page = await (await get(link)).json();
  while (page.kind !== 'Read') {
    const branchHTMLURL = new URL(page.html, link);
    const branchHTML = await (await get(branchHTMLURL, 'text/html')).text();
    visiblePath(branchHTML, page.entries[0].html);
    link = new URL(visiblePath(branchHTML, page.entries[0].href), branchHTMLURL);
    page = await (await get(link)).json();
  }
  assert.ok(page.h.startsWith('u3'), 'branch read must stay outside the featured location');
  const entry = page.entries[0];
  const full = await (await get(new URL(entry.full_content, link))).json();
  assert.equal(full.h, entry.h);
  assert.equal(full.t, entry.t);
  assert.equal(await sha(new Uint8Array(await (await get(new URL(entry.original_R, link))).arrayBuffer())), entry.sha256);
  const direct = await (await get(origin + '/ai/read/' + entry.h + '.json')).json();
  assert.deepEqual(direct, page);
  await exec('python3', ['-c', `
import sys
sys.path.insert(0, 'scripts/qa')
from ai_preflight import get_http, validate_static_view
url = sys.argv[1]
assert validate_static_view(get_http, url, get_http(url).decode())['record_count'] == 15
`, origin + '/ai'], { cwd: repo, timeout: 20000 });

  const synthetic = path.join(root, 'synthetic');
  const h = 's00000000000_0';
  // Two canonical Ed25519 signatures for the same body, using a fixed test key
  // and distinct nonces. The ordinary verifier must accept both raw variants.
  const variants = await Promise.all([
    'AAAAcAAAAApwdW5rdGkvMC42AAAAATIAAAAOczAwMDAwMDAwMDAwXzAAAAAQc2FtZSBNSUQgZml4dHVyZQAAAAdlZDI1NTE5AAAAIDtqJ7zOtqQtYqOo0CpvDXNlMhV3HeJDpjrASKGLWdopAAAAAAAAAAAAAABA34ofmvFknLKjoUHaSH28kzY37V1eASqMfLG2bwACdLBY5bOZB3tEBt0hyJ4jQVQ+JL4GM8PtczygyDzH/p1sDg==',
    'AAAAcAAAAApwdW5rdGkvMC42AAAAATIAAAAOczAwMDAwMDAwMDAwXzAAAAAQc2FtZSBNSUQgZml4dHVyZQAAAAdlZDI1NTE5AAAAIDtqJ7zOtqQtYqOo0CpvDXNlMhV3HeJDpjrASKGLWdopAAAAAAAAAAAAAABAzhoymU6DXBk+K/M5CfRDc64s+U3e8P2SIDXEg2cGN8IVNQqU1GNoMKdkRs9XBCzyr7PkBw33NeCPcw/LEW3fCg==',
  ].map(async data => {
    const record = Uint8Array.from(Buffer.from(data, 'base64'));
    const verified = await carrier.validate(record);
    assert.equal(verified.state, 'VALID');
    return { record, address: verified.address, sha256: await sha(record) };
  }));
  assert.equal(variants[0].address, variants[1].address);
  assert.notEqual(variants[0].sha256, variants[1].sha256);
  const chosen = variants.map(variant => variant.sha256).sort()[0];
  const remoteH = 'u3bu_-1234567890123456789.0123';
  const remoteText = '../<script>😀e\u0301\r\u0000\uD800' + '😀'.repeat(140);
  const emptyH = 'zzzz_0';
  const [remote, absent, emptyRecord] = await mint([
    { h: remoteH, t: 0, x: JSON.stringify({ text: remoteText }) },
    { h, t: 1, x: 'Absent target' },
    { h: emptyH, t: 0, x: '' },
  ]);
  const reply = { rel: 'reply', target: variants[0].address };
  const refs = [reply, { rel: 'reply', target: remote.address }, { rel: 'reply', target: absent.address }];
  const [localReply, distantReply, preview] = await mint([
    { h, t: 3, x: 'Local reply <em>😀</em>', refs },
    { h, t: Number.MAX_SAFE_INTEGER, x: 'Reply on the final page', refs: [reply] },
    { h: remoteH, t: 1, x: 'Many references', refs: Array.from({ length: 220 }, () => reply) },
  ]);
  const records = await mint(Array.from({ length: 60 }, (_, i) => ({
    h, t: i + 4, x: 'isolated continuation fixture ' + i,
  })));
  await publication(synthetic, [...records, ...variants, remote, emptyRecord, localReply, distantReply, preview], 1);
  const syntheticRoot = json(await readFile(path.join(synthetic, 'root.json')));
  const other = path.join(root, 'moved', 'export');
  await mkdir(path.dirname(other), { recursive: true });
  const continuityView = path.join(root, 'continuity');
  await publish(synthetic, syntheticRoot.head, continuityView, true);
  const syntheticDiscoverURL = origin + '/continuity/discover.json';
  const syntheticDiscover = await (await get(syntheticDiscoverURL)).json();
  const choices = syntheticDiscover.entries.flatMap(entry => entry.reads ?? []);
  const remoteShortcut = choices.find(read => read.h === remoteH);
  const remotePreview = remoteShortcut.excerpt;
  assert.deepEqual(remotePreview, { text: Array.from(remoteText).slice(0,128).join(''),
    text_source:'x.text', truncated:true, t:0, mid:remote.address, sha256:remote.sha256,
    original_R: 'publication/' + recordPath(remote.sha256) });
  assert.equal(choices.find(read => read.h === h).excerpt.sha256, chosen);
  assert.equal(choices.find(read => read.h === emptyH).excerpt.text, '');
  const syntheticHTML = await (await get(origin + '/continuity/discover.html')).text();
  assert.ok(syntheticHTML.includes('../&lt;script&gt;😀e\u0301&#13;\\u0000\\ud800'));
  assert.match(syntheticHTML, /Excerpt · Text from x.text · Truncated/);
  assert.match(syntheticHTML, /No text in this message/);
  const nested = await (await get(new URL(syntheticDiscover.entries.find(entry => entry.prefix === 'u3').href, syntheticDiscoverURL))).json();
  // The unrelocated root is hash-addressed. Only the navigable source/link fields rebase.
  const pinnedCatalog = await (await get(origin + '/continuity/index.json')).json();
  const immutableDiscover = await (await get(new URL(pinnedCatalog.links.immutable_discover, syntheticDiscoverURL))).json();
  const immutableRemote = immutableDiscover.entries.flatMap(entry => entry.reads ?? []).find(read => read.h === remoteH);
  assert.equal(immutableRemote.excerpt.text, remotePreview.text);
  assert.equal(immutableRemote.excerpt.original_R, '../' + remotePreview.original_R);
  assert.equal(nested.prefix, 'u3');
  const sourceBytes = new Uint8Array(await (await get(new URL(remotePreview.original_R, syntheticDiscoverURL))).arrayBuffer());
  assert.deepEqual(sourceBytes, remote.record);
  const syntheticRead = origin + '/continuity/read/' + h + '.json';
  const pageOne = await (await get(syntheticRead)).json();
  assert.match(pageOne.ordering, /signed t ascending.*MID ascending.*SHA-256 ascending/);
  const visible = await (await get(new URL(pageOne.html, syntheticRead))).text();
  const targetNumber = pageOne.entries.findIndex(entry => entry.sha256 === chosen) + 1;
  assert.ok(targetNumber > 0);
  const fragment = `record-${targetNumber}`;
  assert.equal(visible.split(`id="${fragment}"`).length, 2);
  assert.match(visible, new RegExp(`href="#${fragment}">Reply to`));
  visiblePath(visible, `#${fragment}`);
  visiblePath(visible, `../full/${remote.sha256}.json`);
  assert.ok(visible.includes(`href="../full/${remote.sha256}.json">Reference`));
  assert.match(visible, /Unavailable in this snapshot/);
  assert.ok(visible.includes('Local reply &lt;em&gt;😀&lt;/em&gt;'));
  const anchors = [...visible.matchAll(/id="(record-\d+)"/g)].map(match => match[1]);
  assert.equal(anchors.length, pageOne.entries.length);
  assert.equal(new Set(anchors).size, anchors.length);
  const localEntry = pageOne.entries.find(entry => entry.sha256 === localReply.sha256);
  assert.deepEqual(localEntry.refs, refs);
  assert.deepEqual(localEntry.atom, carrier.decodeRecord(localReply.record).atom);
  assert.deepEqual(localEntry.reference_links, [
    { href: `../full/${chosen}.json`, kind: 'reply' },
    { href: `../full/${remote.sha256}.json`, kind: 'reference' },
    null,
  ]);
  const remoteRead = origin + '/continuity/read/' + remoteH + '.json';
  const coarsePage = await (await get(remoteRead)).json();
  assert.equal(coarsePage.h, remoteH);
  assert.deepEqual(coarsePage.bounds, bounds('u3bu'));
  assert.notDeepEqual(coarsePage.bounds, bounds('u3bu000000'));
  const previewEntry = coarsePage.entries.find(entry => entry.sha256 === preview.sha256);
  assert.ok(previewEntry.preview);
  assert.equal(previewEntry.refs_location, 'full_content');
  assert.equal(previewEntry.reference_links, undefined);
  const fullPreview = await (await get(new URL(previewEntry.full_content, remoteRead))).json();
  assert.deepEqual(fullPreview, carrier.decodeRecord(preview.record).atom);
  assert.ok(pageOne.next);
  visiblePath(visible, pageOne.next);
  visiblePath(visible, pageOne.next_html);
  const nextURL = new URL(pageOne.next, syntheticRead);
  const nextBytes = await (await get(nextURL)).text();
  const ordered = [...pageOne.entries];
  let pageURL = nextURL;
  let lastHTML;
  while (pageURL) {
    const raw = await (await get(pageURL)).text();
    assert.ok(Buffer.byteLength(raw) <= 32768);
    const page = JSON.parse(raw);
    assert.ok(page.entries.length <= 50);
    ordered.push(...page.entries);
    if (!page.next) lastHTML = await (await get(new URL(page.html, pageURL))).text();
    pageURL = page.next && new URL(page.next, pageURL);
  }
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  assert.deepEqual(ordered, [...ordered].sort((a, b) => compare(a.t, b.t) || compare(a.mid, b.mid) || compare(a.sha256, b.sha256)));
  const finalEntry = ordered.at(-1);
  assert.equal(finalEntry.sha256, distantReply.sha256);
  assert.equal(finalEntry.t, Number.MAX_SAFE_INTEGER);
  assert.equal(finalEntry.author_time_utc, null);
  assert.ok(lastHTML.includes(`href="../full/${chosen}.json">Reply to`));
  const previous = await realpath(continuityView);
  const retained = await inventory(previous, { retainedOnly: true });
  for (const prefix of ['pages/', 'html/', 'full/', 'publication/records/', 'publication/h/', 'publication/manifests/']) {
    assert.ok(Object.keys(retained).some(file => file.startsWith(prefix)), prefix);
  }
  const sourceTwo = path.join(root, 'synthetic-two');
  const newRecords = await mint([{ h, t: 60, x: 'Reply to a retained-only target', refs: [reply] }]);
  const headTwo = await publication(sourceTwo, [records[0], ...newRecords], 2);

  const unseeded = path.join(root, 'unseeded');
  await publish(sourceTwo, headTwo, unseeded, true);
  const unseededTarget = await realpath(unseeded);
  await assert.rejects(activate(unseededTarget, headTwo, continuityView), /candidate drops retained immutable object/);
  assert.equal(await realpath(continuityView), previous);
  assert.deepEqual(await inventory(previous, { retainedOnly: true }), retained);

  const empty = path.join(root, 'empty');
  const emptyPointer = path.join(root, 'empty-current');
  await mkdir(empty);
  await symlink(path.basename(empty), emptyPointer);
  await assert.rejects(activate(unseededTarget, headTwo, emptyPointer), /current view has no retained immutable objects/);
  assert.equal(await realpath(emptyPointer), empty);

  const staging = path.join(root, 'staging');
  await symlink(path.basename(previous), staging);
  await publish(sourceTwo, headTwo, staging);
  const staged = await realpath(staging);
  assert.notEqual(staged, previous);
  const altered = path.join(staged, Object.keys(retained).find(file => file.startsWith('full/')));
  const original = await readFile(altered);
  await writeFile(altered, Buffer.concat([original, Buffer.from('\n')]));
  await assert.rejects(activate(staged, headTwo, continuityView), /candidate alters retained immutable object: full\//);
  assert.equal(await realpath(continuityView), previous);
  assert.deepEqual(await inventory(previous, { retainedOnly: true }), retained);
  assert.equal(await (await get(nextURL)).text(), nextBytes);
  await writeFile(altered, original);

  const index = path.join(staged, 'index.html');
  const savedIndex = path.join(root, 'staged-index.html');
  await rename(index, savedIndex);
  await assert.rejects(activate(staged, headTwo, continuityView), /candidate missing required serving index: index.html/);
  assert.equal(await realpath(continuityView), previous);
  await rename(savedIndex, index);

  const activated = json((await activate(staged, headTwo, continuityView)).stdout);
  assert.equal(activated.verified.retained_immutable_files_checked, Object.keys(retained).length);
  assert.equal(await realpath(continuityView), staged);
  for (const [file, info] of Object.entries(retained)) {
    const saved = new Uint8Array(await (await get(origin + '/continuity/' + file)).arrayBuffer());
    assert.equal(await sha(saved), info.sha256, file);
  }
  const newCatalog = await (await get(origin + '/continuity/index.json')).json();
  const newRoot = await (await get(origin + '/continuity/publication/root.json')).json();
  assert.equal(newCatalog.source.head, headTwo);
  assert.equal(newRoot.head, headTwo);
  assert.equal(newRoot.seq, 2);
  const newRead = await (await get(syntheticRead)).json();
  const retainedOnly = newRead.entries.find(entry => entry.sha256 === newRecords[0].sha256);
  assert.deepEqual(retainedOnly.reference_links, [null]);
  assert.equal((await (await get(origin + '/continuity/full/' + chosen + '.json')).json()).h, h);

  const initial = path.join(root, 'initial');
  await activate(unseededTarget, headTwo, initial, true);
  assert.equal(await realpath(initial), unseededTarget);
  await generate(source, other, { expectedHead: pinned.head });
  const moved = await get(origin + '/moved/export/');
  const movedDiscovery = await (await get(new URL('discover.json', moved.url))).json();
  assert.deepEqual(movedDiscovery, discover);
  await publish(source, pinned.head, continuityView);
  assert.equal(await (await get(nextURL)).text(), nextBytes, 'rollback must preserve already-issued continuations');
  const real = await walk(localRead(path.join(out, 'publication')));
  assert.equal(real.records.length, 15);
  assert.ok(real.files.includes(recordPath(entry.sha256)));
  console.log(JSON.stringify({ records: real.records.length, fixture: out, direct_h: page.h,
    direct_t: entry.t, sparse_h: exact.h, sparse_t: message.t, navigation_documents: 3,
    head: pinned.head, verification: result.verified, rollback_continuation: 'PASS',
    staged_cutover: { first_publication: 'PASS', unseeded_rejected: 'PASS', altered_rejected: 'PASS',
      missing_index_rejected: 'PASS', byte_identical_http_objects: activated.verified.retained_immutable_files_checked,
      new_head: newRoot.head } }));
} finally {
  python.kill();
  await stopped;
}
