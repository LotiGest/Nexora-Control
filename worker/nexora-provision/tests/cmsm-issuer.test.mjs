import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {issueCmsmInitialAdministrator} from '../cmsm-issuer/issue.js';
const now=Date.parse('2026-12-09T15:00:00Z'),owner='cmsm-clinica',username='admincentromedico';
const input={environment:'production',installationId:owner,contractId:'SIAC__clinic-fixture',username,operatorUid:'fixture-operator',license:{version:1,laboratory:'basic',expiresOn:'2027-01-07'}};
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec(`CREATE TABLE part2_users(id TEXT PRIMARY KEY);
 CREATE TABLE patient_directory(id TEXT PRIMARY KEY);
 CREATE TABLE siac_admin_activation(owner TEXT PRIMARY KEY CHECK(owner='cmsm-clinica'), username TEXT NOT NULL CHECK(username='admincentromedico'), digest TEXT NOT NULL, issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, consumed_at INTEGER, claim TEXT);
 CREATE TABLE siac_clinic_module_licenses(owner TEXT PRIMARY KEY,data TEXT NOT NULL,updated_at TEXT NOT NULL,updated_by TEXT NOT NULL);
 CREATE TABLE siac_clinic_module_license_events(id TEXT PRIMARY KEY,owner TEXT,at TEXT,changed_by TEXT,previous_data TEXT,next_data TEXT);`);
 sql.prepare('INSERT INTO siac_clinic_module_licenses VALUES(?,?,?,?)').run(owner,JSON.stringify({version:1,laboratory:'basic',expiresOn:null}),'fixture','fixture');
 const db={prepare(text){return {bind(...params){const statement=sql.prepare(text);return {first:async()=>statement.get(...params)??null,execute:()=>({meta:{changes:Number(statement.run(...params).changes)}})};}};},async batch(statements){sql.exec('BEGIN');try{const result=statements.map(s=>s.execute());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 return {sql,env:{DB:db,SIAC_INSTALLATION_ID:owner,NEXORA_ENVIRONMENT:'production',NEXORA_CMSM_ISSUER:'enabled'}};
}
test('private issuer stores only compatible one-use digest, applies dated Basic license and records one event',async()=>{
 const {sql,env}=fixture();try{
 const r=await issueCmsmInitialAdministrator(env,input,now);
 const a=sql.prepare('SELECT * FROM siac_admin_activation').get();
 assert.match(r.token,/^[0-9a-f]{64}$/);assert.equal(a.digest,createHash('sha256').update('siac-admin-activation:'+owner+':'+r.token).digest('hex'));assert.notEqual(a.digest,r.token);assert.equal(r.expires,now+3600000);
 assert.deepEqual(JSON.parse(sql.prepare('SELECT data FROM siac_clinic_module_licenses').get().data),input.license);
 assert.equal(sql.prepare('SELECT count(*) n FROM siac_clinic_module_license_events').get().n,1);
 await assert.rejects(issueCmsmInitialAdministrator(env,input,now+1));
 const renewed=await issueCmsmInitialAdministrator(env,input,now+3600001);assert.notEqual(renewed.token,r.token);
 assert.equal(sql.prepare('SELECT count(*) n FROM siac_clinic_module_license_events').get().n,1);
 sql.prepare('UPDATE siac_admin_activation SET consumed_at=?,claim=?').run(now+3600002,'fixture');
 await assert.rejects(issueCmsmInitialAdministrator(env,input,now+7200002));
 }finally{sql.close();}
});
test('fails closed for wrong installation, QA, existing users, patients, other license and unsupported modules',async()=>{
 const {sql,env}=fixture();try{
 for(const patch of [{installationId:'other'},{environment:'qa'},{username:'different-admin'},{license:{...input.license,laboratory:'full'}},{license:{...input.license,expiresOn:'2026-12-08'}}])await assert.rejects(issueCmsmInitialAdministrator(env,{...input,...patch},now));
 await assert.rejects(issueCmsmInitialAdministrator({...env,NEXORA_ENVIRONMENT:'qa'},input,now));
 sql.exec("INSERT INTO part2_users VALUES('fixture-user')");await assert.rejects(issueCmsmInitialAdministrator(env,input,now));sql.exec('DELETE FROM part2_users');
 sql.exec("INSERT INTO patient_directory VALUES('fixture-patient')");await assert.rejects(issueCmsmInitialAdministrator(env,input,now));sql.exec('DELETE FROM patient_directory');
 sql.prepare('INSERT INTO siac_clinic_module_licenses VALUES(?,?,?,?)').run('other','{}','fixture','fixture');await assert.rejects(issueCmsmInitialAdministrator(env,input,now));
 assert.equal(sql.prepare('SELECT count(*) n FROM siac_admin_activation').get().n,0);
 assert.equal(sql.prepare('SELECT count(*) n FROM siac_clinic_module_license_events').get().n,0);
 }finally{sql.close();}
});
