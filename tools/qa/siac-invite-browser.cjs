// Local browser integration. Run from the repository root with Node 22.13+ and Playwright.
const {chromium}=require('playwright');
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const origin='https://nexora.example',slug='qa-clinica-alba',id='SIAC__'+slug;
const name='siac-'+slug,clinic='https://'+name+'.nexorasystems.workers.dev';
const project='nexora-control-qa-test';
const row={product:'SIAC',clientKey:slug,name:'Clínica Alba ficticia'};
const line={product:'SIAC',code:'integral',name:'Integral',kind:'plan',catalogVersion:1,initialCents:0,feeCents:0,cadence:'monthly',cycles:0};
const terms={...row,lines:[line],reference:'QA'};
const records={
 nexoraCompanyProfiles:{...row,ownerName:'QA',address:'QA',companyPhone:'99999999',adminName:'Alba QA',adminUsername:'admin.alba',version:1},
 nexoraCommercialContracts:{...terms,status:'agreed',version:1},
 nexoraBillingCalendars:{...terms,contractId:id,contractVersion:1,initialDue:'2026-11-01',firstDue:'2026-12-01'},
 nexoraCommercialLicenses:{...terms,contractId:id,contractVersion:1,version:1,state:'issued',startsOn:'2026-11-01',expiresOn:'2026-12-01',graceDays:0,graceUntil:'2026-12-01'}
};
function encode(v){
 if(typeof v==='string')return {stringValue:v};
 if(typeof v==='number')return {integerValue:String(v)};
 if(Array.isArray(v))return {arrayValue:{values:v.map(encode)}};
 return {mapValue:{fields:Object.fromEntries(Object.entries(v).map(([k,x])=>[k,encode(x)]))}};
}
async function main(){
 const {createProvisionWorker}=await import('../../worker/nexora-provision/src/commercial-api.js');
 const {issueForInstallation}=await import('../../worker/nexora-provision/siac-qa/issuer.js');
 const {default:claim}=await import('../../worker/nexora-provision/siac-qa/claim.js');
 const {AuthFailure}=await import('../../worker/nexora-licencias/src/auth.js');
 const db=new DatabaseSync(':memory:');
 const dir='worker/nexora-provision/siac-qa/';
 for(const file of ['deployment.sql','initial-access.sql'])db.exec(fs.readFileSync(dir+file,'utf8'));
 db.exec('CREATE TABLE part2_users(id TEXT PRIMARY KEY,owner TEXT,username TEXT,hash TEXT,profile TEXT,active INTEGER)');
 const marker=randomBytes(16).toString('hex');
 db.prepare('INSERT INTO siac_qa_deployment VALUES(1,?,?,?,?,?,?,1,1,?)').run(slug,name,name,name,clinic,'2c5db504605e24ebc0409c0bffb6a447a6de1238',marker);
 const DB={prepare(query){const stmt=db.prepare(query);function bound(args){return {first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})};}return {...bound([]),bind:(...args)=>bound(args)};},
 batch(stmts){db.exec('BEGIN');try{const rows=stmts.map(s=>s.run());db.exec('COMMIT');return rows;}catch(e){db.exec('ROLLBACK');throw e;}}};
 let markerPresent=true;
 const installation={SIAC_INSTALLATION_ID:slug,NEXORA_ENVIRONMENT:'qa',DB,BUCKET:{head:async key=>markerPresent&&key==='nexora-qa/'+slug+'/'+marker?{}:null}};
 const worker=createProvisionWorker({
  verify:async(header,_env,{requireSecondFactor})=>{if(header!=='Bearer qa-admin'&&!(header==='Bearer qa-single'&&!requireSecondFactor))throw new AuthFailure(403,'denied');return {project,uid:'admin'};},
  now:()=>new Date('2026-11-28T12:00:00Z'),journal:{saveSiacPreview:async()=>{}},
  fetcher:async url=>{const [col,contract]=new URL(url).pathname.split('/').slice(-2);assert.equal(contract,id);return Response.json({name:'projects/'+project+'/databases/(default)/documents/'+col+'/'+id,fields:encode(records[col]).mapValue.fields});}
 });
 const env={NEXORA_ENVIRONMENT:'qa',NEXORA_FIREBASE_PROJECT_ID:project,SIAC_ISSUER_QA_CLINICA_ALBA:{issueInitialAdministrator:args=>issueForInstallation(installation,args)}};
 const call=(action,payload,token='qa-admin')=>worker.fetch(new Request(origin+'/api/provision/'+action,{method:'POST',headers:{origin,authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(payload)}),env);
 const {revision}=await(await call('preview',{contractId:id})).json(),payload={contractId:id,revision};
 assert.equal((await call('siac-invite',payload,'non-admin')).status,403);
 assert.equal((await call('siac-invite',payload,'qa-single')).status,403);
 markerPresent=false;assert.equal((await call('siac-invite',payload)).status,409);markerPresent=true;
 records.nexoraCommercialLicenses.state='suspended';assert.equal((await call('siac-invite',payload)).status,409);records.nexoraCommercialLicenses.state='issued';
 assert.equal((await call('siac-invite',{...payload,revision:'obsolete'})).status,409);
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const context=await browser.newContext();
  const firebase=`export const collection=(_,k)=>k,doc=()=>{},getDocsFromServer=()=>{},limit=()=>{},orderBy=()=>{},query=()=>{},setDoc=()=>{},updateDoc=()=>{},runTransaction=()=>{},serverTimestamp=()=>0;
  export function onSnapshot(col,o,cb){queueMicrotask(()=>cb({metadata:{fromCache:false},docs:col==='nexoraCompanyProfiles'?[{id:${JSON.stringify(id)},data:()=>${'('+JSON.stringify(records.nexoraCompanyProfiles)+')'}}]:[]}));return ()=>{}}`;
  const html='<meta charset="utf-8"><div id="commercial-companies"></div><script type="module">import {mountCompanies} from "./commercial-companies.js";mountCompanies({db:{},auth:{currentUser:{getIdToken:async()=>"qa-admin"}}}).start()</script>';
  await context.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url());
   if(u.hostname==='www.gstatic.com')return route.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:firebase});
   if(u.origin===origin&&u.pathname==='/')return route.fulfill({contentType:'text/html',body:html});
   if(u.origin===origin&&/^\/[a-z-]+\.js$/.test(u.pathname))return route.fulfill({contentType:'application/javascript',body:fs.readFileSync('.'+u.pathname)});
   const request=new Request(u,{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined});
   let response;
   if(u.origin===origin&&u.pathname.startsWith('/api/provision/'))response=await worker.fetch(request,env);
   else if(u.origin===clinic&&u.pathname==='/acceso-inicial')response=await claim.fetch(request,installation);
   else return route.abort();
   if(response.status>=400)console.info(req.method(),u.pathname,response.status);
   return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()});
  });
  const admin=await context.newPage();await admin.goto(origin);
  await admin.getByRole('button',{name:'Validar vista previa SIAC'}).click();
  await admin.getByRole('button',{name:'Emitir invitación de administrador'}).click();
  const token=await admin.locator('code').innerText();
  assert.match(token,/^[0-9a-f]{64}$/);assert.equal((await call('siac-invite',payload)).status,409);
  const popup=context.waitForEvent('page');await admin.getByRole('link',{name:'Abrir formulario de la clínica'}).click();const form=await popup;
  await admin.getByRole('button',{name:'Ocultar invitación'}).click();assert.equal(await admin.locator('code').count(),0);
  const password=randomBytes(32).toString('hex');
  for(const expected of ['Administrador activado','Invitación vencida, utilizada o inválida']){
   await form.goto(clinic+'/acceso-inicial');await form.getByLabel('Invitación').fill(token);await form.getByLabel('Elegí tu contraseña').fill(password);
   await form.getByRole('button',{name:'Activar mi usuario'}).click();await form.getByText(expected,{exact:false}).waitFor();
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM part2_users').get().n,1);
  console.log('PASS: panel, emisión exclusiva, formulario y canje único en QA local.');
 }finally{await browser.close();db.close();}
}
main().catch(err=>{console.error(err.name,err.message.split('\n')[0]);process.exitCode=1;});
