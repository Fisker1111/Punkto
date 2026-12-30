// Focused checks independent of costly synthetic signing runs.
import path from 'node:path';
import {mkdtemp,readFile,stat} from 'node:fs/promises';
import {here,save,serialize,assert,json,walk,localRead} from './common.mjs';
import {generate,render} from './generate_views.mjs';
import {mint,publication} from './fixtures.mjs';
import {inventory,verify} from './verify_views.mjs';
const dir=await mkdtemp(path.join(here,'test-only-checks-'));
const reports={};
// Only an absent external mirror permits the signed synthetic fallback.
let sourceDir=path.join(here,'snapshot'),hasSnapshot=true;
try{await stat(sourceDir);}catch(error){if(error.code!=='ENOENT')throw error;hasSnapshot=false;}
if(!hasSnapshot){sourceDir=path.join(dir,'synthetic');await publication(sourceDir,await mint(Array.from({length:15},(_,i)=>({h:i%2?'u3bu_23':'s00000000000_0',t:i,x:`synthetic record ${i}`}))));}
reports.source=hasSnapshot?'real snapshot':'generated synthetic publication';
reports.real_snapshot=hasSnapshot?{status:'executed'}:{status:'skipped',reason:'real snapshot not mirrored (optional external input)'};

for(const name of ['a','b'])reports[name]=await generate(sourceDir,path.join(dir,name));
const a=await inventory(path.join(dir,'a')),b=await inventory(path.join(dir,'b'));assert.deepEqual(a,b);reports.determinism={files:Object.keys(a).length,sha256_cmp:'PASS every generated file'};
await generate(sourceDir,path.join(dir,'dated'),{generatedAt:'2026-12-16T00:00:00Z'});const dated=await inventory(path.join(dir,'dated'));const changed=Object.keys(a).filter(k=>a[k].sha256!==dated[k].sha256);assert.deepEqual(changed,['ai.html','index.html','index.json',...Object.keys(a).filter(k=>k.startsWith('latest'))]);reports.generated_at={changed};
let pairs=0;for(const name of Object.keys(a).filter(x=>x.startsWith('pages/')&&x.endsWith('.json'))){const model=json(await readFile(path.join(dir,'a',name)));const html=await readFile(path.resolve(dir,'a',path.dirname(name),model.html),'utf8');const {html:alternate,...content}=model;assert.equal(html,render(content));pairs++;}assert.equal(await readFile(path.join(dir,'a/discover.html'),'utf8'),render(json(await readFile(path.join(dir,'a/discover.json')))));reports.json_html_equivalence={immutable_pairs:pairs,collection_alias:true,exact_render_cmp:'PASS'};
const source=await walk(localRead(sourceDir));for(const r of source.records){const read=json(await readFile(path.join(dir,'a','read',r.atom.h+'.json')));const entry=read.entries.find(e=>e.sha256===r.sha256);assert.deepEqual(entry.atom,r.atom);assert.equal(entry.h,r.atom.h);assert.equal(entry.t,r.atom.t);}if(hasSnapshot){assert.equal(source.root.head,'c77ba862be21e00d37bdc62f35bac7359d09698d19cd4ef8b2ce5be33ff0a9e5');assert.equal(source.root.seq,14);assert.equal(source.records.length,15);Object.assign(reports.real_snapshot,{head:source.root.head,seq:source.root.seq,records:source.records.length});reports.real_fidelity='15 exact validated carrier atoms, h/t/x/refs/envelope equal';}
else{reports.real_fidelity='skipped: real snapshot not mirrored (optional external input)';reports.synthetic_fidelity=`${source.records.length} exact validated carrier atoms, h/t/x/refs/envelope equal`; }
// The generated entrance is the directory index and the explicit portable HTML entry.
assert.equal(a['ai.html'].sha256, a['index.html'].sha256);
const landing = await readFile(path.join(dir,'a/ai.html'),'utf8');
assert.ok(landing.includes('href="latest.html"') && landing.includes('href="discover.html"'));
assert.ok(landing.includes(source.root.head));
reports.relocation=await verify(path.join(dir,'a'));reports.entrance_bytes=a['ai.html'].bytes;
reports.max_json_bytes=Math.max(...Object.entries(a).filter(([k])=>k.startsWith('pages/')).map(([,v])=>v.bytes));reports.max_html_bytes=Math.max(...Object.entries(a).filter(([k])=>k.startsWith('html/')).map(([,v])=>v.bytes));
await save(path.join(here,'evidence/r2-extra-checks.json'),serialize(reports));console.log(serialize(reports));
