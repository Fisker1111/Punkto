import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { lstat,readFile,readdir,stat } from 'node:fs/promises';
import { assert,sha,json } from './common.mjs';
export const retainedTrees = ['pages', 'html', 'full', 'publication', 'clients', 'replies'];
export const urlKeys = new Set(['href','html','latest','latest_html','reply','reply_json','client','thread','parent_html','next','next_html','full_content','original_R','catalog','broader','broader_html','entrance','discover','immutable_discover']);

export async function inventory(dir, { retainedOnly = false } = {}) {
  const result = Object.create(null);
  async function scan(relative = '') {
    for (const name of (await readdir(path.join(dir, relative))).sort()) {
      const file = path.join(relative, name);
      if (retainedOnly && ((!relative && !retainedTrees.includes(name)) || file === path.join('publication', 'root.json'))) continue;
      const info = await lstat(path.join(dir, file));
      if (info.isDirectory()) {
        await scan(file);
      } else {
        assert.ok(info.isFile(), `view contains a non-regular file: ${file}`);
        const raw = await readFile(path.join(dir, file));
        result[file] = { sha256: await sha(raw), bytes: raw.length, allocated: info.blocks * 512 };
      }
    }
  }
  await scan();
  return result;
}

export async function verify(dir, { retainFrom } = {}) {
  const files=await inventory(dir);let hrefs=0,localHtml=0;
  // StaticWeb only mounts a generation when both directory indexes exist.
  for (const index of ['index.html', 'index.json']) {
    assert.ok(files[index], `candidate missing required serving index: ${index}`);
  }
  let retainedChecked = 0;
  if (retainFrom) {
    const previous = await inventory(retainFrom, { retainedOnly: true });
    const objects = Object.entries(previous);
    assert.ok(objects.length, 'current view has no retained immutable objects');
    for (const [file, info] of objects) {
      assert.ok(files[file], `candidate drops retained immutable object: ${file}`);
      assert.equal(files[file].sha256, info.sha256, `candidate alters retained immutable object: ${file}`);
      retainedChecked++;
    }
  }
  async function check(relative,href){if(/^(https?:|#)/.test(href))return;assert.ok(!href.startsWith('/'),'document relative only');
    for(const base of ['https://first.invalid/ai/','https://second.invalid/moved/export/','file:///removable-copy/']){const target=new URL(href,new URL(relative,base));assert.ok(target.href.startsWith(base),`${relative}: escapes export ${href}`);const name=decodeURIComponent(target.href.slice(base.length).split('#')[0]);assert.ok(files[name],`${relative}: unavailable/incomplete ${href}`);if(base.startsWith('file:')&&name.endsWith('.html'))localHtml++;}hrefs++;
  }
  for(const [name,info] of Object.entries(files)){
    if(name.startsWith('publication/')||name.startsWith('full/'))continue;
    if(name.startsWith('replies/'))assert.equal(name,"replies/"+info.sha256+".json");
    if(name.startsWith('clients/'))assert.equal(name,"clients/"+info.sha256+".mjs");
    if(name.endsWith('.html')) {
      const raw=await readFile(path.join(dir,name),'utf8');
      assert.ok(!/<script\b|<img\b|<iframe\b|<[^>]*\son\w+=/i.test(raw));
      for (const [, href] of raw.matchAll(/href="([^"]*)"/g)) {
        if (/^#record-\d+$/.test(href)) {
          assert.equal(raw.split(`id="${href.slice(1)}"`).length, 2, `${name}: missing or duplicate ${href}`);
        } else {
          await check(name,href.replaceAll('&amp;','&'));
        }
      }
      if(name.startsWith('html/'))assert.equal(name,`html/${info.sha256}.html`);
    }
    if(name.endsWith('.json')){const model=json(await readFile(path.join(dir,name)));if(name.startsWith('pages/'))assert.equal(name,`pages/${info.sha256}.json`);if(model.entries){assert.ok(info.bytes<=32768);assert.ok(model.entries.length<=50);assert.equal(model.complete,model.next===null);assert.ok(!('head'in model));}
      async function visit(v,k){if(typeof v==='string'&&urlKeys.has(k))await check(name,v);else if(v&&typeof v==='object'&&k!=='atom')for(const [a,b]of Object.entries(v))await visit(b,a);}await visit(model);
    }
  }
  const directories=new Set(['.']);for(const name of Object.keys(files)){let parent=path.dirname(name);while(parent!=='.'){directories.add(parent);parent=path.dirname(parent);}}
  let directoryBytes=0;for(const name of directories)directoryBytes+=(await stat(path.join(dir,name))).blocks*512;
  const fileBytes=Object.values(files).reduce((n,f)=>n+f.allocated,0);
  return {files:Object.keys(files).length,body_bytes:Object.values(files).reduce((n,f)=>n+f.bytes,0),file_allocated_bytes:fileBytes,directory_allocated_bytes:directoryBytes,allocated_bytes:fileBytes+directoryBytes,relative_links_checked:hrefs,local_file_html_links_checked:localHtml,retained_immutable_files_checked:retainedChecked,network_requests:0};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await verify(process.argv[2])));
