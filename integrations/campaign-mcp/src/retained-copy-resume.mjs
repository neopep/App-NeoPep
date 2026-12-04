// The caller supplies the already authorized native reservation and
// owner-scoped adapters. No issue/reserve operation exists on this path.
export async function resumeRetainedCopy({
 binding, inspect, readSource, validateSource, uploadIssued, resolveStored, observe=()=>{}
}) {
 const run=async(stage,fn)=>{
  try { return await fn(); }
  catch(error){
   try { observe({event:'RETAINED_COPY_STAGE_FAILED',stage}); } catch {}
   throw error;
  }
 };
 const assertBound=ticket=>{
  if(!binding?.ticketId || !binding.reservationId || ticket?.ticketId!==binding.ticketId ||
     ticket.reservationId!==binding.reservationId)
   throw Error('COPY_BINDING_CHANGED');
  return ticket;
 };
 const ticket=await run('inspect',async()=>assertBound(await inspect(binding)));
 if(ticket.state==='stored')return run('resolve_stored',()=>resolveStored(binding,ticket));
 if(ticket.state!=='issued'||ticket.leaseId||ticket.destinationExists!==false)
  throw Error('COPY_RESULT_UNCERTAIN');
 const source=await run('storage_read',()=>readSource(binding));
 const bytes=await run('validate_source',async()=>{
  if(!(source?.bytes instanceof Uint8Array))throw Error('COPY_SOURCE_UNVERIFIED');
  const copy=new Uint8Array(source.bytes);
  if(await validateSource(binding,copy,source.version)!==true)throw Error('COPY_SOURCE_UNVERIFIED');
  return copy;
 });
 // uploadIssued must atomically claim this issued ticket before PUT, recheck
 // authorization and source binding, and use the existing certified upload path.
 const stored=await run('upload',async()=>{
  const result=assertBound(await uploadIssued(binding,bytes));
  if(result.state!=='stored')throw Error('COPY_RESULT_UNCERTAIN');
  return result;
 });
 return run('resolve_stored',()=>resolveStored(binding,stored));
}
