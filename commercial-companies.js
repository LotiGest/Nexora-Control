import {collection,doc,onSnapshot,runTransaction,serverTimestamp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import {clinicSupport} from './commercial-clinic-support.js';
import {siacInviteControls} from './commercial-siac-invite.js';
import {PRODUCTS,nextVersion} from './commercial-core.js';
import {newCompanyKey,normalizeCompany,companyId,readiness,matchesProfile} from './commercial-company-core.js';
import {normalizeLink,linkDraftPlan} from './commercial-installation-core.js';
const n=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
const labels={SIAC:'SIAC',SINDEX:'SINDEX',LOTIGEST:'LotiGest Pro'};
const info=[['name','Nombre comercial',100],['legalName','Razón social',150],['rtn','RTN (opcional)',14],['ownerName','Propietario / representante legal',120],['address','Dirección de la empresa',250],['ownerPhone','Teléfono del propietario',30],['companyPhone','Teléfono empresarial',30],['email','Correo empresarial',150],['logoUrl','URL HTTPS del logo (opcional)',350],['contactRole','Director / persona de contacto',100],['facilityType','Tipo de establecimiento',100],['adminName','Nombre del administrador inicial',120],['adminUsername','Usuario deseado del administrador',50],['notes','Observaciones',500]];
const counts=[['residentials','Residenciales','LOTIGEST'],['sellers','Vendedores','LOTIGEST'],['estimatedClients','Clientes estimados','LOTIGEST'],['doctors','Médicos','SIAC'],['analyzers','Analizadores','SIAC'],['specialties','Especialidades','SINDEX'],['consultories','Consultorios','SINDEX']];
export function mountCompanies({auth,db}){
 const root=document.getElementById('commercial-companies');root.innerHTML='<h2>Registro empresarial</h2><p class="muted">Identidad independiente por producto. No ingresés contraseñas. Registrar datos no crea usuarios, licencias ni bases de datos.</p><p role="status" class="commercial-status"></p><div class="panel commercial-panel"><form><label>Vincular a contrato existente (opcional)<select name="legacy"></select></label><label>Producto<select name="product"></select></label><label>ID interno automático<input name="clientKey" readonly></label><div class="commercial-actions"><strong>Datos empresariales y administrador inicial</strong></div></form></div><h3>Fichas de empresas</h3><div class="commercial-panel"><label>Buscar empresa<input data-company-search type="search" placeholder="Nombre, RTN, contacto o ID"></label><label>Producto<select data-company-product><option value="">Todos</option></select></label><label>Preparación<select data-company-prepared><option value="">Todas</option><option value="ready">Datos completos</option><option value="pending">Datos pendientes</option></select></label></div><p data-company-count></p><div id="company-directory" class="commercial-list"></div>';
 const form=root.querySelector('form'),f=k=>form.elements.namedItem(k),status=root.querySelector('.commercial-status'),list=root.querySelector('#company-directory');
 const search=root.querySelector('[data-company-search]'),productFilter=root.querySelector('[data-company-product]'),prepared=root.querySelector('[data-company-prepared]'),count=root.querySelector('[data-company-count]');for(const p of PRODUCTS){f('product').append(new Option(labels[p],p));productFilter.append(new Option(labels[p],p));}let page=0;const pageSize=25;const resetPage=()=>{page=0;render();};search.addEventListener('input',resetPage);productFilter.addEventListener('change',resetPage);prepared.addEventListener('change',resetPage);
 for(const [k,label,max] of info){const l=n('label',label),e=n(k==='notes'||k==='address'?'textarea':'input');e.name=k;e.maxLength=max;e.required=k==='name';if(k==='email')e.type='email';if(k==='logoUrl')e.type='url';if(k.endsWith('Phone'))e.type='tel';if(k==='rtn')e.inputMode='numeric';l.append(e);form.append(l);}
 for(const [k,label,p] of counts){const l=n('label',label),e=n('input');l.dataset.product=p;e.type='number';e.name=k;e.min='0';e.max='1000000';e.step='1';l.append(e);form.append(l);}
 const note=n('p','Rol inicial: administrador exclusivo de la empresa. La contraseña temporal se generará por el servidor de aprovisionamiento; nunca en esta ficha.');note.className='muted';form.append(note);
 const actions=n('div');actions.className='commercial-actions';const save=n('button','Guardar empresa');save.type='submit';save.disabled=true;const reset=n('button','Nueva empresa');reset.type='button';const clinic=n('button','Nueva clínica ficticia SIAC (QA)');
 clinic.type='button';
 clinic.addEventListener('click',()=>{
  fresh();
  f('product').value='SIAC';
  f('product').disabled=true;
  f('legacy').disabled=true;
  f('clientKey').value='qa-'+crypto.randomUUID();
  productFields();
  status.textContent='Ingresá los datos ficticios de la clínica.';
 });
 actions.append(save,reset,clinic);form.append(actions);
 let profiles=new Map(),contracts=new Map(),links=new Map(),ready=[false,false,false],subs=[],generation=0,version=0,busy=false;
 const controls=()=>{save.disabled=!(ready.every(Boolean)&&auth.currentUser&&!busy);};
 function productFields(){for(const [k,,p] of counts){const el=f(k);el.disabled=f('product').value!==p;el.parentElement.hidden=el.disabled;}}
 function fresh(){version=0;form.reset();f('legacy').disabled=false;f('legacy').value='';f('product').disabled=false;f('clientKey').value=newCompanyKey(crypto.randomUUID());productFields();status.textContent='Nueva ficha sin guardar.';controls();}
 function legacyOptions(){const current=f('legacy').value;f('legacy').replaceChildren(new Option('Nueva empresa independiente',''));for(const [id,c] of contracts)if(!profiles.has(id))f('legacy').append(new Option(labels[c.product]+' · '+c.name,id));if([...f('legacy').options].some(o=>o.value===current))f('legacy').value=current;}
 f('legacy').addEventListener('change',()=>{const c=contracts.get(f('legacy').value);if(!c){fresh();return;}version=0;f('product').value=c.product;f('product').disabled=true;f('clientKey').value=c.clientKey;f('name').value=c.name;productFields();});
 f('product').addEventListener('change',productFields);reset.addEventListener('click',fresh);
 function edit(c){version=c.version;f('legacy').disabled=true;f('product').value=c.product;f('product').disabled=true;f('clientKey').value=c.clientKey;for(const [k] of [...info,...counts])f(k).value=c[k]??'';productFields();status.textContent='Editando ficha v'+version;form.scrollIntoView({block:'nearest'});}
 function previewClinic(id){
  const section=n('div'),button=n('button','Validar vista previa SIAC'),result=n('p');
  const invitation=siacInviteControls(id,auth);
  button.type='button';
  button.addEventListener('click',async()=>{
   button.disabled=true;
   invitation.reset();
   try{
    const token=await auth.currentUser.getIdToken();
    const response=await fetch('/api/provision/preview',{method:'POST',redirect:'error',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify({contractId:id})});
    if(!response.ok)throw Error();
    const {plan,state,revision}=await response.json();
    if(state!=='preview'||plan.product!=='SIAC'||'SIAC__'+plan.installationId!==id)throw Error();
    invitation.enable(revision,plan.url);
    result.textContent=['Recursos previstos, pendientes de creación','Worker '+plan.workerName,'D1 '+plan.databaseName,'R2 '+plan.bucketName,plan.url].join(' · ');
   }catch{result.textContent='No se pudo validar la vista previa. Revisá la ficha, el contrato, la licencia vigente y la conexión al servidor QA.';}
   finally{button.disabled=false;}
  });
  section.append(button,result,invitation.section);
  return section;
 }
 function linkEditor(id,c){
 const section=n('details');section.append(n('summary','Vincular instalación existente (LotiGest)'));
 const existing=links.get(id);
 if(existing){section.append(n('p','Solicitud registrada · pendiente de verificación por servidor'),n('p',existing.url),n('p','D1: '+existing.databaseId),n('p','No se modificaron usuarios, bases, licencias ni períodos de prueba.'));return section;}
 section.append(n('p','Registrá una solicitud para una instalación que ya funciona. No crea recursos ni concede acceso. Confirmá los identificadores en Cloudflare antes de guardar.'));
 const fields={};const linkForm=n('form');linkForm.className='commercial-panel';
 for(const [k,label,max] of [['accountId','ID de cuenta Cloudflare',32],['databaseId','ID de D1 existente',36],['url','URL principal HTTPS',270],['alias','URL alternativa de la misma instalación (opcional)',270]]){const l=n('label',label),input=n('input');input.required=k!=='alias';input.maxLength=max;input.autocomplete='off';l.append(input);linkForm.append(l);fields[k]=input;}
 const submit=n('button','Registrar solicitud de vinculación');submit.type='submit';submit.disabled=!ready.every(Boolean)||busy||!auth.currentUser;linkForm.append(submit);section.append(linkForm);
 linkForm.addEventListener('submit',async e=>{e.preventDefault();if(busy||!ready.every(Boolean)||!auth.currentUser)return;const g=generation,uid=auth.currentUser.uid;try{
 const row=normalizeLink({product:c.product,clientKey:c.clientKey,...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]))});
 if(!confirm('Registrar solicitud de '+c.name+' para '+row.url+'? No se modificará la instalación. Verificá bien la D1; el registro es inmutable hasta revisión técnica.'))return;
 busy=true;controls();submit.disabled=true;
 const head=doc(db,'nexoraExistingInstallationRequests',id),claim=doc(db,'nexoraInstallationD1Claims',row.databaseId),profileRef=doc(db,'nexoraCompanyProfiles',id);
 await runTransaction(db,async tx=>{if(g!==generation||auth.currentUser?.uid!==uid)throw Error('Sesión cerrada.');const [h,cl,p]=await Promise.all([tx.get(head),tx.get(claim),tx.get(profileRef)]);if(h.exists()||!p.exists())throw Error('La ficha cambió o ya tiene solicitud.');linkDraftPlan(row,cl.exists()?cl.data():null);if(cl.exists())throw Error('Esta D1 ya tiene una reserva.');const data={...row,createdBy:uid,createdAt:serverTimestamp()};tx.set(head,data);tx.set(claim,{contractId:id,databaseId:row.databaseId,createdBy:uid,createdAt:serverTimestamp()});});
 if(g===generation)status.textContent='Solicitud registrada. No se modificó ninguna instalación.';
 }catch(err){if(g===generation)status.textContent=err.message;}finally{busy=false;controls();submit.disabled=!ready.every(Boolean)||!auth.currentUser;}});
 return section;
 }
 function render(){list.replaceChildren();if(!ready.every(Boolean))return;const visible=[...profiles].filter(([,c])=>matchesProfile(c,{search:search.value,product:productFilter.value,prepared:prepared.value})).sort((a,b)=>a[1].name.localeCompare(b[1].name,'es'));const pages=Math.max(1,Math.ceil(visible.length/pageSize));page=Math.min(page,pages-1);count.textContent=visible.length+' de '+profiles.size+' empresas · Página '+(page+1)+' de '+pages;for(const [id,c] of visible.slice(page*pageSize,(page+1)*pageSize)){const card=n('article');card.className='panel commercial-row';card.append(n('strong',c.name+' · '+labels[c.product]),n('small','ID: '+c.clientKey),n('p',c.address||'Dirección pendiente'),n('p',c.ownerName?'Representante: '+c.ownerName:'Representante pendiente'),n('p',c.companyPhone||c.email||'Contacto pendiente'),n('p','Administrador solicitado: '+(c.adminUsername||'Pendiente')+' · sin activar'));const r=readiness(c);card.append(n('small',r.ready?'Datos de preparación completos. Activación pendiente.':'Faltan: '+r.missing.join(', ')));const setup=n('details');setup.append(n('summary','Requisitos para activar instalación'),n('p','1. Contrato o prueba autorizada · 2. D1 propia y esquema validado · 3. URL exclusiva · 4. Administrador inicial con credencial temporal y cambio obligatorio · 5. Verificación de aislamiento de sesiones · 6. Licencia aplicada y comprobada.'));setup.append(n('p','No activada: el servicio remoto de aprovisionamiento y acceso inicial todavía no está conectado.'));card.append(setup);if(c.product==='SIAC'&&c.clientKey.startsWith('qa-'))card.append(previewClinic(id),clinicSupport(db,auth,id));if(c.product==='LOTIGEST')card.append(linkEditor(id,c));const editBtn=n('button','Editar ficha');editBtn.type='button';editBtn.addEventListener('click',()=>edit(c));const agreement=n('button',contracts.has(id)?'Ver contrato':'Configurar plan y contrato');agreement.type='button';agreement.addEventListener('click',()=>{if(!auth.currentUser||!ready.every(Boolean))return;document.dispatchEvent(new CustomEvent('nexora:company-agreement',{detail:{id,product:c.product,clientKey:c.clientKey,name:c.name}}));});card.append(editBtn,agreement);list.append(card);}if(pages>1){const nav=n('div');nav.className='commercial-actions';const prev=n('button','Anterior'),next=n('button','Siguiente');prev.type=next.type='button';prev.disabled=page===0;next.disabled=page===pages-1;prev.addEventListener('click',()=>{page--;render();count.scrollIntoView({block:'nearest'});});next.addEventListener('click',()=>{page++;render();count.scrollIntoView({block:'nearest'});});nav.append(prev,next);list.append(nav);}if(!visible.length)list.append(n('p',profiles.size?'No hay empresas con estos filtros.':'Sin fichas empresariales registradas. Los contratos existentes se pueden vincular sin duplicarlos.'));}
 form.addEventListener('submit',async e=>{e.preventDefault();if(save.disabled)return;const g=generation,uid=auth.currentUser.uid,expected=version;try{const raw={product:f('product').value,clientKey:f('clientKey').value};for(const [k] of [...info,...counts])raw[k]=f(k).value;const c=normalizeCompany(raw),id=companyId(c);if(!confirm('Guardar ficha de '+c.name+'? No se creará ningún usuario ni instalación.'))return;busy=true;controls();const ref=doc(db,'nexoraCompanyProfiles',id),revisionKey=crypto.randomUUID(),rev=doc(ref,'revisions',revisionKey);await runTransaction(db,async tx=>{if(g!==generation||auth.currentUser?.uid!==uid)throw Error('Sesión cerrada.');const snap=await tx.get(ref);const data={...c,version:nextVersion(expected,snap.exists()?snap.data():null),revisionKey,updatedBy:uid,updatedAt:serverTimestamp()};tx.set(ref,data);tx.set(rev,data);});if(g===generation){fresh();status.textContent='Ficha guardada; configurá su contrato desde la lista.';}}catch(err){if(g===generation)status.textContent=err.message;}finally{busy=false;controls();}});
 function stop(){generation++;for(const s of subs)s();subs=[];ready=[false,false,false];profiles.clear();contracts.clear();links.clear();busy=false;page=0;search.value='';productFilter.value='';prepared.value='';count.textContent='';form.reset();f('clientKey').value='';f('legacy').replaceChildren();list.replaceChildren();status.textContent='Iniciá sesión para consultar empresas.';controls();}
 function start(){if(subs.length)return;const g=++generation;fresh();for(const [i,col,map] of [[0,'nexoraCompanyProfiles',profiles],[1,'nexoraCommercialContracts',contracts],[2,'nexoraExistingInstallationRequests',links]])subs.push(onSnapshot(collection(db,col),{includeMetadataChanges:true},snap=>{if(g!==generation)return;ready[i]=!snap.metadata.fromCache;if(ready[i]){map.clear();for(const d of snap.docs)map.set(d.id,d.data());legacyOptions();}status.textContent=ready.every(Boolean)?'Directorio conectado.':'Sin confirmación del servidor. Guardado deshabilitado.';render();controls();},err=>{if(g!==generation)return;ready[i]=false;map.clear();list.replaceChildren();status.textContent='Acceso no disponible ('+(err.code||'error')+').';controls();}));}
 return {start,stop};
}
