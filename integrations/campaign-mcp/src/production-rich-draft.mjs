// Prepares the existing native draft format. The reviewed server writer must
// enforce the same revision, ownership and ticket bindings when saving.
import {reviewGeneralCaptions} from './draft-plan.mjs';
import {bindReferenceAddition,splitReferenceAddition} from './draft-reference-blocks.mjs';
import {prepareStagedDraftAddition} from './staged-draft-media.mjs';

export async function prepareProductionRichDraft(principal,input,{resolveMedia,rpc}){
 if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
  !['campaigns:read','campaigns:drafts'].every(scope=>principal.scopes?.includes(scope)))
  throw Error('FORBIDDEN');
 const {input:canonical,references}=splitReferenceAddition(input);
 const operation=await prepareStagedDraftAddition(principal,canonical,resolveMedia,'production');
 const full=references.length?await bindReferenceAddition(operation,references,rpc):operation;
 reviewGeneralCaptions(full.p_data.draft.blocks);
 return full;
}
