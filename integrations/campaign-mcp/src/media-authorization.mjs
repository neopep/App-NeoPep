// Fresh authorization for media only. Never reuse the per-request general session cache.
export function createFreshMediaAuthorization({call,verify,resource,now=Date.now}){
 if(typeof call!=='function'||typeof verify!=='function'||typeof resource!=='string')throw Error('INVALID_CONFIGURATION');
 const scopes=v=>Array.isArray(v)&&v.includes('campaigns:read')&&v.includes('campaigns:drafts');
 const live=p=>p?.environment==='test'&&p.campaignAdmin===true&&!p.revoked&&Number.isFinite(p.expiresAt)&&p.expiresAt>now()&&scopes(p.scopes);
 const sessionFor=async(id,ownerId)=>{
  const token=await call('session/read',{id,ownerId});
  if(typeof token!=='string'||!token)return null;
  const checked=await verify(token,'inspect',{id});
  const d=checked?.data;
  if(checked?.ownerId!==ownerId||d?.id!==id||d.owner_id!==ownerId||d.revoked_at||!scopes(d.scopes)||!Number.isFinite(Date.parse(d.expires_at))||Date.parse(d.expires_at)<=now())return null;
  return token;
 };
 const authorizeCurrent=async p=>{
  if(!live(p))return false;
  if(await call('environment/drafts',{})!==true)return false;
  const c=await call('connection/read',{id:p.id});
  if(c?.id!==p.id||c.ownerId!==p.ownerId||c.environment!=='test'||c.resource!==resource||c.revokedAt||!Number.isFinite(c.expiresAt)||c.expiresAt<=now()||!scopes(c.scopes))return false;
  return Boolean(await sessionFor(p.id,p.ownerId))&&live(p);
 };
 return {authorizeCurrent,sessionFor};
}
