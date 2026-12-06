// Local-only. Run under Firestore emulators:exec with the generated QA rules.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';

const projectId='demo-nexora-control';
const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:8080}});
const directory=readFileSync('index.html','utf8').match(/<section[^>]*id="commercial-companies"[^>]*>|<div[^>]*id="commercial-companies"[^>]*>/)[0];
const bundle=await build({stdin:{contents:`
 import {initializeApp} from 'firebase/app';
 import {connectFirestoreEmulator,getFirestore} from 'firebase/firestore';
 import {mountCompanies} from './commercial-companies.js';
 const db=getFirestore(initializeApp({projectId:'demo-nexora-control',apiKey:'demo',appId:'demo'}));
 connectFirestoreEmulator(db,'127.0.0.1',8080,{mockUserToken:{sub:'qa-admin-a'}});
 mountCompanies({db,auth:{currentUser:{uid:'qa-admin-a'}}}).start();
`,resolveDir:process.cwd()},plugins:[{name:'local-firebase',setup(b){
 b.onResolve({filter:/^https:.*firebase-firestore\.js$/},()=>b.resolve('firebase/firestore',{resolveDir:process.cwd(),kind:'import-statement'}));
}}],bundle:true,write:false});
const server=createServer((req,res)=>{
 const js=req.url==='/app.js';
 res.setHeader('Content-Type',js?'text/javascript':'text/html; charset=utf-8');
 res.end(js?bundle.outputFiles[0].text:directory+'</'+directory.slice(1).split(' ')[0]+'><script src="/app.js"></script>');
});
let browser;
try{
 await env.clearFirestore();
 server.listen(0,'127.0.0.1');await once(server,'listening');
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
 let prior;
 for(const name of ['Clínica Alba ficticia','Clínica Brisa ficticia']){
  await page.getByRole('button',{name:'Nueva clínica ficticia SIAC (QA)',exact:true}).click();
  await page.getByLabel('Nombre comercial').fill(name);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'Guardar empresa'}).click();
  const card=page.locator('#company-directory > article').filter({hasText:name});
  await card.getByText('Soporte de la clínica',{exact:true}).click();
  await card.getByText('Sin incidentes registrados.').waitFor();
  if(process.env.SIAC_SUPPORT_INTEGRATION==='1'){
   const {exerciseInstallation}=await import('./siac-support-fixture.mjs');
   const owner=(await card.getByText(/^ID: qa-/).textContent()).slice(4);
   const result=await exerciseInstallation(owner,prior?.identity);
   if(prior){assert.notEqual(prior.code,result.code);assert.notEqual(prior.printCodes[0],result.printCodes[0]);}
   prior=result;
   await card.getByRole('button',{name:'Actualizar incidencias'}).click();
   const failure=card.locator('article').filter({hasText:'Servicio no disponible'});
   await failure.getByText('Servicio no disponible · v'+result.release).waitFor();
   await failure.getByRole('button',{name:'Tomar en revisión'}).click();
   await failure.getByRole('button',{name:'Resolver incidente'}).click();
   await failure.getByText(/^[a-f0-9]{32} · Resuelto$/).waitFor();
   await failure.getByText('siac:'+owner,{exact:false}).waitFor();
   assert.equal(await failure.getByText(/· qa-admin-a$/).count(),2);
   assert.equal(await card.locator('article').count(),5);
   for(const code of result.printCodes){
    const printed=card.locator('article').filter({hasText:code});
    await printed.getByText('Impresión · v'+result.release).waitFor();
   }
   await card.locator('article').filter({hasText:result.accessCode}).getByText('Acceso · v'+result.release).waitFor();
   await card.getByText(result.code+' · Abierto').waitFor();
   continue;
  }
  await card.getByLabel('Versión instalada').fill('2.4.1');
  await card.getByRole('button',{name:'Registrar incidente'}).click();
  await card.getByRole('button',{name:'Tomar en revisión'}).click();
  await card.getByRole('button',{name:'Resolver incidente'}).click();
  await card.getByText(/^[A-Za-z0-9]{20} · Resuelto$/).waitFor();
  assert.equal(await card.getByText(/· qa-admin-a$/).count(),3);
 }
 console.log('Dos altas desde el directorio comercial y dos incidentes resueltos con auditoría.');
}finally{await browser?.close();server.close();await env.cleanup();}
