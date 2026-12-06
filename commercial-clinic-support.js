import {collection,doc,getDocsFromServer,limit,orderBy,query,serverTimestamp,setDoc,updateDoc} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const categories = {ACCESS:'Acceso',SYNC:'Sincronización',PRINT:'Impresión',UNAVAILABLE:'Servicio no disponible'};
const states = {open:'Abierto',review:'En revisión',resolved:'Resuelto'};
function element(tag,text) {
 const node=document.createElement(tag);
 if(text) node.textContent=text;
 return node;
}
export function clinicSupport(db,auth,clinic) {
 const panel=element('details'), form=element('form'), category=element('select'), release=element('input');
 const status=element('p'), list=element('div'), refresh=element('button','Actualizar incidencias');
 const submit=element('button','Registrar incidente');
 const incidents=collection(db,'nexoraClinicSupport',clinic,'incidents');
 const user=auth.currentUser;
 const active=()=>panel.isConnected && auth.currentUser===user && !!user;
 for(const [code,label] of Object.entries(categories)) category.add(new Option(label,code));
 release.required=true;release.pattern='[0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}';release.placeholder='1.2.3';
 const typeLabel=element('label','Tipo de fallo '),versionLabel=element('label','Versión instalada ');
 typeLabel.append(category);versionLabel.append(release);form.append(typeLabel,versionLabel,submit);
 status.setAttribute('role','status');refresh.type='button';
 panel.append(element('summary','Soporte de la clínica'),form,refresh,status,list);
 let generation=0;
 async function load() {
  const current=++generation;
  try {
   const result=await getDocsFromServer(query(incidents,orderBy('openedAt','desc'),limit(50)));
   if(!active()||current!==generation)return;
   list.replaceChildren();
   list.append(element('p',result.empty?'Sin incidentes registrados.':'Últimos 50 incidentes como máximo.'));
   for(const snap of result.docs) {
    const item=snap.data(),row=element('article');
    row.append(element('strong',snap.id+' · '+states[item.state]),element('p',categories[item.category]+' · v'+item.release));
    for(const [field,label] of [['opened','Registro'],['reviewed','Revisión'],['resolved','Resolución']]) {
     if(item[field+'At'])row.append(element('small',label+' · '+item[field+'At'].toDate().toLocaleString()+' · '+item[field+'By']));
    }
    if(item.state==='open'||item.state==='review'){
     const review=item.state==='open',button=element('button',review?'Tomar en revisión':'Resolver incidente');
     button.type='button';button.onclick=async()=>{
      if(!active())return;
      button.disabled=true;
      try {
       const prefix=review?'reviewed':'resolved';
       await updateDoc(snap.ref,{state:review?'review':'resolved',[prefix+'At']:serverTimestamp(),[prefix+'By']:user.uid});
       if(active())status.textContent='Estado actualizado.';
      } catch {if(active())status.textContent='No se confirmó el cambio. Revisá el estado y tus permisos.';}
      await load();
     };
     row.append(button);
    }
    list.append(row);
   }
  } catch {if(active()&&current===generation){list.replaceChildren();status.textContent='No se pudo consultar el soporte de esta clínica.';}}
 }
 panel.ontoggle=()=>{if(panel.open)load();};refresh.onclick=load;
 let pending;
 form.onsubmit=async event=>{
  event.preventDefault();if(!active()||submit.disabled)return;
  submit.disabled=true;
  const key=category.value+' '+release.value;
  if(pending?.key!==key)pending={key,ref:doc(incidents)};
  try {
   await setDoc(pending.ref,{category:category.value,release:release.value,state:'open',openedBy:user.uid,openedAt:serverTimestamp()});
   if(active()){status.textContent='Incidente registrado · '+pending.ref.id;form.reset();}
   pending=null;
  } catch {if(active())status.textContent='No se confirmó el registro. Verificá el código '+pending.ref.id+' en la lista.';}
  finally {submit.disabled=false;await load();}
 };
 return panel;
}
