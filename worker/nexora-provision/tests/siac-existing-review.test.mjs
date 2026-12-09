import test from 'node:test';import assert from 'node:assert/strict';
import {createProvisionWorker} from '../src/commercial-api.js';
import {EXISTING_SIAC_SERVERS,normalizeLink} from '../../../commercial-installation-core.js';
import {normalizeCompany} from '../../../commercial-company-core.js';
import {trialDates} from '../../../commercial-trials-core.js';
import {AuthFailure} from '../../nexora-licencias/src/auth.js';
const clientKey='clinic-cmsm-qa',id='SIAC__'+clientKey,server=EXISTING_SIAC_SERVERS[0],project='demo-nexora-control';
const company={...normalizeCompany({product:'SIAC',clientKey,name:'Clínica ficticia',ownerName:'QA',address:'QA',email:'qa@example.invalid',adminName:'QA',adminUsername:'admincentromedico'}),version:1};
const line={product:'SIAC',code:'profesional',name:'Profesional',kind:'plan',catalogVersion:1,initialCents:900000,feeCents:250000,cadence:'monthly',cycles:0};
const records={nexoraCompanyProfiles:company,nexoraCommercialContracts:{product:'SIAC',clientKey,name:company.name,reference:'QA',status:'agreed',version:1,lines:[line]},nexoraExistingInstallationRequests:normalizeLink({product:'SIAC',clientKey,...server}),nexoraInstallationD1Claims:{contractId:id,databaseId:server.databaseId},nexoraCommercialTrials:{contractId:id,version:1,...trialDates('2026-12-09',30)}};
const field=v=>v===null?{nullValue:null}:typeof v==='string'?{stringValue:v}:typeof v==='number'?{integerValue:String(v)}:typeof v==='boolean'?{booleanValue:v}:Array.isArray(v)?{arrayValue:{values:v.map(field)}}:{mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,val])=>[k,field(val)]))}};
const env={NEXORA_ENVIRONMENT:'qa',NEXORA_FIREBASE_PROJECT_ID:project};
function worker(overrides={},verify=async()=>({uid:'qa-admin',project})){const reads=[];return {reads,worker:createProvisionWorker({verify,now:()=>new Date('2026-12-09T15:00:00Z'),fetcher:async(url,options)=>{assert.equal(options.method,undefined);assert.equal(options.redirect,'manual');const [collection,docId]=url.split('/').slice(-2).map(decodeURIComponent);reads.push([collection,docId]);const data={...records,...overrides}[collection];if(!data)return new Response(null,{status:404});return Response.json({name:'projects/'+project+'/databases/(default)/documents/'+collection+'/'+docId,fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,field(v)]))});}})};}
const req=(body={contractId:id},origin='https://control.example.invalid')=>new Request('https://control.example.invalid/api/provision/siac-existing-review',{method:'POST',headers:{origin,authorization:'Bearer qa','content-type':'application/json'},body:JSON.stringify(body)});
test('authorized review reads exact records and never activates access or writes a license',async()=>{const x=worker(),r=await x.worker.fetch(req(),env);assert.equal(r.status,200);const j=await r.json();assert.equal(j.activationPerformed,false);assert.equal(j.licenseApplied,false);assert.equal(j.installationId,server.installationId);assert(x.reads.some(([c,k])=>c==='nexoraInstallationD1Claims'&&k===server.databaseId));});
test('rejects unauthorized operators, cross-origin, extra caller-selected resources and another client claim',async()=>{let x=worker({},async()=>{throw new AuthFailure(403,'denied')});assert.equal((await x.worker.fetch(req(),env)).status,403);assert.equal(x.reads.length,0);x=worker();assert.equal((await x.worker.fetch(req({contractId:id},'https://elsewhere.example.invalid'),env)).status,403);assert.equal((await x.worker.fetch(req({contractId:id,databaseId:server.databaseId}),env)).status,400);assert.equal(x.reads.length,0);x=worker({nexoraInstallationD1Claims:{contractId:'SIAC__other',databaseId:server.databaseId}});assert.equal((await x.worker.fetch(req(),env)).status,409);});

test('production activation requires explicit same-origin fresh MFA review, valid revision and private binding',async()=>{
 const prod='nexora-control-717c6',origin='https://control.example.invalid',opts=[];
 let calls=0,expected;
 const worker=createProvisionWorker({verify:async(_header,_env,options)=>{opts.push(options);return {uid:'fixture-admin',project:prod};},now:()=>new Date('2026-12-09T15:00:00Z'),fetcher:async(url)=>{const [collection,docId]=url.split('/').slice(-2).map(decodeURIComponent),data=records[collection];if(!data)return new Response(null,{status:404});return Response.json({name:'projects/'+prod+'/databases/(default)/documents/'+collection+'/'+docId,fields:Object.fromEntries(Object.entries(data).map(([k,v])=>[k,field(v)]))});}});
 const env={NEXORA_ENVIRONMENT:'production',NEXORA_CONTROL_ORIGIN:origin,SIAC_CMSM_ISSUER:{async issueInitialAdministrator(input){calls++;expected=input;return {token:'a'.repeat(64),expires:Date.parse('2026-12-09T15:45:00Z')};}}};
 const request=(action,body)=>new Request(origin+'/api/provision/'+action,{method:'POST',headers:{origin,authorization:'Bearer fixture','content-type':'application/json'},body:JSON.stringify(body)});
 const reviewed=await worker.fetch(request('siac-existing-review',{contractId:id}),env),j=await reviewed.json();assert.equal(reviewed.status,200);
 const make=revision=>request('siac-existing-invite',{contractId:id,revision});
 assert.equal((await worker.fetch(make('0'.repeat(64)),env)).status,409);
 assert.equal((await worker.fetch(make(j.revision),{...env,SIAC_CMSM_ISSUER:undefined})).status,503);
 assert.equal((await worker.fetch(make(j.revision),{...env,NEXORA_ENVIRONMENT:'qa'})).status,503);
 assert.equal(calls,0);
 const issued=await worker.fetch(make(j.revision),env);assert.equal(issued.status,201);assert.equal(issued.headers.get('cache-control'),'no-store');assert.equal(calls,1);assert.equal(expected.installationId,server.installationId);assert.equal(expected.operatorUid,'fixture-admin');assert.equal(opts.at(-1).requireSecondFactor,true);assert.equal(opts.at(-1).maxAuthAgeSeconds,600);
});
