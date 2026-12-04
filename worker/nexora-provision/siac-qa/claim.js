// Mount on the clinic's QA Worker with its own DB binding and installation ID.
import {redeem} from './initial-access.js';
const path='/acceso-inicial';
const headers={'cache-control':'no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
const page='<!doctype html><html lang="es"><meta charset="utf-8"><title>Primer acceso SIAC</title><h1>Activar administrador SIAC</h1><form method="post" action="/acceso-inicial"><label>Invitación <input name="token" type="password" required maxlength="64" autocomplete="off"></label><label>Elegí tu contraseña <input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><button>Activar mi usuario</button></form></html>';
export default {async fetch(request,env){
 const url=new URL(request.url);
 const reply=(body,status,type='text/plain')=>new Response(body,{status,headers:{...headers,'content-type':type+'; charset=utf-8'}});
 if(url.pathname!==path||env.NEXORA_ENVIRONMENT!=='qa'||!env.DB)return reply('No disponible',404);
 if(request.method==='GET')return reply(page,200,'text/html');
 if(request.method!=='POST')return reply('Método inválido',405);
 if(request.headers.get('origin')!==url.origin||request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded')return reply('Solicitud inválida',403);
 const reader=request.body?.getReader();
 if(!reader)return reply('Solicitud inválida',400);
 const chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2048){await reader.cancel();return reply('Solicitud demasiado grande',413);}chunks.push(value);}
 const form=new URLSearchParams(await new Blob(chunks).text());
 try{
  if(await redeem(env,{token:form.get('token'),password:form.get('password')}))return reply('Administrador activado. Podés iniciar sesión en SIAC.',201);
  return reply('Invitación vencida, utilizada o inválida.',403);
 }catch{return reply('No se pudo confirmar la activación.',503);}
}};
