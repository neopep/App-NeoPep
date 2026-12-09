const notificationId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export async function collectPendingCollective(cloud,visible=()=>true){
  const owner=cloud?.user?.id;
  const current=()=>Boolean(owner&&visible()&&cloud.user?.id===owner);
  if(!current()||!cloud.connectAIAvailable||typeof cloud.campaignManagementBatchBrowser!=='function'||!await cloud.verifyConnectAISchedulingAdmin()||!current())return [];
  const rows=(await cloud.connectAIConnections('list')).filter(r=>notificationId(r.id)&&!r.revoked_at&&Date.parse(r.expires_at)>Date.now()&&r.scopes?.includes('campaigns:read')&&r.scopes?.includes('campaigns:manage'));
  const notices=[],seen=new Set();
  for(const row of rows){
   if(!current())return [];
   try{
    const call=await cloud.campaignManagementBatchBrowser(row.id,current);
    const result=await call('inbox',null,{connection:row.id});
    if(result?.state!=='ok'||!Array.isArray(result.items))continue;
    for(const item of result.items){
     if(!notificationId(item?.id)||!Number.isSafeInteger(item.count)||item.count<1||item.count>50||seen.has(item.id))continue;
     seen.add(item.id);notices.push({kind:'management_batch',owner,connectionId:row.id,batchId:item.id,title:item.count+' operações'});
    }
   }catch{/* Preserve notices from other authorized connections. */}
  }
  return current()?notices:[];
 }

export function collectiveNoticeUrl(notice,base){
 if(!notificationId(notice?.connectionId)||!notificationId(notice?.batchId))throw Error('invalid_notice');
 const current=new URL(base);
 if(current.origin!=='https://app.neopep.com.br')throw Error('production_only');
 const url=new URL('/admin/',current.origin);
 url.searchParams.set('admin','campaigns');url.searchParams.set('neoApproval',notice.batchId);url.searchParams.set('neoConnection',notice.connectionId);
 return url.href;
}
export function requestedCollectiveNotice(href,pending,owner){
 const url=new URL(href);if(url.origin!=='https://app.neopep.com.br'||!owner||url.searchParams.get('admin')!=='campaigns')return null;
 const id=url.searchParams.get('neoApproval'),connection=url.searchParams.get('neoConnection');
 if(!notificationId(id)||!notificationId(connection))return null;
 return pending.find(n=>n.kind==='management_batch'&&n.owner===owner&&n.batchId===id&&n.connectionId===connection)||null;
}
