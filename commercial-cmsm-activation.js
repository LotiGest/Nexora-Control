// No local persistence of activation codes, and no credentials in Firebase records.
import {CMSM_ACTIVATION_API_ORIGIN} from './commercial-cmsm-activation-config.js';
const el=(tag,txt)=>{const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;return e;};
export function cmsmActivationControls(id,auth){
 const root=el('div'),review=el('button','Verificar para activar'),issue=el('button','Emitir código de activación'),msg=el('div');
 review.type=issue.type='button';issue.hidden=true;msg.setAttribute('role','status');root.append(review,issue,msg);
 let revision=null,origin=null,epoch=0;
 const clear=()=>{epoch++;revision=origin=null;issue.hidden=true;msg.replaceChildren();};
 const request=async(path,body,user)=>fetch((CMSM_ACTIVATION_API_ORIGIN||'')+'/api/provision/'+path,{credentials:'omit',method:'POST',redirect:'error',cache:'no-store',headers:{'Content-Type':'application/json',authorization:'Bearer '+await user.getIdToken(true)},body:JSON.stringify(body)});
 review.onclick=async()=>{clear();const user=auth.currentUser,attempt=epoch;if(!user)return;review.disabled=true;try{
  const r=await request('siac-existing-review',{contractId:id},user),j=await r.json();
  if(!root.isConnected||epoch!==attempt||user!==auth.currentUser)return;
  if(!r.ok||j.contractId!==id||j.installationId!=='cmsm-clinica'||j.adminUsername!=='admincentromedico'||j.state!=='commercial-review-only'||!/^https:\/\//.test(j.origin)||!/^[0-9a-f]{64}$/.test(j.revision))throw Error();
  origin=j.origin;revision=j.revision;msg.textContent='Servidor: '+j.serverLabel+' · '+j.adminUsername+' · '+j.plan+' · '+j.mode+' · vence '+j.expiresOn+' · Laboratorio Básico. La emisión aplicará estas condiciones.';issue.hidden=false;
 }catch{if(root.isConnected&&epoch===attempt)msg.textContent='No se pudo confirmar el servidor y el acuerdo con el servicio de activación.';}finally{review.disabled=false;}};
 issue.onclick=async()=>{const user=auth.currentUser,attempt=epoch,rev=revision,url=origin;if(!user||!rev||issue.disabled)return;if(!confirm('Aplicar el plan verificado y emitir una credencial de un solo uso para el administrador inicial?'))return;
  issue.disabled=review.disabled=true;msg.replaceChildren();
  try{const r=await request('siac-existing-invite',{contractId:id,revision:rev},user),j=await r.json();
   if(!root.isConnected||epoch!==attempt||user!==auth.currentUser)return;
   if(r.status===403){msg.textContent='La emisión requiere iniciar sesión en Nexora con segundo factor.';return;}
   if(r.status===503){msg.textContent='El emisor privado aún no está habilitado.';return;}
   if(!r.ok||j.username!=='admincentromedico'||j.claimUrl!==url+'/'||!/^[0-9a-f]{64}$/.test(j.token)||!Number.isSafeInteger(j.expires))throw Error();
   const code=el('code',j.token),link=el('a','Abrir SIAC'),hide=el('button','Ocultar código');hide.type='button';link.href=j.claimUrl;link.target='_blank';link.rel='noopener noreferrer';hide.onclick=clear;
   msg.append('Código temporal de un solo uso · vence '+new Date(j.expires).toLocaleString()+'. ',code,' ',link,' ',hide);issue.hidden=true;revision=null;window.addEventListener('pagehide',clear,{once:true});
  }catch{if(root.isConnected&&epoch===attempt)msg.textContent='No se confirmó la emisión. Revisá nuevamente la instalación; no se generará otro código si ya existe uno vigente.';}
  finally{issue.disabled=review.disabled=false;}
 };
 return root;
}
