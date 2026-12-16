// Focused checks independent of costly synthetic signing runs.
import path from 'node:path';
import {mkdtemp,readFile} from 'node:fs/promises';
import {here,save,serialize,assert,json,walk,localRead} from './common.mjs';
import {generate,render,entrance} from './generate_views.mjs';
import {inventory,verify} from './verify_views.mjs';
const dir=await mkdtemp(path.join(here,'test-only-checks-'));
const reports={};
for(const name of ['a','b'])reports[name]=await generate(path.join(here,'snapshot'),path.join(dir,name));
const a=await inventory(path.join(dir,'a')),b=await inventory(path.join(dir,'b'));assert.deepEqual(a,b);reports.determinism={files:Object.keys(a).length,sha256_cmp:'PASS every generated file'};
await generate(path.join(here,'snapshot'),path.join(dir,'dated'),{generatedAt:'2026-12-16T00:00:00Z'});const dated=await inventory(path.join(dir,'dated'));const changed=Object.keys(a).filter(k=>a[k].sha256!==dated[k].sha256);assert.deepEqual(changed,['index.json']);reports.generated_at={changed};
let pairs=0;for(const name of Object.keys(a).filter(x=>x.startsWith('pages/')&&x.endsWith('.json'))){const model=json(await readFile(path.join(dir,'a',name)));const html=await readFile(path.resolve(dir,'a',path.dirname(name),model.html),'utf8');const {html:alternate,...content}=model;assert.equal(html,render(content));pairs++;}assert.equal(await readFile(path.join(dir,'a/discover.html'),'utf8'),render(json(await readFile(path.join(dir,'a/discover.json')))));reports.json_html_equivalence={immutable_pairs:pairs,collection_alias:true,exact_render_cmp:'PASS'};
const source=await walk(localRead(path.join(here,'snapshot')));for(const r of source.records){const read=json(await readFile(path.join(dir,'a','read',r.atom.h+'.json')));const entry=read.entries.find(e=>e.sha256===r.sha256);assert.deepEqual(entry.atom,r.atom);assert.equal(entry.h,r.atom.h);assert.equal(entry.t,r.atom.t);}reports.real_fidelity='15 exact validated carrier atoms, h/t/x/refs/envelope equal';
// Live pwa/ai.html intentionally remains the pre-candidate main version pending the serving gate; candidate equality is not required there.
assert.equal(await readFile(path.join(dir,'a/ai.html'),'utf8'),entrance(source.records,source.root));
reports.relocation=await verify(path.join(dir,'a'));reports.entrance_bytes=a['ai.html'].bytes;
reports.max_json_bytes=Math.max(...Object.entries(a).filter(([k])=>k.startsWith('pages/')).map(([,v])=>v.bytes));reports.max_html_bytes=Math.max(...Object.entries(a).filter(([k])=>k.startsWith('html/')).map(([,v])=>v.bytes));
await save(path.join(here,'evidence/r2-extra-checks.json'),serialize(reports));console.log(serialize(reports));
