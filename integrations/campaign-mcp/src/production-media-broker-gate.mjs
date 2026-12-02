// Production-only internal broker seam. No public HTTP route or OAuth grant.
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v);
const scopes=['campaigns:read','campaigns:drafts','campaigns:media'];
const actions=new Set(['issue','inspect','claim','observe','finish']);
export function createProductionMediaBrokerGate({profile,env,sql,getConnection,readSession,verify}){
 const denied=()=>new Response(null,{status:403,headers:{'Cache-Control':'no-store'}});
 const invalid=()=>new Response(null,{status:400,headers:{'Cache-Control':'no-store'}});
 const ready=async()=>{
  if(profile?.name!=='production'||env.NEO_CONNECT_AI_ENABLED!=='1'||env.NEO_CONNECT_AI_DRAFTS!=='1'||
     env.NEO_CONNECT_AI_MEDIA!=='1'||env.NEO_CONNECT_AI_PRODUCTION_JPEG!=='1'||
     typeof env.PRODUCTION_PRIVATE_VALIDATOR?.fetch!=='function'||
     !/^[a-f0-9]{64}$/.test(env.NEO_CONNECT_AI_PRODUCTION_VALIDATOR_SECRET||''))return false;
  const [g]=await sql`select drafts_enabled,media_enabled from neo_private.connect_ai_environment where project_ref=${profile.project}`;
  return g?.drafts_enabled===true&&g?.media_enabled===true;
 };
 const authorized=async(id,owner)=>{
  const row=await getConnection(id);
  if(!row||row.id!==id||row.owner_id!==owner||row.revoked_at||!(Date.parse(row.expires_at)>Date.now())||
     !scopes.every(s=>Array.isArray(row.scopes)&&row.scopes.includes(s)))return false;
  const token=await readSession(id,owner);
  if(!token)return false;
  const checked=await verify(token,'inspect',{id});
  return checked?.ownerId===owner&&checked.data?.id===id&&!checked.data.revoked_at;
 };
 return async(path,d)=>{
  if(path!=='/environment/media'&&path!=='/media/ticket')return null;
  if(path==='/environment/media')return Response.json(await ready(),{headers:{'Cache-Control':'no-store'}});
  if(!await ready())return denied();
  if(!d||![d.id,d.ownerId,d.ticketId].every(uuid)||!actions.has(d.action)||!d.data||
     typeof d.data!=='object'||Array.isArray(d.data))return invalid();
  if(!await authorized(d.id,d.ownerId))return denied();
  // The SQL function owns atomic ticket/lease/version/owner checks. Keep the
  // connection consent check fresh; no service-role user impersonation.
  const [row]=await sql`select neo_private.connect_ai_media_ticket(${d.id},${d.ownerId},${d.ticketId},${d.action},${JSON.stringify(d.data)}::jsonb) as value`;
  return Response.json(row?.value??null,{headers:{'Cache-Control':'no-store'}});
 };
}
