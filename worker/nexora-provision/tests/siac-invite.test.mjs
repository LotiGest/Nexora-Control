import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import claimWorker from '../siac-qa/claim.js';
import {issue,redeem} from '../siac-qa/initial-access.js';
test('SIAC admin accepts once in the issuing installation before expiry',async()=>{
 const sql=new DatabaseSync(':memory:');
 try{
  sql.exec(readFileSync(new URL('../siac-qa/initial-access.sql',import.meta.url),'utf8'));
  sql.exec('CREATE TABLE part2_users(id TEXT PRIMARY KEY,owner TEXT,username TEXT,hash TEXT,profile TEXT,active INTEGER)');
  const db={prepare(query){return {bind(...args){const stmt=sql.prepare(query);return {run:()=>({meta:stmt.run(...args)}),first:()=>stmt.get(...args)};}};},batch(statements){sql.exec('BEGIN');try{const rows=statements.map(s=>s.run());sql.exec('COMMIT');return rows;}catch(e){sql.exec('ROLLBACK');throw e;}}};
  const env={DB:db,SIAC_INSTALLATION_ID:'qa-clinica-alba',NEXORA_ENVIRONMENT:'qa'};
  const admin={username:'admin.alba',name:'QA Alba'};
  const start=Date.now();
  const invite=await issue(env,admin,start);
  await assert.rejects(issue(env,admin,101));
  const claim={token:invite.token,password:'clave ficticia temporal de prueba'};
  assert.equal(await redeem({...env,SIAC_INSTALLATION_ID:'qa-clinica-luna'},claim,101),false);
  assert.equal(await redeem(env,claim,invite.expires),false);
  const url='https://qa.example/acceso-inicial';
  assert.match(await (await claimWorker.fetch(new Request(url),env)).text(),/Elegí tu contraseña/);
  const submit=()=>claimWorker.fetch(new Request(url,{method:'POST',headers:{origin:'https://qa.example'},body:new URLSearchParams(claim)}),env);
  const results=await Promise.all([submit(),submit()]);
  assert.deepEqual(results.map(r=>r.status).sort(),[201,403]);
  assert.equal(await redeem(env,claim,102),false);
  const users=sql.prepare('SELECT * FROM part2_users').all();
  assert.equal(users.length,1);assert.match(users[0].hash,/^scrypt\$32768\$8\$3\$/);
  assert.equal(JSON.stringify(users).includes(claim.password),false);
  assert.equal(JSON.parse(users[0].profile).role,'Administrador');
 }finally{sql.close();}
});
