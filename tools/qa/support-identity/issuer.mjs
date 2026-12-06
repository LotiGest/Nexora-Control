// In-process QA authority. Only the test harness owns enrollment and lifecycle controls.
import {createHash,randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';

const audience='urn:nexora:qa:incident-intake';
const capability='incident:create';
const lifetime=60_000;
const fresh=()=>randomBytes(32).toString('base64url');
const digest=value=>createHash('sha256').update(value).digest('hex');
function denied(){throw Error('support_identity_denied');}

export function createLocalIssuer(now=Date.now){
 const db=new DatabaseSync(':memory:');
 db.exec(`
  PRAGMA foreign_keys=ON;
  CREATE TABLE installations (
   owner TEXT PRIMARY KEY, release TEXT NOT NULL, credential TEXT UNIQUE NOT NULL,
   generation INTEGER NOT NULL, active INTEGER NOT NULL
  );
  CREATE TABLE grants (
   fingerprint TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES installations(owner),
   generation INTEGER NOT NULL, release TEXT NOT NULL, issued INTEGER NOT NULL, expires INTEGER NOT NULL,
   audience TEXT NOT NULL, capability TEXT NOT NULL
  );
  CREATE INDEX grant_expiry ON grants(expires);
 `);
 function issue(secret){
  const installation=db.prepare('SELECT * FROM installations WHERE credential=? AND active=1').get(digest(secret));
  if(!installation)denied();
  const issued=now(),token=fresh();
  db.prepare('DELETE FROM grants WHERE expires<=?').run(issued);
  db.prepare('INSERT INTO grants VALUES(?,?,?,?,?,?,?,?)').run(digest(token),installation.owner,
   installation.generation,installation.release,issued,issued+lifetime,audience,capability);
  return token;
 }
 function binding(secret){
  return Object.freeze({getIdToken(...args){if(args.length)denied();return issue(secret);}});
 }
 // deployment and bucket are supplied only by the trusted QA provisioner.
 async function enroll(expectedOwner,deployment,bucket){
  const record=deployment.prepare('SELECT owner,release_sha,marker FROM siac_qa_deployment WHERE singleton=1').get();
  if(!record||record.owner!==expectedOwner||!/^qa-[a-z0-9-]{1,55}$/.test(expectedOwner)||
   !/^[a-f0-9]{40}$/.test(record.release_sha)||!/^[a-f0-9]{32}$/.test(record.marker)||
   !await bucket.head('nexora-qa/'+expectedOwner+'/'+record.marker))denied();
  const secret=fresh();
  db.prepare('INSERT INTO installations VALUES(?,?,?,1,1)').run(expectedOwner,record.release_sha,digest(secret));
  return binding(secret);
 }
 function rotate(owner){
  const secret=fresh();
  const result=db.prepare('UPDATE installations SET credential=?,generation=generation+1 WHERE owner=? AND active=1').run(digest(secret),owner);
  if(!result.changes)denied();
  return binding(secret);
 }
 function suspend(owner){
  if(!db.prepare('UPDATE installations SET active=0,generation=generation+1 WHERE owner=? AND active=1').run(owner).changes)denied();
 }
 // The receiver constructs target from its routing and operation. It never accepts claims from the caller.
 function authorize(token,target){
  if(typeof token!=='string'||!/^[a-zA-Z0-9_-]{43}$/.test(token)||
   !target||Object.keys(target).sort().join(',')!=='audience,capability,clinic,release')denied();
  const at=now();
  const grant=db.prepare(`SELECT g.* FROM grants g JOIN installations i ON i.owner=g.owner
   WHERE fingerprint=? AND i.active=1 AND g.generation=i.generation AND g.release=i.release
   AND g.issued<=? AND ?<g.expires`).get(digest(token),at,at);
  if(!grant||target.audience!==grant.audience||target.capability!==grant.capability||
   target.clinic!=='SIAC__'+grant.owner||target.release!==grant.release)denied();
  return Object.freeze({subject:'siac:'+grant.owner,clinic:target.clinic,release:grant.release,capability:grant.capability});
 }
 return {enroll,rotate,suspend,authorize,close:()=>db.close()};
}
