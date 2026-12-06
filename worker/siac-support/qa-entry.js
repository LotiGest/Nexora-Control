// Alternative local entry point. No changes to SIAC routes or account logic.
import product from '../nexora-provision/siac-qa/claim.js';
import {withIncidentReporting} from './reporter.js';
export default withIncidentReporting(product);
