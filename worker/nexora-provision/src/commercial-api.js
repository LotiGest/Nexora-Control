// QA-only orchestrator. It never accepts resource IDs, credentials, SQL or modules from the browser.
import {verifyFirebaseAdmin,AuthFailure,firebaseProject} from '../../nexora-licencias/src/auth.js';
import {readJsonLimited} from '../../nexora-licencias/src/proposal.js';
import {normalizeCompany,readiness} from '../../../commercial-company-core.js';
import {normalizeContract,normalizeLine,contractId} from '../../../commercial-core.js';
import {snapshotCalendar} from '../../../commercial-billing-core.js';
import {commercialLicenseStatus} from '../../../commercial-entitlement-core.js';
import {installationPlan,siacPreview} from './plan.js';
import {prepareQaD1} from './qa-d1.js';
import {digest} from './initial-access.js';
import {provisionJournal} from './journal.js';
import {createCloudflareQaInfrastructure} from './cloudflare-adapter.js';
import {initialCompanyState} from './initial-company.js';
import {reviewSiacOnboarding} from '../../../commercial-siac-onboarding-core.js';
import {handleCmsmInvite,reviewRevision,validControlOrigin} from './cmsm-invite-gateway.js';
const key=/^(?:LOTIGEST|SIAC)__qa-[a-z0-9-]{3,55}$/;
const collections=['nexoraCompanyProfiles','nexoraCommercialContracts','nexoraBillingCalendars','nexoraCommercialLicenses'];
const version=x=>Number.isSafeInteger(x)&&x>0;
const json=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
function decode(f){
 if(f?.stringValue!==undefined)return f.stringValue;
 if(f?.integerValue!==undefined){const n=Number(f.integerValue);if(!Number.isSafeInteger(n))throw Error('Campo numérico inválido.');return n;}
 if(f?.booleanValue!==undefined)return f.booleanValue;
 if(f?.nullValue!==undefined)return null;
 if(f?.timestampValue!==undefined)return f.timestampValue;
 if(f?.mapValue)return Object.fromEntries(Object.entries(f.mapValue.fields||{}).map(([k,v])=>[k,decode(v)]));
 if(f?.arrayValue)return (f.arrayValue.values||[]).map(decode);
 throw Error('Campo Firebase no admitido.');
}
export async function fetchCommercialRecords({project,id,authorization,fetcher=fetch}){
 const root='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/databases/(default)/documents/';
 return Promise.all(collections.map(async collection=>{
  const url=root+collection+'/'+encodeURIComponent(id);
  const res=await fetcher(url,{headers:{authorization},redirect:'manual',cache:'no-store'});
  if(!res.ok)throw Error('No se pudo confirmar '+collection+'.');
  const record=await res.json();if(record.name!=='projects/'+project+'/databases/(default)/documents/'+collection+'/'+id||!record.fields)throw Error('Identidad de documento no confirmada.');
  return Object.fromEntries(Object.entries(record.fields).map(([k,v])=>[k,decode(v)]));
 }));
}
// Read-only server review for existing SIAC installations; never emits access or changes bindings.
export async function fetchExistingSiacRecords({project,id,authorization,fetcher=fetch}){
 const root='https://firestore.googleapis.com/v1/projects/'+encodeURIComponent(project)+'/databases/(default)/documents/';
 const read=async(collection,docId=id,optional=false)=>{
  const res=await fetcher(root+collection+'/'+encodeURIComponent(docId),{headers:{authorization},redirect:'manual',cache:'no-store'});
  if(optional&&res.status===404)return null;
  if(!res.ok)throw Error('Commercial document unavailable.');
  const record=await res.json();
  if(record.name!=='projects/'+project+'/databases/(default)/documents/'+collection+'/'+docId||!record.fields)throw Error('Document identity mismatch.');
  return Object.fromEntries(Object.entries(record.fields).map(([k,v])=>[k,decode(v)]));
 };
 const [profile,agreement,link,calendar,license,trial]=await Promise.all([read('nexoraCompanyProfiles'),read('nexoraCommercialContracts'),read('nexoraExistingInstallationRequests'),read('nexoraBillingCalendars',id,true),read('nexoraCommercialLicenses',id,true),read('nexoraCommercialTrials',id,true)]);
 if(typeof link.databaseId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(link.databaseId))throw Error('Invalid installation reference.');
 const claim=await read('nexoraInstallationD1Claims',link.databaseId);
 return {profile,agreement,link,claim,calendar,license,trial};
}
async function handleExistingSiacReview(request,env,{verify,fetcher,now}){
 if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
 const allowed=env.NEXORA_ENVIRONMENT==='production'?env.NEXORA_CONTROL_ORIGIN:new URL(request.url).origin;
 if(!validControlOrigin(allowed)||request.headers.get('origin')!==allowed)return json(403,{error:'forbidden_origin'});
 if(!['production','qa'].includes(env.NEXORA_ENVIRONMENT))return json(503,{error:'review_not_configured'});
 let project;try{project=firebaseProject(env);const admin=await verify(request.headers.get('authorization'),env);if(admin.project!==project)throw new AuthFailure(403,'Invalid project.');}catch(e){return json(e instanceof AuthFailure?e.status:503,{error:'authorization_failed'});}
 let raw;try{raw=await readJsonLimited(request,1024);if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==1||typeof raw.contractId!=='string'||!/^SIAC__[a-z0-9][a-z0-9-]{2,59}$/.test(raw.contractId))throw Error();}catch{return json(400,{error:'invalid_request'});}
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(now());
 try{const review=reviewSiacOnboarding(raw.contractId,await fetchExistingSiacRecords({project,id:raw.contractId,authorization:request.headers.get('authorization'),fetcher}),today);return json(200,{...review,revision:await reviewRevision(review)});}catch{return json(409,{error:'commercial_review_pending',activationPerformed:false,licenseApplied:false});}
}
export async function prepareCommercialPlan(id,records,today,{sync=false}={}){
 if(typeof id!=='string'||!key.test(id)||!Array.isArray(records)||records.length!==4)throw Error('Se requiere un contrato ficticio QA.');
 const [raw,agreement,calendar,license]=records,c=normalizeCompany(raw),contract=normalizeContract(agreement);
 if(!readiness(c).ready||c.adminUsername==='lotigest-admin'||contractId(c.product,c.clientKey)!==id||contractId(contract.product,contract.clientKey)!==id||contract.status!=='agreed'||!version(raw.version)||!version(agreement.version)||!version(license.version))throw Error('Ficha o contrato no confirmado.');
 const expected=snapshotCalendar(agreement,calendar);
 if(calendar.contractId!==id||calendar.contractVersion!==agreement.version||calendar.product!==c.product||calendar.clientKey!==c.clientKey||calendar.name!==contract.name||calendar.reference!==contract.reference||JSON.stringify(calendar.lines.map(normalizeLine))!==JSON.stringify(expected.lines)||c.name!==contract.name)throw Error('Calendario o empresa no coinciden con contrato.');
 if(license.contractId!==id||license.clientKey!==c.clientKey||license.product!==c.product||license.contractVersion!==agreement.version||(!sync&&commercialLicenseStatus(license,today)!=='active')||JSON.stringify(license.lines.map(normalizeLine))!==JSON.stringify(expected.lines))throw Error('Licencia comercial vigente y términos exactos requeridos.');
 const input={product:c.product,slug:c.clientKey,name:c.name,fictitious:true,modules:expected.lines.filter(l=>l.kind==='module').map(l=>l.code)};
 const plan=c.product==='SIAC'?siacPreview(input):installationPlan(input);
 if(c.product==='LOTIGEST'&&(input.modules.length||!['promocion','profesional','empresarial','corporativo'].includes(expected.lines[0].code)))throw Error('Plan aún no admitido por el adaptador operativo QA.');
 commercialLicenseStatus(license,today);
 const entitlement={installationId:c.clientKey,contractId:id,licenseVersion:license.version,contractVersion:agreement.version,planCode:expected.lines[0].code,state:license.state,startsOn:license.startsOn,expiresOn:license.expiresOn,graceUntil:license.graceUntil};
 const revision=await digest(JSON.stringify({...(c.product==='SIAC'?{plan}:{}),company:c,companyVersion:raw.version,contract,contractVersion:agreement.version,calendar:expected,licenseVersion:license.version,state:license.state,startsOn:license.startsOn,expiresOn:license.expiresOn,graceUntil:license.graceUntil}));
 return {input,plan,revision,entitlement,company:c,today,licenseVersion:license.version,contractVersion:agreement.version};
}
// Infrastructure adapter is a trusted server dependency, never constructed from request data.
// Without a configured adapter the endpoint is intentionally preview-only.
export function createProvisionWorker({verify=verifyFirebaseAdmin,fetcher=fetch,now=()=>new Date(),infrastructure=null,journal=null,prepare=prepareQaD1}={}){
 return {async fetch(request,env={}){
  const path=new URL(request.url).pathname;
  if(path==='/api/provision/siac-existing-review')return handleExistingSiacReview(request,env,{verify,fetcher,now});
  if(path==='/api/provision/siac-existing-invite')return handleCmsmInvite(request,env,{verify,now,loadRecords:args=>fetchExistingSiacRecords({...args,fetcher})});
  if(request.method!=='POST'||!['/api/provision/preview','/api/provision/prepare','/api/provision/sync-preview','/api/provision/sync','/api/provision/siac-invite'].includes(path))return json(404,{error:'not_found'});
  if(request.headers.get('origin')!==new URL(request.url).origin)return json(403,{error:'forbidden_origin'});
  let project,admin;try{project=firebaseProject(env,true);admin=await verify(request.headers.get('authorization'),env,{requireSecondFactor:path==='/api/provision/siac-invite'});if(admin.project!==project)throw new AuthFailure(403,'Proyecto incorrecto.');}catch(e){return json(e instanceof AuthFailure?e.status:503,{error:'authorization_failed'});}
  let raw;try{raw=await readJsonLimited(request,2048);if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.contractId!=='string'||!key.test(raw.contractId)||Object.keys(raw).some(k=>!['contractId','revision'].includes(k)))throw Error();}catch{return json(400,{error:'invalid_request'});}
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(now());
  const sync=path.endsWith('/sync')||path.endsWith('/sync-preview');
  const invite=path==='/api/provision/siac-invite';
  if(invite&&!raw.contractId.startsWith('SIAC__'))return json(400,{error:'siac_contract_required'});
  if(!invite&&raw.contractId.startsWith('SIAC__') && path!=='/api/provision/preview')return json(409,{error:'siac_executor_unavailable',activationPerformed:false});
  let data;try{data=await prepareCommercialPlan(raw.contractId,await fetchCommercialRecords({project,id:raw.contractId,authorization:request.headers.get('authorization'),fetcher}),today,{sync});}catch{return json(409,{error:'commercial_records_not_verified'});}
  if(data.plan.product==='SIAC'){
   try{
    const ledger=journal??provisionJournal(env.NEXORA_PROVISION_JOURNAL);
    await ledger.saveSiacPreview({contractId:raw.contractId,revision:data.revision,uid:admin.uid,plan:data.plan});
   }catch{return json(503,{error:'provision_journal_unavailable'});}
  }
  if(path.endsWith('/preview')||path.endsWith('/sync-preview'))return json(200,{state:'preview',plan:data.plan,licenseState:data.entitlement.state,revision:data.revision,contractVersion:data.contractVersion,licenseVersion:data.licenseVersion,activationPerformed:false});
  if(raw.revision!==data.revision)return json(409,{error:'commercial_revision_changed'});
  if(invite){
   const issuer=env['SIAC_ISSUER_'+data.plan.installationId.replaceAll('-','_').toUpperCase()];
   if(typeof issuer?.issueInitialAdministrator!=='function')return json(503,{error:'siac_issuer_not_configured'});
   try{
    const issued=await issuer.issueInitialAdministrator({plan:data.plan,entitlement:data.entitlement,username:data.company.adminUsername,name:data.company.adminName});
    if(!/^[a-f0-9]{64}$/.test(issued?.token)||!Number.isSafeInteger(issued.expires))throw Error();
    return json(201,{token:issued.token,expires:issued.expires,claimUrl:data.plan.url+'/acceso-inicial'});
   }catch{return json(409,{error:'siac_invite_unavailable'});}
  }
  let infra;try{if(env.NEXORA_QA_PROVISION!=='enabled')throw Error();infra=infrastructure??createCloudflareQaInfrastructure(env);}catch{return json(503,{error:'provision_adapter_not_configured'});}
  if(sync){try{const ledger=journal??provisionJournal(env.NEXORA_PROVISION_JOURNAL);const row=await ledger.get(raw.contractId);const result=await infra.adapter.syncEntitlement(row,data.entitlement);return json(200,{state:result,licenseVersion:data.licenseVersion,licenseState:data.entitlement.state,activationPerformed:false});}catch{return json(409,{error:'license_sync_review_required'});}}
  let ledger,claim;try{ledger=journal??provisionJournal(env.NEXORA_PROVISION_JOURNAL);claim=await ledger.claim({contractId:raw.contractId,revision:data.revision,uid:admin.uid});}catch{return json(503,{error:'provision_journal_unavailable'});}
  if(!claim.claimed){const row=claim.row;if(row.revision!==data.revision)return json(409,{error:'existing_operation_revision_changed'});if(row.state==='schema-ready')return json(200,{state:row.state,databaseId:row.databaseId,databaseName:row.databaseName,activationPerformed:false,credentialsIssued:false});return json(409,{error:'provision_review_required',state:row.state,activationPerformed:false});}
  let createdId;try{const result=await prepare(data.input,infra);createdId=result.databaseId;await infra.adapter.initialize(result.databaseId,data.entitlement,initialCompanyState(data.company,data.today));await ledger.finish({contractId:raw.contractId,revision:data.revision,result});return json(201,{state:result.state,databaseId:result.databaseId,databaseName:result.databaseName,activationPerformed:false,credentialsIssued:false});}
  catch(e){try{await ledger.fail({contractId:raw.contractId,revision:data.revision,databaseId:e?.databaseId??createdId});}catch{}return json(409,{error:'provision_review_required',activationPerformed:false});}
 }};
}
export default createProvisionWorker();
