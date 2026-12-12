import {randomBytes,scrypt as rawScrypt,timingSafeEqual,createHash} from 'node:crypto';
import {promisify} from 'node:util';
const scrypt=promisify(rawScrypt);
export async function hashPassword(password){
 if(typeof password!=='string'||password.length<14||password.length>128)throw new Error('password length 14–128 required');
 const salt=randomBytes(16);const key=await scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return salt.toString('hex')+':'+key.toString('hex');
}
export async function verifyPassword(password,stored){
 if(typeof password!=='string'||password.length>128||typeof stored!=='string'||!/^[0-9a-f]{32}:[0-9a-f]{128}$/.test(stored))return false;
 const [salt,key]=stored.split(':');const actual=await scrypt(password,Buffer.from(salt,'hex'),64,{N:32768,r:8,p:1,maxmem:64*1024*1024});return timingSafeEqual(actual,Buffer.from(key,'hex'));
}
export const tokenHash=token=>createHash('sha256').update(token).digest('hex');
export const newToken=()=>randomBytes(32).toString('base64url');
export const permissions=Object.freeze({
 MASTER_ADMIN:['read','master:create'],RISK_REPORTER:['read','event:create','observation:create','impact:create','taxonomy:create','dossier:create','forward-risk:create','dossier:read'],RISK_VALIDATOR:['read','event:validate','observation:validate','impact:validate','taxonomy:approve','dossier:validate','forward-risk:approve','dossier:read','escalation:read','escalation:acknowledge'],ACCOUNTING:['read','gl:create','recovery:create'],ACCOUNTING_REVIEWER:['read','recovery:approve'],AUDITOR:['read','auditlog:read','methodology:create','assessment:create','execution:read','paper:create','paper:submit','finding:create','assurance:create','regulation:create','mandatory:create','resource:create','resource:read','quality:read','quality:submit','timesheet:read','timesheet:create','timesheet:submit','special:read','special:collect','monitoring:read','monitoring:run','regchange:read','regchange:create','assist:read','assist:create'],CAE:['read','executive:read','auditlog:read','methodology:approve','assessment:approve','plan:create','resource:read','resource:approve','budget:create','change:create','change:approve','signal:acknowledge','dossier:read','escalation:read','escalation:acknowledge','execution:read','engagement:create','paper:approve','finding:approve','engagement:report','finding:close','engagement:close','assurance:approve','readiness:read','readiness:accept','quality:read','quality:approve','timesheet:read','timesheet:approve','special:read','special:create','monitoring:read','monitoring:review','regchange:read','assist:read','assist:review'],BOARD_REVIEWER:['read','executive:read','plan:approve','resource:read','budget:approve','change:approve','special:read','special:authorize','escalation:read','escalation:acknowledge'],AUDIT_COMMITTEE:['change:read','change:endorse'],AUDITEE:['finding:own','finding:remediate'],COMPLIANCE_REVIEWER:['read','regulation:verify','mandatory:approve','regchange:read','regchange:approve','dossier:read','escalation:read','escalation:acknowledge'],QA_REVIEWER:['read','readiness:read','readiness:create','quality:read','quality:create','quality:submit'],VIEWER:['read']
});
for(const actions of Object.values(permissions))Object.freeze(actions);
export function allowed(role,action){return Object.hasOwn(permissions,role)&&permissions[role].includes(action);}
export function cookieToken(header=''){const match=header.match(/(?:^|;\s*)irbiam_session=([A-Za-z0-9_-]{43})(?:;|$)/);return match?.[1]??null;}
