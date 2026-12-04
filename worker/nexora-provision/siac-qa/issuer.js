import {issue} from './initial-access.js';

// Only called via the private service binding. The installation executor writes
// matching deployment markers to the clinic's D1 and R2 after verification.
export async function issueForInstallation(env,{plan,entitlement,username,name}){
 const owner=env.SIAC_INSTALLATION_ID;
 if(env.NEXORA_ENVIRONMENT!=='qa'||owner!==plan.installationId||plan.product!=='SIAC'||
    entitlement.contractId!=='SIAC__'+owner||entitlement.installationId!==owner||
    !env.DB||!env.BUCKET)throw Error('installation_unverified');
 const deployment=await env.DB.prepare('SELECT * FROM siac_qa_deployment WHERE singleton=1').first();
 if(!deployment||deployment.owner!==owner||deployment.worker!==plan.workerName||
    deployment.database_name!==plan.databaseName||deployment.bucket!==plan.bucketName||
    deployment.origin!==plan.url||deployment.release_sha!==plan.release||
    deployment.license_version!==entitlement.licenseVersion||
    deployment.contract_version!==entitlement.contractVersion||
    !/^[0-9a-f]{32}$/.test(deployment.marker))throw Error('deployment_unverified');
 const marker=await env.BUCKET.head('nexora-qa/'+owner+'/'+deployment.marker);
 if(!marker)throw Error('storage_unverified');
 return issue(env,{username,name});
}
