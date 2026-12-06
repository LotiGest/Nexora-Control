import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {initializeTestEnvironment,assertFails,assertSucceeds} from '@firebase/rules-unit-testing';
import {collection,doc,getDoc,getDocs,setDoc,deleteDoc,serverTimestamp,updateDoc} from 'firebase/firestore';

test('Las clínicas reportan por separado y Nexora da seguimiento con auditoría',async()=>{
 const env=await initializeTestEnvironment({projectId:'demo-nexora-control',firestore:{host:'127.0.0.1',port:8080,rules:readFileSync('.firebase-qa/firestore.rules','utf8')}});
 const clinics=['SIAC__qa-clinica-a','SIAC__qa-clinica-b'];
 const db=(uid,claims={})=>env.authenticatedContext(uid,claims).firestore();
 const ref=(store,clinic,id)=>doc(store,'nexoraClinicSupport',clinic,'incidents',id);
 const admin=db('qa-admin-a'),other=db('qa-admin-b');
 try {
  await env.withSecurityRulesDisabled(async ctx=>{
   const store=ctx.firestore();
   for(const clinic of clinics)await setDoc(doc(store,'nexoraCompanyProfiles',clinic),{product:'SIAC'});
  });
  for(const [i,clinic] of clinics.entries()){
   const uid='reporter-'+i,reporter=db(uid,{nexoraSupportClinic:clinic});
   const id=doc(collection(admin,'unused')).id;
   const row={category:'SYNC',state:'open',release:'2.4.1',openedAt:serverTimestamp(),openedBy:uid};
   const own=ref(reporter,clinic,id),target=ref(admin,clinic,id),foreign=ref(reporter,clinics[1-i],id);
   await assertFails(setDoc(foreign,row));
   await assertFails(setDoc(own,{...row,log:'texto ficticio'}));
   await assertFails(setDoc(own,{...row,release:'versión libre'}));
   await assertSucceeds(setDoc(own,row));
   await assertFails(getDocs(collection(reporter,'nexoraClinicSupport',clinics[1-i],'incidents')));
   await assertSucceeds(getDoc(own));
   const take={state:'review',reviewedAt:serverTimestamp(),reviewedBy:'qa-admin-a'};
   const close={state:'resolved',resolvedAt:serverTimestamp(),resolvedBy:'qa-admin-b'};
   await assertFails(updateDoc(own,{...take,reviewedBy:uid}));
   await assertFails(updateDoc(ref(other,clinic,id),close));
   await assertFails(updateDoc(target,{...take,openedBy:'qa-admin-a'}));
   await assertSucceeds(updateDoc(target,take));
   await assertSucceeds(updateDoc(ref(other,clinic,id),close));
   await assertFails(deleteDoc(target));
   const result=(await getDoc(own)).data();
   assert.deepEqual([result.openedBy,result.reviewedBy,result.resolvedBy],[uid,'qa-admin-a','qa-admin-b']);
   assert.equal(result.state,'resolved');
  }
 }finally{await env.cleanup();}
});
