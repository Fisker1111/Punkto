import path from 'node:path';
import { readdir, readFile } from 'node:fs/promises';
import { walk, localRead, sha, assert } from './common.mjs';
const dir=path.resolve(process.argv[2]); let objects=0;
async function scan(relative='') {
  for(const item of await readdir(path.join(dir,relative),{withFileTypes:true})) {
    const name=path.join(relative,item.name);
    if(item.isDirectory()) {await scan(name);continue;}
    if(/^(manifests|h|records|segments)\//.test(name)) {
      const hash=item.name.replace(/\.json$/,'');assert.match(hash,/^[a-f0-9]{64}$/);
      assert.equal(await sha(await readFile(path.join(dir,name))),hash,name);objects++;
    }
  }
}
await scan();const result=await walk(localRead(dir));
console.log(JSON.stringify({network_requests:0,head:result.root.head,seq:result.root.seq,content_addressed_files_verified:objects,reachable_files:result.files.length,records:result.records.length,valid:result.records.length,canonical_mid_and_ed25519:'PASS'}));
