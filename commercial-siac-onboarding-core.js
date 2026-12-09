import {normalizeCompany,readiness,companyId} from './commercial-company-core.js';
import {normalizeContract,normalizeLine,contractId} from './commercial-core.js';
import {EXISTING_SIAC_SERVERS,normalizeLink} from './commercial-installation-core.js';
import {snapshotCalendar,isoDate} from './commercial-billing-core.js';
import {commercialLicenseStatus} from './commercial-entitlement-core.js';
import {trialDates,trialStatus} from './commercial-trials-core.js';
const version=v=>Number.isSafeInteger(v)&&v>0;
const equalLines=(a,b)=>Array.isArray(a)&&JSON.stringify(a.map(normalizeLine))===JSON.stringify(b);
const previousDay=d=>new Date(Date.parse(d+'T00:00:00Z')-86400000).toISOString().slice(0,10);
// Review commercial records; no changes to a clinic, credentials or operational licenses.
export function reviewSiacOnboarding(id,{profile,agreement,link,claim,calendar,license,trial},today){
 isoDate(today);
 const c=normalizeCompany(profile),a=normalizeContract(agreement),row=normalizeLink(link);
 if(c.product!=='SIAC'||!readiness(c).ready||companyId(c)!==id||contractId(a.product,a.clientKey)!==id||a.name!==c.name||a.status==='inactive'||!version(profile.version)||!version(agreement.version))throw Error('Ficha y contrato de SIAC no coinciden.');
 if(row.contractId!==id||link.contractId!==id||link.state!=='pending-verification'||link.source!=='existing'||claim?.contractId!==id||claim.databaseId!==row.databaseId)throw Error('Reserva exclusiva no confirmada.');
 const server=EXISTING_SIAC_SERVERS.find(s=>s.databaseId===row.databaseId&&s.url===row.url&&s.accountId===row.accountId);
 if(!server)throw Error('Servidor no admitido.');
 // Current CMSM release is Basic-only. Reject unimplemented modules instead of silently granting Full.
 const plan=a.lines[0].code,addons=a.lines.slice(1).map(x=>x.code);
 if(!['consultorio','profesional'].includes(plan)||addons.some(x=>x!=='lab-basic'))throw Error('El servidor CMSM solo admite Consultorio/Profesional con Laboratorio Básico en esta versión.');
 let mode,expiresOn,commercialVersion;
 if(calendar||license){
  if(!calendar||!license||a.status!=='agreed'||!version(license.version))throw Error('Contrato, calendario y licencia comercial deben estar completos.');
  const expected=snapshotCalendar(agreement,calendar);
  if(Object.entries(expected).some(([k,v])=>k==='lines'?!equalLines(calendar.lines,v):calendar[k]!==v)||license.contractId!==id||license.product!=='SIAC'||license.clientKey!==c.clientKey||license.contractVersion!==agreement.version||!equalLines(license.lines,a.lines)||commercialLicenseStatus(license,today)!=='active')throw Error('Licencia comercial no vigente o no coincide con el acuerdo.');
  mode='contract';expiresOn=license.expiresOn;commercialVersion=license.version;
 }else{
  if(!trial||trial.contractId!==id||!version(trial.version)||trial.endsOn!==trialDates(trial.startsOn,trial.days).endsOn||!['active','expiring'].includes(trialStatus(trial,today).state))throw Error('Se necesita un período de prueba vigente o una licencia comercial activa.');
  mode='trial';expiresOn=previousDay(trial.endsOn);commercialVersion=trial.version;
 }
 // Only lab-basic is mapped because the existing SIAC payload does not yet enforce all plan modules.
 return {contractId:id,installationId:server.installationId,origin:server.url,serverLabel:server.label,adminUsername:c.adminUsername,plan,mode,expiresOn,commercialVersion,contractVersion:agreement.version,profileVersion:profile.version,proposedModuleLicense:{version:1,laboratory:'basic',expiresOn},state:'commercial-review-only',activationPerformed:false,licenseApplied:false};
}
