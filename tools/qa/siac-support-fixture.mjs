import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createMockUserToken} from '@firebase/util';
import product from '../../worker/siac-support/qa-entry.js';
import {reportFailure,reportIncident} from '../../worker/siac-support/reporter.js';

const require=createRequire(import.meta.url);
const {Miniflare}=createRequire(require.resolve('wrangler'))('miniflare');
const retryKey='00315b8e-0000-4000-8000-000000000001';
export async function exerciseInstallation(owner,otherIdentity){
 const mf=new Miniflare({cf:false,host:'127.0.0.1',modules:true,script:'export default {}',
  d1Databases:{DB:'db-'+owner},r2Buckets:{BUCKET:'files-'+owner}});
 try{
  const DB=await mf.getD1Database('DB'),BUCKET=await mf.getR2Bucket('BUCKET');
  const release='a'.repeat(40),marker=crypto.randomUUID().replaceAll('-','');
  const clinic='SIAC__'+owner,origin='https://'+owner+'.example.invalid';
  const identity={getIdToken:()=>createMockUserToken({sub:'siac:'+owner,siacInstallationId:owner,siacInstallationClinic:clinic,siacRelease:release},'demo-nexora-control')};
  const env={NEXORA_ENVIRONMENT:'qa',DB,BUCKET,SIAC_INSTALLATION_ID:owner,SUPPORT_IDENTITY:identity};
  await DB.prepare(readFileSync('worker/nexora-provision/siac-qa/deployment.sql','utf8')).run();
  await DB.prepare('INSERT INTO siac_qa_deployment VALUES(1,?,?,?,?,?,?,1,1,?)').bind(owner,owner,owner,owner,origin,release,marker).run();
  const report={category:'SYNC',retryKey};
  await assert.rejects(reportIncident(env,report),/unverified_installation/);
  await BUCKET.put('nexora-qa/'+owner+'/'+marker,'QA');
  for(const extra of [{clinic},{release},{description:'dato ficticio'}])await assert.rejects(reportIncident(env,{...report,...extra}),/invalid_report/);
  await assert.rejects(reportIncident(env,{...report,category:'OTRA'}),/invalid_report/);
  if(otherIdentity)await assert.rejects(reportIncident({...env,SUPPORT_IDENTITY:otherIdentity},report),/report_rejected/);
  await DB.prepare('UPDATE siac_qa_deployment SET release_sha=?').bind('c'.repeat(40)).run();
  await assert.rejects(reportIncident(env,report),/report_rejected/);
  await DB.prepare('UPDATE siac_qa_deployment SET release_sha=?').bind(release).run();
  const [one,two]=await Promise.all([reportIncident(env,report),reportIncident(env,report)]);
  assert.deepEqual(one,two);
  await assert.rejects(reportIncident(env,{...report,category:'PRINT'}),/retry_conflict/);
  const boundary=Date.UTC(2026,11,6,10,15);
  const burst=await Promise.all(Array.from({length:12},(_,i)=>reportFailure(env,'PRINT',boundary-12+i)));
  assert.equal(new Set(burst.map(item=>item.code)).size,1);
  const next=await reportFailure(env,'PRINT',boundary);
  assert.notEqual(next.code,burst[0].code);
  // A delayed retry of the last event in the old period still selects the old incident.
  assert.deepEqual(await reportFailure(env,'PRINT',boundary-1),burst[0]);
  const access=await reportFailure(env,'ACCESS',boundary);
  assert.notEqual(access.code,next.code);
  // Missing invitation schema deliberately makes the existing QA product return 503.
  const pending=[];
  const response=await product.fetch(new Request(origin+'/acceso-inicial',{method:'POST',headers:{origin},
   body:new URLSearchParams({token:'0'.repeat(64),password:'clave-ficticia-de-prueba'})}),env,{waitUntil:p=>pending.push(p)});
  assert.equal(response.status,503);
  assert.equal(pending.length,1);
  await Promise.all(pending);
  return {identity,release,code:one.code,printCodes:[burst[0].code,next.code],accessCode:access.code};
 }finally{await mf.dispose();}
}
