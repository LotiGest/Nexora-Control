// Product-side QA adapter. Only the trusted installation executor calls issue().
import {randomBytes,scrypt} from 'node:crypto';
import {promisify} from 'node:util';
import {digest} from '../src/initial-access.js';
const derive=promisify(scrypt);
function target(env){
 const owner=env.SIAC_INSTALLATION_ID;
 if(env.NEXORA_ENVIRONMENT!=='qa'||!/^qa-[a-z0-9][a-z0-9-]{1,49}[a-z0-9]$/.test(owner)||!env.DB)throw Error('Instalación QA requerida.');
 return owner;
}
export async function issue(env,{username,name},now=Date.now()){
 const owner=target(env);
 if(!/^[a-z0-9][a-z0-9._-]{2,49}$/.test(username)||typeof name!=='string'||!name.trim()||name.length>120)throw Error('Administrador inválido.');
 const token=randomBytes(32).toString('hex'),expires=now+86400000;
 const result=await env.DB.prepare(`INSERT INTO siac_initial_invite(singleton,owner,username,name,digest,expires)
 SELECT 1,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM part2_users)
 ON CONFLICT(singleton) DO UPDATE SET digest=excluded.digest, expires=excluded.expires
 WHERE consumed IS NULL AND expires<=? AND owner=excluded.owner AND username=excluded.username AND name=excluded.name`).bind(owner,username,name,await digest(owner+':'+token),expires,now).run();
 if(result.meta.changes!==1)throw Error('Invitación o administrador existente.');
 return {token,expires};
}
export async function redeem(env,{token,password},now=Date.now()){
 const owner=target(env);
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token)||typeof password!=='string'||password.length<12||password.length>128||password===token)return false;
 const hash=await digest(owner+':'+token);
 const where='singleton=1 AND owner=? AND digest=? AND expires>? AND consumed IS NULL';
 const invite=await env.DB.prepare('SELECT username,name FROM siac_initial_invite WHERE '+where).bind(owner,hash,now).first();
 if(!invite)return false;
 const salt=randomBytes(16).toString('hex');
 const derived=await derive(password,salt,32,{N:32768,r:8,p:3,maxmem:64*1024*1024});
 const verifier=['scrypt',32768,8,3,salt,derived.toString('hex')].join('$');
 const profile=JSON.stringify({...invite,password:'',role:'Administrador',active:true});
 const [created,consumed]=await env.DB.batch([
  env.DB.prepare(`INSERT INTO part2_users(id,owner,username,hash,profile,active)
  SELECT owner||':'||username,owner,username,?,?,1 FROM siac_initial_invite WHERE `+where+' AND NOT EXISTS(SELECT 1 FROM part2_users)').bind(verifier,profile,owner,hash,now),
  env.DB.prepare('UPDATE siac_initial_invite SET consumed=? WHERE '+where+' AND changes()=1').bind(now,owner,hash,now)
 ]);
 return created.meta.changes===1&&consumed.meta.changes===1;
}
