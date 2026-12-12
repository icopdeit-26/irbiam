// CI evidence manifest; not a signature or approval.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {migrationManifest} from '../src/migration-ledger.mjs';
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trim();
const sha=git('rev-parse','HEAD');if(!/^[a-f0-9]{40}$/.test(sha)||git('status','--porcelain','--untracked-files=no'))throw Error('clean tracked checkout required');
if(process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_SHA!==sha)throw Error('CI checkout mismatch');
const digest=b=>createHash('sha256').update(b).digest('hex');
const files=git('ls-files','-z').split('\0').filter(Boolean).sort();
const hashes=await Promise.all(files.map(async path=>({path,sha256:digest(await readFile(path))})));
const pkg=JSON.parse(await readFile('package.json','utf8'));
const migrations=(await migrationManifest()).map(({name,sha256})=>({name,sha256}));
const report={schema:1,version:pkg.version,checkout_sha:sha,ci_run_id:process.env.GITHUB_RUN_ID||null,ci_run_attempt:process.env.GITHUB_RUN_ATTEMPT||null,generated_at:new Date().toISOString(),node:process.version,migrations,files:hashes,scope:'CI checkout provenance only; no independent business approval, signature or production certification'};
await mkdir('release-evidence',{recursive:true});await writeFile('release-evidence/manifest.json',JSON.stringify(report,null,2)+'\n');console.log('RELEASE_MANIFEST '+JSON.stringify({version:report.version,checkout_sha:sha,migrations:migrations.length,files:hashes.length}));
