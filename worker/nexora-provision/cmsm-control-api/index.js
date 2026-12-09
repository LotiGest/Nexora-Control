import {createProvisionWorker} from '../src/commercial-api.js';
import {validControlOrigin} from '../src/cmsm-invite-gateway.js';
const allowedPaths=new Set(['/api/provision/siac-existing-review','/api/provision/siac-existing-invite']);
const noStore={'cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
export function createCmsmControlApi(api=createProvisionWorker()){
 return {async fetch(request,env){
  const path=new URL(request.url).pathname,origin=env.NEXORA_CONTROL_ORIGIN;
  if(!allowedPaths.has(path))return new Response('Not found',{status:404,headers:noStore});
  if(env.NEXORA_ENVIRONMENT!=='production'||!validControlOrigin(origin)||request.headers.get('origin')!==origin)return new Response('Forbidden',{status:403,headers:noStore});
  const headers={...noStore,'access-control-allow-origin':origin,'vary':'Origin'};
  if(request.method==='OPTIONS'){
   const method=request.headers.get('access-control-request-method');
   const requested=(request.headers.get('access-control-request-headers')||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean);
   if(method!=='POST'||requested.some(s=>!['authorization','content-type'].includes(s)))return new Response('Forbidden',{status:403,headers:noStore});
   return new Response(null,{status:204,headers:{...headers,'access-control-allow-methods':'POST','access-control-allow-headers':'Authorization, Content-Type','access-control-max-age':'300'}});
  }
  if(request.method!=='POST')return new Response('Method not allowed',{status:405,headers});
  const response=await api.fetch(request,env);
  const out=new Headers(response.headers);
  for(const [k,v] of Object.entries(headers))out.set(k,v);
  return new Response(response.body,{status:response.status,headers:out});
 }};
}
export default createCmsmControlApi();
