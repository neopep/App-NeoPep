// Offline replay of the published checkpoint's candidate patch chain.
// Requires the independently exported and reviewed v20 entrypoint and SHA.
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {patchMediaConsent} from '../../../integrations/campaign-mcp/src/production-media-consent-patch.mjs';
import {patchProductionMediaRuntime} from '../../../integrations/campaign-mcp/src/production-media-runtime-patch.mjs';
import {patchProductionMediaEditor} from '../../../integrations/campaign-mcp/src/production-media-editor-patch.mjs';
import {patchProductionChatFile} from '../../../integrations/campaign-mcp/src/production-chat-file-patch.mjs';
import {patchProductionCommercialRuntime} from '../../../integrations/campaign-mcp/src/production-commercial-runtime-patch.mjs';
import {patchProductionAppDrafts} from '../../../integrations/campaign-mcp/src/production-app-drafts-patch.mjs';
import {patchAppConsent} from '../../../integrations/campaign-mcp/src/production-app-consent-patch.mjs';

const steps=[
 [21,patchMediaConsent],[22,patchProductionMediaRuntime],[23,patchProductionMediaEditor],
 [24,patchProductionChatFile],[25,patchProductionCommercialRuntime],[26,patchProductionAppDrafts],[27,patchAppConsent]
];
const hash=value=>createHash('sha256').update(value).digest('hex');
export function replayProductionWorker(source,expectedSha256){
 if(typeof source!=='string'||!(/^[a-f0-9]{64}$/).test(expectedSha256??'')||hash(source)!==expectedSha256)
  throw Error('PRODUCTION_WORKER_BASE_MISMATCH');
 let entry=source;
 const versions=[];
 for(const [version,apply] of steps){
  try{entry=apply(entry);}catch(error){throw Error('Production patch v'+version+' rejected the source',{cause:error});}
  versions.push({version,sha256:hash(entry)});
 }
 return {entry,versions};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [input,sha,out]=process.argv.slice(2);
 if(!input||!sha||!out)throw Error('Usage: node production-worker-replay.mjs <reviewed-v20-entry> <sha256> <output>');
 const {entry,versions}=replayProductionWorker(readFileSync(input,'utf8'),sha);
 writeFileSync(out,entry,{flag:'wx'});
 process.stdout.write(JSON.stringify(versions,null,2)+'\n');
}
