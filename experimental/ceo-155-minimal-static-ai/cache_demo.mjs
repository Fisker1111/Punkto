// Cache-aware simulated GETs over local files; no claim about live HTTP performance.
import path from 'node:path';
import {readFile} from 'node:fs/promises';
import {here,serialize,save,assert,json} from './common.mjs';
import {inventory} from './verify_views.mjs';
const directory=path.resolve(process.argv[2]||path.join(here,'export'));
const files=await inventory(directory),reports=[];
export const immutable=name=>/^(pages\/[a-f0-9]{64}\.json|html\/[a-f0-9]{64}\.html|full\/[a-f0-9]{64}\.json|publication\/(manifests|h|records|segments)\/)/.test(name);
for(const mode of ['observed-baseline','proposed']){
  const cache=new Set(),walks=[];
  for(let n=0;n<2;n++){
    const log=[];
    async function get(file){const cc=mode==='proposed'?(immutable(file)?'public, max-age=31536000, immutable':'no-cache'):file.startsWith('publication/records/')?'public, max-age=3600':'no-cache, no-store, must-revalidate';
      if(!cache.has(file)){log.push({method:'GET',file,bytes:files[file].bytes,cache_control:cc});if(/max-age/.test(cc))cache.add(file);}return readFile(path.join(directory,file));}
    await get('ai.html');const catalog=json(await get('index.json'));let filename=catalog.links.immutable_discover;
    for(;;){const p=json(await get(filename));if(p.kind==='Read'){for(const entry of p.entries){await get(path.normalize(path.join(path.dirname(filename),entry.full_content)));await get(path.normalize(path.join(path.dirname(filename),entry.original_R)));}break;}filename=path.normalize(path.join(path.dirname(filename),p.entries[0].href));}
    walks.push({requests:log.length,bytes:log.reduce((n,r)=>n+r.bytes,0),log});
  }
  if(mode==='proposed')assert.equal(walks[1].requests,2,'mutable entrance and catalog revalidate');reports.push({mode,walks});
}
const result={simulated:true,network_requests:0,description:'file-backed cache-aware GET simulation; current headers from preserved mirror; new derived pages conservatively no-cache in baseline',reports};
await save(path.join(here,'evidence/r2-cache.json'),serialize(result));console.log(serialize(result));
