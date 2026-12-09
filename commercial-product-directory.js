import {PRODUCTS} from './commercial-core.js';

export function productTotals(profiles){
 const totals={SIAC:0,SINDEX:0,LOTIGEST:0};
 for(const row of profiles)if(PRODUCTS.includes(row?.product))totals[row.product]++;
 return totals;
}
export function installationNotice(product,linked){
 if(product==='SINDEX')return 'Gestión comercial disponible. Conexión y activación de instalaciones Sindex pendientes.';
 if(linked)return 'Hay una vinculación registrada. Eso no confirma que la licencia ni el acceso estén activos.';
 return product==='SIAC'?'Sin servidor SIAC vinculado. No se ha confirmado la activación.':'Sin instalación LotiGest vinculada. No se ha confirmado la activación.';
}

export function mountProductDirectory({filter,labels,onNew}){
 const root=document.createElement('div');root.className='commercial-actions commercial-product-directory';
 root.setAttribute('role','group');root.setAttribute('aria-label','Accesos por producto');
 const buttons=new Map();
 for(const product of ['', 'SIAC','LOTIGEST','SINDEX']){
  const button=document.createElement('button');button.type='button';
  button.addEventListener('click',()=>{filter.value=product;filter.dispatchEvent(new Event('change',{bubbles:true}));});
  root.append(button);buttons.set(product,button);
 }
 const add=document.createElement('button');add.type='button';
 add.addEventListener('click',()=>onNew(filter.value));root.append(add);
 filter.closest('.commercial-panel').before(root);
 return {update(profiles){
  const totals=profiles===null?null:productTotals(profiles);
  for(const [product,button] of buttons){
   const n=totals===null?null:(product?totals[product]:Object.values(totals).reduce((a,b)=>a+b,0));
   button.textContent=(product?labels[product]:'Todos')+(n===null?'':' ('+n+')');
   button.setAttribute('aria-pressed',String(filter.value===product));
   button.disabled=totals===null;
  }
  add.textContent=filter.value?'Nuevo cliente · '+labels[filter.value]:'Nuevo cliente';
  add.disabled=totals===null;
 }};
}
