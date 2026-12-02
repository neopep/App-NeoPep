// Private adapter for the reviewed Production Worker. No tool registration.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const states=new Set(['queued','claimed','connected','failed','expired']);
const reads=new Set(['diagnostics','groups','command_status']);

export function createProductionConnectControl({enabled=false,authorizeCurrent,authorizeControl,rpc}={}){
 if(!enabled)return undefined;
 if(typeof authorizeCurrent!=='function'||typeof authorizeControl!=='function'||typeof rpc!=='function')throw Error('INVALID_CONFIGURATION');
 return async(principal,action,input={})=>{
  if(principal?.environment!=='production'||principal.campaignAdmin!==true||principal.revoked||
   !uuid(principal.id)||!uuid(principal.ownerId)||!principal.scopes?.includes('campaigns:read')||
   await authorizeCurrent(principal)!==true)throw Error('FORBIDDEN');
  const read=reads.has(action);
  if(!read&&!['reconnect','sync_groups'].includes(action))throw Error('INVALID_COMMAND');
  if(!input||typeof input!=='object'||Array.isArray(input))throw Error('INVALID_COMMAND');
  let data={};
  if(read){
   if(Object.keys(input).length)throw Error('INVALID_COMMAND');
  }else{
   if(!principal.scopes.includes('connect:control')||await authorizeControl(principal,['connect:control'])!==true)throw Error('FORBIDDEN');
   const {deviceId,connectionId,requestId,confirmed}=input;
   if(confirmed!==true||Object.keys(input).length!==4||![deviceId,connectionId,requestId].every(uuid))
    throw Error('INVALID_COMMAND');
   data={device_id:deviceId,connection_id:connectionId,request_id:requestId};
  }
  const result=await rpc(principal,'neo_connect_ai_windows_v1',{
   p_connection_id:principal.id,p_action:action,p_data:data
  });
  if(read)return result;
  if(!uuid(result?.request_id)||!states.has(result.state))throw Error('COMMAND_NOT_CONFIRMED');
  return {requestId:result.request_id,state:result.state,connected:result.state==='connected'};
 };
}
