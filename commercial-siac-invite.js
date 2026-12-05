export function siacInviteControls(id,auth){
 const section=document.createElement('div'),button=document.createElement('button'),message=document.createElement('div');
 button.type='button';button.textContent='Emitir invitación de administrador';section.append(button,message);
 let revision,origin,epoch=0;
 function reset(){epoch++;section.hidden=true;message.replaceChildren();revision=origin=null;}
 reset();
 button.onclick=async()=>{
  const user=auth.currentUser,attempt=epoch;
  if(!user||!revision||button.disabled)return;
  button.disabled=true;message.replaceChildren();
  try{
   const response=await fetch('/api/provision/siac-invite',{method:'POST',redirect:'error',cache:'no-store',headers:{authorization:'Bearer '+await user.getIdToken(),'content-type':'application/json'},body:JSON.stringify({contractId:id,revision})});
   if(user!==auth.currentUser||epoch!==attempt||!section.isConnected)return;
   if(response.status===503){message.textContent='Falta configurar el emisor privado para esta clínica QA.';return;}
   if(!response.ok)throw Error();
   const {claimUrl,expires,token}=await response.json();
   if(claimUrl!==origin+'/acceso-inicial'||!/^https:\/\//.test(claimUrl)||!/^[a-f0-9]{64}$/.test(token)||!Number.isSafeInteger(expires))throw Error();
   if(user!==auth.currentUser||epoch!==attempt||!section.isConnected)return;
   const code=document.createElement('code'),link=document.createElement('a'),hide=document.createElement('button');
   code.textContent=token;link.textContent='Abrir formulario de la clínica';link.href=claimUrl;
   link.target='_blank';link.rel='noopener noreferrer';hide.type='button';hide.textContent='Ocultar invitación';
   hide.onclick=()=>message.replaceChildren();window.addEventListener('pagehide',()=>message.replaceChildren(),{once:true});
   message.append('Copiá el código ahora. Vence el '+new Date(expires).toLocaleString()+'. ',code,' ',link,' ',hide);
  }catch{if(epoch===attempt)message.textContent='No se confirmó la emisión. Volvé a validar la licencia y la instalación.';}
 };
 return {section,reset,enable(value,url){reset();revision=value;origin=url;button.disabled=false;section.hidden=false;}};
}
