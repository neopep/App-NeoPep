const notificationId=value=>typeof value==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
export async function collectPendingCollective(cloud,visible=()=>true,onlyConnection=null){
  const owner=cloud?.user?.id;
  const current=()=>Boolean(owner&&visible()&&cloud.user?.id===owner);
  if(!current()||!cloud.connectAIAvailable||typeof cloud.campaignManagementBatchBrowser!=='function'||!await cloud.verifyConnectAISchedulingAdmin()||!current())return [];
  const rows=(await cloud.connectAIConnections('list')).filter(r=>notificationId(r.id)&&!r.revoked_at&&Date.parse(r.expires_at)>Date.now()&&r.scopes?.includes('campaigns:read')&&r.scopes?.includes('campaigns:manage')&&(!onlyConnection||r.id===onlyConnection));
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


// Individual management uses the existing authenticated read-only inbox.
export async function collectPendingManagement(cloud,visible=()=>true,onlyConnection=null){
 const owner=cloud?.user?.id;
 const current=()=>Boolean(owner&&visible()&&cloud.user?.id===owner);
 if(!current()||!cloud.connectAIAvailable||typeof cloud.campaignManagementV82Browser!=='function'||!await cloud.verifyConnectAISchedulingAdmin()||!current())return [];
 const rows=(await cloud.connectAIConnections('list')).filter(r=>notificationId(r.id)&&!r.revoked_at&&Date.parse(r.expires_at)>Date.now()&&r.scopes?.includes('campaigns:read')&&(r.scopes?.includes('campaigns:manage')||r.scopes?.includes('campaigns:publish'))&&(!onlyConnection||r.id===onlyConnection));
 const browser=await cloud.campaignManagementV82Browser();if(!current()||!browser.enabled)return [];
 const notices=[],seen=new Set();
 for(const row of rows){
  if(!current())return [];
  try{
   let after=null;
   for(let pageNumber=0;pageNumber<5;pageNumber++){
    if(!current())return [];
    const page=await browser.listOptions({connection_id:row.id,after});
    if(page?.state!=='ok'||!Array.isArray(page.items)||page.items.length>30)break;
    for(const item of page.items){
     if(item?.state!=='pending'||!notificationId(item.id)||!notificationId(item.request_id)||!['app','whatsapp'].includes(item.channel)||!Number.isFinite(Date.parse(item.expires_at))||Date.parse(item.expires_at)<=Date.now()||seen.has(item.id))continue;
     seen.add(item.id);notices.push({kind:'management_single',owner,connectionId:row.id,proposalId:item.id,title: item.action==='replace_schedule'?'Editar agendamento WhatsApp':item.action==='app_schedule_replace'?'Editar agendamento App':'Operação '+(item.channel==='app'?'App':'WhatsApp')});
    }
    if(!notificationId(page.next)||page.next===after)break;
    after=page.next;
   }
  }catch{/* Keep other eligible connections. */}
 }
 return current()?notices:[];
}
export async function collectPendingManagementNotices(cloud,visible=()=>true,onlyConnection=null){
 const results=await Promise.allSettled([collectPendingCollective(cloud,visible,onlyConnection),collectPendingManagement(cloud,visible,onlyConnection)]);
 if(results.every(x=>x.status==='rejected'))throw Error('notice_inbox_unavailable');
 const combined=results.flatMap(x=>x.status==='fulfilled'?x.value:[]);
 // When a collective approval exists for a connection, avoid listing its individual members twice.
 const collectiveConnections=new Set(combined.filter(n=>n.kind==='management_batch').map(n=>n.connectionId));
 return onlyConnection?combined:combined.filter(n=>n.kind==='management_batch'||!collectiveConnections.has(n.connectionId));
}

export function collectiveNoticeUrl(notice,base){
 const id=notice?.kind==='management_single'?notice.proposalId:notice?.batchId;
 if(!notificationId(notice?.connectionId)||!notificationId(id))throw Error('invalid_notice');
 const current=new URL(base);
 if(current.origin!=='https://app.neopep.com.br')throw Error('production_only');
 const url=new URL('/admin/',current.origin);
 url.searchParams.set('admin','campaigns');url.searchParams.set('neoApproval',id);url.searchParams.set('neoConnection',notice.connectionId);
 return url.href;
}
export function requestedCollectiveNotice(href,pending,owner){
 const url=new URL(href);if(url.origin!=='https://app.neopep.com.br'||!owner||url.searchParams.get('admin')!=='campaigns')return null;
 const id=url.searchParams.get('neoApproval'),connection=url.searchParams.get('neoConnection');
 if(!notificationId(id)||!notificationId(connection))return null;
 return pending.find(n=>['management_batch','management_single'].includes(n.kind)&&n.owner===owner&&(n.kind==='management_single'?n.proposalId:n.batchId)===id&&n.connectionId===connection)||null;
}

export async function resolveRequestedManagementNotice(cloud,href,visible=()=>true){
 const url=new URL(href),owner=cloud?.user?.id;
 if(url.origin!=='https://app.neopep.com.br'||url.searchParams.get('admin')!=='campaigns'||!owner||!visible())return null;
 const connection=url.searchParams.get('neoConnection'),id=url.searchParams.get('neoApproval');
 if(!notificationId(connection)||!notificationId(id))return null;
 const notices=await collectPendingManagementNotices(cloud,()=>visible()&&cloud.user?.id===owner,connection);
 if(!visible()||cloud.user?.id!==owner)return null;
 return requestedCollectiveNotice(href,notices,owner);
}
