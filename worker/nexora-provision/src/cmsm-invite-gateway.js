// Gateway contract: only a freshly verified Nexora administrator can request issuance.
import {verifyFirebaseAdmin,AuthFailure,firebaseProject} from '../../nexora-licencias/src/auth.js';
import {readJsonLimited} from '../../nexora-licencias/src/proposal.js';
import {reviewSiacOnboarding} from '../../../commercial-siac-onboarding-core.js';
const json=(status,body)=>Response.json(body,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'}});
export async function handleCmsmInvite(request,env,{loadRecords,verify=verifyFirebaseAdmin,now=()=>new Date()}){
 if(request.method!=='POST')return json(405,{error:'method_not_allowed'});
 if(env.NEXORA_ENVIRONMENT!=='production'||!validControlOrigin(env.NEXORA_CONTROL_ORIGIN))return json(503,{error:'activation_not_configured'});
 if(request.headers.get('origin')!==env.NEXORA_CONTROL_ORIGIN)return json(403,{error:'forbidden_origin'});
 let project,admin;
 try{project=firebaseProject(env);admin=await verify(request.headers.get('authorization'),env,{requireSecondFactor:true,maxAuthAgeSeconds:600});if(admin.project!==project)throw new AuthFailure(403,'Wrong project.');}
 catch(e){return json(e instanceof AuthFailure?e.status:503,{error:'authorization_failed'});}
 let raw;try{raw=await readJsonLimited(request,1024);if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).length!==2||!/^[0-9a-f]{64}$/.test(raw.revision??'')||typeof raw.contractId!=='string'||!/^SIAC__[a-z0-9][a-z0-9-]{2,59}$/.test(raw.contractId))throw Error();}
 catch{return json(400,{error:'invalid_request'});}
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(now());
 let review;
 try{review=reviewSiacOnboarding(raw.contractId,await loadRecords({project,id:raw.contractId,authorization:request.headers.get('authorization')}),today);}
 catch{return json(409,{error:'commercial_review_pending'});}
 // The existing SIAC schema is fixed to this initial username. Fail closed until generalized.
 if(review.installationId!=='cmsm-clinica'||review.adminUsername!=='admincentromedico')return json(409,{error:'installation_identity_mismatch'});
 if(raw.revision!==await reviewRevision(review))return json(409,{error:'commercial_revision_changed'});
 const issuer=env.SIAC_CMSM_ISSUER;
 if(typeof issuer?.issueInitialAdministrator!=='function')return json(503,{error:'private_issuer_not_configured'});
 try{
  const result=await issuer.issueInitialAdministrator({environment:'production',installationId:review.installationId,contractId:review.contractId,username:review.adminUsername,license:review.proposedModuleLicense,operatorUid:admin.uid});
  if(!/^[0-9a-f]{64}$/.test(result?.token)||!Number.isSafeInteger(result.expires)||result.expires<=now().getTime()||result.expires>now().getTime()+3600000)throw Error();
  return json(201,{token:result.token,expires:result.expires,username:review.adminUsername,claimUrl:review.origin+'/',activationPerformed:false});
 }catch{return json(409,{error:'initial_access_unavailable'});}
}

export async function reviewRevision(review){const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(review)));return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');}

export function validControlOrigin(value){try{const u=new URL(value);return u.protocol==='https:'&&u.origin===value&&!u.username&&!u.password;}catch{return false;}}
