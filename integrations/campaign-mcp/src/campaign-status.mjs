// Operational projection aligned with published campaign-central.js (6c063de).
// Missing evidence is never delivery. No mutations.
export function campaignStatus(batch,now=Date.now()){
 const s=Array.isArray(batch?.states)?batch.states:[],known=['waiting','leased','started','accepted','refused','uncertain','cancelled','failed'];
 if(!s.length)return batch?.cancelled_at?'cancelled':'unknown';
 if(s.some(v=>!known.includes(v)))return 'unknown';
 if(s.includes('uncertain'))return 'uncertain';
 if(s.includes('leased')||s.includes('started'))return 'in_progress';
 if(s.includes('waiting')){
  if(batch.deadline_reached===true)return 'deadline_reached';
  if(['checking_connection','reconnecting','connection_ready','computer_offline','authentication_required','connection_delayed'].includes(batch.preparation_state))return batch.preparation_state;
  return Date.parse(batch.due_at)>now?'scheduled':'queued';
 }
 const positive=v=>Number.isSafeInteger(v)&&v>0;
 if(!s.includes('accepted')){
  if(positive(batch.video_conversion_count))return 'video_conversion_failed';
  if(positive(batch.blocked_count))return 'paused_previous_421';
 }
 if(s.every(v=>v==='accepted')){
  const total=batch.message_count;
  if(positive(batch.send_error_count))return positive(batch.delivery_count)?'partial':'send_error';
  if(positive(total)&&batch.delivery_count===total)return 'delivered';
  if(positive(total)&&batch.server_ack_count===total)return 'server_ack';
  if(positive(total)&&batch.receipt_count===total&&typeof batch.sent_at==='string'&&Number.isFinite(Date.parse(batch.sent_at)))return 'accepted_with_receipt';
  return 'accepted';
 }
 if(s.includes('accepted'))return 'partial';
 if(s.includes('refused')||s.includes('failed'))return 'needs_attention';
 return 'cancelled';
}

export function projectWhatsAppResult(batch){
 const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
 const instant=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
 const metrics=r=>({delivery_count:count(r.delivery_count),server_ack_count:count(r.server_ack_count),send_error_count:count(r.send_error_count),blocked_count:count(r.blocked_count),video_conversion_count:count(r.video_conversion_count)});
 const rows=Array.isArray(batch.group_results)?batch.group_results:null;
 return {...metrics(batch),deadline_reached:typeof batch.deadline_reached==='boolean'?batch.deadline_reached:null,
 group_results:rows===null?null:rows.slice(0,30).filter(r=>r&&typeof r==='object'&&!Array.isArray(r)).map(r=>({
  name:typeof r.name==='string'&&r.name.trim()?r.name.slice(0,200):null,
  status:campaignStatus({...r,due_at:batch.due_at}),message_count:count(r.message_count),...metrics(r),
  delivered_at:instant(r.delivered_at),failed_at:instant(r.failed_at)
 })),group_results_truncated:rows===null?null:rows.length>30};
}
