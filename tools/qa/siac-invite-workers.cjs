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
