import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {here,save,serialize,walk,localRead,recordPath,shardPath,checkedRecord,carrier,textOf,json} from './common.mjs';
import {walkViews,totals} from './coldstart_walk.mjs';
import {verify} from './verify_views.mjs';
const results={simulated:true,transport:'file-backed simulated GET; zero network requests; elapsed times are local I/O + computation, NOT network or fresh-AI timings'};
const tests=json(await readFile(path.join(here,'evidence/r2-views-tests.json')));
for(const [name,directory]of [['real',path.join(here,'export')],['dense',path.join(tests.fixture_dir,'dense-export')],['sparse',path.join(tests.fixture_dir,'sparse-export')]]){
  const start=performance.now(),requests=[];
  async function get(relative){const raw=await readFile(path.join(directory,'publication',relative));requests.push({url:relative,bytes:raw.length,method:'GET'});return raw;}
  const root=json(await get('root.json')),manifest=json(await get(`manifests/${root.head}.json`));
  async function descend(prefix,hash){const shard=json(await get(shardPath(prefix,hash)));if(shard.records.length){const entry=shard.records[0],record=await checkedRecord(await get(recordPath(entry.sha256)),entry);return record;}const [p,h]=Object.entries(shard.children).sort()[0];return descend(p,h);}
  const [prefix,hash]=Object.entries(manifest.index).sort()[0],record=await descend(prefix,hash);
  const first={...totals(requests),elapsed_ms:performance.now()-start,content:{h:record.atom.h,t:record.atom.t,...textOf(record.atom)},log:requests,note:'structural path from publication root, excluding old entrance/nodes; one record independently verified client-side'};
  results[name]={before_first:first,after_featured:await walkViews(directory),after_discovery:await walkViews(directory,{beyondFeatured:true}),storage:await verify(directory)};
}
await save(path.join(here,'evidence/r2-measurements.json'),serialize(results));console.log(serialize(results));
