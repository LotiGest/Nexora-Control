import test from 'node:test';
import assert from 'node:assert/strict';
import {companyId,matchesProfile} from '../commercial-company-core.js';
import {productTotals,installationNotice} from '../commercial-product-directory.js';

const rows=['SIAC','LOTIGEST','SINDEX'].map(product=>({product,clientKey:'mismo-id',name:'Cliente QA'}));
test('las tres fichas se separan aunque compartan nombre e ID de cliente',()=>{
 assert.equal(new Set(rows.map(companyId)).size,3);
 assert.deepEqual(productTotals([...rows,{product:'OTRO'},null]),{SIAC:1,LOTIGEST:1,SINDEX:1});
 for(const {product} of rows)assert.deepEqual(rows.filter(r=>matchesProfile(r,{product})).map(r=>r.product),[product]);
 assert.deepEqual(productTotals([]),{SIAC:0,LOTIGEST:0,SINDEX:0});
});
test('el vínculo no se confunde con activación y Sindex se muestra pendiente',()=>{
 for(const product of ['SIAC','LOTIGEST']){
  assert.match(installationNotice(product,false),/Sin .*vinculad/);
  assert.match(installationNotice(product,true),/no confirma/);
 }
 for(const linked of [true,false])assert.match(installationNotice('SINDEX',linked),/activación .* pendientes/);
});
