import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';
const types = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',mjs:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',webp:'image/webp'};
const assets = {};
for (const name of fs.readdirSync('public')) {
  if (!fs.statSync(path.join('public',name)).isFile()) continue;
  const type=types[name.split('.').pop()] || 'application/octet-stream', file=fs.readFileSync(path.join('public',name));
  // Text is stored as text: base64 compresses badly and would use up the size budget needed for photos.
  assets['/'+name] = /^text\/|svg/.test(type) ? {type,text:file.toString('utf8')} : {type,data:file.toString('base64')};
}
for (const name of fs.readdirSync('public/dishes')) {
  if (!name.endsWith('-s.webp')) continue;
  const id=name.replace('-s.webp','');
  // One image per dish: J1 (hero) at full size, the web-sized "-m" copy where the original is large enough, else the thumbnail.
  const source=id==='J1'?id+'.webp':fs.existsSync('public/dishes/'+id+'-m.webp')?id+'-m.webp':name;
  assets['/dishes/'+id+'.webp']={type:'image/webp',data:fs.readFileSync('public/dishes/'+source).toString('base64')};
  assets['/dishes/'+name]={alias:'/dishes/'+id+'.webp'};
}
fs.writeFileSync('worker/assets.js','export default '+JSON.stringify(assets));
fs.mkdirSync('dist/server',{recursive:true});
fs.mkdirSync('dist/.openai',{recursive:true});
await build({entryPoints:['worker/index.js'],outfile:'dist/server/index.js',bundle:true,format:'esm',platform:'browser',target:'es2022',charset:'utf8',minify:true,legalComments:'none'});
fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
const bytes=fs.readFileSync('dist/server/index.js');
console.log(`Built cloud app with ${Object.keys(assets).length} assets. Worker gzip ${(gzipSync(bytes).length/1024/1024).toFixed(2)} MB.`);
if(gzipSync(bytes).length>3*1024*1024) throw Error('Worker exceeds the free-plan compressed size budget');
