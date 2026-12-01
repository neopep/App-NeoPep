// Consume a fresh result from the native authorized resolver. Never take evidence
// of authorization, pricing or asset ownership from a proposed draft.
export async function reviewEditorialReferences(references,resolveAuthorized){
 if(!Array.isArray(references)||references.length>32)throw Error('INVALID_REFERENCES');
 const results=[];
 for(const ref of references){
  if(!ref||!['product','document','community'].includes(ref.type)||
   typeof ref.id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(ref.id))
   throw Error('INVALID_REFERENCES');
  const current=await resolveAuthorized({type:ref.type,id:ref.id});
  if(!current||current.type!==ref.type||current.id!==ref.id){
   results.push({type:ref.type,id:ref.id,status:'unavailable'});
   continue;
  }
  const changed=typeof ref.revision==='string'&&ref.revision!==current.revision;
  results.push({type:ref.type,id:ref.id,status:changed?'changed':'available'});
 }
 return results;
}
