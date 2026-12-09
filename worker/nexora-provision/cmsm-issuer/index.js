import {WorkerEntrypoint} from 'cloudflare:workers';
import {issueCmsmInitialAdministrator} from './issue.js';
// No public fetch endpoint. Deployment must bind only the dedicated CMSM D1.
export default {fetch(){return new Response('Not found',{status:404});}};
export class CmsmInviteIssuer extends WorkerEntrypoint {
 issueInitialAdministrator(input){return issueCmsmInitialAdministrator(this.env,input);}
}
