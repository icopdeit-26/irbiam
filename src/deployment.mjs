import {parseMfaKey} from './mfa.mjs';
export function deploymentConfig(env){
 const origin=env.APP_ORIGIN;let parsed;
 try{parsed=new URL(origin);}catch{throw Error('APP_ORIGIN must be an HTTPS origin');}
 if(parsed.protocol!=='https:'||parsed.origin!==origin||parsed.username||parsed.password)throw Error('APP_ORIGIN must be an exact HTTPS origin');
 const port=Number(env.PORT||3000);if(!Number.isInteger(port)||port<1||port>65535)throw Error('invalid PORT');
 const host=env.BIND_HOST||'127.0.0.1';if(!['127.0.0.1','0.0.0.0'].includes(host))throw Error('invalid BIND_HOST');
 if(host==='0.0.0.0'&&env.TRUSTED_TLS_PROXY!=='CONFIRMED')throw Error('external bind requires explicitly confirmed TLS reverse proxy');
 for(const key of ['DATABASE_URL','AUTH_DATABASE_URL']){let db;try{db=new URL(env[key]);}catch{throw Error(key+' required');}if(!['postgres:','postgresql:'].includes(db.protocol)||!db.username||!db.hostname||!db.pathname.slice(1))throw Error(key+' invalid');}
 if(env.DATABASE_URL===env.AUTH_DATABASE_URL)throw Error('separate database identities required');
 const business=new URL(env.DATABASE_URL),auth=new URL(env.AUTH_DATABASE_URL);if(business.username===auth.username)throw Error('separate database usernames required');
 parseMfaKey(env.MFA_KEY_HEX);
 return {origin,port,host};
}
export async function checkDatabaseReadiness(pool,authPool){
 const [b,a]=await Promise.all([pool.query("SELECT to_regclass('irbiam.plan_change') IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='irbiam' AND table_name='plan_change' AND column_name='approval_route') AS ready"),authPool.query("SELECT to_regclass('irbiam_identity.session_audit') IS NOT NULL AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='irbiam_identity' AND table_name='session' AND column_name='id') AS ready")]);
 return b.rows[0]?.ready===true&&a.rows[0]?.ready===true;
}
