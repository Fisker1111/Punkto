import path from 'node:path';
import { carrier, save, serialize, sha, recordPath, shardPath } from './common.mjs';
export async function mint(atoms) {
  const key=globalThis.nacl.sign.keyPair();const result=[];
  for(const atom of atoms)result.push(await carrier.encodeRecord(atom,key.secretKey));
  key.secretKey.fill(0);return result;
}
export async function publication(dir,encoded,seq=1) {
  const tree={children:new Map(),records:[]};
  for(const r of encoded){await save(path.join(dir,recordPath(r.sha256)),r.record);const atom=carrier.decodeRecord(r.record).atom;
    const entry={h:atom.h,mid:r.address,sha256:r.sha256};let node=tree;
    const key=atom.h.split('_')[0].padEnd(10,'0').slice(0,10);
    for(let i=2;i<=10;i++){const p=key.slice(0,i);if(!node.children.has(p))node.children.set(p,{children:new Map(),records:[]});node=node.children.get(p);}node.records.push(entry);
  }
  async function write(prefix,node){const children={};for(const [p,n] of [...node.children].sort())children[p]=await write(p,n);const raw=serialize({v:'punkti/pub/0.6',prefix,children,records:node.records.sort((a,b)=>a.sha256.localeCompare(b.sha256)),packs:[]}),hash=await sha(Buffer.from(raw));await save(path.join(dir,shardPath(prefix,hash)),raw);return hash;}
  const index={};for(const [p,n] of [...tree.children].sort())index[p]=await write(p,n);
  const raw=serialize({v:'punkti/pub/0.6',seq,prev:null,record_count:encoded.length,pack_count:0,index}),head=await sha(Buffer.from(raw));
  await save(path.join(dir,`manifests/${head}.json`),raw);await save(path.join(dir,'root.json'),serialize({v:'punkti/pub/0.6',seq,head}));return head;
}
