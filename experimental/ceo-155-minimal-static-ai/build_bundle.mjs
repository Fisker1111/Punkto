// Copy the complete export, dereferencing its atomic generation pointer. No network.
import {cp,access} from 'node:fs/promises';
import path from 'node:path';
import {args,here,assert} from './common.mjs';
import {verify} from './verify_views.mjs';
const a=args(['out','source']),out=path.resolve(a.out||path.join(here,'test-only-bundle-r2'));
try{await access(out);throw new Error('bundle destination already exists');}catch(e){if(e.code!=='ENOENT')throw e;}
await cp(a.source||path.join(here,'export'),out,{recursive:true,dereference:true});
console.log(JSON.stringify({out,...await verify(out),note:'file-level relocation; no physical USB/CD-ROM claim'}));
