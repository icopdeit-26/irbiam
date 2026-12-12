import {readdir,readFile,lstat} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function list(root,prefix=''){
 const out=[];for(const e of await readdir(join(root,prefix),{withFileTypes:true})){
 const path=prefix?prefix+'/'+e.name:e.name;
 if(e.isDirectory())out.push(...await list(root,path));else if(e.isFile())out.push(path);else throw Error('unsupported bundle entry');
 }return out.sort();
}
export async function verifyBundle(root,manifest,expectedSha){
 if(!/^[0-9a-f]{40}$/.test(expectedSha)||manifest?.schema!==1||manifest.checkout_sha!==expectedSha||!Array.isArray(manifest.files)||!Array.isArray(manifest.migrations))throw Error('release manifest or expected SHA mismatch');
 const files=await list(root),expected=new Map();
 for(const entry of manifest.files){
 if(typeof entry.path!=='string'||!entry.path||entry.path.includes('\\')||entry.path.split('/').some(x=>!x||x==='.'||x==='..')||!/^[a-f0-9]{64}$/.test(entry.sha256)||expected.has(entry.path))throw Error('invalid manifest file entry');
 expected.set(entry.path,entry.sha256);
 }
 if(files.length!==expected.size||files.some(path=>!expected.has(path)))throw Error('bundle file inventory mismatch');
 for(const path of files){const target=join(root,path);if(!(await lstat(target)).isFile()||digest(await readFile(target))!==expected.get(path))throw Error('bundle checksum mismatch: '+path);}
 const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
 if(pkg.version!==manifest.version)throw Error('bundle version mismatch');
 const migrations=files.filter(x=>/^db\/\d{3}_[a-z0-9_]+\.sql$/.test(x));
 if(!migrations.length||migrations.length!==manifest.migrations.length||migrations.some((path,i)=>Number(path.slice(3,6))!==i+1||manifest.migrations[i]?.name!==path.slice(3)||manifest.migrations[i]?.sha256!==expected.get(path)))throw Error('migration inventory mismatch');
 return {version:pkg.version,checkout_sha:expectedSha,files:files.length,migrations:migrations.length};
}
