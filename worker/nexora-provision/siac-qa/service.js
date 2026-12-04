import {WorkerEntrypoint} from 'cloudflare:workers';
import {issueForInstallation} from './issuer.js';
export {default} from './claim.js';

export class SiacInviteIssuer extends WorkerEntrypoint {
 issueInitialAdministrator(request){return issueForInstallation(this.env,request);}
}
