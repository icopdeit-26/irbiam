// Run with a separately authorized provisioning DB account. Never commit credentials.
import pg from 'pg';import {hashPassword,permissions} from '../src/identity.mjs';
const {BOOTSTRAP_DATABASE_URL,BOOTSTRAP_ENTITY_ID,BOOTSTRAP_USERNAME,BOOTSTRAP_PASSWORD,BOOTSTRAP_ROLE}=process.env;
if(!BOOTSTRAP_DATABASE_URL||!BOOTSTRAP_ENTITY_ID||!BOOTSTRAP_USERNAME||!Object.hasOwn(permissions,BOOTSTRAP_ROLE||''))throw new Error('missing provisioning configuration');
const pool=new pg.Pool({connectionString:BOOTSTRAP_DATABASE_URL});
try{const hash=await hashPassword(BOOTSTRAP_PASSWORD);await pool.query('INSERT INTO irbiam_identity.account(entity_id,username,password_hash,role) VALUES($1,$2,$3,$4)',[BOOTSTRAP_ENTITY_ID,BOOTSTRAP_USERNAME.toLowerCase(),hash,BOOTSTRAP_ROLE]);console.log('Account provisioned');}finally{await pool.end();}
