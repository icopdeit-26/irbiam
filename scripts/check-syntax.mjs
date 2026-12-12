import {readdir} from 'node:fs/promises';import {join} from 'node:path';import {spawnSync} from 'node:child_process';
async function walk(dir){for(const e of await readdir(dir,{withFileTypes:true})){const path=join(dir,e.name);if(e.isDirectory())await walk(path);else if(e.isFile()&&/\.(mjs|js)$/.test(e.name)){const r=spawnSync(process.execPath,['--check',path],{stdio:'inherit'});if(r.status!==0||r.error)throw Error('syntax check failed: '+path);}}}
for(const dir of ['src','scripts','public','tests'])await walk(dir);console.log('All application and test JavaScript syntax checks passed');
