import {readdir,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const directory=new URL('../db/',import.meta.url);
export function unwrapMigration(sql){
 const match=sql.match(/^((?:\s|--[^\n]*(?:\n|$))*)BEGIN\s*;([\s\S]*)\bCOMMIT\s*;\s*$/i);
 if(!match||!match[2].trim()||/^\\/m.test(match[2]))throw Error('unsupported migration envelope');
 return match[1]+match[2];
}
export async function migrationManifest(){
 const names=(await readdir(directory)).filter(n=>/^\d{3}_[a-z0-9_]+\.sql$/.test(n)).sort();
 if(!names.length||names.some((n,i)=>Number(n.slice(0,3))!==i+1))throw Error('migration sequence is not contiguous');
 return Promise.all(names.map(async name=>{const bytes=await readFile(new URL(name,directory));return {name,sha256:createHash('sha256').update(bytes).digest('hex'),sql:unwrapMigration(bytes.toString('utf8'))};}));
}
export function verifyPrefix(manifest,rows,{complete=false}={}){
 if(rows.length>manifest.length||(complete&&rows.length!==manifest.length))throw Error('migration count mismatch');
 for(let i=0;i<rows.length;i++){if(rows[i].position!==i+1||rows[i].name!==manifest[i].name||rows[i].sha256!==manifest[i].sha256)throw Error('migration history mismatch at position '+(i+1));}
 return manifest.slice(rows.length);
}
export async function readLedger(client,manifest,{complete=true}={}){
 const instance=(await client.query('SELECT instance_id FROM irbiam_release.instance WHERE singleton')).rows;
 if(instance.length!==1||!instance[0].instance_id)throw Error('migration instance marker missing');
 const rows=(await client.query('SELECT position,name,sha256 FROM irbiam_release.migration ORDER BY position')).rows;
 const pending=verifyPrefix(manifest,rows,{complete});return {instanceId:instance[0].instance_id,applied:rows.length,pending};
}
export async function migrationReadiness(business,auth,manifest){
 const [b,a]=await Promise.all([readLedger(business,manifest),readLedger(auth,manifest)]);
 return b.instanceId===a.instanceId;
}
