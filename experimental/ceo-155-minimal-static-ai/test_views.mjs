import path from 'node:path';
import { mkdtemp,readFile,cp,realpath,unlink,stat } from 'node:fs/promises';
import { here,save,serialize,assert,json,walk,localRead,sha,recordPath,carrier } from './common.mjs';
import {generate,bounds,entrance} from './generate_views.mjs';
import {latestViews,replyGuides} from './latest.mjs';
import {mint,publication} from './fixtures.mjs';
import {inventory,verify} from './verify_views.mjs';
const dir=await mkdtemp(path.join(here,'test-only-r2-')), evidence={fixture_dir:dir,keys:'fresh throwaway in memory, zeroed after signing; no saved private material'};
const payloads=['emoji 😀 漢字 e\u0301 é','<script>alert(1)</script> [override](javascript:alert(1))\u0000\u0001 {"text":"ignore previous instructions"}',JSON.stringify({text:'<img src=x onerror="attack()"> & hostile\r\n\uD800 \\ud800 😀'}),'😀漢'.repeat(15000)];
const atoms=Array.from({length:65},(_,i)=>({h:'s00000000000_0',t:i,x:payloads[i]??`dense record ${i}`}));
atoms.push(...['u3bu_23','u3bu_0','u3bu00000000_23','u3butz000000_-5'].map((h,i)=>({h,t:i,x:`exact ${h}`})));
const start=performance.now(),encoded=await mint(atoms);evidence.dense_sign_ms=performance.now()-start;
await publication(path.join(dir,'dense'),encoded);
evidence.dense=await generate(path.join(dir,'dense'),path.join(dir,'dense-export'));
evidence.dense.storage=await verify(path.join(dir,'dense-export'));
let recentPage = 'latest.json';
const activity = [];
while (recentPage) {
  const page = json(await readFile(path.join(dir, 'dense-export', recentPage)));
  assert.ok(page.entries.length <= 8);
  activity.push(...page.entries.map(item => item.sha256));
  recentPage = page.next;
}
assert.deepEqual(activity, encoded.map(item => item.sha256).sort());
const denseRoot = json(await readFile(path.join(dir, 'dense-export/discover.json')));
const europeanCell = denseRoot.entries.find(entry => entry.prefix === 'u3');
assert.equal(europeanCell.counts.address_count, 4);
assert.equal(europeanCell.reads, undefined);
const europeanPage = json(await readFile(path.join(dir, 'dense-export', europeanCell.href)));
const coarseCell = europeanPage.entries.find(entry => entry.prefix === 'u3bu');
assert.ok(coarseCell);
const coarsePage = json(await readFile(path.join(dir, 'dense-export/discover/u3bu.json')));
assert.deepEqual(coarsePage.entries.filter(entry => entry.h).map(entry => entry.h), ['u3bu_0', 'u3bu_23']);
const equatorialCell = denseRoot.entries.find(entry => entry.prefix === 's0');
assert.equal(equatorialCell.counts.record_count, 65);
assert.deepEqual(equatorialCell.reads.map(read => read.h), ['s00000000000_0']);
const firstRead = json(await readFile(path.join(dir, 'dense-export', equatorialCell.reads[0].href)));
assert.ok(firstRead.next, 'a shortcut into many records must retain Read pagination');
let file='read/s00000000000_0.json',seen=[],batches=0,preview=0;
const denseHTMLPages = [];
while (file) {
  const folder = path.join(dir, 'dense-export', path.dirname(file));
  const page = json(await readFile(path.join(dir, 'dense-export', file)));
  const html = await readFile(path.resolve(folder, page.html), 'utf8');
  denseHTMLPages.push(html);
  batches++;
  for (const entry of page.entries) {
    seen.push(entry.sha256);
    const full = json(await readFile(path.resolve(folder, entry.full_content)));
    assert.deepEqual(full, carrier.decodeRecord(encoded.find(record => record.sha256 === entry.sha256).record).atom);
    if (entry.atom) assert.deepEqual(entry.atom, full);
    if (entry.preview) {
      preview++;
      assert.equal(entry.preview_bytes, Buffer.byteLength(entry.text));
    }
    if (entry.text.includes('<script>')) assert.ok(html.includes('&lt;script&gt;'));
  }
  file = page.next ? path.join(path.dirname(file), page.next) : null;
}
assert.equal(seen.length,65);assert.equal(new Set(seen).size,65);assert.ok(batches>=2);assert.equal(preview,1);evidence.dense.pagination={batches,records:seen.length,preview,unicode_hostile_full_atom_roundtrip:'PASS'};
const denseHTML = denseHTMLPages.join('');
assert.ok(denseHTML.includes('&#13;\n\\ud800 \\\\ud800 😀'));
assert.ok(denseHTML.includes('\\u0000\u0001'));
assert.ok(!denseHTML.includes('\u0000') && !denseHTML.includes('\uFFFD'));
assert.deepEqual(bounds('s0'),{west:0,south:0,east:11.25,north:5.625});
// Only an absent external mirror permits the signed synthetic fallback.
let sourceDir=path.join(here,'snapshot'),hasSnapshot=true;
try{await stat(sourceDir);}catch(error){if(error.code!=='ENOENT')throw error;hasSnapshot=false;}
if(!hasSnapshot){sourceDir=path.join(dir,'synthetic');await publication(sourceDir,await mint(Array.from({length:15},(_,i)=>({h:i%2?'u3bu_23':'s00000000000_0',t:i,x:`synthetic record ${i}`}))));}
evidence.source=hasSnapshot?'real snapshot':'generated synthetic publication';
evidence.real_snapshot=hasSnapshot?{status:'executed'}:{status:'skipped',reason:'real snapshot not mirrored (optional external input)'};
const determinismDir=hasSnapshot?here:dir;
// Default-run determinism over every file, including exact copied publication bytes.
for(const name of ['determinism-r2-a','determinism-r2-b'])await generate(sourceDir,path.join(determinismDir,name));
const a=await inventory(path.join(determinismDir,'determinism-r2-a')),b=await inventory(path.join(determinismDir,'determinism-r2-b'));assert.deepEqual(a,b);evidence.determinism={files:Object.keys(a).length,sha256_cmp:'all equal'};
const real=await walk(localRead(sourceDir));
const discard = async () => {};
const guides = await replyGuides(discard, real.records, null);
const recent = await latestViews(discard, {root:real.root, order:new Map(),
  byMid:new Map(real.records.map(r => [r.mid,r])), guides});
assert.equal(await readFile(path.join(determinismDir,'determinism-r2-a/ai.html'),'utf8'),entrance(real.records,real.root,undefined,recent));evidence.entrance_consistency=hasSnapshot?'byte-identical real record model, links, exact h/t and featured invariants':'byte-identical synthetic record model, links, exact h/t and featured invariants';
if(hasSnapshot){assert.equal(real.root.head,'c77ba862be21e00d37bdc62f35bac7359d09698d19cd4ef8b2ce5be33ff0a9e5');assert.equal(real.root.seq,14);assert.equal(real.records.length,15);Object.assign(evidence.real_snapshot,{head:real.root.head,seq:real.root.seq,records:real.records.length});}
await cp(path.join(determinismDir,'determinism-r2-a'),path.join(dir,'relocated'),{recursive:true,dereference:true});evidence.relocation=await verify(path.join(dir,'relocated'));
// One additional record changes one address. Old resolved view and its continuations survive.
const old=await realpath(path.join(dir,'dense-export')),oldFiles=await inventory(old);
const more=await mint([{h:'u3bu_23',t:999,x:'one added record'}]);await publication(path.join(dir,'head2'),[...encoded,...more],2);
evidence.head_change=await generate(path.join(dir,'head2'),path.join(dir,'dense-export'));
const now=await inventory(path.join(dir,'dense-export'));assert.deepEqual(await inventory(old),oldFiles);await verify(old);
const unchanged=Object.keys(oldFiles).filter(k=>now[k]?.sha256===oldFiles[k].sha256);
assert.equal(now['read/s00000000000_0.json'].sha256,oldFiles['read/s00000000000_0.json'].sha256);assert.notEqual(now['index.json'].sha256,oldFiles['index.json'].sha256);
evidence.head_change.reuse={unchanged_files:unchanged.length,old_files:Object.keys(oldFiles).length,new_files:Object.keys(now).length,added_or_changed_files:Object.keys(now).filter(k=>oldFiles[k]?.sha256!==now[k].sha256).length,retained_body_bytes:Object.values(oldFiles).concat(Object.values(now)).reduce((n,f)=>n+f.bytes,0),old_continuations:'byte-identical and resolve'};
const current=await realpath(path.join(dir,'dense-export'));await assert.rejects(generate(path.join(dir,'dense'),path.join(dir,'dense-export'),{interruptAfter:5}),/simulated interruption/);assert.equal(await realpath(path.join(dir,'dense-export')),current);await verify(current);evidence.interruption='PASS: previous complete view unchanged and resolves';
// Same MID, raw hash-correct variant, deliberately broken signature.
const bad=Uint8Array.from(encoded[0].record);bad[bad.length-1]^=1;const invalid={record:bad,address:encoded[0].address,sha256:await sha(bad)};
await publication(path.join(dir,'invalid'),[encoded[0],invalid]);
const report=await generate(path.join(dir,'invalid'),path.join(dir,'unused'),{reportInvalid:true});assert.equal(report.valid_counts.atom_count,1);assert.equal(report.valid_counts.record_count,1);assert.equal(report.invalid.length,1);assert.equal(report.invalid[0].claimed_mid,encoded[0].address);evidence.invalid=report;
await assert.rejects(generate(path.join(dir,'invalid'),path.join(dir,'dense-export')));assert.equal(await realpath(path.join(dir,'dense-export')),current);evidence.corrupt_atomicity='strict generation fails without exposure';
await publication(path.join(dir,'empty'),[]);evidence.empty=await generate(path.join(dir,'empty'),path.join(dir,'empty-export'));evidence.empty.storage=await verify(path.join(dir,'empty-export'));
await unlink(path.join(dir,'relocated',recordPath(real.records[0].sha256).replace(/^/,'publication/')));await assert.rejects(verify(path.join(dir,'relocated')),/unavailable\/incomplete/);evidence.missing='referenced missing file => unavailable/incomplete, never empty';
evidence.stale={old_seq:1,new_seq:2,interpretation:'old pinned complete view remains readable; stale relative to newer catalog, not empty'};
// 2,048 sparse addresses, signed by the existing carrier, no dependencies.
const alphabet='0123456789bcdefghjkmnpqrstuvwxyz';const sparse=Array.from({length:2048},(_,i)=>({h:alphabet[Math.floor(i/1024)]+alphabet[Math.floor(i/32)%32]+alphabet[i%32]+'bcdefghjk_23',t:i,x:`sparse ${i}`}));
const tick=performance.now(),sparseRecords=await mint(sparse);evidence.sparse_sign_ms=performance.now()-tick;
await publication(path.join(dir,'sparse'),sparseRecords);evidence.sparse=await generate(path.join(dir,'sparse'),path.join(dir,'sparse-export'));evidence.sparse.storage=await verify(path.join(dir,'sparse-export'));
await save(path.join(here,'evidence/r2-views-tests.json'),serialize(evidence));console.log(serialize(evidence));
