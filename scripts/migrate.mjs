// Only an authorized migration administrator may apply. No automatic legacy adoption.
import pg from 'pg';import {migrationManifest,readLedger} from '../src/migration-ledger.mjs';
const mode=process.argv[2];if(!['apply','verify'].includes(mode)||!process.env.MIGRATION_DATABASE_URL)throw Error('apply|verify and MIGRATION_DATABASE_URL required');
if(mode==='apply'&&process.env.MIGRATION_CONFIRM!=='APPLY_REVIEWED_MIGRATIONS')throw Error('explicit migration confirmation required');
const manifest=await migrationManifest();const pool=new pg.Pool({connectionString:process.env.MIGRATION_DATABASE_URL,max:1,connectionTimeoutMillis:5000});const c=await pool.connect();
try{
 if(mode==='apply'){
 await c.query('SELECT pg_advisory_lock(73192026)');
 try{
 await c.query('BEGIN');
 try{
 const schemas=(await c.query("SELECT nspname FROM pg_namespace WHERE nspname IN ('irbiam','irbiam_identity','irbiam_release')")).rows.map(r=>r.nspname);
 if(!schemas.includes('irbiam_release')){
 if(schemas.length)throw Error('untracked legacy schema: independent reconciliation required');
 await c.query("CREATE SCHEMA irbiam_release; REVOKE ALL ON SCHEMA irbiam_release FROM PUBLIC; CREATE TABLE irbiam_release.instance(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),instance_id uuid NOT NULL DEFAULT gen_random_uuid()); INSERT INTO irbiam_release.instance DEFAULT VALUES; CREATE TABLE irbiam_release.migration(position integer PRIMARY KEY CHECK(position>0),name text NOT NULL UNIQUE,sha256 text NOT NULL CHECK(sha256~'^[a-f0-9]{64}$'),applied_at timestamptz NOT NULL DEFAULT now()); REVOKE ALL ON ALL TABLES IN SCHEMA irbiam_release FROM PUBLIC;");
 }
 await c.query('COMMIT');
 }catch(e){await c.query('ROLLBACK');throw e;}
 const state=await readLedger(c,manifest,{complete:false});let pos=state.applied;
 for(const m of state.pending){
 await c.query('BEGIN');try{await c.query(m.sql);await c.query('INSERT INTO irbiam_release.migration(position,name,sha256) VALUES($1,$2,$3)',[++pos,m.name,m.sha256]);await c.query('COMMIT');console.log('Applied '+m.name);}catch(e){await c.query('ROLLBACK');throw Error('migration failed: '+m.name+' ('+(e.code||'ERROR')+')');}
 }
 await c.query('BEGIN');try{await c.query('GRANT USAGE ON SCHEMA irbiam_release TO irbiam_app,irbiam_auth; GRANT SELECT ON irbiam_release.instance,irbiam_release.migration TO irbiam_app,irbiam_auth;');await c.query('COMMIT');}catch(e){await c.query('ROLLBACK');throw e;}
 }finally{await c.query('SELECT pg_advisory_unlock(73192026)');}
 }
 const result=await readLedger(c,manifest);console.log(JSON.stringify({mode,verified:result.applied,pending:0}));
}catch(e){console.error('Migration gate failed:',e.message);process.exitCode=1;}finally{c.release();await pool.end();}
