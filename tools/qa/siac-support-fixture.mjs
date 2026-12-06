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
  const {burst,next,access}=await measureFirestoreBurst(env,boundary);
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

// Count only loopback Firestore traffic. Holding the first response briefly makes
// the overlap reproducible without changing either the rules or the stored data.
async function measureFirestoreBurst(env,boundary){
 const original=globalThis.fetch;
 let writes=0,reads=0,loseReply=false;
 globalThis.fetch=async(url,options)=>{
  if(typeof url!=='string'||!url.startsWith('http://127.0.0.1:8080/v1/'))return original(url,options);
  if(options.method==='POST')writes++;else reads++;
  const response=await original(url,options);
  await new Promise(resolve=>setTimeout(resolve,150));
  if(loseReply&&response.ok){loseReply=false;throw Error('simulated_lost_reply');}
  return response;
 };
 try{
  const burst=await Promise.all(Array.from({length:12},(_,i)=>reportFailure(env,'PRINT',boundary-12+i)));
  assert.equal(new Set(burst.map(item=>item.code)).size,1);
  assert.deepEqual([writes,reads],[1,0]);

  // Independent module instances each have an empty in-flight index.
  writes=reads=0;
  const isolated=await Promise.all(Array.from({length:12},(_,i)=>import('../../worker/siac-support/reporter.js?instance='+i)));
  const distinct=await Promise.all(isolated.map(instance=>instance.reportFailure(env,'ACCESS',boundary)));
  assert.deepEqual([writes,reads],[12,11]);
  assert.equal(new Set(distinct.map(item=>item.code)).size,1);
  const access=distinct[0];

  writes=reads=0;
  loseReply=true;
  const failed=await Promise.allSettled(Array.from({length:6},()=>reportFailure(env,'PRINT',boundary)));
  assert.ok(failed.every(result=>result.status==='rejected'&&result.reason.message==='simulated_lost_reply'));
  assert.deepEqual([writes,reads],[1,0]);
  const next=await reportFailure(env,'PRINT',boundary);
  assert.deepEqual([writes,reads],[2,1]);
  assert.notEqual(next.code,burst[0].code);
  assert.notEqual(access.code,next.code);
  assert.deepEqual(await reportFailure(env,'PRINT',boundary-1),burst[0]);
  console.log('12 avisos simultáneos: 1 escritura en instancia compartida; 12 escrituras y 11 lecturas en instancias independientes. Reintento tras respuesta perdida: 1 escritura y 1 lectura.');
  return {burst,next,access};
 }finally{globalThis.fetch=original;}
}
