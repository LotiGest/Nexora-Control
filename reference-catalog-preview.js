import {REFERENCE_RATES} from './commercial-reference-rates.js';

const money=new Intl.NumberFormat('es-HN',{style:'currency',currency:'HNL'});
const cadence={monthly:'al mes',quarterly:'por trimestre',annual:'al año',delivery:'por entrega'};
export function displayRates(product=''){
 return REFERENCE_RATES.filter(row=>!product||row.product===product).map(row=>({
  name:row.name,
  price:row.enabled?[row.initialCents?`${money.format(row.initialCents/100)} inicial`:'',
   row.feeCents?`${money.format(row.feeCents/100)} ${cadence[row.cadence]}`:''].filter(Boolean).join(' · ')||'Sin cargo adicional':'No habilitado'
 }));
}
export function showReferenceCatalog(root=document){
 const filter=root.getElementById('reference-product'),list=root.getElementById('reference-catalog-rates'),count=root.getElementById('reference-catalog-count');
 if(!filter||!list||!count||filter.dataset.ready==='yes')return;
 filter.dataset.ready='yes';
 const update=()=>{
  const rates=displayRates(filter.value);
  list.replaceChildren(...rates.map(rate=>{
   const li=root.createElement('li'),strong=root.createElement('strong');
   strong.textContent=rate.name;li.append(strong,root.createTextNode(' · '+rate.price));return li;
  }));
  count.textContent=rates.length+' tarifas de referencia';
 };
 filter.addEventListener('change',update);update();
}
