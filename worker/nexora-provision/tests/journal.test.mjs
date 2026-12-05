import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFileSync} from 'node:fs';import {provisionJournal} from '../src/journal.js';
function setup(){const s=new DatabaseSync(':memory:');s.exec(readFileSync(new URL('../migrations/0003_provision_journal_qa.sql',import.meta.url),'utf8'));const db={prepare(sql){return {bind(...args){return {async run(){return {meta:{changes:Number(s.prepare(sql).run(...args).changes)}};},async first(){return s.prepare(sql).get(...args)||null;}};}};}};return {s,j:provisionJournal(db)};}
const op={contractId:'LOTIGEST__qa-demo',revision:'a'.repeat(64),uid:'qa-admin'},result={state:'schema-ready',databaseId:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',databaseName:'lotigest-qa_demo'};
test('only one claimant, replay returns existing resource, no overwrite',async()=>{const {s,j}=setup();try{const [a,b]=await Promise.all([j.claim(op),j.claim(op)]);assert.equal(Number(a.claimed)+Number(b.claimed),1);await j.finish({...op,result});assert.deepEqual((await j.claim(op)).row,{contractId:op.contractId,revision:op.revision,state:'schema-ready',databaseId:result.databaseId,databaseName:result.databaseName});await assert.rejects(()=>j.finish({...op,result}));assert.equal((await j.claim({...op,revision:'b'.repeat(64)})).claimed,false);}finally{s.close();}});
test('uncertain write locks installation pending manual review',async()=>{const {s,j}=setup();try{await j.claim(op);await j.fail({...op,databaseId:result.databaseId});const r=await j.claim(op);assert.equal(r.claimed,false);assert.equal(r.row.state,'review-required');assert.equal(r.row.databaseId,result.databaseId);await assert.rejects(()=>j.finish({...op,result}));}finally{s.close();}});

test('duplicate SIAC previews persist one recoverable step per revision',async()=>{
 const {s,j}=setup();
 try{
  s.exec(readFileSync(new URL('../migrations/0004_siac_previews_qa.sql',import.meta.url),'utf8'));
  const entry={...op,contractId:'SIAC__qa-demo',plan:{product:'SIAC',installationId:'qa-demo'}};
  await Promise.all([j.saveSiacPreview(entry),j.saveSiacPreview(entry)]);
  assert.equal(s.prepare('SELECT COUNT(*) AS rows FROM siac_plan_previews').get().rows,1);
  await assert.rejects(()=>j.saveSiacPreview({...entry,plan:{...entry.plan,workerName:'changed'}}));
 }finally{s.close();}
});
