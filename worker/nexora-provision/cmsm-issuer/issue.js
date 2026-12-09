// Called only by a private Worker service binding after authenticated commercial review.
const owner='cmsm-clinica',username='admincentromedico';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T12:00:00Z'))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export async function issueCmsmInitialAdministrator(env,input,now=Date.now()){
 if(!env.DB||env.SIAC_INSTALLATION_ID!==owner||env.NEXORA_ENVIRONMENT!=='production'||env.NEXORA_CMSM_ISSUER!=='enabled'||input?.environment!=='production'||input?.installationId!==owner||input?.username!==username||!/^SIAC__[a-z0-9][a-z0-9-]{2,59}$/.test(input?.contractId??'')||typeof input.operatorUid!=='string'||!input.operatorUid||input.operatorUid.length>128)throw Error('installation_unverified');
 const license=input.license;
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Tegucigalpa',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
 if(license?.version!==1||license.laboratory!=='basic'||!validDate(license.expiresOn)||license.expiresOn<today)throw Error('license_unverified');
 const db=env.DB;
 const old=await db.prepare('SELECT data FROM siac_clinic_module_licenses WHERE owner=?').bind(owner).first();
 if(!old)throw Error('installation_license_missing');
 const previous=JSON.parse(old.data);
 if(previous.version!==1||previous.laboratory!=='basic')throw Error('installation_license_conflict');
 // Never change an existing dated license during initial access; commercial renewal is a separate workflow.
 if(previous.expiresOn!==null&&previous.expiresOn!==license.expiresOn)throw Error('license_review_required');
 const next=JSON.stringify({version:1,laboratory:'basic',expiresOn:license.expiresOn});
 const token=hex(crypto.getRandomValues(new Uint8Array(32)));
 const digest=hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('siac-admin-activation:'+owner+':'+token))));
 const expires=now+3600000,at=new Date(now).toISOString(),actor='nexora:'+input.operatorUid;
 const statements=[
  db.prepare(`INSERT INTO siac_admin_activation(owner,username,digest,issued_at,expires_at)
   SELECT ?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM part2_users) AND NOT EXISTS(SELECT 1 FROM patient_directory)
   AND EXISTS(SELECT 1 FROM siac_clinic_module_licenses WHERE owner=? AND data=?)
   AND NOT EXISTS(SELECT 1 FROM siac_clinic_module_licenses WHERE owner<>?)
   ON CONFLICT(owner) DO UPDATE SET digest=excluded.digest,issued_at=excluded.issued_at,expires_at=excluded.expires_at
   WHERE siac_admin_activation.consumed_at IS NULL AND siac_admin_activation.expires_at<=excluded.issued_at AND siac_admin_activation.username=excluded.username`)
   .bind(owner,username,digest,now,expires,owner,old.data,owner),
  db.prepare(`INSERT INTO siac_clinic_module_license_events(id,owner,at,changed_by,previous_data,next_data)
   SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM siac_admin_activation WHERE owner=? AND digest=? AND issued_at=? AND consumed_at IS NULL)
   AND EXISTS(SELECT 1 FROM siac_clinic_module_licenses WHERE owner=? AND data=? AND data<>?)`)
   .bind(crypto.randomUUID(),owner,at,actor,old.data,next,owner,digest,now,owner,old.data,next),
  db.prepare(`UPDATE siac_clinic_module_licenses SET data=?,updated_at=?,updated_by=? WHERE owner=? AND data=? AND data<>?
   AND EXISTS(SELECT 1 FROM siac_admin_activation WHERE owner=? AND digest=? AND issued_at=? AND consumed_at IS NULL)`)
   .bind(next,at,actor,owner,old.data,next,owner,digest,now)
 ];
 const result=await db.batch(statements);
 if(result[0]?.meta?.changes!==1)throw Error('initial_access_unavailable');
 return {token,expires};
}
