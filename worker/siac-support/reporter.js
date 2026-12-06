// Server-side QA integration. No request, exception or response body enters the reporter.
const categories=new Set(['ACCESS','SYNC','PRINT','UNAVAILABLE']);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const root='projects/demo-nexora-control/databases/(default)/documents';
const emulator='http://127.0.0.1:8080/v1/';

export async function reportIncident(env,report){
 if(!report||Object.keys(report).sort().join(',')!=='category,retryKey'||
    !categories.has(report.category)||!uuid.test(report.retryKey))throw Error('invalid_report');
 return deliver(env,report.category,()=>report.retryKey);
}

// The event time is captured by the product server before either delivery attempt.
// Keeping the verified release separate lets support distinguish regressions after an update.
// A binding has its own authority. Weak keys keep its credentials out of the index.
const flightsByIdentity=new WeakMap();
const maxFlights=64;
let flightCount=0;
const windowMs=15*60*1000;
export async function reportFailure(env,category,occurredAt=Date.now()){
 if(!categories.has(category)||!Number.isSafeInteger(occurredAt)||occurredAt<0)throw Error('invalid_report');
 const window=Math.floor(occurredAt/windowMs);
 return deliver(env,category,release=>'window/'+window+'/'+category+'/'+release,true);
}

async function deliver(env,category,keyForRelease,group=false){
 const owner=env.SIAC_INSTALLATION_ID;
 if(env.NEXORA_ENVIRONMENT!=='qa'||!/^qa-[a-z0-9-]{1,55}$/.test(owner))throw Error('invalid_installation');
 const row=await env.DB.prepare('SELECT owner,release_sha,marker FROM siac_qa_deployment WHERE singleton=1').first();
 if(!row||row.owner!==owner||!/^[a-f0-9]{40}$/.test(row.release_sha)||!/^[a-f0-9]{32}$/.test(row.marker)||
    !await env.BUCKET.head('nexora-qa/'+owner+'/'+row.marker))throw Error('unverified_installation');
 const clinic='SIAC__'+owner;
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(clinic+'/'+keyForRelease(row.release_sha)));
 const code=Array.from(new Uint8Array(hash).slice(0,16),n=>n.toString(16).padStart(2,'0')).join('');
 const name=root+'/nexoraClinicSupport/'+clinic+'/incidents/'+code;
 const uid='siac:'+owner;
 const identity=env.SUPPORT_IDENTITY;
 const send=()=>writeIncident(identity,name,uid,code,category,row.release_sha);
 if(!group)return send();
 let flights=flightsByIdentity.get(identity);
 const existing=flights?.get(code);
 if(existing)return existing;
 if(flightCount>=maxFlights)return send();
 if(!flights){flights=new Map();flightsByIdentity.set(identity,flights);}
 flightCount++;
 const pending=send().finally(()=>{
  flights.delete(code);
  flightCount--;
  if(!flights.size)flightsByIdentity.delete(identity);
 });
 flights.set(code,pending);
 return pending;
}

async function writeIncident(identity,name,uid,code,category,release){
 const headers={authorization:'Bearer '+await identity.getIdToken(),'content-type':'application/json'};
 const fields={};
 for(const [key,value] of Object.entries({state:'open',category,release,openedBy:uid}))fields[key]={stringValue:value};
 const response=await fetch(emulator+root+':commit',{method:'POST',redirect:'error',headers,body:JSON.stringify({writes:[{
  update:{name,fields},currentDocument:{exists:false},updateTransforms:[{fieldPath:'openedAt',setToServerValue:'REQUEST_TIME'}]
 }]})});
 if(response.ok)return {code};
 // Rules can reject an existing document as an update before checking the precondition.
 if(![403,409,400].includes(response.status))throw Error('support_unavailable');
 const previous=await fetch(emulator+name,{headers,redirect:'error'});
 if(previous.ok){
  const data=(await previous.json()).fields;
  if(data.openedBy.stringValue===uid&&data.release.stringValue===release&&data.category.stringValue===category)return {code};
  throw Error('retry_conflict');
 }
 throw Error('report_rejected');
}

export function withIncidentReporting(product){
 return {async fetch(request,env,ctx){
  if(env.NEXORA_ENVIRONMENT!=='qa')return product.fetch(request,env,ctx);
  function recordFailure(){
   const occurredAt=Date.now();
   ctx.waitUntil((async()=>{
    try{await reportFailure(env,'UNAVAILABLE',occurredAt);}
    catch{try{await reportFailure(env,'UNAVAILABLE',occurredAt);}catch{console.warn('siac_support_delivery_failed');}}
   })());
  }
  let response;
  try{response=await product.fetch(request,env,ctx);}
  catch(error){recordFailure();throw error;}
  if(response.status>=500)recordFailure();
  return response;
 }};
}
