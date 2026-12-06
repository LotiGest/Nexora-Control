// Local-only integration test. Uses the real product RPC, claim route, D1 and R2.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createRequire}=require('node:module');
const {readFileSync}=require('node:fs');
const {isAbsolute,resolve}=require('node:path');
const root=resolve(__dirname,'../..');
const moduleRoot=resolve(root,'worker/nexora-provision');
const wrangler=process.env.NEXORA_QA_WRANGLER;
if(wrangler&&!isAbsolute(wrangler))throw Error('NEXORA_QA_WRANGLER must be the absolute path to the installed Wrangler package entry.');
const {Miniflare}=createRequire(wrangler??require.resolve('wrangler'))('miniflare');
const common={compatibilityDate:'2026-05-15',compatibilityFlags:['nodejs_compat']};
const files=['siac-qa/service.js','siac-qa/issuer.js','siac-qa/claim.js','siac-qa/initial-access.js','src/initial-access.js'];
const modules=files.map(p=>({path:resolve(moduleRoot,p),type:'ESModule'}));
const installation=(key)=>({
 name:'clinic-'+key,...common,modulesRoot:moduleRoot,modules,
 bindings:{NEXORA_ENVIRONMENT:'qa',SIAC_INSTALLATION_ID:'qa-clinica-'+key},
 d1Databases:{DB:'db-'+key},r2Buckets:{BUCKET:'bucket-'+key}
});
const fixtures=(key)=>{
 const plan={installationId:'qa-clinica-'+key,product:'SIAC',workerName:'clinic-'+key,databaseName:'db-'+key,bucketName:'bucket-'+key,url:'http://localhost:'+(key==='a'?18081:18082),release:'a'.repeat(40)};
 const entitlement={contractId:'SIAC__'+plan.installationId,installationId:plan.installationId,licenseVersion:2,contractVersion:3};
 const marker=key.repeat(32);
 return {plan,entitlement,marker,markerKey:'nexora-qa/'+plan.installationId+'/'+marker,username:'admin.'+key,name:'Administrador de pruebas '+key};
};
const caller=`export default {async fetch(request,env){
 // This caller exists only in the test and is not the commercial HTTP API.
 if(request.method!=='POST')return new Response(null,{status:405});
 try{return Response.json(await env.ISSUER.issueInitialAdministrator(await request.json()),{status:201});}
 catch{return new Response(null,{status:409});}
}};`;
const requestInvite=(worker,fixture)=>worker.fetch('https://ops.qa.invalid/test-invite',{
 method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({plan:fixture.plan,entitlement:fixture.entitlement,username:fixture.username,name:fixture.name})
});
const claim=(worker,fixture,token,password,origin=fixture.plan.url)=>worker.fetch(fixture.plan.url+'/acceso-inicial',{
 method:'POST',headers:{origin},body:new URLSearchParams({token,password})
});
test('la invitación requiere RPC privado, instalación comprobada y canje único',async()=>{
 const mf=new Miniflare({cf:false,host:'127.0.0.1',outboundService:()=>new Response(null,{status:502}),workers:[
  {name:'local-test-caller',...common,script:caller,modules:true,
   serviceBindings:{ISSUER:{name:'clinic-a',entrypoint:'SiacInviteIssuer'}}},
  installation('a'),installation('b')
 ]});
 try{
  const a=fixtures('a'),b=fixtures('b');
  const adminA=await mf.getD1Database('DB','clinic-a'),adminB=await mf.getD1Database('DB','clinic-b');
  for(const [db,{plan,entitlement,marker}] of [[adminA,a],[adminB,b]]){
   for(const f of ['initial-access.sql','deployment.sql'])await db.prepare(readFileSync(resolve(moduleRoot,'siac-qa',f),'utf8')).run();
   await db.prepare('CREATE TABLE part2_users(id TEXT PRIMARY KEY NOT NULL,owner TEXT NOT NULL,username TEXT NOT NULL,hash TEXT NOT NULL,profile TEXT NOT NULL,active INTEGER NOT NULL)').run();
   await db.prepare('INSERT INTO siac_qa_deployment VALUES(1,?,?,?,?,?,?,?,?,?)')
    .bind(plan.installationId,plan.workerName,plan.databaseName,plan.bucketName,plan.url,plan.release,entitlement.licenseVersion,entitlement.contractVersion,marker).run();
  }
  const bucketA=await mf.getR2Bucket('BUCKET','clinic-a'),bucketB=await mf.getR2Bucket('BUCKET','clinic-b');
  await bucketB.put(a.markerKey,'marcador en almacenamiento equivocado');
  await bucketB.put(b.markerKey,'destino B verificado');
  const ops=await mf.getWorker('local-test-caller'),siteA=await mf.getWorker('clinic-a'),siteB=await mf.getWorker('clinic-b');
  assert.equal((await siteA.fetch(a.plan.url+'/test-invite',{method:'POST'})).status,404);
  assert.equal((await requestInvite(ops,b)).status,409,'la conexión privada a A no puede emitir para B');
  assert.equal((await requestInvite(ops,a)).status,409,'marcador en el bucket B no autoriza A');
  assert.equal((await adminA.prepare('SELECT count(*) AS n FROM siac_initial_invite').first()).n,0);
  await bucketA.put(a.markerKey,'destino A verificado');
  const stale={...a,entitlement:{...a.entitlement,licenseVersion:1}};
  assert.equal((await requestInvite(ops,stale)).status,409,'no se emite para una licencia desactualizada');
  const issued=await requestInvite(ops,a);
  assert.equal(issued.status,201);
  const {token}=await issued.json();
  assert.match(token,/^[0-9a-f]{64}$/);
  assert.equal((await requestInvite(ops,a)).status,409,'sólo se emite una invitación vigente');
  const password='contraseña sintética generada para esta prueba';
  assert.equal((await claim(siteB,b,token,password)).status,403);
  assert.equal((await claim(siteA,a,token,password,b.plan.url)).status,403);
  const results=await Promise.all([claim(siteA,a,token,password),claim(siteA,a,token,password)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,403]);
  const user=await adminA.prepare('SELECT owner,username,hash,profile FROM part2_users').first();
  assert.equal(user.owner,a.plan.installationId);
  assert.equal(user.username,a.username);
  assert.match(user.hash,/^scrypt\$32768\$8\$3\$/);
  assert.equal(JSON.stringify(user).includes(password),false);
  assert.equal(JSON.parse(user.profile).role,'Administrador');
  const invite=await adminA.prepare('SELECT digest,consumed FROM siac_initial_invite').first();
  assert.notEqual(invite.digest,token);
  assert(Number.isSafeInteger(invite.consumed));
  assert.equal((await adminB.prepare('SELECT count(*) AS n FROM part2_users').first()).n,0);
  assert.equal((await requestInvite(ops,a)).status,409,'no se puede volver a inicializar la clínica');
 }finally{await mf.dispose();}
});

const commercialModules=[
 'commercial-company-core.js','commercial-core.js','commercial-billing-core.js','commercial-entitlement-core.js',
 'worker/nexora-licencias/src/auth.js','worker/nexora-licencias/src/proposal.js',
 ...['commercial-api','journal','plan','qa-d1','initial-access','cloudflare-adapter','initial-company',
  'pinned-schema','initialization-schema','entitlement-sync'].map(f=>'worker/nexora-provision/src/'+f+'.js')
];
const commercialEntry=`
 import {createProvisionWorker} from './worker/nexora-provision/src/commercial-api.js';
 import {verifyFirebaseAdmin} from './worker/nexora-licencias/src/auth.js';
 export default {async fetch(request,env){
   const t=Date.parse('2026-11-28T12:00:00Z');
   const worker=createProvisionWorker({
     now:()=>new Date(t),
     verify:(header,bindings,opts)=>verifyFirebaseAdmin(header,bindings,{...opts,now:t,
       fetchKeys:async()=>Response.json({keys:[env.LOCAL_QA_JWK]})}),
     fetcher:async(url,init)=>{
       const [collection,id]=new URL(url).pathname.split('/').slice(-2);
       const entry=env.LOCAL_QA_FIRESTORE[id]?.[collection];
       if(!entry||!init.headers.authorization)return new Response(null,{status:404});
       return Response.json(entry);
     }
   });
   return worker.fetch(request,env);
 }};
`;
const project='nexora-control-qa-test',reference='Contrato ficticio de pruebas';
const structured=(v)=>{
 if(typeof v==='string')return {stringValue:v};
 if(Number.isInteger(v))return {integerValue:String(v)};
 if(Array.isArray(v))return {arrayValue:{values:v.map(structured)}};
 return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,structured(x)]))}};
};
function commercialDocuments(slug){
 const id='SIAC__'+slug,record={product:'SIAC',clientKey:slug,name:'Clínica ficticia '+slug};
 const lines=[{product:'SIAC',code:'integral',name:'Integral',kind:'plan',catalogVersion:1,initialCents:0,feeCents:0,cadence:'monthly',cycles:0}];
 const terms={...record,lines,reference};
 const docs={
  nexoraCompanyProfiles:{...record,ownerName:'Persona ficticia',address:'QA',companyPhone:'99999999',adminName:'Administrador ficticio',adminUsername:'admin.inicial',version:1},
  nexoraCommercialContracts:{...terms,status:'agreed',version:1},
  nexoraBillingCalendars:{...terms,contractId:id,contractVersion:1,initialDue:'2026-11-01',firstDue:'2026-12-01'},
  nexoraCommercialLicenses:{...terms,contractId:id,contractVersion:1,version:1,state:'issued',startsOn:'2026-11-01',expiresOn:'2026-12-01',graceDays:0,graceUntil:'2026-12-01'}
 };
 return Object.fromEntries(Object.entries(docs).map(([collection,doc])=>[collection,{
  name:'projects/'+project+'/databases/(default)/documents/'+collection+'/'+id,fields:structured(doc).mapValue.fields
 }]));
}
test('el handler comercial autentica, registra la vista previa y usa el RPC privado real',async()=>{
 const {generateKeyPairSync,sign}=require('node:crypto');
 const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
 const kid='fixture-only-no-firebase';
 const jwk={...publicKey.export({format:'jwk'}),kid,alg:'RS256',use:'sig'};
 const pack=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
 const time=Date.parse('2026-11-28T12:00:00Z')/1000;
 // Matches the allowlisted identity used by the existing synthetic JWT unit test.
 // This key pair is local, ephemeral, never sent to or accepted by Firebase.
 const authTest=readFileSync(resolve(root,'worker/nexora-licencias/tests/firebase-auth.test.mjs'),'utf8');
 const email=authTest.match(/\bemail:'([^']+)'/)?.[1];
 assert(email,'missing synthetic admin fixture');
 const token=(opts={})=>{
  const {uid='qa-operator',second=true,aud=project}=opts;
  const payload={aud,iss:'https://securetoken.google.com/'+aud,sub:uid,email,email_verified:true,
   exp:time+1800,iat:time-20,auth_time:time-30,firebase:{sign_in_provider:'google.com',...(second?{sign_in_second_factor:'totp'}:{})}};
  const signed=pack({alg:'RS256',kid,typ:'JWT'})+'.'+pack(payload);
  return signed+'.'+sign('RSA-SHA256',Buffer.from(signed),privateKey).toString('base64url');
 };
 const a='qa-clinica-a',b='qa-clinica-b',id='SIAC__'+a,other='SIAC__'+b;
 const mf=new Miniflare({cf:false,host:'127.0.0.1',outboundService:()=>new Response(null,{status:502}),workers:[
  {name:'commercial-fixture',...common,modulesRoot:root,
   modules:[{path:resolve(root,'fixture-worker.mjs'),type:'ESModule',contents:commercialEntry},...commercialModules.map(path=>({path:resolve(root,path),type:'ESModule'}))],
   bindings:{NEXORA_ENVIRONMENT:'qa',NEXORA_FIREBASE_PROJECT_ID:project,NEXORA_ADMIN_UIDS:'qa-operator',LOCAL_QA_JWK:jwk,
    LOCAL_QA_FIRESTORE:{[id]:commercialDocuments(a),[other]:commercialDocuments(b)}},
   d1Databases:{NEXORA_PROVISION_JOURNAL:'commercial-journal'},
   serviceBindings:{SIAC_ISSUER_QA_CLINICA_A:{name:'clinic-a',entrypoint:'SiacInviteIssuer'},
    SIAC_ISSUER_QA_CLINICA_B:{name:'clinic-b',entrypoint:'SiacInviteIssuer'}}},
  installation('a'),installation('b')
 ]});
 try{
  const journal=await mf.getD1Database('NEXORA_PROVISION_JOURNAL','commercial-fixture');
  await journal.prepare(readFileSync(resolve(moduleRoot,'migrations/0004_siac_previews_qa.sql'),'utf8')).run();
  const origin='http://localhost:18080';
  const local=await mf.ready;
  // Preserve the original HTTP status even for a rejected bearer token.
  const call=(path,data,proof=token())=>new Promise((resolve,reject)=>{
   const req=require('node:http').request(new URL('/api/provision/'+path,local),{
    method:'POST',headers:{host:new URL(origin).host,origin,authorization:'Bearer '+proof,'content-type':'application/json'}
   },res=>{
    const chunks=[];res.on('data',chunk=>chunks.push(chunk));res.on('error',reject);
    res.on('end',()=>resolve(new Response(Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));
   });
   req.on('error',reject);req.end(JSON.stringify(data));
  });
  const infos=[];
  for(const [key,contractId] of [['a',id],['b',other]]){
   const preview=await call('preview',{contractId});
   assert.equal(preview.status,200);
   const data=await preview.json();
   assert.equal(data.activationPerformed,false);
   const plan=data.plan;
   assert.equal(plan.installationId,'qa-clinica-'+key);
   const stored=await journal.prepare('SELECT * FROM siac_plan_previews WHERE contract_id=? AND revision=?').bind(contractId,data.revision).first();
   assert.equal(stored.requested_by,'qa-operator');
   assert.deepEqual(JSON.parse(stored.plan_json),plan);
   const db=await mf.getD1Database('DB','clinic-'+key);
   const bucket=await mf.getR2Bucket('BUCKET','clinic-'+key);
   for(const f of ['initial-access.sql','deployment.sql'])await db.prepare(readFileSync(resolve(moduleRoot,'siac-qa',f),'utf8')).run();
   await db.prepare('CREATE TABLE part2_users(id TEXT PRIMARY KEY NOT NULL,owner TEXT NOT NULL,username TEXT NOT NULL,hash TEXT NOT NULL,profile TEXT NOT NULL,active INTEGER NOT NULL)').run();
   const marker=key.repeat(32);
   await db.prepare('INSERT INTO siac_qa_deployment VALUES(1,?,?,?,?,?,?,?,?,?)').bind(plan.installationId,plan.workerName,plan.databaseName,plan.bucketName,plan.url,plan.release,data.licenseVersion,data.contractVersion,marker).run();
   infos.push({db,bucket,plan,payload:{contractId,revision:data.revision},markerKey:'nexora-qa/'+plan.installationId+'/'+marker});
  }
  const [first,second]=infos;
  assert.equal((await call('siac-invite',first.payload,token({uid:'qa-unapproved'}))).status,403);
  assert.equal((await call('siac-invite',first.payload,token({second:false}))).status,403);
  assert.equal((await call('siac-invite',first.payload,token({aud:'another-fixture'}))).status,401);
  assert.equal((await call('siac-invite',{...first.payload,revision:second.payload.revision})).status,409);
  assert.equal((await call('siac-invite',first.payload)).status,409,'no marker for clinic A');
  await first.bucket.put(first.markerKey,'instalación ficticia verificada');
  const response=await call('siac-invite',first.payload);
  assert.equal(response.status,201);
  assert.equal(response.headers.get('cache-control'),'no-store');
  const reply=await response.json();
  assert.equal(reply.claimUrl,first.plan.url+'/acceso-inicial');
  assert.equal((await call('siac-invite',first.payload)).status,409);
  const pass='contraseña de QA generada para prueba';
  const siteA=await mf.getWorker('clinic-a'),siteB=await mf.getWorker('clinic-b');
  assert.equal((await claim(siteB,fixtures('b'),reply.token,pass)).status,403);
  assert.equal((await claim(siteA,fixtures('a'),reply.token,pass)).status,201);
  assert.equal((await claim(siteA,fixtures('a'),reply.token,pass)).status,403);
  assert.equal((await first.db.prepare('SELECT username FROM part2_users').first()).username,'admin.inicial');
  assert.equal((await second.db.prepare('SELECT count(*) AS n FROM part2_users').first()).n,0);
 }finally{await mf.dispose();}
});
