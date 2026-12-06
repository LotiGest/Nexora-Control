import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createLocalIssuer} from './issuer.mjs';

const schema=readFileSync(new URL('../../../worker/nexora-provision/siac-qa/deployment.sql',import.meta.url),'utf8');
const release='a'.repeat(40);
const target=owner=>({audience:'urn:nexora:qa:incident-intake',capability:'incident:create',clinic:'SIAC__'+owner,release});
function installation(owner){
 const db=new DatabaseSync(':memory:');
 db.exec(schema);
 const marker='b'.repeat(32);
 db.prepare('INSERT INTO siac_qa_deployment VALUES(1,?,?,?,?,?,?,1,1,?)').run(owner,owner,owner,owner,'https://qa.invalid',release,marker);
 return {db,bucket:{head:key=>key==='nexora-qa/'+owner+'/'+marker}};
}
test('enrollment, scoped issuance, expiry, rotation and independent revocation',async t=>{
 let now=1_000_000;
 const issuer=createLocalIssuer(()=>now);
 const a='qa-clinica-alba',b='qa-clinica-brisa',first=installation(a),second=installation(b);
 t.after(()=>{issuer.close();first.db.close();second.db.close();});
 await assert.rejects(issuer.enroll(b,first.db,first.bucket),/denied/);
 await assert.rejects(issuer.enroll(a,first.db,second.bucket),/denied/);
 const alpha=await issuer.enroll(a,first.db,first.bucket),beta=await issuer.enroll(b,second.db,second.bucket);
 assert.deepEqual(Object.keys(alpha),['getIdToken']);
 assert.throws(()=>alpha.getIdToken({clinic:b,admin:true}),/denied/);
 const token=alpha.getIdToken(),other=beta.getIdToken();
 const expected={subject:'siac:'+a,clinic:'SIAC__'+a,release,capability:'incident:create'};
 assert.deepEqual(issuer.authorize(token,target(a)),expected);
 for(const extra of [{clinic:'SIAC__'+b},{audience:'firebase'},{release:'c'.repeat(40)},
  {capability:'incident:resolve'},{capability:'admin'},{capability:'record:read'},{admin:true}]){
  assert.throws(()=>issuer.authorize(token,{...target(a),...extra}),/denied/);
 }
 assert.throws(()=>issuer.authorize('a'.repeat(43),target(a)),/denied/);
 now+=59_999;
 assert.deepEqual(issuer.authorize(token,target(a)),expected);
 now++;
 assert.throws(()=>issuer.authorize(token,target(a)),/denied/);
 const before=alpha.getIdToken(),stillValid=beta.getIdToken(),replacement=issuer.rotate(a);
 assert.throws(()=>alpha.getIdToken(),/denied/);
 assert.throws(()=>issuer.authorize(before,target(a)),/denied/);
 const after=replacement.getIdToken();
 assert.deepEqual(issuer.authorize(after,target(a)),expected);
 issuer.suspend(a);
 assert.throws(()=>issuer.authorize(after,target(a)),/denied/);
 assert.throws(()=>replacement.getIdToken(),/denied/);
 assert.throws(()=>issuer.rotate(a),/denied/);
 assert.equal(issuer.authorize(stillValid,target(b)).subject,'siac:'+b);
 assert.equal(issuer.authorize(beta.getIdToken(),target(b)).clinic,'SIAC__'+b);
 assert.throws(()=>issuer.authorize(other,target(b)),/denied/);
});
